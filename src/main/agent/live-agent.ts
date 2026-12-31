import type { BrowserWindow } from 'electron';
import { formatDurationMs } from '../../shared/format';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import { DEFAULT_AGENT_SETTINGS } from '../../shared/providers';
import type {
  InsightCategory,
  InsightSeverity,
  LiveAgentBundle,
  LiveAgentStatusEvent,
  LiveInsight,
  LlmProviderId,
  MeetingSlide,
  MemoryAtom,
  MemoryAtomStance
} from '../../shared/types';
import type { BootstrapStore } from '../config/bootstrap-store';
import type { SecretStore } from '../config/secret-store';
import { findRelevantSlides } from '../deck/slide-tracker';
import { buildGlossaryPromptBlock } from '../glossary/glossary-engine';
import type { AppFetch } from '../providers/http-client';
import {
  completeWithActiveLlm,
  isLlmConfigured
} from '../providers/llm/llm-router';
import { runWithAuditContext } from '../security/network-guard';
import { createLlmPrivacyContext } from '../security/redaction';
import type { WorkspaceManager } from '../storage/workspace-manager';
import {
  buildDeterministicBalanceInsight,
  computeTalkTimeMetrics
} from './talk-time';

interface LlmCopilotPayload {
  memoryAtoms?: Array<{
    speakerLabel?: string;
    speakerName?: string;
    timestampMs?: number;
    slideNumber?: number | null;
    entity?: string;
    stance?: string;
    claim?: string;
    quoteRef?: string;
  }>;
  insights?: Array<{
    category?: string;
    severity?: string;
    title?: string;
    body?: string;
    suggestedPrompt?: string;
    slideNumber?: number | null;
    relatedSpeakers?: string[];
    evidence?: string[];
    timestampMs?: number;
  }>;
}

function extractCopilotJson(raw: string): LlmCopilotPayload | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as LlmCopilotPayload;
  } catch {
    return null;
  }
}

const VALID_STANCES = new Set<MemoryAtomStance>([
  'positive',
  'negative',
  'mixed',
  'neutral',
  'question'
]);

const VALID_CATEGORIES = new Set<InsightCategory>([
  'probe',
  'contradiction',
  'balance',
  'slide_data',
  'consensus',
  'risk'
]);

const VALID_SEVERITIES = new Set<InsightSeverity>(['high', 'medium', 'info']);

export class LiveAgentEngine {
  private readonly workspaceManager: WorkspaceManager;
  private readonly bootstrapStore: BootstrapStore;
  private readonly secretStore: SecretStore;
  private readonly getWindow: () => BrowserWindow | null;
  private readonly fetchImpl?: AppFetch;

  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly runningMeetings = new Set<string>();
  private readonly statusByMeeting = new Map<string, LiveAgentStatusEvent>();

  constructor(options: {
    workspaceManager: WorkspaceManager;
    bootstrapStore: BootstrapStore;
    secretStore: SecretStore;
    getWindow: () => BrowserWindow | null;
    fetchImpl?: AppFetch;
  }) {
    this.workspaceManager = options.workspaceManager;
    this.bootstrapStore = options.bootstrapStore;
    this.secretStore = options.secretStore;
    this.getWindow = options.getWindow;
    this.fetchImpl = options.fetchImpl;
  }

  getStatus(meetingId: string): LiveAgentStatusEvent {
    return (
      this.statusByMeeting.get(meetingId) ?? {
        meetingId,
        state: 'idle'
      }
    );
  }

  getMeetingBundle(meetingId: string): LiveAgentBundle {
    const emptyTalk = computeTalkTimeMetrics([], []);
    if (!this.workspaceManager.isInitialized()) {
      return {
        meetingId,
        insights: [],
        memoryAtoms: [],
        talkTime: emptyTalk,
        status: this.getStatus(meetingId)
      };
    }

    const db = this.workspaceManager.getDb();
    const turns = db.listTranscriptTurns(meetingId);
    const participants = db.listParticipants(meetingId);
    const cfg = this.bootstrapStore.getConfig();
    const agentCfg = cfg.agent ?? DEFAULT_AGENT_SETTINGS;

    const talkTime = computeTalkTimeMetrics(turns, participants, {
      dominanceThresholdPct: agentCfg.dominanceThresholdPct
    });

    return {
      meetingId,
      insights: db.listInsights(meetingId, false),
      memoryAtoms: db.listMemoryAtoms(meetingId),
      talkTime,
      status: this.getStatus(meetingId)
    };
  }

