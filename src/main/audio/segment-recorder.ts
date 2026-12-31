import fs from 'node:fs';
import path from 'node:path';

export interface SegmentRecorderOptions {
  segmentsDir: string;
  sampleRate?: number;
  channels?: number;
  segmentDurationMs?: number;
  flushIntervalMs?: number;
  initialSegmentIndex?: number;
  initialOffsetMs?: number;
  onSegmentStarted?: (info: {
    segmentIndex: number;
    filePath: string;
    startMs: number;
  }) => void;
  onSegmentClosed?: (info: {
    segmentIndex: number;
    filePath: string;
    startMs: number;
    durationMs: number;
  }) => void;
}

export function buildWavHeader(
  dataByteLength: number,
  sampleRate: number,
  channels: number
): Buffer {
  const header = Buffer.alloc(44);
  const blockAlign = channels * 2;
  const byteRate = sampleRate * blockAlign;
  const safeDataLen = Math.max(0, Math.min(dataByteLength, 0xffffffff - 36));

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + safeDataLen, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // Subchunk1Size for PCM
  header.writeUInt16LE(1, 20);  // AudioFormat = 1 (PCM)
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34); // BitsPerSample
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(safeDataLen, 40);
  return header;
}

export class SegmentRecorder {
  private readonly segmentsDir: string;
  private readonly sampleRate: number;
  private readonly channels: number;
  private readonly bytesPerSecond: number;
  private readonly frameAlign: number;
  private readonly maxSegmentBytes: number;
  private readonly flushIntervalMs: number;
  private readonly onSegmentStarted?: SegmentRecorderOptions['onSegmentStarted'];
  private readonly onSegmentClosed?: SegmentRecorderOptions['onSegmentClosed'];

  private state: 'idle' | 'recording' | 'paused' | 'stopped' = 'idle';
  private nextSegmentIndex: number;
  private initialOffsetMs: number;
  private totalBytesWritten = 0;

  private activeFd: number | null = null;
  private activeFilePath: string | null = null;
  private activeSegmentIndex = 0;
  private activeSegmentStartMs = 0;
  private activeSegmentDataBytes = 0;
  private lastFlushAt = 0;
  private segmentCount = 0;

  constructor(options: SegmentRecorderOptions) {
    this.segmentsDir = options.segmentsDir;
    this.sampleRate = options.sampleRate ?? 16000;
    this.channels = options.channels ?? 1;
    this.frameAlign = this.channels * 2;
    this.bytesPerSecond = this.sampleRate * this.frameAlign;

    const segDurationMs = options.segmentDurationMs ?? 300_000; // 5 minutes
    const rawMaxBytes = Math.floor((segDurationMs / 1000) * this.bytesPerSecond);
    this.maxSegmentBytes = Math.max(
      this.frameAlign,
      rawMaxBytes - (rawMaxBytes % this.frameAlign)
    );

    this.flushIntervalMs = options.flushIntervalMs ?? 2000;
    this.nextSegmentIndex = options.initialSegmentIndex ?? 1;
    this.initialOffsetMs = options.initialOffsetMs ?? 0;
    this.onSegmentStarted = options.onSegmentStarted;
    this.onSegmentClosed = options.onSegmentClosed;
  }

  static repairWavHeaderIfNeeded(filePath: string): {
    repaired: boolean;
    dataBytes: number;
  } {
    if (!fs.existsSync(filePath)) {
      return { repaired: false, dataBytes: 0 };
    }
    const stat = fs.statSync(filePath);
    if (stat.size < 44) {
      return { repaired: false, dataBytes: 0 };
    }

    const fd = fs.openSync(filePath, 'r+');
    try {
      const header = Buffer.alloc(44);
      fs.readSync(fd, header, 0, 44, 0);
      if (
        header.toString('ascii', 0, 4) !== 'RIFF' ||
        header.toString('ascii', 8, 12) !== 'WAVE' ||
        header.toString('ascii', 36, 40) !== 'data'
      ) {
        return { repaired: false, dataBytes: 0 };
      }

      const rawDataSize = Math.max(0, stat.size - 44);
      const alignedDataSize = rawDataSize - (rawDataSize % 2);
      const recordedRiffSize = header.readUInt32LE(4);
      const recordedDataSize = header.readUInt32LE(40);

      if (recordedRiffSize === 36 + alignedDataSize && recordedDataSize === alignedDataSize) {
        return { repaired: false, dataBytes: alignedDataSize };
      }

      const patch = Buffer.alloc(4);
      patch.writeUInt32LE(36 + alignedDataSize, 0);
      fs.writeSync(fd, patch, 0, 4, 4);

      patch.writeUInt32LE(alignedDataSize, 0);
      fs.writeSync(fd, patch, 0, 4, 40);
      fs.fsyncSync(fd);

      return { repaired: true, dataBytes: alignedDataSize };
    } finally {
      fs.closeSync(fd);
    }
  }

