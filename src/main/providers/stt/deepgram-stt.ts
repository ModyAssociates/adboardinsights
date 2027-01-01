import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { speakerIndexToLabel } from '../../../shared/format';
import type { ProviderTestResult, TranscriptTurnInput } from '../../../shared/types';
import {
  assertOutboundUrlAllowed,
  runWithAuditContext
} from '../../security/network-guard';
import { getAppFetch, type AppFetch } from '../http-client';
import type { BatchSttOptions, LiveSttCallbacks, LiveSttSession } from './stt-adapter';

interface DeepgramWord {
  word?: string;
  punctuated_word?: string;
  start?: number;
  end?: number;
  confidence?: number;
  speaker?: number;
}

interface DeepgramAlternative {
  transcript?: string;
  confidence?: number;
  words?: DeepgramWord[];
}

export interface DeepgramResultPayload {
  type?: string;
  is_final?: boolean;
  speech_final?: boolean;
  start?: number;
  duration?: number;
  channel?: {
    alternatives?: DeepgramAlternative[];
  };
}

export interface DeepgramUtterance {
  start: number;
  end: number;
  confidence?: number;
  transcript: string;
  speaker?: number;
  words?: DeepgramWord[];
}

export function buildDeepgramQueryParams(options: {
  model: string;
  vocabulary: string[];
  isLive: boolean;
  sampleRate?: number;
  channels?: number;
}): URLSearchParams {
  const params = new URLSearchParams();
  params.set('model', options.model);
  params.set('diarize', 'true');
  params.set('punctuate', 'true');
  params.set('smart_format', 'true');

  if (options.isLive) {
    params.set('encoding', 'linear16');
    params.set('sample_rate', String(options.sampleRate ?? 16000));
    params.set('channels', String(options.channels ?? 1));
    params.set('interim_results', 'true');
    params.set('endpointing', '500');
    params.set('vad_events', 'true');
    params.set('utterance_end_ms', '1200');
  } else {
    params.set('utterances', 'true');
  }

  const cleanVocab = Array.from(
    new Set(options.vocabulary.map((t) => t.trim()).filter(Boolean))
  ).slice(0, 50);

  const usesKeyterm = options.model.startsWith('nova-3');
  for (const term of cleanVocab) {
    if (usesKeyterm) {
      params.append('keyterm', term);
    } else {
      params.append('keywords', `${term}:2`);
    }
  }

  return params;
}

export function buildDeepgramLiveUrl(options: {
  model: string;
  vocabulary: string[];
  sampleRate?: number;
  channels?: number;
}): string {
  const params = buildDeepgramQueryParams({
    ...options,
    isLive: true
  });
  return `wss://api.deepgram.com/v1/listen?${params.toString()}`;
}

export function parseDeepgramWordTurns(
  payload: DeepgramResultPayload,
  offsetMs: number
): {
  interimText?: string;
  interimSpeakerLabel?: string;
  interimStartMs?: number;
  finalTurns: TranscriptTurnInput[];
} {
  const alt = payload.channel?.alternatives?.[0];
  if (!alt) {
    return { finalTurns: [] };
  }

  const transcript = (alt.transcript ?? '').trim();
  const words = alt.words ?? [];

  if (!payload.is_final) {
    if (!transcript) {
      return { finalTurns: [] };
    }
    const firstSpeaker = words[0]?.speaker ?? 0;
    const startSec = words[0]?.start ?? payload.start ?? 0;
    return {
      interimText: transcript,
      interimSpeakerLabel: speakerIndexToLabel(firstSpeaker),
      interimStartMs: offsetMs + Math.max(0, Math.round(startSec * 1000)),
      finalTurns: []
    };
  }

  if (words.length === 0) {
    if (!transcript) {
      return { finalTurns: [] };
    }
    const startMs = offsetMs + Math.max(0, Math.round((payload.start ?? 0) * 1000));
    const durMs = Math.max(0, Math.round((payload.duration ?? 0) * 1000));
    return {
      finalTurns: [
        {
          speakerLabel: 'A',
          text: transcript,
          startMs,
          endMs: startMs + durMs,
          confidence: alt.confidence ?? null,
          sourceProvider: 'deepgram'
        }
      ]
    };
  }

  const groups: Array<{
    speaker: number;
    words: string[];
    startSec: number;
    endSec: number;
    confSum: number;
    confCount: number;
  }> = [];

  for (const w of words) {
    const token = (w.punctuated_word ?? w.word ?? '').trim();
    if (!token) continue;

    const speaker = typeof w.speaker === 'number' ? w.speaker : 0;
    const wStart = w.start ?? 0;
    const wEnd = w.end ?? wStart;
    const last = groups[groups.length - 1];

    if (last && last.speaker === speaker) {
      last.words.push(token);
      last.endSec = Math.max(last.endSec, wEnd);
      if (typeof w.confidence === 'number') {
        last.confSum += w.confidence;
        last.confCount += 1;
      }
    } else {
      groups.push({
        speaker,
        words: [token],
        startSec: wStart,
        endSec: wEnd,
        confSum: typeof w.confidence === 'number' ? w.confidence : 0,
        confCount: typeof w.confidence === 'number' ? 1 : 0
      });
    }
  }

  const finalTurns: TranscriptTurnInput[] = groups.map((g) => ({
    speakerLabel: speakerIndexToLabel(g.speaker),
    text: g.words.join(' '),
    startMs: offsetMs + Math.max(0, Math.round(g.startSec * 1000)),
    endMs: offsetMs + Math.max(0, Math.round(g.endSec * 1000)),
    confidence: g.confCount > 0 ? Number((g.confSum / g.confCount).toFixed(3)) : null,
    sourceProvider: 'deepgram'
  }));

  return { finalTurns };
}

