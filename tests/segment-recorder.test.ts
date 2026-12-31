import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SegmentRecorder } from '../src/main/audio/segment-recorder';

describe('SegmentRecorder', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-rec-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('writes valid WAV headers and rolls over cleanly across segments', () => {
    const started: number[] = [];
    const closed: Array<{ segmentIndex: number; durationMs: number }> = [];

    // 16kHz * 2 bytes = 32,000 bytes/sec => 250ms segment = 8,000 bytes
    const recorder = new SegmentRecorder({
      segmentsDir: tempDir,
      sampleRate: 16000,
      channels: 1,
      segmentDurationMs: 250,
      flushIntervalMs: 0,
      onSegmentStarted: (s) => started.push(s.segmentIndex),
      onSegmentClosed: (c) => closed.push({ segmentIndex: c.segmentIndex, durationMs: c.durationMs })
    });

    recorder.start();
    // Write 625ms worth of PCM (20,000 bytes) => should produce 3 segments: 8000, 8000, 4000
    recorder.appendPcm(Buffer.alloc(20_000, 1));
    const summary = recorder.stop();

    expect(summary.segmentCount).toBe(3);
    expect(summary.totalMs).toBe(625);
    expect(started).toEqual([1, 2, 3]);
    expect(closed).toEqual([
      { segmentIndex: 1, durationMs: 250 },
      { segmentIndex: 2, durationMs: 250 },
      { segmentIndex: 3, durationMs: 125 }
    ]);

    const seg1 = fs.readFileSync(path.join(tempDir, 'seg_0001.wav'));
    expect(seg1.toString('ascii', 0, 4)).toBe('RIFF');
    expect(seg1.toString('ascii', 8, 12)).toBe('WAVE');
    expect(seg1.readUInt32LE(4)).toBe(36 + 8000);
    expect(seg1.readUInt32LE(40)).toBe(8000);
    expect(seg1.length).toBe(44 + 8000);

    const seg3 = fs.readFileSync(path.join(tempDir, 'seg_0003.wav'));
    expect(seg3.readUInt32LE(40)).toBe(4000);
  });

  it('ignores audio while paused and tracks accurate elapsed duration on resume', () => {
    const recorder = new SegmentRecorder({
      segmentsDir: tempDir,
      sampleRate: 16000,
      channels: 1,
      segmentDurationMs: 60_000
    });

    recorder.start();
    recorder.appendPcm(Buffer.alloc(16_000)); // 500ms
    recorder.pause();
    recorder.appendPcm(Buffer.alloc(16_000)); // ignored
    expect(recorder.getElapsedMs()).toBe(500);

    recorder.resume();
    recorder.appendPcm(Buffer.alloc(16_000)); // +500ms
    const res = recorder.stop();
    expect(res.totalMs).toBe(1000);
  });

  it('repairs stale RIFF/data header sizes after a simulated crash', () => {
    const filePath = path.join(tempDir, 'crashed.wav');
    // Write WAV header claiming 0 data bytes followed by 6400 PCM bytes
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(32000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(0, 40);

    fs.writeFileSync(filePath, Buffer.concat([header, Buffer.alloc(6400)]));

    const repaired = SegmentRecorder.repairWavHeaderIfNeeded(filePath);
    expect(repaired.repaired).toBe(true);
    expect(repaired.dataBytes).toBe(6400);

    const fixed = fs.readFileSync(filePath);
    expect(fixed.readUInt32LE(4)).toBe(36 + 6400);
    expect(fixed.readUInt32LE(40)).toBe(6400);

    // Second run should report no repair needed
    const second = SegmentRecorder.repairWavHeaderIfNeeded(filePath);
    expect(second.repaired).toBe(false);
  });
});
