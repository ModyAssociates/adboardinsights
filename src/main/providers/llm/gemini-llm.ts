import { GoogleGenAI } from '@google/genai';
import type { LlmAskResult, ProviderTestResult } from '../../../shared/types';
import { getAppFetch, type AppFetch } from '../http-client';
import type { LlmCompletionRequest, LlmProviderAdapter } from './llm-adapter';

export class GeminiLlmAdapter implements LlmProviderAdapter {
  readonly id = 'gemini' as const;
  readonly model: string;
  private readonly apiKey: string;
  private readonly fetchImpl: AppFetch;

  constructor(options: {
    apiKey: string;
    model: string;
    fetchImpl?: AppFetch;
  }) {
    this.apiKey = options.apiKey.trim();
    this.model = options.model.trim() || 'gemini-2.5-flash';
    this.fetchImpl = options.fetchImpl ?? getAppFetch();
  }

  private createClient(): GoogleGenAI {
    return new GoogleGenAI({
      apiKey: this.apiKey,
      httpOptions: {
        fetch: this.fetchImpl
      }
    });
  }

  async testConnection(): Promise<ProviderTestResult> {
    const started = Date.now();
    if (!this.apiKey) {
      return {
        ok: false,
        latencyMs: 0,
        message: 'Google Gemini API key is missing.',
        error: 'Missing API key'
      };
    }

    try {
      const result = await this.complete({
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        maxTokens: 16,
        temperature: 0
      });
      const latencyMs = Date.now() - started;
      return {
        ok: true,
        latencyMs,
        modelUsed: result.model,
        message: `Connected to Google Gemini (${result.model}) in ${latencyMs} ms.`
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        latencyMs,
        message: `Google Gemini test failed: ${msg}`,
        error: msg
      };
    }
  }

  async complete(request: LlmCompletionRequest): Promise<LlmAskResult> {
    const client = this.createClient();
    const contents = request.messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [
        ...(m.images ?? []).map((img) => ({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64
          }
        })),
        { text: m.content }
      ]
    }));

    const response = await client.models.generateContent({
      model: this.model,
      contents,
      config: {
        ...(request.systemPrompt?.trim()
          ? { systemInstruction: request.systemPrompt.trim() }
          : {}),
        maxOutputTokens: request.maxTokens ?? 1024,
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
      }
    });

    const text = (response.text ?? '').trim();
    return {
      reply: text,
      provider: 'gemini',
      model: response.modelVersion || this.model,
      usage: response.usageMetadata
        ? {
            inputTokens: response.usageMetadata.promptTokenCount,
            outputTokens: response.usageMetadata.candidatesTokenCount
          }
        : undefined
    };
  }
}
