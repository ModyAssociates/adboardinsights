import { formatDurationMs } from '../../../shared/format';
import { DEFAULT_PROVIDER_SETTINGS } from '../../../shared/providers';
import type {
  BootstrapConfig,
  GlossaryTermEntry,
  LlmAskResult,
  LlmChatMessage,
  LlmProviderId,
  Meeting,
  MeetingSlide,
  MemoryAtom,
  Participant,
  ProviderTestResult,
  TalkTimeSummary,
  TranscriptTurn
} from '../../../shared/types';
import type { SecretStore } from '../../config/secret-store';
import { findRelevantSlides } from '../../deck/slide-tracker';
import { buildGlossaryPromptBlock } from '../../glossary/glossary-engine';
import {
  isLoopbackHost,
  runWithAuditContext
} from '../../security/network-guard';
import { createLlmPrivacyContext } from '../../security/redaction';
import { getAppFetch, type AppFetch } from '../http-client';
import { AnthropicLlmAdapter } from './anthropic-llm';
import { GeminiLlmAdapter } from './gemini-llm';
import type { LlmCompletionRequest, LlmProviderAdapter } from './llm-adapter';
import { AzureOpenAiLlmAdapter, OpenAiLlmAdapter } from './openai-llm';

export function isLoopbackEndpoint(rawUrl?: string): boolean {
  if (!rawUrl?.trim()) return false;
  try {
    return isLoopbackHost(new URL(rawUrl.trim()).hostname);
  } catch {
    return false;
  }
}

export function isLlmConfigured(
  provider: LlmProviderId,
  config: BootstrapConfig,
  secretStore: SecretStore
): boolean {
  if (provider === 'local-llm') return true;
  if (provider === 'openai' && isLoopbackEndpoint(config.providerSettings.openai.baseUrl)) {
    return true;
  }
  return Boolean(secretStore.getApiKey(provider));
}

export function createLlmAdapter(
  provider: LlmProviderId,
  config: BootstrapConfig,
  secretStore: SecretStore,
  fetchImpl: AppFetch = getAppFetch()
): LlmProviderAdapter {
  const apiKey = secretStore.getApiKey(provider) ?? '';
  switch (provider) {
    case 'openai':
      return new OpenAiLlmAdapter({
        apiKey,
        model: config.providerSettings.openai.model,
        baseUrl: config.providerSettings.openai.baseUrl,
        allowEmptyApiKey: isLoopbackEndpoint(config.providerSettings.openai.baseUrl),
        fetchImpl
      });
    case 'anthropic':
      return new AnthropicLlmAdapter({
        apiKey,
        model: config.providerSettings.anthropic.model,
        fetchImpl
      });
    case 'gemini':
      return new GeminiLlmAdapter({
        apiKey,
        model: config.providerSettings.gemini.model,
        fetchImpl
      });
    case 'azure-openai':
      return new AzureOpenAiLlmAdapter({
        apiKey,
        endpoint: config.providerSettings.azureOpenai.endpoint,
        deployment: config.providerSettings.azureOpenai.deployment,
        apiVersion: config.providerSettings.azureOpenai.apiVersion,
        fetchImpl
      });
    case 'local-llm': {
      const localCfg = config.providerSettings.localLlm ?? DEFAULT_PROVIDER_SETTINGS.localLlm!;
      return new OpenAiLlmAdapter({
        id: 'local-llm',
        apiKey: apiKey || 'local-no-key',
        model: localCfg.model,
        baseUrl: localCfg.baseUrl,
        allowEmptyApiKey: true,
        fetchImpl
      });
    }
  }
}

export async function testLlmProvider(
  provider: LlmProviderId,
  config: BootstrapConfig,
  secretStore: SecretStore,
  fetchImpl: AppFetch = getAppFetch()
): Promise<ProviderTestResult> {
  const adapter = createLlmAdapter(provider, config, secretStore, fetchImpl);
  const result = await runWithAuditContext(
    { provider, purpose: 'provider-test' },
    () => adapter.testConnection()
  );
  secretStore.recordTestResult(provider, result.ok, result.error);
  return result;
}

export async function completeWithActiveLlm(
  config: BootstrapConfig,
  secretStore: SecretStore,
  request: LlmCompletionRequest,
  providerOverride?: LlmProviderId,
  fetchImpl: AppFetch = getAppFetch()
): Promise<LlmAskResult> {
  const provider = providerOverride ?? config.activeLlm;
  if (!isLlmConfigured(provider, config, secretStore)) {
    throw new Error(
      `No API key configured for ${provider}. Add your key in Settings -> API Keys.`
    );
  }
  const adapter = createLlmAdapter(provider, config, secretStore, fetchImpl);
  return runWithAuditContext({ provider }, () => adapter.complete(request));
}

function buildTranscriptContext(turns: TranscriptTurn[], maxChars = 42_000): string {
  if (turns.length === 0) {
    return '(No transcript turns recorded yet.)';
  }

  const lines = turns.map((t) => {
    const speaker = t.participantName
      ? `${t.participantName}${t.participantRole && t.participantRole !== 'unknown' ? ` (${t.participantRole.toUpperCase()})` : ''}`
      : `Speaker ${t.speakerLabel}`;
    return `[${formatDurationMs(t.startMs)}] ${speaker}: ${t.text}`;
  });

  const joined = lines.join('\n');
  if (joined.length <= maxChars) {
    return joined;
  }

  // Keep earliest context + most recent turns if meeting is already very long
  const headBudget = Math.floor(maxChars * 0.25);
  const tailBudget = Math.floor(maxChars * 0.72);
  const head = joined.slice(0, headBudget);
  const tail = joined.slice(-tailBudget);
  return `${head}\n\n[... middle turns truncated for context budget ...]\n\n${tail}`;
}

