import OpenAI, { AzureOpenAI } from 'openai';
import type { LlmAskResult, ProviderTestResult } from '../../../shared/types';
import { getAppFetch, type AppFetch } from '../http-client';
import type { LlmCompletionRequest, LlmProviderAdapter } from './llm-adapter';

function isReasoningStyleModel(model: string): boolean {
  return /^(o1|o3|o4|gpt-5)/i.test(model.trim());
}

function buildMessages(
  request: LlmCompletionRequest
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  const out: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  if (request.systemPrompt?.trim()) {
    out.push({ role: 'system', content: request.systemPrompt.trim() });
  }
  for (const m of request.messages) {
    if (m.role === 'user' && m.images && m.images.length > 0) {
      out.push({
        role: 'user',
        content: [
          { type: 'text', text: m.content },
          ...m.images.map((img) => ({
            type: 'image_url' as const,
            image_url: {
              url: `data:${img.mimeType};base64,${img.base64}`,
              detail: 'auto' as const
            }
          }))
        ]
      });
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

export class OpenAiLlmAdapter implements LlmProviderAdapter {
  readonly id: 'openai' | 'local-llm';
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl?: string;
  private readonly allowEmptyApiKey: boolean;
  private readonly fetchImpl: AppFetch;

  constructor(options: {
    id?: 'openai' | 'local-llm';
    apiKey: string;
    model: string;
    baseUrl?: string;
    allowEmptyApiKey?: boolean;
    fetchImpl?: AppFetch;
  }) {
    this.id = options.id ?? 'openai';
    this.apiKey = options.apiKey.trim();
    this.model = options.model.trim() || (this.id === 'local-llm' ? 'llama3.1:8b' : 'gpt-4.1-mini');
    this.baseUrl = options.baseUrl?.trim() || undefined;
    this.allowEmptyApiKey = Boolean(options.allowEmptyApiKey);
    this.fetchImpl = options.fetchImpl ?? getAppFetch();
  }

  private createClient(): OpenAI {
    return new OpenAI({
      apiKey: this.apiKey || (this.allowEmptyApiKey ? 'local-no-key' : ''),
      baseURL: this.baseUrl,
      fetch: this.fetchImpl
    });
  }

  async testConnection(): Promise<ProviderTestResult> {
    const started = Date.now();
    if (!this.apiKey && !this.allowEmptyApiKey) {
      return {
        ok: false,
        latencyMs: 0,
        message: 'OpenAI API key is missing.',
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
      const label = this.id === 'local-llm' ? 'Local AI' : 'OpenAI';
      return {
        ok: true,
        latencyMs,
        modelUsed: result.model,
        message: `Connected to ${label} (${result.model}) in ${latencyMs} ms.`
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : String(err);
      const hint =
        this.id === 'local-llm'
          ? ` Make sure your local AI server (e.g. Ollama/LM Studio) is running at ${this.baseUrl ?? 'http://127.0.0.1:11434/v1'}.`
          : '';
      return {
        ok: false,
        latencyMs,
        message: `${this.id === 'local-llm' ? 'Local AI' : 'OpenAI'} test failed: ${msg}.${hint}`,
        error: msg
      };
    }
  }

  async complete(request: LlmCompletionRequest): Promise<LlmAskResult> {
    const client = this.createClient();
    const messages = buildMessages(request);
    const maxTokens = request.maxTokens ?? 1024;
    const useReasoningParams =
      this.id === 'openai' && !this.baseUrl && isReasoningStyleModel(this.model);

    const response = await client.chat.completions.create({
      model: this.model,
      messages,
      ...(useReasoningParams
        ? { max_completion_tokens: maxTokens }
        : {
            max_tokens: maxTokens,
            ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
          })
    });

    const text = response.choices[0]?.message?.content?.trim() ?? '';
    return {
      reply: text,
      provider: this.id,
      model: response.model || this.model,
      usage: response.usage
        ? {
            inputTokens: response.usage.prompt_tokens,
            outputTokens: response.usage.completion_tokens
          }
        : undefined
    };
  }
}

export class AzureOpenAiLlmAdapter implements LlmProviderAdapter {
  readonly id = 'azure-openai' as const;
  readonly model: string;
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly deployment: string;
  private readonly apiVersion: string;
  private readonly fetchImpl: AppFetch;

  constructor(options: {
    apiKey: string;
    endpoint: string;
    deployment: string;
    apiVersion: string;
    fetchImpl?: AppFetch;
  }) {
    this.apiKey = options.apiKey.trim();
    this.endpoint = options.endpoint.trim().replace(/\/+$/, '');
    this.deployment = options.deployment.trim();
    this.apiVersion = options.apiVersion.trim() || '2024-10-21';
    this.model = this.deployment || 'azure-deployment';
    this.fetchImpl = options.fetchImpl ?? getAppFetch();
  }

  private createClient(): AzureOpenAI {
    if (!this.endpoint) {
      throw new Error('Azure OpenAI endpoint URL is required (e.g. https://your-resource.openai.azure.com).');
    }
    if (!this.deployment) {
      throw new Error('Azure OpenAI deployment name is required.');
    }

    return new AzureOpenAI({
      apiKey: this.apiKey,
      endpoint: this.endpoint,
      deployment: this.deployment,
      apiVersion: this.apiVersion,
      fetch: this.fetchImpl
    });
  }

  async testConnection(): Promise<ProviderTestResult> {
    const started = Date.now();
    if (!this.apiKey) {
      return {
        ok: false,
        latencyMs: 0,
        message: 'Azure OpenAI API key is missing.',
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
        message: `Connected to Azure OpenAI deployment "${this.deployment}" in ${latencyMs} ms.`
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        latencyMs,
        message: `Azure OpenAI test failed: ${msg}`,
        error: msg
      };
    }
  }

  async complete(request: LlmCompletionRequest): Promise<LlmAskResult> {
    const client = this.createClient();
    const messages = buildMessages(request);
    const maxTokens = request.maxTokens ?? 1024;
    const useReasoningParams = isReasoningStyleModel(this.deployment);

    const response = await client.chat.completions.create({
      model: this.deployment,
      messages,
      ...(useReasoningParams
        ? { max_completion_tokens: maxTokens }
        : {
            max_tokens: maxTokens,
            ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
          })
    });

    const text = response.choices[0]?.message?.content?.trim() ?? '';
    return {
      reply: text,
      provider: 'azure-openai',
      model: this.deployment,
      usage: response.usage
        ? {
            inputTokens: response.usage.prompt_tokens,
            outputTokens: response.usage.completion_tokens
          }
        : undefined
    };
  }
}
