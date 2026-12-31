import type { LlmAskResult, LlmProviderId, ProviderTestResult } from '../../../shared/types';

export interface LlmImageInput {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  base64: string;
}

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: LlmImageInput[];
}

export interface LlmCompletionRequest {
  systemPrompt?: string;
  messages: LlmMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface LlmProviderAdapter {
  readonly id: LlmProviderId;
  readonly model: string;
  testConnection(): Promise<ProviderTestResult>;
  complete(request: LlmCompletionRequest): Promise<LlmAskResult>;
}