export async function askAboutTranscript(options: {
  meeting: Meeting;
  turns: TranscriptTurn[];
  participants?: Participant[];
  question: string;
  history: LlmChatMessage[];
  config: BootstrapConfig;
  secretStore: SecretStore;
  glossary?: GlossaryTermEntry[];
  slides?: MeetingSlide[];
  activeSlideNumber?: number | null;
  memoryAtoms?: MemoryAtom[];
  talkTime?: TalkTimeSummary;
  providerOverride?: LlmProviderId;
  fetchImpl?: AppFetch;
}): Promise<LlmAskResult> {
  const privacyCtx = createLlmPrivacyContext({
    privacy: options.config.privacy,
    participants: options.participants ?? [],
    turns: options.turns
  });

  const transcriptText = buildTranscriptContext(options.turns);
  const glossaryBlock = buildGlossaryPromptBlock(options.glossary ?? [], 45);
  const relevantSlides = findRelevantSlides(
    options.slides ?? [],
    options.question,
    options.activeSlideNumber,
    4
  );

  const slideContextBlock =
    relevantSlides.length > 0
      ? [
          '### Relevant AdBoard Deck Slides',
          options.activeSlideNumber
            ? `Currently active discussion slide: Slide ${options.activeSlideNumber}`
            : '',
          ...relevantSlides.map((s) => {
            const parts = [
              `**Slide ${s.slideNumber}: ${s.title || 'Untitled Slide'}**`,
              s.summary.summary ? `Summary: ${s.summary.summary}` : '',
              s.summary.dataMetrics.length > 0
                ? `Key Data: ${s.summary.dataMetrics.join('; ')}`
                : '',
              s.summary.visualNotes ? `Chart/Visual: ${s.summary.visualNotes}` : '',
              s.summary.bodyText
                ? `Text: ${s.summary.bodyText.slice(0, 700)}`
                : ''
            ].filter(Boolean);
            return parts.join('\n');
          })
        ]
          .filter(Boolean)
          .join('\n\n')
      : '';

  const memoryLedgerBlock =
    options.memoryAtoms && options.memoryAtoms.length > 0
      ? [
          '### Tracked Per-KOL Stances (Memory Ledger)',
          ...options.memoryAtoms.slice(-45).map((m) => {
            const who = m.speakerName || `Speaker ${m.speakerLabel}`;
            return `- [${formatDurationMs(m.timestampMs)}] ${who} | ${m.entity || 'General'} (${m.stance}): ${m.claim}`;
          })
        ].join('\n')
      : '';

  const talkTimeBlock =
    options.talkTime && options.talkTime.speakers.length > 0
      ? [
          '### Panel Talk-Time Distribution',
          ...options.talkTime.speakers
            .slice(0, 8)
            .map(
              (s) =>
                `- ${s.name} (${s.role.toUpperCase()}): ${formatDurationMs(s.talkMs)} (${s.role === 'kol' ? `${s.kolSharePct}% KOL share` : `${s.sharePct}% overall`})`
            )
        ].join('\n')
      : '';

  const rawSystemPrompt = [
    'You are an expert medical communications advisory board analyst assisting a medcomms team.',
    `Advisory Board Title: ${options.meeting.title}`,
    options.meeting.clientName ? `Pharma Client: ${options.meeting.clientName}` : '',
    options.meeting.therapeuticArea
      ? `Therapeutic Area: ${options.meeting.therapeuticArea}`
      : '',
    'Rules:',
    '1. Answer strictly from the provided transcript excerpts and uploaded slide deck content. Cite timestamps like [00:14:22], slide numbers like [Slide 4], and exact speaker names or labels.',
    '2. Apply the active Scientific Glossary and therapeutic area context to decipher acronyms accurately (e.g., distinguish AD in Dermatology vs. Neurology, PFS in Oncology vs. Immunology).',
    '3. Never invent quotes, clinical claims, data points, or participant names not present in the transcript or slides.',
    '4. Always refer to panel clinicians by name or as KOLs (advisory boards include varied HCPs such as NPs, PAs, nurses, and specialists).',
    '5. Keep responses concise, structured, and immediately actionable for moderators, medical writers, and account leads.'
  ]
    .filter(Boolean)
    .join('\n');

  const recentHistory = options.history.slice(-6).map((m) => ({
    role: m.role,
    content: privacyCtx.redactText(m.content).text
  }));

  const rawUserPrompt = [
    glossaryBlock,
    slideContextBlock,
    memoryLedgerBlock,
    talkTimeBlock,
    '### Advisory Board Transcript',
    transcriptText,
    '',
    '### Question',
    options.question.trim()
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemPrompt = privacyCtx.redactText(rawSystemPrompt).text;
  const userPrompt = privacyCtx.redactText(rawUserPrompt).text;
  const provider = options.providerOverride ?? options.config.activeLlm;

  const res = await runWithAuditContext(
    {
      purpose: 'transcript-qa',
      provider,
      redactionApplied: privacyCtx.wasRedacted()
    },
    () =>
      completeWithActiveLlm(
        options.config,
        options.secretStore,
        {
          systemPrompt,
          messages: [...recentHistory, { role: 'user', content: userPrompt }],
          maxTokens: 1200,
          temperature: 0.2
        },
        options.providerOverride,
        options.fetchImpl
      )
  );

  return {
    ...res,
    reply: privacyCtx.rehydrateText(res.reply)
  };
}
