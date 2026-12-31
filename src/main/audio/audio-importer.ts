import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';

export interface AudioChunkInfo {
  filePath: string;
  index: number;
  startMs: number;
  durationMs: number;
}

export function resolveFfmpegBinary(): string {
  if (typeof ffmpegStatic === 'string' && ffmpegStatic.length > 0) {
    const unpacked = ffmpegStatic.replace(/app\.asar([/\\])/i, 'app.asar.unpacked$1');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
    if (fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
  }
  return 'ffmpeg';
}

function parseTimeStringToMs(timeStr: string): number | null {
  const match = /^(\d{2,}):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(timeStr.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return Math.round(((hours * 3600) + (minutes * 60) + seconds) * 1000);
}

export function probeAudioDurationMs(
  inputPath: string,
  ffmpegBin: string = resolveFfmpegBinary()
): Promise<number | null> {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegBin, ['-hide_banner', '-i', inputPath], {
      windowsHide: true
    });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('error', () => resolve(null));
    proc.on('close', () => {
      const m = /Duration:\s*(\d{2,}:\d{2}:\d{2}(?:\.\d+)?)/i.exec(stderr);
      resolve(m ? parseTimeStringToMs(m[1]) : null);
    });
  });
}

export async function normalizeAndChunkAudio(options: {
  inputPath: string;
  outputDir: string;
  chunkDurationSec?: number;
  format?: 'mp3' | 'wav';
  ffmpegBin?: string;
  onProgress?: (percent: number, message: string) => void;
}): Promise<{ chunks: AudioChunkInfo[]; totalDurationMs: number }> {
  const ffmpegBin = options.ffmpegBin ?? resolveFfmpegBinary();
  const chunkDurationSec = options.chunkDurationSec ?? 600; // 10 min chunks (~3.6 MB mp3 each)
  const format = options.format ?? 'mp3';

  fs.mkdirSync(options.outputDir, { recursive: true });
  const totalDurationMs = (await probeAudioDurationMs(options.inputPath, ffmpegBin)) ?? 0;

  const pattern = path.join(options.outputDir, `chunk_%04d.${format}`);
  const codecArgs =
    format === 'mp3'
      ? ['-c:a', 'libmp3lame', '-b:a', '48k']
      : ['-c:a', 'pcm_s16le'];

  const args = [
    '-y',
    '-hide_banner',
    '-i',
    options.inputPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    ...codecArgs,
    '-f',
    'segment',
    '-segment_time',
    String(chunkDurationSec),
    '-reset_timestamps',
    '1',
    pattern
  ];

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { windowsHide: true });
    let stderrTail = '';

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderrTail = (stderrTail + text).slice(-4000);
      if (totalDurationMs > 0 && options.onProgress) {
        const timeMatch = /time=(\d{2,}:\d{2}:\d{2}(?:\.\d+)?)/.exec(text);
        if (timeMatch) {
          const processedMs = parseTimeStringToMs(timeMatch[1]) ?? 0;
          const pct = Math.min(99, Math.round((processedMs / totalDurationMs) * 100));
          options.onProgress(pct, `Normalizing & chunking audio (${pct}%)...`);
        }
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to run ffmpeg (${ffmpegBin}): ${err.message}`));
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with code ${code}: ${stderrTail.trim()}`));
      }
    });
  });

  const files = fs
    .readdirSync(options.outputDir)
    .filter((f) => f.startsWith('chunk_') && f.endsWith(`.${format}`))
    .sort();

  const chunks: AudioChunkInfo[] = [];
  let runningStartMs = 0;

  for (let i = 0; i < files.length; i++) {
    const filePath = path.join(options.outputDir, files[i]);
    const measured =
      (await probeAudioDurationMs(filePath, ffmpegBin)) ?? chunkDurationSec * 1000;
    chunks.push({
      filePath,
      index: i,
      startMs: runningStartMs,
      durationMs: measured
    });
    runningStartMs += measured;
  }

  return {
    chunks,
    totalDurationMs: totalDurationMs > 0 ? totalDurationMs : runningStartMs
  };
}
