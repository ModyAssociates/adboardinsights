import fs from 'node:fs';
import path from 'node:path';
import type { VoiceprintModelStatus } from '../../shared/types';
import { getAppFetch, type AppFetch } from '../providers/http-client';

export const DEFAULT_VOICEPRINT_MODEL_NAME = 'wespeaker_en_voxceleb_CAM++_LM.onnx';

const MODEL_DOWNLOAD_URLS = [
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_CAM%2B%2B_LM.onnx',
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx'
];

const MIN_VALID_MODEL_BYTES = 10 * 1024 * 1024; // 10 MB sanity guard

export class VoiceprintModelManager {
  private readonly modelsDir: string;
  private readonly modelFilePath: string;
  private readonly fetchImpl: AppFetch;

  private downloading = false;
  private progressPercent = 0;
  private lastError: string | undefined;
  private activePromise: Promise<VoiceprintModelStatus> | null = null;

  constructor(modelsDir: string, fetchImpl: AppFetch = getAppFetch()) {
    this.modelsDir = modelsDir;
    this.modelFilePath = path.join(modelsDir, DEFAULT_VOICEPRINT_MODEL_NAME);
    this.fetchImpl = fetchImpl;
  }

  getModelPath(): string {
    return this.modelFilePath;
  }

  isModelPresent(): boolean {
    try {
      if (!fs.existsSync(this.modelFilePath)) return false;
      return fs.statSync(this.modelFilePath).size >= MIN_VALID_MODEL_BYTES;
    } catch {
      return false;
    }
  }

  getStatus(): VoiceprintModelStatus {
    let size = 0;
    try {
      if (fs.existsSync(this.modelFilePath)) {
        size = fs.statSync(this.modelFilePath).size;
      }
    } catch {
      size = 0;
    }

    const ready = size >= MIN_VALID_MODEL_BYTES;
    return {
      ready,
      downloading: this.downloading,
      progressPercent: ready ? 100 : this.progressPercent,
      modelName: DEFAULT_VOICEPRINT_MODEL_NAME,
      filePath: this.modelFilePath,
      fileSizeBytes: size,
      error: this.lastError
    };
  }

  async ensureDownloaded(
    onProgress?: (status: VoiceprintModelStatus) => void
  ): Promise<VoiceprintModelStatus> {
    if (this.isModelPresent()) {
      const status = this.getStatus();
      onProgress?.(status);
      return status;
    }

    if (this.activePromise) {
      return this.activePromise;
    }

    this.activePromise = this.downloadInternal(onProgress).finally(() => {
      this.activePromise = null;
    });

    return this.activePromise;
  }

  private async downloadInternal(
    onProgress?: (status: VoiceprintModelStatus) => void
  ): Promise<VoiceprintModelStatus> {
    fs.mkdirSync(this.modelsDir, { recursive: true });
    const tempPath = `${this.modelFilePath}.tmp`;

    this.downloading = true;
    this.progressPercent = 0;
    this.lastError = undefined;
    onProgress?.(this.getStatus());

    let lastErr: Error | null = null;

    for (const url of MODEL_DOWNLOAD_URLS) {
      try {
        const res = await this.fetchImpl(url, { redirect: 'follow' });
        if (!res.ok || !res.body) {
          throw new Error(`HTTP ${res.status} downloading model from ${url}`);
        }

        const totalBytes = Number(res.headers.get('content-length') ?? '0');
        const reader = res.body.getReader();
        const outStream = fs.createWriteStream(tempPath);
        let received = 0;
        let lastEmittedPct = -1;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              received += value.byteLength;
              if (!outStream.write(value)) {
                await new Promise<void>((resolve) => outStream.once('drain', resolve));
              }
              if (totalBytes > 0) {
                const pct = Math.min(99, Math.round((received / totalBytes) * 100));
                if (pct !== lastEmittedPct) {
                  lastEmittedPct = pct;
                  this.progressPercent = pct;
                  onProgress?.(this.getStatus());
                }
              }
            }
          }
          await new Promise<void>((resolve, reject) => {
            outStream.on('error', reject);
            outStream.end(resolve);
          });
        } catch (streamErr) {
          outStream.destroy();
          throw streamErr;
        }

        const stat = fs.statSync(tempPath);
        if (stat.size < MIN_VALID_MODEL_BYTES) {
          throw new Error(`Downloaded model file too small (${stat.size} bytes).`);
        }

        if (fs.existsSync(this.modelFilePath)) {
          fs.unlinkSync(this.modelFilePath);
        }
        fs.renameSync(tempPath, this.modelFilePath);

        this.downloading = false;
        this.progressPercent = 100;
        this.lastError = undefined;
        const doneStatus = this.getStatus();
        onProgress?.(doneStatus);
        return doneStatus;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (fs.existsSync(tempPath)) {
          try {
            fs.unlinkSync(tempPath);
          } catch {
            // Ignore temp cleanup failure
          }
        }
      }
    }

    this.downloading = false;
    this.progressPercent = 0;
    this.lastError = lastErr?.message ?? 'Failed to download voiceprint model.';
    const errStatus = this.getStatus();
    onProgress?.(errStatus);
    throw new Error(this.lastError);
  }
}