  emitTalkTimeUpdate(meetingId: string): void {
    if (!this.workspaceManager.isInitialized()) return;
    const db = this.workspaceManager.getDb();
    const turns = db.listTranscriptTurns(meetingId);
    const participants = db.listParticipants(meetingId);
    const cfg = this.bootstrapStore.getConfig();
    const agentCfg = cfg.agent ?? DEFAULT_AGENT_SETTINGS;

    const talkTime = computeTalkTimeMetrics(turns, participants, {
      dominanceThresholdPct: agentCfg.dominanceThresholdPct
    });
    this.sendToRenderer(IPC_CHANNELS.EVENT_TALK_TIME, { meetingId, talkTime });
  }

  onTurnsAppended(meetingId: string): void {
    if (!this.workspaceManager.isInitialized()) return;
    this.emitTalkTimeUpdate(meetingId);

    const cfg = this.bootstrapStore.getConfig();
    const agentCfg = cfg.agent ?? DEFAULT_AGENT_SETTINGS;
    if (!agentCfg.enabled || agentCfg.intervalSeconds <= 0) {
      return;
    }

    if (this.timers.has(meetingId) || this.runningMeetings.has(meetingId)) {
      return;
    }

    const delayMs = Math.max(8_000, agentCfg.intervalSeconds * 1000);
    const timer = setTimeout(() => {
      this.timers.delete(meetingId);
      void this.analyzeNow(meetingId, { force: false }).catch(() => undefined);
    }, delayMs);
    this.timers.set(meetingId, timer);
  }

  stopMeeting(meetingId: string): void {
    const t = this.timers.get(meetingId);
    if (t) {
      clearTimeout(t);
      this.timers.delete(meetingId);
    }
  }