export async function testDeepgramConnection(
  apiKey: string,
  fetchImpl: AppFetch = getAppFetch()
): Promise<ProviderTestResult> {
  const started = Date.now();
  if (!apiKey.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      message: 'Deepgram API key is missing.',
      error: 'Missing API key'
    };
  }

  try {
    const res = await fetchImpl('https://api.deepgram.com/v1/projects', {
      method: 'GET',
      headers: {
        Authorization: `Token ${apiKey.trim()}`
      }
    });
    const latencyMs = Date.now() - started;

    if (res.ok) {
      return {
        ok: true,
        latencyMs,
        message: `Connected to Deepgram API (${latencyMs} ms).`
      };
    }

    const detail = await res.text().catch(() => '');
    const message =
      res.status === 401 || res.status === 403
        ? 'Invalid or unauthorized Deepgram API key.'
        : `Deepgram API returned HTTP ${res.status}.`;
    return {
      ok: false,
      latencyMs,
      message,
      error: detail || message
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const blockedByPolicy =
      errMsg.includes('Air-Gapped') || errMsg.includes('Blocked by IT Domain Allowlist');
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: blockedByPolicy ? errMsg : 'Unable to reach Deepgram API.',
      error: errMsg
    };
  }
}

export async function transcribeDeepgramBatch(
  options: BatchSttOptions,
  fetchImpl: AppFetch = getAppFetch()
): Promise<TranscriptTurnInput[]> {
  const allTurns: TranscriptTurnInput[] = [];
  const total = options.chunks.length;
  const query = buildDeepgramQueryParams({
    model: options.model,
    vocabulary: options.vocabulary,
    isLive: false
  }).toString();

  for (let i = 0; i < total; i++) {
    const chunk = options.chunks[i];
    options.onProgress?.(i + 1, total, `Transcribing chunk ${i + 1} of ${total} with Deepgram...`);

    const audioBytes = fs.readFileSync(chunk.filePath);
    const ext = path.extname(chunk.filePath).toLowerCase();
    const contentType = ext === '.wav' ? 'audio/wav' : 'audio/mpeg';

    const res = await runWithAuditContext(
      { provider: 'deepgram', purpose: 'batch-stt' },
      () =>
        fetchImpl(`https://api.deepgram.com/v1/listen?${query}`, {
          method: 'POST',
          headers: {
            Authorization: `Token ${options.apiKey.trim()}`,
            'Content-Type': contentType
          },
          body: new Uint8Array(audioBytes)
        })
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `Deepgram transcription failed on chunk ${i + 1}/${total} (HTTP ${res.status}): ${errBody}`
      );
    }

    const json = (await res.json()) as {
      results?: {
        utterances?: DeepgramUtterance[];
        channels?: Array<{ alternatives?: DeepgramAlternative[] }>;
      };
    };

    const utterances = json.results?.utterances;
    if (utterances && utterances.length > 0) {
      for (const utt of utterances) {
        const text = utt.transcript.trim();
        if (!text) continue;
        allTurns.push({
          speakerLabel: speakerIndexToLabel(utt.speaker ?? 0),
          text,
          startMs: chunk.startMs + Math.max(0, Math.round(utt.start * 1000)),
          endMs: chunk.startMs + Math.max(0, Math.round(utt.end * 1000)),
          confidence: typeof utt.confidence === 'number' ? Number(utt.confidence.toFixed(3)) : null,
          sourceProvider: 'deepgram'
        });
      }
    } else {
      const channel = json.results?.channels?.[0];
      const parsed = parseDeepgramWordTurns(
        { is_final: true, channel },
        chunk.startMs
      );
      allTurns.push(...parsed.finalTurns);
    }
  }

  return allTurns;
}

export class DeepgramLiveSession implements LiveSttSession {
  readonly provider = 'deepgram' as const;
  private readonly meetingId: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly vocabulary: string[];
  private readonly callbacks: LiveSttCallbacks;
  private readonly initialOffsetMs: number;

  private ws: WebSocket | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedManually = false;
  private reconnectAttempts = 0;
  private streamOffsetMs: number;
  private latestElapsedMs: number;
  private lastConfiguredKeytermsKey = '';

