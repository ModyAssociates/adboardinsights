import * as ort from 'onnxruntime-node';
import { extractFbankFeatures } from './fbank';
import type { VoiceprintModelManager } from './model-manager';

export interface SpeakerEmbedder {
  isReady(): boolean;
  extractEmbedding(
    pcmInt16: Int16Array
  ): Promise<{ embedding: number[]; voicedMs: number } | null>;
  dispose(): Promise<void>;
}

export function normalizeVector(vec: ArrayLike<number>): number[] {
  const len = vec.length;
  const out = new Array<number>(len);
  let normSq = 0;
  for (let i = 0; i < len; i++) {
    const v = vec[i];
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (norm <= 1e-12) {
    for (let i = 0; i < len; i++) out[i] = 0;
    return out;
  }
  for (let i = 0; i < len; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom <= 1e-12) return 0;
  return dot / denom;
}

export function averageEmbeddings(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const sum = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    const norm = normalizeVector(vec);
    for (let i = 0; i < dim; i++) {
      sum[i] += norm[i];
    }
  }
  return normalizeVector(sum);
}

export class OnnxSpeakerEmbedder implements SpeakerEmbedder {
  private readonly modelManager: VoiceprintModelManager;
  private session: ort.InferenceSession | null = null;
  private sessionPromise: Promise<ort.InferenceSession> | null = null;
  private inferenceQueue: Promise<unknown> = Promise.resolve();

  constructor(modelManager: VoiceprintModelManager) {
    this.modelManager = modelManager;
  }

  isReady(): boolean {
    return this.modelManager.isModelPresent();
  }

  private async getSession(): Promise<ort.InferenceSession> {
    if (this.session) return this.session;
    if (!this.modelManager.isModelPresent()) {
      throw new Error('Voiceprint ONNX model has not been downloaded yet.');
    }
    if (!this.sessionPromise) {
      this.sessionPromise = ort.InferenceSession.create(
        this.modelManager.getModelPath(),
        {
          executionProviders: ['cpu'],
          intraOpNumThreads: 2
        }
      )
        .then((sess) => {
          this.session = sess;
          return sess;
        })
        .catch((err) => {
          this.sessionPromise = null;
          throw err;
        });
    }
    return this.sessionPromise;
  }

  async warmUp(): Promise<boolean> {
    if (!this.isReady()) return false;
    await this.getSession();
    return true;
  }

  extractEmbedding(
    pcmInt16: Int16Array
  ): Promise<{ embedding: number[]; voicedMs: number } | null> {
    if (!this.isReady()) return Promise.resolve(null);

    const runTask = async (): Promise<{ embedding: number[]; voicedMs: number } | null> => {
      const feats = extractFbankFeatures(pcmInt16, 16000);
      if (feats.frames < 20 || feats.voicedMs < 600) {
        return null;
      }

      const session = await this.getSession();
      const inputName = session.inputNames[0];
      const outputName = session.outputNames[0];

      const inputTensor = new ort.Tensor('float32', feats.data, [
        1,
        feats.frames,
        feats.bins
      ]);

      const outputs = await session.run({ [inputName]: inputTensor });
      const outTensor = outputs[outputName];
      if (!outTensor || !outTensor.data) {
        return null;
      }

      const raw = outTensor.data as Float32Array;
      const embedding = normalizeVector(raw);
      return {
        embedding,
        voicedMs: feats.voicedMs
      };
    };

    const next = this.inferenceQueue.then(runTask, runTask);
    this.inferenceQueue = next.catch(() => undefined);
    return next;
  }

  async dispose(): Promise<void> {
    const sess = this.session;
    this.session = null;
    this.sessionPromise = null;
    if (sess && typeof sess.release === 'function') {
      await sess.release();
    }
  }
}