  shutdown(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  async analyzeNow(
    meetingId: string,
    options?: { force?: boolean; providerOverride?: LlmProviderId }
  ): Promise<LiveAgentBundle> {
    if (!this.workspaceManager.isInitialized()) {
      throw new Error('Workspace is not initialized.');
    }

    if (this.runningMeetings.has(meetingId)) {
      return this.getMeetingBundle(meetingId);
    }

    this.stopMeeting(meetingId);
    this.runningMeetings.add(meetingId);

    try {
      const db = this.workspaceManager.getDb();
      const meeting = db.getMeeting(meetingId);
      if (!meeting) {
        throw new Error(`Meeting ${meetingId} not found.`);
      }

      const cfg = this.bootstrapStore.getConfig();
      const agentCfg = cfg.agent ?? DEFAULT_AGENT_SETTINGS;
      const participants = db.listParticipants(meetingId);
      const allTurns = db.listTranscriptTurns(meetingId);
      const slides = db.listMeetingSlides(meetingId);
      const glossary = db.listMeetingGlossary(meetingId);

      const talkTime = computeTalkTimeMetrics(allTurns, participants, {
        dominanceThresholdPct: agentCfg.dominanceThresholdPct
      });
      this.sendToRenderer(IPC_CHANNELS.EVENT_TALK_TIME, { meetingId, talkTime });

      if (allTurns.length === 0) {
        this.setStatus(meetingId, {
          meetingId,
          state: 'idle',
          message: 'Record or upload audio to generate live copilot insights.'
        });
        return this.getMeetingBundle(meetingId);
      }

      const latestTimestampMs = allTurns[allTurns.length - 1].endMs;
      const existingAllInsights = db.listInsights(meetingId, true);

      // 1. Offline deterministic KOL Talk-Time Balance alert
      if (agentCfg.includeTalkTimeAlerts) {
        const activeSlide =
          slides.find((s) => s.slideNumber === meeting.activeSlideNumber) ?? null;
        const balanceAlert = buildDeterministicBalanceInsight({
          talkTime,
          activeSlide,
          existingInsights: existingAllInsights,
          latestTimestampMs,
          dominanceThresholdPct: agentCfg.dominanceThresholdPct
        });
        if (balanceAlert) {
          db.insertInsights(meetingId, [balanceAlert]);
          this.workspaceManager.writeAgentInsightsSnapshot(meeting);
        }
      }

      let cursorMs = db.getAgentCursorEndMs(meetingId);
      const deltaTurns = allTurns.filter((t) => t.endMs > cursorMs);
      const deltaWordCount = deltaTurns
        .map((t) => t.text.trim().split(/\s+/).filter(Boolean).length)
        .reduce((a, b) => a + b, 0);

      if (!options?.force && deltaTurns.length === 0) {
        this.setStatus(meetingId, {
          meetingId,
          state: 'idle',
          lastAnalyzedAt: new Date().toISOString()
        });
        return this.getMeetingBundle(meetingId);
      }

      if (!options?.force && deltaTurns.length < 2 && deltaWordCount < 35) {
        return this.getMeetingBundle(meetingId);
      }

      const llmProvider = options?.providerOverride ?? cfg.activeLlm;
      const hasLlmKey = isLlmConfigured(llmProvider, cfg, this.secretStore);
      if (!hasLlmKey) {
        this.setStatus(meetingId, {
          meetingId,
          state: 'no-key',
          message: `Talk-time balance active. Add a ${llmProvider.toUpperCase()} key in Settings for live probes & contradiction detection.`
        });
        const bundle = this.getMeetingBundle(meetingId);
        this.sendToRenderer(IPC_CHANNELS.EVENT_AGENT_INSIGHTS, bundle);
        return bundle;
      }

      this.setStatus(meetingId, {
        meetingId,
        state: 'analyzing',
        message: 'Analyzing KOL discussion, memory ledger & slide alignment...'
      });

      const targetTurns =
        deltaTurns.length > 0 ? deltaTurns : allTurns.slice(-35);

      // Process in windows of up to 40 turns (up to 3 windows per invoke so long uploads stay responsive)
      const windowSize = 40;
      const windows: typeof targetTurns[] = [];
      for (let i = 0; i < targetTurns.length && windows.length < 3; i += windowSize) {
        windows.push(targetTurns.slice(i, i + windowSize));
      }

      for (const windowTurns of windows) {
        const existingAtoms = db.listMemoryAtoms(meetingId);
        const existingInsightsAfterBalance = db.listInsights(meetingId, true);

        await this.runLlmWindowPass({
          meetingId,
          meetingTitle: meeting.title,
          clientName: meeting.clientName,
          therapeuticArea: meeting.therapeuticArea,
          activeSlideNumber: meeting.activeSlideNumber ?? null,
          participants,
          slides,
          glossary,
          existingAtoms,
          existingInsights: existingInsightsAfterBalance,
          talkTime,
          windowTurns,
          includeSlideDataCards: agentCfg.includeSlideDataCards,
          llmProvider
        });

        const maxWindowEnd = windowTurns.reduce(
          (acc, t) => Math.max(acc, t.endMs),
          cursorMs
        );
        cursorMs = Math.max(cursorMs, maxWindowEnd);
        db.updateAgentCursorEndMs(meetingId, cursorMs);
      }

      this.workspaceManager.writeAgentInsightsSnapshot(meeting);
      this.setStatus(meetingId, {
        meetingId,
        state: 'idle',
        lastAnalyzedAt: new Date().toISOString(),
        message: 'Live Copilot up to date'
      });

      const bundle = this.getMeetingBundle(meetingId);
      this.sendToRenderer(IPC_CHANNELS.EVENT_AGENT_INSIGHTS, bundle);
      return bundle;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setStatus(meetingId, {
        meetingId,
        state: 'error',
        message: msg
      });
      const bundle = this.getMeetingBundle(meetingId);
      this.sendToRenderer(IPC_CHANNELS.EVENT_AGENT_INSIGHTS, bundle);
      return bundle;
    } finally {
      this.runningMeetings.delete(meetingId);
    }
  }

  async resetAndReanalyze(
    meetingId: string,
    providerOverride?: LlmProviderId
  ): Promise<LiveAgentBundle> {
    if (!this.workspaceManager.isInitialized()) {
      throw new Error('Workspace is not initialized.');
    }
    this.stopMeeting(meetingId);
    this.workspaceManager.getDb().clearMeetingAgentData(meetingId);
    const meeting = this.workspaceManager.getDb().getMeeting(meetingId);
    if (meeting) {
      this.workspaceManager.writeAgentInsightsSnapshot(meeting);
    }
    return this.analyzeNow(meetingId, { force: true, providerOverride });
  }

  private async runLlmWindowPass(params: {
    meetingId: string;
    meetingTitle: string;
    clientName: string;
    therapeuticArea: string;
    activeSlideNumber: number | null;
    participants: ReturnType<ReturnType<WorkspaceManager['getDb']>['listParticipants']>;
    slides: MeetingSlide[];
    glossary: ReturnType<ReturnType<WorkspaceManager['getDb']>['listMeetingGlossary']>;
    existingAtoms: MemoryAtom[];
    existingInsights: LiveInsight[];
    talkTime: ReturnType<typeof computeTalkTimeMetrics>;
    windowTurns: ReturnType<ReturnType<WorkspaceManager['getDb']>['listTranscriptTurns']>;
    includeSlideDataCards: boolean;
    llmProvider: LlmProviderId;
  }): Promise<void> {
    const cfg = this.bootstrapStore.getConfig();
    const db = this.workspaceManager.getDb();
    const privacyCtx = createLlmPrivacyContext({
      privacy: cfg.privacy,
      participants: params.participants,
      turns: params.windowTurns
    });

    const glossaryBlock = buildGlossaryPromptBlock(params.glossary, 35);
    const combinedWindowText = params.windowTurns.map((t) => t.text).join('\n');
    const relevantSlides = findRelevantSlides(
      params.slides,
      combinedWindowText,
      params.activeSlideNumber,
      3
    );

    const slideBlock =
      relevantSlides.length > 0
        ? [
            '### Relevant AdBoard Deck Slides',
            params.activeSlideNumber
              ? `Current Slide: Slide ${params.activeSlideNumber}`
              : '',
            ...relevantSlides.map((s) =>
              [
                `Slide ${s.slideNumber}: ${s.title}${s.imagePath ? ' [Has visual/chart image]' : ''}`,
                s.summary.summary ? `Summary: ${s.summary.summary}` : '',
                s.summary.dataMetrics.length > 0
                  ? `Data/Metrics: ${s.summary.dataMetrics.join('; ')}`
                  : '',
                s.summary.visualNotes ? `Visual/Chart: ${s.summary.visualNotes}` : '',
                s.summary.discussionQuestions.length > 0
                  ? `Key Discussion Questions: ${s.summary.discussionQuestions.join('; ')}`
                  : ''
              ]
                .filter(Boolean)
                .join('\n')
            )
          ]
            .filter(Boolean)
            .join('\n\n')
        : '';

    const memoryBlock =
      params.existingAtoms.length > 0
        ? [
            '### Earlier Per-KOL Memory Ledger (Earlier Statements in This Advisory Board)',
            ...params.existingAtoms.slice(-60).map((m) => {
              const who = m.speakerName || `Speaker ${m.speakerLabel}`;
              const slideTag = m.slideNumber ? ` [Slide ${m.slideNumber}]` : '';
              return `- [${formatDurationMs(m.timestampMs)}]${slideTag} ${who} | Entity: ${m.entity || 'General'} | Stance: ${m.stance} | ${m.claim}`;
            })
          ].join('\n')
        : '';

    const talkTimeBlock =
      params.talkTime.speakers.length > 0
        ? [
            '### Current KOL Talk-Time Balance',
            ...params.talkTime.speakers
              .slice(0, 8)
              .map(
                (s) =>
                  `- ${s.name} (${s.role.toUpperCase()}): ${formatDurationMs(s.talkMs)} | ${s.role === 'kol' ? `${s.kolSharePct}% KOL share` : `${s.sharePct}% overall`}`
              )
          ].join('\n')
        : '';

    const existingTitlesBlock =
      params.existingInsights.length > 0
        ? [
            '### Already Surfaced Alerts (DO NOT repeat these)',
            ...params.existingInsights.slice(0, 20).map((i) => `- [${i.category}] ${i.title}`)
          ].join('\n')
        : '';

    const rosterByLabel = new Map(
      params.participants
        .filter((p) => p.speakerLabel)
        .map((p) => [p.speakerLabel!, p])
    );

    const deltaLines = params.windowTurns
      .map((t) => {
        const p = rosterByLabel.get(t.speakerLabel);
        const name = t.participantName ?? p?.name ?? `Speaker ${t.speakerLabel}`;
        const role = (t.participantRole ?? p?.role ?? 'unknown').toUpperCase();
        const slideTag = t.slideNumber ? ` [Slide ${t.slideNumber}]` : '';
        return `[${formatDurationMs(t.startMs)} | ms=${t.startMs}] ${name} (label=${t.speakerLabel}, role=${role})${slideTag}: ${t.text}`;
      })
      .join('\n');

    const rawSystemPrompt = [
      'You are a real-time Medical Communications Advisory Board Copilot assisting moderators and account leads during a live KOL advisory board.',
      `Advisory Board: ${params.meetingTitle}`,
      params.clientName ? `Pharma Client: ${params.clientName}` : '',
      params.therapeuticArea ? `Therapeutic Area: ${params.therapeuticArea}` : '',
      'Your job in this background pass:',
      '1. Extract concise Per-KOL Memory Atoms (clinical stance, drug experience, biomarker threshold, unmet need, or safety concern stated by a specific speaker in the NEW transcript turns).',
      '2. Surface ONLY high-value, non-redundant Moderator Insights (0 to 3 max) when genuinely warranted:',
      '   - "contradiction" or "probe": Connect a speaker\'s NEW comment to their EARLIER stance in the Memory Ledger (e.g., if a KOL earlier expressed negative experience with Drug A and now mentions high nausea rates, suggest probing whether nausea drives that negative experience), OR flag an important clinical nuance to explore.',
      params.includeSlideDataCards
        ? '   - "slide_data": When discussion touches data, charts, or unanswered questions from one of the Relevant AdBoard Slides, cite the exact `slideNumber` and surface the specific metric or visual finding so the moderator can reference it live.'
        : '',
      '   - "consensus" or "risk": Highlight emerging KOL agreement/split or an important safety/tolerability theme.',
      'Strict Rules:',
      '- Never invent quotes, timestamps, or metrics. Keep `suggestedPrompt` written as a crisp, natural question the moderator can ask verbatim.',
      '- Always refer to panel clinicians by name or as "KOL" / "KOLs" — advisory boards include varied HCPs such as NPs, PAs, nurses, and clinicians.',
      '- Return ONLY valid JSON matching:',
      '{',
      '  "memoryAtoms": [{ "speakerLabel": "A", "timestampMs": 12000, "slideNumber": 2, "entity": "Drug A", "stance": "negative|positive|mixed|neutral|question", "claim": "1 sentence summary", "quoteRef": "short verbatim phrase" }],',
      '  "insights": [{ "category": "probe|contradiction|slide_data|consensus|risk", "severity": "high|medium|info", "title": "Short headline (max 90 chars)", "body": "2-3 concise sentences explaining the connection or finding", "suggestedPrompt": "Exact question moderator can ask", "slideNumber": 2, "relatedSpeakers": ["Name"], "evidence": ["[00:08:15] short ref"], "timestampMs": 12000 }]',
      '}'
    ]
      .filter(Boolean)
      .join('\n');

    const rawUserPrompt = [
      glossaryBlock,
      slideBlock,
      memoryBlock,
      talkTimeBlock,
      existingTitlesBlock,
      '### New Transcript Turns to Analyze',
      deltaLines
    ]
      .filter(Boolean)
      .join('\n\n');

    const systemPrompt = privacyCtx.redactText(rawSystemPrompt).text;
    const userPrompt = privacyCtx.redactText(rawUserPrompt).text;

    const llmRes = await runWithAuditContext(
      {
        purpose: 'live-copilot',
        provider: params.llmProvider,
        redactionApplied: privacyCtx.wasRedacted()
      },
      () =>
        completeWithActiveLlm(
          cfg,
          this.secretStore,
          {
            systemPrompt,
            messages: [{ role: 'user', content: userPrompt }],
            maxTokens: 1600,
            temperature: 0.15
          },
          params.llmProvider,
          this.fetchImpl
        )
    );

    const parsed = extractCopilotJson(llmRes.reply);
    if (!parsed) return;

    const participantByLabel = new Map(
      params.participants
        .filter((p) => p.speakerLabel)
        .map((p) => [p.speakerLabel!.toLowerCase(), p])
    );
    const participantByName = new Map(
      params.participants.map((p) => [p.name.toLowerCase(), p])
    );
    const fallbackTs = params.windowTurns[params.windowTurns.length - 1]?.endMs ?? 0;

    // Deduplicate and save Memory Atoms
    const existingAtomKeys = new Set(
      params.existingAtoms.map(
        (a) => `${a.speakerLabel.toLowerCase()}|${a.entity.toLowerCase()}|${a.claim.toLowerCase().slice(0, 48)}`
      )
    );

    const atomsToInsert: Array<
      Omit<MemoryAtom, 'id' | 'meetingId' | 'createdAt' | 'speakerName'>
    > = [];

    for (const rawAtom of parsed.memoryAtoms ?? []) {
      const claim = privacyCtx.rehydrateText((rawAtom.claim ?? '').trim());
      if (!claim) continue;
      const rawLabel = (rawAtom.speakerLabel ?? '').trim() || 'A';
      const rawName = (rawAtom.speakerName ?? '').trim();
      const matchedP =
        privacyCtx.resolveParticipantFromSpeaker(rawName) ??
        privacyCtx.resolveParticipantFromSpeaker(rawLabel) ??
        participantByLabel.get(rawLabel.toLowerCase()) ??
        (rawName ? participantByName.get(rawName.toLowerCase()) : undefined);

      const speakerLabel = matchedP?.speakerLabel ?? rawLabel;
      const entity = privacyCtx.rehydrateText((rawAtom.entity ?? '').trim());
      const dedupeKey = `${speakerLabel.toLowerCase()}|${entity.toLowerCase()}|${claim.toLowerCase().slice(0, 48)}`;
      if (existingAtomKeys.has(dedupeKey)) continue;
      existingAtomKeys.add(dedupeKey);

      const rawStance = (rawAtom.stance ?? 'neutral').toLowerCase() as MemoryAtomStance;
      atomsToInsert.push({
        participantId: matchedP?.id ?? null,
        speakerLabel,
        timestampMs:
          typeof rawAtom.timestampMs === 'number' && rawAtom.timestampMs >= 0
            ? rawAtom.timestampMs
            : fallbackTs,
        slideNumber:
          typeof rawAtom.slideNumber === 'number' ? rawAtom.slideNumber : params.activeSlideNumber,
        entity,
        stance: VALID_STANCES.has(rawStance) ? rawStance : 'neutral',
        claim,
        quoteRef: privacyCtx.rehydrateText((rawAtom.quoteRef ?? '').trim())
      });
    }

    if (atomsToInsert.length > 0) {
      db.insertMemoryAtoms(params.meetingId, atomsToInsert);
    }

    // Deduplicate and save Insights
    const existingInsightKeys = new Set(
      params.existingInsights.map(
        (i) => `${i.category}|${i.title.toLowerCase().slice(0, 50)}`
      )
    );
    const validSlideNumbers = new Set(params.slides.map((s) => s.slideNumber));

    const insightsToInsert: Array<
      Omit<LiveInsight, 'id' | 'meetingId' | 'isDismissed' | 'createdAt'>
    > = [];

    for (const rawIns of parsed.insights ?? []) {
      const title = privacyCtx.rehydrateText((rawIns.title ?? '').trim());
      const body = privacyCtx.rehydrateText((rawIns.body ?? '').trim());
      if (!title || !body) continue;

      const catRaw = (rawIns.category ?? 'probe').toLowerCase() as InsightCategory;
      const category = VALID_CATEGORIES.has(catRaw) ? catRaw : 'probe';
      const dedupeKey = `${category}|${title.toLowerCase().slice(0, 50)}`;
      if (existingInsightKeys.has(dedupeKey)) continue;
      existingInsightKeys.add(dedupeKey);

      const sevRaw = (rawIns.severity ?? 'medium').toLowerCase() as InsightSeverity;
      const slideNumber =
        typeof rawIns.slideNumber === 'number' && validSlideNumbers.has(rawIns.slideNumber)
          ? rawIns.slideNumber
          : null;

      insightsToInsert.push({
        category,
        severity: VALID_SEVERITIES.has(sevRaw) ? sevRaw : 'medium',
        title,
        body,
        suggestedPrompt: privacyCtx.rehydrateText((rawIns.suggestedPrompt ?? '').trim()),
        slideNumber,
        relatedSpeakers: Array.isArray(rawIns.relatedSpeakers)
          ? rawIns.relatedSpeakers.map((s) => privacyCtx.rehydrateText(String(s)))
          : [],
        evidence: Array.isArray(rawIns.evidence)
          ? rawIns.evidence.map((e) => privacyCtx.rehydrateText(String(e)))
          : [],
        timestampMs:
          typeof rawIns.timestampMs === 'number' && rawIns.timestampMs >= 0
            ? rawIns.timestampMs
            : fallbackTs
      });
    }

    if (insightsToInsert.length > 0) {
      db.insertInsights(params.meetingId, insightsToInsert);
    }
  }

  private setStatus(meetingId: string, status: LiveAgentStatusEvent): void {
    this.statusByMeeting.set(meetingId, status);
    this.sendToRenderer(IPC_CHANNELS.EVENT_AGENT_STATUS, status);
  }

  private sendToRenderer(channel: string, payload: unknown): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}