  start(): void {
    if (this.state === 'recording') return;
    fs.mkdirSync(this.segmentsDir, { recursive: true });
    this.openNextSegment();
    this.state = 'recording';
  }

  pause(): void {
    if (this.state !== 'recording') return;
    this.flushHeader();
    this.state = 'paused';
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'recording';
  }

  appendPcm(chunk: Buffer): void {
    if (this.state !== 'recording' || chunk.length === 0) return;

    // Align incoming buffer to frame boundaries
    const usableLen = chunk.length - (chunk.length % this.frameAlign);
    if (usableLen <= 0) return;

    let offset = 0;
    while (offset < usableLen) {
      if (this.activeFd === null) {
        this.openNextSegment();
      }

      const remainingInSegment = this.maxSegmentBytes - this.activeSegmentDataBytes;
      if (remainingInSegment <= 0) {
        this.closeActiveSegment();
        this.openNextSegment();
        continue;
      }

      const toWrite = Math.min(usableLen - offset, remainingInSegment);
      const slice = chunk.subarray(offset, offset + toWrite);
      fs.writeSync(this.activeFd!, slice, 0, slice.length, 44 + this.activeSegmentDataBytes);

      this.activeSegmentDataBytes += toWrite;
      this.totalBytesWritten += toWrite;
      offset += toWrite;

      if (this.activeSegmentDataBytes >= this.maxSegmentBytes) {
        this.closeActiveSegment();
        if (offset < usableLen) {
          this.openNextSegment();
        }
      }
    }

    const now = Date.now();
    if (now - this.lastFlushAt >= this.flushIntervalMs) {
      this.flushHeader();
      this.lastFlushAt = now;
    }
  }

  stop(): { totalMs: number; segmentCount: number } {
    if (this.state === 'stopped') {
      return { totalMs: this.getElapsedMs(), segmentCount: this.segmentCount };
    }
    this.closeActiveSegment();
    this.state = 'stopped';
    return { totalMs: this.getElapsedMs(), segmentCount: this.segmentCount };
  }

  getState(): 'idle' | 'recording' | 'paused' | 'stopped' {
    return this.state;
  }

  getElapsedMs(): number {
    return this.initialOffsetMs + Math.round((this.totalBytesWritten / this.bytesPerSecond) * 1000);
  }

  getSegmentCount(): number {
    return this.segmentCount;
  }

  getActiveSegmentPath(): string | undefined {
    return this.activeFilePath ?? undefined;
  }

  private openNextSegment(): void {
    const segIdx = this.nextSegmentIndex++;
    const fileName = `seg_${String(segIdx).padStart(4, '0')}.wav`;
    const filePath = path.join(this.segmentsDir, fileName);

    const header = buildWavHeader(0, this.sampleRate, this.channels);
    const fd = fs.openSync(filePath, 'w+');
    fs.writeSync(fd, header, 0, header.length, 0);
    fs.fsyncSync(fd);

    this.activeFd = fd;
    this.activeFilePath = filePath;
    this.activeSegmentIndex = segIdx;
    this.activeSegmentStartMs = this.getElapsedMs();
    this.activeSegmentDataBytes = 0;
    this.lastFlushAt = Date.now();
    this.segmentCount += 1;

    this.onSegmentStarted?.({
      segmentIndex: segIdx,
      filePath,
      startMs: this.activeSegmentStartMs
    });
  }

  private flushHeader(): void {
    if (this.activeFd === null) return;
    const sizeBuf = Buffer.alloc(4);
    const safeData = Math.min(this.activeSegmentDataBytes, 0xffffffff - 36);
    sizeBuf.writeUInt32LE(36 + safeData, 0);
    fs.writeSync(this.activeFd, sizeBuf, 0, 4, 4);

    sizeBuf.writeUInt32LE(safeData, 0);
    fs.writeSync(this.activeFd, sizeBuf, 0, 4, 40);
    fs.fsyncSync(this.activeFd);
  }

  private closeActiveSegment(): void {
    if (this.activeFd === null || !this.activeFilePath) return;

    this.flushHeader();
    fs.closeSync(this.activeFd);

    const durationMs = Math.round((this.activeSegmentDataBytes / this.bytesPerSecond) * 1000);
    const closedInfo = {
      segmentIndex: this.activeSegmentIndex,
      filePath: this.activeFilePath,
      startMs: this.activeSegmentStartMs,
      durationMs
    };

    this.activeFd = null;
    this.activeFilePath = null;
    this.activeSegmentDataBytes = 0;

    this.onSegmentClosed?.(closedInfo);
  }
}
