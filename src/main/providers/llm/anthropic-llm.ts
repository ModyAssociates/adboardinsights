import Anthropic from '@anthropic-ai/sdk';
import type { LlmAskResult, ProviderTestResult } from '../../../shared/types';
import { getAppFetch, type AppFetch } from '../http-client';
import type { LlmCompletionRequest, LlmProviderAdapter } from './llm-adapter';

export class AnthropicLlmAdapter implements LlmProviderAdapter {
  readonly id = 'anthropic' as const;
  readonly model: string;
  private readonly apiKey: string;
  private readonly fetchImpl: AppFetch;

  constructor(options: {
    apiKey: string;
    model: string;
    fetchImpl?: AppFetch;
  }) {
    this.apiKey = options.apiKey.trim();
    this.model = options.model.trim() || 'claude-sonnet-4-5';
    this.fetchImpl = options.fetchImpl ?? getAppFetch();
  }

  private createClient(): Anthropic {
    return new Anthropic({
      apiKey: this.apiKey,
      fetch: this.fetchImpl
    });
  }

  async testConnection(): Promise<ProviderTestResult> {
    const started = Date.now();
    if (!this.apiKey) {
      return {
        ok: false,
        latencyMs: 0,
        message: 'Anthropic API key is missing.',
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
        message: `Connected to Anthropic (${result.model}) in ${latencyMs} ms.`
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        latencyMs,
        message: `Anthropic test failed: ${msg}`,
        error: msg
      };
    }
  }

  async complete(request: LlmCompletionRequest): Promise<LlmAskResult> {
    const client = this.createClient();
    const response = await client.messages.create({
      model: this.model,
      max_tokens: request.maxTokens ?? 1024,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.systemPrompt?.trim() ? { system: request.systemPrompt.trim() } : {}),
      messages: request.messages.map((m) => {
        if (m.role === 'user' && m.images && m.images.length > 0) {
          return {
            role: 'user' as const,
            content: [
              ...m.images.map((img) => ({
                type: 'image' as const,
                source: {
                  type: 'base64' as const,
                  media_type: img.mimeType,
                  data: img.base64
                }
              })),
              { type: 'text' as const, text: m.content }
            ]
          };
        }
        return {
          role: m.role,
          content: m.content
        };
      })
    });

    const text = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    return {
      reply: text,
      provider: 'anthropic',
      model: response.model || this.model,
      usage: response.usage
        ? {
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens
          }
        : undefined
    };
  }
}
