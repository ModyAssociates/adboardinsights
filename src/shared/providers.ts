import type {
  BootstrapConfig,
  LiveAgentSettings,
  LlmProviderId,
  PrivacySettings,
  ProviderKeyStatus,
  ProviderSettingsMap,
  SecretProviderId,
  SttProviderId
} from './types';

export interface ProviderCatalogEntry {
  id: SecretProviderId;
  name: string;
  category: 'stt' | 'llm' | 'both';
  keyPlaceholder: string;
  docsUrl: string;
  description: string;
  recommendedFor?: string;
  defaultModels: string[];
}

export const PROVIDER_CATALOG: Record<SecretProviderId, ProviderCatalogEntry> = {
  deepgram: {
    id: 'deepgram',
    name: 'Deepgram',
    category: 'stt',
    keyPlaceholder: 'dg_xxxxxxxxxxxxxxxxxxxxxxxx',
    docsUrl: 'https://console.deepgram.com/',
    description: 'Real-time WebSocket live transcription & batch diarization with medical terminology boosting.',
    recommendedFor: 'Recommended for live advisory board transcription',
    defaultModels: ['nova-3-medical', 'nova-3', 'nova-2-medical']
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    category: 'both',
    keyPlaceholder: 'sk-proj-xxxxxxxxxxxxxxxxxxxx',
    docsUrl: 'https://platform.openai.com/api-keys',
    description: 'Batch audio transcription (GPT-4o Transcribe / Whisper) and GPT reasoning models (or compatible endpoints).',
    defaultModels: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o4-mini']
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    category: 'llm',
    keyPlaceholder: 'sk-ant-xxxxxxxxxxxxxxxxxxxx',
    docsUrl: 'https://console.anthropic.com/',
    description: 'Nuanced scientific & medical narrative synthesis for executive summaries and live transcript Q&A.',
    defaultModels: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5']
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'llm',
    keyPlaceholder: 'AIzaSyxxxxxxxxxxxxxxxxxxxxxx',
    docsUrl: 'https://aistudio.google.com/apikey',
    description: 'Long-context reasoning across multi-hour transcripts and slide charts via Gemini API.',
    defaultModels: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash']
  },
  'azure-openai': {
    id: 'azure-openai',
    name: 'Azure OpenAI',
    category: 'llm',
    keyPlaceholder: 'Azure API Key (32+ chars)',
    docsUrl: 'https://portal.azure.com/',
    description: 'Enterprise pharma-compliant private Azure OpenAI deployments with custom endpoint & API version.',
    recommendedFor: 'Preferred for enterprise pharma data governance',
    defaultModels: ['gpt-4o', 'gpt-4.1']
  },
  'local-llm': {
    id: 'local-llm',
    name: 'Local AI (Ollama / LM Studio)',
    category: 'llm',
    keyPlaceholder: 'Optional (leave blank for Ollama / LM Studio)',
    docsUrl: 'https://ollama.com/',
    description: 'Run open models 100% locally on your computer with zero data leaving your device.',
    recommendedFor: 'Best for air-gapped or pre-disclosure confidential molecules',
    defaultModels: ['llama3.1:8b', 'qwen2.5:14b', 'mistral-nemo']
  }
};

export const DEFAULT_PROVIDER_SETTINGS: ProviderSettingsMap = {
  deepgram: {
    model: 'nova-3-medical'
  },
  openai: {
    model: 'gpt-4.1-mini',
    baseUrl: '',
    sttModel: 'gpt-4o-transcribe'
  },
  anthropic: {
    model: 'claude-sonnet-4-5'
  },
  gemini: {
    model: 'gemini-2.5-flash'
  },
  azureOpenai: {
    endpoint: '',
    deployment: '',
    apiVersion: '2024-10-21'
  },
  localLlm: {
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'llama3.1:8b'
  }
};

export const DEFAULT_VOICEPRINT_SETTINGS = {
  enabled: true,
  matchThreshold: 0.56,
  autoEnrollFromLibrary: true
};

export const DEFAULT_AGENT_SETTINGS: LiveAgentSettings = {
  enabled: true,
  intervalSeconds: 45,
  dominanceThresholdPct: 60,
  includeTalkTimeAlerts: true,
  includeSlideDataCards: true
};

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  redactPiiBeforeLlm: true,
  redactKolNamesBeforeLlm: false,
  strictDomainAllowlist: false,
  allowedDomains: [],
  audioRetentionDays: 30
};

export const DEFAULT_BOOTSTRAP_CONFIG: BootstrapConfig = {
  workspaceRootPath: null,
  activeLiveStt: 'deepgram',
  activeBatchStt: 'deepgram',
  activeLlm: 'openai',
  providerSettings: DEFAULT_PROVIDER_SETTINGS,
  voiceprint: DEFAULT_VOICEPRINT_SETTINGS,
  agent: DEFAULT_AGENT_SETTINGS,
  privacy: DEFAULT_PRIVACY_SETTINGS,
  theme: 'light',
  onboardingCompleted: false
};

export const STT_PROVIDER_OPTIONS: Array<{ id: SttProviderId; label: string; hint: string }> = [
  { id: 'deepgram', label: 'Live Text + Audio (Deepgram)', hint: 'Streams live speech-to-text with automatic speaker separation' },
  { id: 'local-only', label: 'Audio Only — Transcribe Later', hint: 'Records audio safely to your computer with no live text API' }
];

export const LLM_PROVIDER_OPTIONS: Array<{ id: LlmProviderId; label: string }> = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'anthropic', label: 'Anthropic Claude' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'azure-openai', label: 'Azure OpenAI' },
  { id: 'local-llm', label: 'Local AI (Ollama / LM Studio — 100% Offline)' }
];

export function isLlmProviderReady(
  provider: LlmProviderId,
  config: BootstrapConfig,
  keyStatuses: ProviderKeyStatus[]
): boolean {
  if (provider === 'local-llm') return true;
  if (provider === 'openai' && config.providerSettings.openai.baseUrl) {
    try {
      const host = new URL(config.providerSettings.openai.baseUrl).hostname
        .replace(/^\[|\]$/g, '')
        .toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return true;
      }
    } catch {
      // Ignore malformed URL
    }
  }
  return Boolean(keyStatuses.find((k) => k.provider === provider)?.hasKey);
}
