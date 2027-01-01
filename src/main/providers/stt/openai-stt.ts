import fs from 'node:fs';
import path from 'node:path';
import type { ProviderTestResult, TranscriptTurnInput } from '../../../shared/types';
import { getAppFetch, type AppFetch } from '../http-client';
import type { BatchSttOptions } from './stt-adapter';

function normalizeBaseUrl(baseUrl?: string): string {
  const clean = (baseUrl ?? '').trim().replace(/\/+$/, '');
  return clean || 'https://api.openai.com/v1';
}

export async function testOpenAiSttConnection(
  apiKey: string,
  baseUrl?: string,
  fetchImpl: AppFetch = getAppFetch()
): Promise<ProviderTestResult> {
  const started = Date.now();
  if (!apiKey.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      message: 'OpenAI API key is missing.',
      error: 'Missing API key'
    };
  }

  try {
    const endpoint = `${normalizeBaseUrl(baseUrl)}/models`;
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`
      }
    });
    const latencyMs = Date.now() - started;

    if (res.ok) {
      return {
        ok: true,
        latencyMs,
        message: `Connected to OpenAI Audio & Models API (${latencyMs} ms).`
      };
    }

    const body = await res.text().catch(() => '');
    const message =
      res.status === 401
        ? 'Invalid OpenAI API key.'
        : `OpenAI API returned HTTP ${res.status}.`;
    return {
      ok: false,
      latencyMs,
      message,
      error: body || message
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const blockedByPolicy =
      errMsg.includes('Air-Gapped') || errMsg.includes('Blocked by IT Domain Allowlist');
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: blockedByPolicy ? errMsg : 'Unable to reach OpenAI API.',
      error: errMsg
    };
  }
}

export async function transcribeOpenAiBatch(
  options: BatchSttOptions,
  fetchImpl: AppFetch = getAppFetch()
): Promise<TranscriptTurnInput[]> {
  const allTurns: TranscriptTurnInput[] = [];
  const total = options.chunks.length;
  const endpoint = `${normalizeBaseUrl(options.baseUrl)}/audio/transcriptions`;
  const vocabPrompt =
    options.vocabulary.length > 0
      ? `Medical and advisory board terminology: ${options.vocabulary.slice(0, 40).join(', ')}.`
      : '';

  const useVerboseJson = options.model === 'whisper-1';

  for (let i = 0; i < total; i++) {
    const chunk = options.chunks[i];
    options.onProgress?.(
      i + 1,
      total,
      `Transcribing chunk ${i + 1} of ${total} with OpenAI (${options.model})...`
    );

    const fileBytes = fs.readFileSync(chunk.filePath);
    const ext = path.extname(chunk.filePath).toLowerCase();
    const mimeType = ext === '.wav' ? 'audio/wav' : 'audio/mpeg';
    const fileName = path.basename(chunk.filePath);

    const form = new FormData();
    form.append('file', new Blob([fileBytes], { type: mimeType }), fileName);
    form.append('model', options.model);
    form.append('response_format', useVerboseJson ? 'verbose_json' : 'json');
    if (vocabPrompt) {
      form.append('prompt', vocabPrompt);
    }

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey.trim()}`
      },
      body: form
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `OpenAI transcription failed on chunk ${i + 1}/${total} (HTTP ${res.status}): ${errBody}`
      );
    }

    const json = (await res.json()) as {
      text?: string;
      segments?: Array<{ start: number; end: number; text: string }>;
    };

    if (useVerboseJson && Array.isArray(json.segments) && json.segments.length > 0) {
      for (const seg of json.segments) {
        const text = seg.text.trim();
        if (!text) continue;
        allTurns.push({
          speakerLabel: 'A',
          text,
          startMs: chunk.startMs + Math.max(0, Math.round(seg.start * 1000)),
          endMs: chunk.startMs + Math.max(0, Math.round(seg.end * 1000)),
          confidence: null,
          sourceProvider: 'openai'
        });
      }
    } else if (json.text && json.text.trim()) {
      allTurns.push({
        speakerLabel: 'A',
        text: json.text.trim(),
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        confidence: null,
        sourceProvider: 'openai'
      });
    }
  }

  return allTurns;
}
