import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AudioSegment } from '../../shared/types';
import { resolveFfmpegBinary } from './audio-importer';
import { buildWavHeader } from './segment-recorder';

const SAMPLE_RATE = 16000;
const BYTES_PER_SAMPLE = 2;
const BYTES_PER_MS = (SAMPLE_RATE * BYTES_PER_SAMPLE) / 1000; // 32 bytes/ms
const WAV_HEADER_BYTES = 44;

interface RingChunk {
  startMs: number;
  endMs: number;
  pcm: Buffer;
}

/**
 * Rolling in-memory 16kHz mono Int16 PCM buffer indexed by meeting elapsed milliseconds.
 * Eliminates disk seeks when extracting embeddings during live transcription.
 */
export class PcmRingBuffer {
  private readonly maxDurationMs: number;
  private chunks: RingChunk[] = [];

  constructor(maxDurationMs = 90_000) {
    this.maxDurationMs = maxDurationMs;
  }

  clear(): void {
    this.chunks = [];
  }

  append(pcmBuffer: Buffer, endElapsedMs: number): void {
    if (pcmBuffer.length < BYTES_PER_SAMPLE) return;
    const durationMs = Math.round(pcmBuffer.length / BYTES_PER_MS);
    const startMs = Math.max(0, endElapsedMs - durationMs);
    this.chunks.push({
      startMs,
      endMs: startMs + durationMs,
      pcm: Buffer.from(pcmBuffer)
    });

    const cutoffMs = endElapsedMs - this.maxDurationMs;
    while (this.chunks.length > 0 && this.chunks[0].endMs < cutoffMs) {
      this.chunks.shift();
    }
  }

  sliceRange(startMs: number, endMs: number): Int16Array | null {
    if (endMs <= startMs || this.chunks.length === 0) return null;

    const overlapping = this.chunks.filter(
      (c) => c.endMs > startMs && c.startMs < endMs
    );
    if (overlapping.length === 0) return null;

    const expectedSamples = Math.max(1, Math.round(((endMs - startMs) * SAMPLE_RATE) / 1000));
    const parts: Buffer[] = [];
    let collectedBytes = 0;

    for (const chunk of overlapping) {
      const clipStartMs = Math.max(startMs, chunk.startMs);
      const clipEndMs = Math.min(endMs, chunk.endMs);
      if (clipEndMs <= clipStartMs) continue;

      let byteStart = Math.floor((clipStartMs - chunk.startMs) * BYTES_PER_MS);
      let byteEnd = Math.floor((clipEndMs - chunk.startMs) * BYTES_PER_MS);
      byteStart -= byteStart % BYTES_PER_SAMPLE;
      byteEnd -= byteEnd % BYTES_PER_SAMPLE;
      byteStart = Math.max(0, Math.min(byteStart, chunk.pcm.length));
      byteEnd = Math.max(byteStart, Math.min(byteEnd, chunk.pcm.length));

      if (byteEnd > byteStart) {
        const sub = chunk.pcm.subarray(byteStart, byteEnd);
        parts.push(sub);
        collectedBytes += sub.length;
      }
    }

    if (collectedBytes < SAMPLE_RATE * 0.2 * BYTES_PER_SAMPLE && expectedSamples > SAMPLE_RATE * 0.5) {
      // Insufficient overlap in ring buffer; let caller fall back to disk
      return null;
    }

    if (collectedBytes < 2) return null;
    const joined = Buffer.concat(parts, collectedBytes);
    const sampleCount = Math.floor(joined.length / 2);
    const out = new Int16Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      out[i] = joined.readInt16LE(i * 2);
    }
    return out;
  }
}