  constructor(options: {
    meetingId: string;
    apiKey: string;
    model: string;
    vocabulary: string[];
    initialOffsetMs?: number;
    callbacks: LiveSttCallbacks;
  }) {
    this.meetingId = options.meetingId;
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.vocabulary = options.vocabulary;
    this.initialOffsetMs = options.initialOffsetMs ?? 0;
    this.streamOffsetMs = this.initialOffsetMs;
    this.latestElapsedMs = this.initialOffsetMs;
    this.callbacks = options.callbacks;
  }

  connect(): void {
    this.closedManually = false;
    this.openSocket();
  }

  sendPcm(buffer: Buffer, currentElapsedMs: number): void {
    this.latestElapsedMs = currentElapsedMs;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(buffer);
    }
  }

  updateKeyterms(terms: string[]): void {
    if (!this.model.startsWith('nova-3')) return;
    const clean = Array.from(new Set(terms.map((t) => t.trim()).filter(Boolean))).slice(0, 42);
    if (clean.length === 0) return;

    const key = clean.join('|');
    if (key === this.lastConfiguredKeytermsKey) return;
    this.lastConfiguredKeytermsKey = key;

    // Keep vocabulary synced for any future reconnect too
    this.vocabulary.splice(0, this.vocabulary.length, ...clean);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'Configure', keyterm: clean }));
      } catch {
        // Ignore transient socket configure error
      }
    }
  }

  async finish(): Promise<void> {
    this.closedManually = true;
    this.clearTimers();

    const socket = this.ws;
    if (!socket) return;

    if (socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ type: 'Finalize' }));
        socket.send(JSON.stringify({ type: 'CloseStream' }));
      } catch {
        // Ignore send errors on closing socket
      }

      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          resolve();
        }, 1200);
        socket.once('close', () => {
          clearTimeout(timeout);
          resolve();
        });
      });
    }

    this.close();
  }

  close(): void {
    this.closedManually = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  private openSocket(): void {
    this.callbacks.onStatus({
      meetingId: this.meetingId,
      provider: 'deepgram',
      state: this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
      message:
        this.reconnectAttempts > 0
          ? `Reconnecting to Deepgram (attempt ${this.reconnectAttempts})...`
          : 'Connecting to Deepgram live stream...'
    });

    const url = buildDeepgramLiveUrl({
      model: this.model,
      vocabulary: this.vocabulary
    });

    try {
      assertOutboundUrlAllowed(url, {
        provider: 'deepgram',
        purpose: 'live-stt',
        protocol: 'wss',
        recordIfAllowed: true
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Outbound Deepgram connection blocked by privacy policy.';
      this.closedManually = true;
      this.clearTimers();
      this.callbacks.onStatus({
        meetingId: this.meetingId,
        provider: 'deepgram',
        state: 'error',
        message
      });
      this.callbacks.onError(message);
      return;
    }

    const ws = new WebSocket(url, {
      headers: {
        Authorization: `Token ${this.apiKey.trim()}`
      }
    });

    this.ws = ws;

    ws.on('open', () => {
      this.reconnectAttempts = 0;
      this.callbacks.onStatus({
        meetingId: this.meetingId,
        provider: 'deepgram',
        state: 'connected',
        message: `Live (${this.model})`
      });

      this.clearKeepAlive();
      this.keepAliveTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 8000);
    });

    ws.on('message', (data: WebSocket.RawData) => {
      try {
        const payload = JSON.parse(data.toString()) as DeepgramResultPayload;
        if (payload.type && payload.type !== 'Results') {
          return;
        }
        const parsed = parseDeepgramWordTurns(payload, this.streamOffsetMs);
        if (parsed.interimText) {
          this.callbacks.onInterim({
            meetingId: this.meetingId,
            speakerLabel: parsed.interimSpeakerLabel ?? 'A',
            text: parsed.interimText,
            startMs: parsed.interimStartMs ?? this.latestElapsedMs
          });
        }
        if (parsed.finalTurns.length > 0) {
          this.callbacks.onFinal(parsed.finalTurns);
        }
      } catch {
        // Ignore malformed non-JSON frame
      }
    });

    ws.on('error', (err) => {
      this.callbacks.onError(`Deepgram WebSocket error: ${err.message}`);
    });

    ws.on('close', () => {
      this.clearKeepAlive();
      if (this.closedManually) {
        this.callbacks.onStatus({
          meetingId: this.meetingId,
          provider: 'deepgram',
          state: 'idle'
        });
        return;
      }

      // Preserve continuous timeline offset across reconnects
      this.streamOffsetMs = this.latestElapsedMs;
      this.reconnectAttempts += 1;
      const delayMs = Math.min(10_000, 1000 * Math.pow(2, this.reconnectAttempts - 1));
      this.callbacks.onStatus({
        meetingId: this.meetingId,
        provider: 'deepgram',
        state: 'reconnecting',
        message: `Connection dropped — reconnecting in ${Math.round(delayMs / 1000)}s (audio still saving locally)`
      });

      this.reconnectTimer = setTimeout(() => {
        if (!this.closedManually) {
          this.openSocket();
        }
      }, delayMs);
    });
  }

  private clearKeepAlive(): void {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearKeepAlive();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
