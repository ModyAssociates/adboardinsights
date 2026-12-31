import type {
  InterimTranscriptEvent,
  SttProviderId,
  SttStatusEvent,
  TranscriptTurnInput
} from '../../../shared/types';
import type { AudioChunkInfo } from '../../audio/audio-importer';

export interface LiveSttCallbacks {
  onInterim: (event: InterimTranscriptEvent) => void;
  onFinal: (turns: TranscriptTurnInput[]) => void;
  onStatus: (status: SttStatusEvent) => void;
  onError: (message: string) => void;
}

export interface LiveSttSession {
  readonly provider: SttProviderId;
  connect(): void;
  sendPcm(buffer: Buffer, currentElapsedMs: number): void;
  updateKeyterms?(terms: string[]): void;
  finish(): Promise<void>;
  close(): void;
}

export interface BatchSttOptions {
  apiKey: string;
  baseUrl?: string;
  model: string;
  chunks: AudioChunkInfo[];
  vocabulary: string[];
  onProgress?: (currentChunk: number, totalChunks: number, message: string) => void;
}