export function readPcmSliceFromSegments(
  segments: AudioSegment[],
  startMs: number,
  endMs: number
): Int16Array | null {
  if (endMs <= startMs || segments.length === 0) return null;

  const parts: Buffer[] = [];
  let totalBytes = 0;

  for (const seg of segments) {
    if (!fs.existsSync(seg.filePath)) continue;
    const stat = fs.statSync(seg.filePath);
    const dataBytes = Math.max(0, stat.size - WAV_HEADER_BYTES);
    if (dataBytes <= 0) continue;

    const segDurationMs =
      seg.durationMs > 0 ? seg.durationMs : Math.round(dataBytes / BYTES_PER_MS);
    const segStartMs = seg.startMs;
    const segEndMs = segStartMs + segDurationMs;

    if (segEndMs <= startMs || segStartMs >= endMs) continue;

    const clipStartMs = Math.max(startMs, segStartMs);
    const clipEndMs = Math.min(endMs, segEndMs);
    if (clipEndMs <= clipStartMs) continue;

    let offsetBytes = Math.floor((clipStartMs - segStartMs) * BYTES_PER_MS);
    let lengthBytes = Math.floor((clipEndMs - clipStartMs) * BYTES_PER_MS);
    offsetBytes -= offsetBytes % BYTES_PER_SAMPLE;
    lengthBytes -= lengthBytes % BYTES_PER_SAMPLE;

    if (offsetBytes >= dataBytes || lengthBytes <= 0) continue;
    lengthBytes = Math.min(lengthBytes, dataBytes - offsetBytes);
    lengthBytes -= lengthBytes % BYTES_PER_SAMPLE;
    if (lengthBytes <= 0) continue;

    const buf = Buffer.alloc(lengthBytes);
    const fd = fs.openSync(seg.filePath, 'r');
    try {
      const read = fs.readSync(fd, buf, 0, lengthBytes, WAV_HEADER_BYTES + offsetBytes);
      const validBytes = read - (read % BYTES_PER_SAMPLE);
      if (validBytes > 0) {
        parts.push(buf.subarray(0, validBytes));
        totalBytes += validBytes;
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  if (totalBytes < 2) return null;
  const joined = Buffer.concat(parts, totalBytes);
  const sampleCount = Math.floor(joined.length / 2);
  const out = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = joined.readInt16LE(i * 2);
  }
  return out;
}

export function extractPcmViaFfmpeg(
  inputFilePath: string,
  startMs: number,
  endMs: number,
  ffmpegBin = resolveFfmpegBinary()
): Promise<Int16Array | null> {
  if (!fs.existsSync(inputFilePath) || endMs <= startMs) {
    return Promise.resolve(null);
  }

  const startSec = Math.max(0, startMs / 1000).toFixed(3);
  const durSec = Math.max(0.2, (endMs - startMs) / 1000).toFixed(3);

  return new Promise((resolve) => {
    const proc = spawn(
      ffmpegBin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        startSec,
        '-t',
        durSec,
        '-i',
        inputFilePath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        's16le',
        'pipe:1'
      ],
      { windowsHide: true }
    );

    const chunks: Buffer[] = [];
    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.on('error', () => resolve(null));
    proc.on('close', (code) => {
      if (code !== 0 || chunks.length === 0) {
        resolve(null);
        return;
      }
      const joined = Buffer.concat(chunks);
      const sampleCount = Math.floor(joined.length / 2);
      if (sampleCount === 0) {
        resolve(null);
        return;
      }
      const out = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        out[i] = joined.readInt16LE(i * 2);
      }
      resolve(out);
    });
  });
}

export function findPrimaryUploadedAudio(uploadsDir: string): string | null {
  if (!fs.existsSync(uploadsDir)) return null;
  const exts = new Set(['.mp3', '.wav', '.m4a', '.mp4', '.webm', '.ogg', '.aac', '.flac', '.mov']);
  const entries = fs.readdirSync(uploadsDir, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isFile()) continue;
    if (exts.has(path.extname(e.name).toLowerCase())) {
      return path.join(uploadsDir, e.name);
    }
  }
  return null;
}

export async function readMeetingAudioPcm(options: {
  segments: AudioSegment[];
  uploadsDir: string;
  startMs: number;
  endMs: number;
  ringBuffer?: PcmRingBuffer;
}): Promise<Int16Array | null> {
  if (options.ringBuffer) {
    const fromRing = options.ringBuffer.sliceRange(options.startMs, options.endMs);
    if (fromRing && fromRing.length >= SAMPLE_RATE * 0.4) {
      return fromRing;
    }
  }

  const fromSegments = readPcmSliceFromSegments(
    options.segments,
    options.startMs,
    options.endMs
  );
  if (fromSegments && fromSegments.length > 0) {
    return fromSegments;
  }

  const uploaded = findPrimaryUploadedAudio(options.uploadsDir);
  if (uploaded) {
    return extractPcmViaFfmpeg(uploaded, options.startMs, options.endMs);
  }

  return null;
}

export function pcmInt16ToWavBase64(pcm: Int16Array, sampleRate = SAMPLE_RATE): string {
  const pcmBuf = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) {
    pcmBuf.writeInt16LE(pcm[i], i * 2);
  }
  const header = buildWavHeader(pcmBuf.length, sampleRate, 1);
  return Buffer.concat([header, pcmBuf]).toString('base64');
}

export function decodeAudioFileToPcm16k(
  inputFilePath: string,
  ffmpegBin = resolveFfmpegBinary()
): Promise<Int16Array | null> {
  if (!fs.existsSync(inputFilePath)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const proc = spawn(
      ffmpegBin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputFilePath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        's16le',
        'pipe:1'
      ],
      { windowsHide: true }
    );
    const chunks: Buffer[] = [];
    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.on('error', () => resolve(null));
    proc.on('close', (code) => {
      if (code !== 0 || chunks.length === 0) {
        resolve(null);
        return;
      }
      const joined = Buffer.concat(chunks);
      const count = Math.floor(joined.length / 2);
      const out = new Int16Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = joined.readInt16LE(i * 2);
      }
      resolve(out);
    });
  });
}
