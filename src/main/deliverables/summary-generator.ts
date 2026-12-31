import { formatDurationMs } from '../../shared/format';
import type {
  ClinicalThemeSection,
  ExecutiveSummaryData,
  LlmProviderId,
  Meeting,
  MeetingSlide,
  Participant,
  ParticipantRole,
  StoredMeetingSummary,
  SummaryProgressEvent,
  TranscriptTurn,
  VerifiedQuote
} from '../../shared/types';
import { computeTalkTimeMetrics } from '../agent/talk-time';
import type { BootstrapStore } from '../config/bootstrap-store';
import type { SecretStore } from '../config/secret-store';
import { buildGlossaryPromptBlock } from '../glossary/glossary-engine';
import type { AppFetch } from '../providers/http-client';
import {
  completeWithActiveLlm,
  isLlmConfigured
} from '../providers/llm/llm-router';
import { runWithAuditContext } from '../security/network-guard';
import {
  buildKolAnonymizationMap,
  createLlmPrivacyContext,
  type KolAnonymizationInfo
} from '../security/redaction';
import type { WorkspaceManager } from '../storage/workspace-manager';

export { buildKolAnonymizationMap, type KolAnonymizationInfo };

function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeContent(raw: string): string[] {
  return normalizeForMatch(raw)
    .split(' ')
    .filter((w) => w.length >= 3);
}

/**
 * Verifies quotes against actual SQLite transcript turns to eliminate hallucinated citations.
 */
export function verifyVerbatimQuotes(
  rawQuotes: Array<Partial<VerifiedQuote>>,
  turns: TranscriptTurn[],
  participants: Participant[]
): VerifiedQuote[] {
  const participantById = new Map(participants.map((p) => [p.id, p]));
  const participantByLabel = new Map<string, Participant>();
  for (const p of participants) {
    if (p.speakerLabel) participantByLabel.set(p.speakerLabel, p);
  }

  return rawQuotes
    .map((rq): VerifiedQuote | null => {
      const quoteText = (rq.quote ?? '').replace(/^["'“]+|["'”]+$/g, '').trim();
      if (!quoteText || quoteText.length < 10) return null;

      const normQuote = normalizeForMatch(quoteText);
      const quoteTokens = tokenizeContent(quoteText);

      let bestTurn: TranscriptTurn | null = null;
      let bestScore = 0;

      for (const turn of turns) {
        const normTurn = normalizeForMatch(turn.text);
        if (!normTurn) continue;

        if (normTurn.includes(normQuote)) {
          bestTurn = turn;
          bestScore = 1.0;
          break;
        }

        if (normQuote.length >= 24 && normQuote.includes(normTurn) && normTurn.length >= 16) {
          const score = 0.85;
          if (score > bestScore) {
            bestScore = score;
            bestTurn = turn;
          }
          continue;
        }

        if (quoteTokens.length >= 3) {
          const turnWords = new Set(normalizeForMatch(turn.text).split(' '));
          let matched = 0;
          for (const tok of quoteTokens) {
            if (turnWords.has(tok)) matched += 1;
          }
          const overlap = matched / quoteTokens.length;
          if (overlap > bestScore) {
            bestScore = overlap;
            bestTurn = turn;
          }
        }
      }

      const isVerified = Boolean(bestTurn && bestScore >= 0.62);
      if (isVerified && bestTurn) {
        const matchedP =
          (bestTurn.participantId ? participantById.get(bestTurn.participantId) : undefined) ??
          participantByLabel.get(bestTurn.speakerLabel);

        return {
          quote: quoteText,
          speakerLabel: bestTurn.speakerLabel,
          speakerName:
            matchedP?.name ??
            bestTurn.participantName ??
            rq.speakerName ??
            `Speaker ${bestTurn.speakerLabel}`,
          role:
            matchedP?.role ??
            bestTurn.participantRole ??
            rq.role ??
            'unknown',
          timestampMs: bestTurn.startMs,
          slideNumber: bestTurn.slideNumber ?? rq.slideNumber ?? null,
          turnId: bestTurn.id,
          verified: true
        };
      }

      return {
        quote: quoteText,
        speakerLabel: rq.speakerLabel ?? '—',
        speakerName: rq.speakerName ?? (rq.speakerLabel ? `Speaker ${rq.speakerLabel}` : 'Panelist'),
        role: rq.role ?? 'unknown',
        timestampMs: typeof rq.timestampMs === 'number' ? rq.timestampMs : 0,
        slideNumber: rq.slideNumber ?? null,
        turnId: null,
        verified: false
      };
    })
    .filter((x): x is VerifiedQuote => x !== null);
}

function applyTextAnonymization(
  text: string,
  replacements: Array<{ pattern: RegExp; alias: string }>
): string {
  let out = text;
  for (const { pattern, alias } of replacements) {
    out = out.replace(pattern, alias);
  }
  return out;
}

export function anonymizeExecutiveSummary(
  summary: ExecutiveSummaryData,
  participants: Participant[],
  turns: TranscriptTurn[] = []
): ExecutiveSummaryData {
  const { labelToAlias, replacements } = buildKolAnonymizationMap(participants, turns);
  const anon = (s: string) => applyTextAnonymization(s, replacements);
  const anonQuote = (q: VerifiedQuote): VerifiedQuote => {
    const mappedAlias = labelToAlias.get(q.speakerLabel);
    return {
      ...q,
      quote: anon(q.quote),
      speakerName: mappedAlias ?? anon(q.speakerName),
      speakerLabel: mappedAlias ?? q.speakerLabel
    };
  };

  return {
    ...summary,
    headline: anon(summary.headline),
    executiveOverview: anon(summary.executiveOverview),
    keyTakeaways: summary.keyTakeaways.map((t) => ({
      ...t,
      title: anon(t.title),
      detail: anon(t.detail)
    })),
    clinicalThemes: summary.clinicalThemes.map((th) => ({
      ...th,
      theme: anon(th.theme),
      summary: anon(th.summary),
      supportingPoints: th.supportingPoints.map(anon),
      quotes: th.quotes.map(anonQuote)
    })),
    consensusPoints: summary.consensusPoints.map(anon),
    divergencePoints: summary.divergencePoints.map((d) => ({
      topic: anon(d.topic),
      viewA: anon(d.viewA),
      viewB: anon(d.viewB),
      implication: anon(d.implication)
    })),
    safetyAndBarriers: summary.safetyAndBarriers.map(anon),
    strategicRecommendations: summary.strategicRecommendations.map((r) => ({
      action: anon(r.action),
      rationale: anon(r.rationale),
      owner: anon(r.owner),
      timeframe: anon(r.timeframe)
    })),
    keyQuotes: summary.keyQuotes.map(anonQuote)
  };
}

interface RawLlmSummaryJson {
  headline?: string;
  executiveOverview?: string;
  keyTakeaways?: Array<{ title?: string; detail?: string; priority?: string }>;
  clinicalThemes?: Array<{
    theme?: string;
    summary?: string;
    consensusLevel?: string;
    supportingPoints?: string[];
    slideRef?: number | null;
    quotes?: Array<{
      quote?: string;
      speakerLabel?: string;
      speakerName?: string;
      timestampMs?: number;
      slideNumber?: number | null;
    }>;
  }>;
  consensusPoints?: string[];
  divergencePoints?: Array<{
    topic?: string;
    viewA?: string;
    viewB?: string;
    implication?: string;
  }>;
  safetyAndBarriers?: string[];
  strategicRecommendations?: Array<{
    action?: string;
    rationale?: string;
    owner?: string;
    timeframe?: string;
  }>;
  keyQuotes?: Array<{
    quote?: string;
    speakerLabel?: string;
    speakerName?: string;
    timestampMs?: number;
    slideNumber?: number | null;
  }>;
}

function extractSummaryJson(raw: string): RawLlmSummaryJson | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as RawLlmSummaryJson;
  } catch {
    return null;
  }
}

function formatTranscriptLines(turns: TranscriptTurn[]): string[] {
  return turns.map((t) => {
    const who = t.participantName
      ? `${t.participantName} (${t.speakerLabel})`
      : `Speaker ${t.speakerLabel}`;
    const role = t.participantRole && t.participantRole !== 'unknown'
      ? ` [${t.participantRole.toUpperCase()}]`
      : '';
    const slide = t.slideNumber ? ` [Slide ${t.slideNumber}]` : '';
    const star = t.isBookmarked ? ' [★ KEY MOMENT]' : '';
    return `[${formatDurationMs(t.startMs)} | ms=${t.startMs}] ${who}${role}${slide}${star}: ${t.text}`;
  });
}

function chunkLinesByChars(lines: string[], maxChunkChars = 22_000, maxChunks = 6): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let len = 0;

  for (const line of lines) {
    if (len + line.length + 1 > maxChunkChars && current.length > 0) {
      chunks.push(current.join('\n'));
      current = [];
      len = 0;
    }
    current.push(line);
    len += line.length + 1;
  }
  if (current.length > 0) {
    chunks.push(current.join('\n'));
  }

  if (chunks.length <= maxChunks) return chunks;
  // Evenly sample up to maxChunks preserving opening + closing sections
  const sampled: string[] = [];
  for (let i = 0; i < maxChunks; i++) {
    const idx = Math.min(
      chunks.length - 1,
      Math.round((i * (chunks.length - 1)) / (maxChunks - 1))
    );
    sampled.push(chunks[idx]);
  }
  return sampled;
}

function buildDeterministicFallbackSummary(options: {
  meeting: Meeting;
  turns: TranscriptTurn[];
  participants: Participant[];
  slides: MeetingSlide[];
  memoryAtoms: ReturnType<ReturnType<WorkspaceManager['getDb']>['listMemoryAtoms']>;
  insights: ReturnType<ReturnType<WorkspaceManager['getDb']>['listInsights']>;
}): ExecutiveSummaryData {
  const { meeting, turns, participants, slides, memoryAtoms, insights } = options;
  const talkTime = computeTalkTimeMetrics(turns, participants);

  const bookmarkedTurns = turns.filter((t) => t.isBookmarked);
  const quoteSourceTurns =
    bookmarkedTurns.length > 0
      ? bookmarkedTurns.slice(0, 8)
      : turns.filter((t) => t.text.split(/\s+/).length >= 8).slice(0, 6);

  const keyQuotes = verifyVerbatimQuotes(
    quoteSourceTurns.map((t) => ({
      quote: t.text,
      speakerLabel: t.speakerLabel,
      speakerName: t.participantName ?? `Speaker ${t.speakerLabel}`,
      role: (t.participantRole as ParticipantRole) ?? 'unknown',
      timestampMs: t.startMs,
      slideNumber: t.slideNumber
    })),
    turns,
    participants
  );

  // Build themes grouped by slide or memory entities
  const themes: ClinicalThemeSection[] = [];
  const slideGroups = new Map<number, TranscriptTurn[]>();
  for (const t of turns) {
    if (t.slideNumber != null) {
      const arr = slideGroups.get(t.slideNumber) ?? [];
      arr.push(t);
      slideGroups.set(t.slideNumber, arr);
    }
  }

  for (const s of slides.slice(0, 4)) {
    const sTurns = slideGroups.get(s.slideNumber) ?? [];
    themes.push({
      theme: s.title || `Slide ${s.slideNumber} Discussion`,
      summary:
        s.summary.summary ||
        `KOL discussion referencing Slide ${s.slideNumber} (${sTurns.length} recorded turns).`,
      consensusLevel: 'moderate',
      supportingPoints:
        s.summary.keyPoints.length > 0
          ? s.summary.keyPoints.slice(0, 3)
          : sTurns.slice(0, 3).map((t) => t.text.slice(0, 140)),
      slideRef: s.slideNumber,
      quotes: keyQuotes.filter((q) => q.slideNumber === s.slideNumber).slice(0, 2)
    });
  }

  if (themes.length === 0) {
    themes.push({
      theme: meeting.therapeuticArea || 'Clinical Discussion Overview',
      summary: `Synthesized locally from ${turns.length} transcript turns (${formatDurationMs(meeting.durationMs)}). Configure an AI API key in Settings for deep narrative theme synthesis.`,
      consensusLevel: 'moderate',
      supportingPoints: [
        ...memoryAtoms.slice(0, 3).map((m) => `${m.speakerName || m.speakerLabel}: ${m.claim}`),
        ...bookmarkedTurns.slice(0, 3).map((b) => b.text.slice(0, 140))
      ].slice(0, 4),
      slideRef: slides[0]?.slideNumber ?? null,
      quotes: keyQuotes.slice(0, 2)
    });
  }

  const safetyTerms = /(nausea|safety|adverse|tolerab|risk|discontinu|barrier|access|cost|coverage)/i;
  const safetyAndBarriers = turns
    .filter((t) => safetyTerms.test(t.text))
    .slice(0, 4)
    .map(
      (t) =>
        `${t.participantName ?? `Speaker ${t.speakerLabel}`} [${formatDurationMs(t.startMs)}]: ${t.text.slice(0, 150)}`
    );

  const consensusInsights = insights
    .filter((i) => i.category === 'consensus')
    .map((i) => i.title);
  const probeRecs = insights
    .filter((i) => i.category === 'probe' || i.category === 'contradiction')
    .slice(0, 4)
    .map((i) => ({
      action: i.suggestedPrompt || i.title,
      rationale: i.body,
      owner: 'Medical Affairs / Moderator',
      timeframe: 'Post-AdBoard Follow-up'
    }));

  return {
    headline: `${meeting.title} — Executive Insights`,
    executiveOverview: `Offline summary generated from ${turns.length} transcript segments across ${Math.max(1, talkTime.speakers.length)} speakers (${formatDurationMs(meeting.durationMs)}).${meeting.therapeuticArea ? ` Therapeutic focus: ${meeting.therapeuticArea}.` : ''} Add an OpenAI, Anthropic, Gemini, or Azure OpenAI key in Settings to enable full AI narrative synthesis.`,
    keyTakeaways: [
      ...insights.slice(0, 3).map((i) => ({
        title: i.title,
        detail: i.body,
        priority: (i.severity === 'high' ? 'high' : 'medium') as 'high' | 'medium'
      })),
      ...(insights.length === 0
        ? [
            {
              title: 'Transcript Captured & Indexed Locally',
              detail: `${turns.length} transcript segments and ${bookmarkedTurns.length} bookmarked key moments are ready for client reporting.`,
              priority: 'info' as const
            }
          ]
        : [])
    ].slice(0, 4),
    clinicalThemes: themes,
    consensusPoints:
      consensusInsights.length > 0
        ? consensusInsights
        : ['Review bookmarked segments and KOL Memory Ledger entries to finalize panel consensus points.'],
    divergencePoints: [],
    safetyAndBarriers:
      safetyAndBarriers.length > 0
        ? safetyAndBarriers
        : ['No explicit safety or access barriers flagged during offline keyword scan.'],
    strategicRecommendations:
      probeRecs.length > 0
        ? probeRecs
        : [
            {
              action: 'Distribute post-meeting summary and slide readout to sponsor team',
              rationale: 'Align Medical Affairs and commercial stakeholders on documented KOL feedback.',
              owner: 'MedComms Account Lead',
              timeframe: 'Within 5 business days'
            }
          ],
    keyQuotes,
    generatedAt: new Date().toISOString(),
    provider: 'offline',
    model: 'deterministic-fallback',
    llmUsed: false
  };
}

export async function generateExecutiveSummary(options: {
  workspaceManager: WorkspaceManager;
  bootstrapStore: BootstrapStore;
  secretStore: SecretStore;
  meetingId: string;
  anonymizeKols?: boolean;
  providerOverride?: LlmProviderId;
  fetchImpl?: AppFetch;
  onProgress?: (event: SummaryProgressEvent) => void;
}): Promise<StoredMeetingSummary> {
  const { workspaceManager, bootstrapStore, secretStore, meetingId } = options;
  const emit = (
    stage: SummaryProgressEvent['stage'],
    percent: number,
    message: string
  ) => {
    options.onProgress?.({ meetingId, stage, percent, message });
  };

  if (!workspaceManager.isInitialized()) {
    throw new Error('Workspace is not initialized.');
  }

  const db = workspaceManager.getDb();
  const meeting = db.getMeeting(meetingId);
  if (!meeting) throw new Error(`Meeting ${meetingId} not found.`);

  emit('preparing', 8, 'Gathering transcript, KOL roster, slides, and Copilot memory...');

  const turns = db.listTranscriptTurns(meetingId);
  const participants = db.listParticipants(meetingId);
  const slides = db.listMeetingSlides(meetingId);
  const glossary = db.listMeetingGlossary(meetingId);
  const memoryAtoms = db.listMemoryAtoms(meetingId);
  const insights = db.listInsights(meetingId, false);
  const cfg = bootstrapStore.getConfig();
  const llmProvider = options.providerOverride ?? cfg.activeLlm;
  const hasKey = isLlmConfigured(llmProvider, cfg, secretStore);

  let summaryData: ExecutiveSummaryData;

  if (!hasKey || turns.length === 0) {
    emit(
      'synthesizing',
      60,
      hasKey
        ? 'No transcript turns yet — preparing structured template...'
        : 'Building offline summary from transcript & Copilot ledger...'
    );
    summaryData = buildDeterministicFallbackSummary({
      meeting,
      turns,
      participants,
      slides,
      memoryAtoms,
      insights
    });
  } else {
    const privacyCtx = createLlmPrivacyContext({
      privacy: cfg.privacy,
      participants,
      turns
    });
    const lines = formatTranscriptLines(turns);
    const fullJoined = lines.join('\n');
    const glossaryBlock = buildGlossaryPromptBlock(glossary, 45);
    const validSlideNumbers = new Set(slides.map((s) => s.slideNumber));

    let transcriptDigest = fullJoined;

    if (fullJoined.length > 36_000) {
      const chunks = chunkLinesByChars(lines, 22_000, 6);
      const chunkNotes: string[] = [];
      for (let idx = 0; idx < chunks.length; idx++) {
        emit(
          'mapping',
          15 + Math.round(((idx + 1) / chunks.length) * 40),
          `Digesting transcript segment ${idx + 1} of ${chunks.length}...`
        );
        const rawMapSystem = [
          'You are a Senior Medical Director / MedComms Scientific Director summarizing one chronological segment of a longer KOL Advisory Board.',
          'Extract concisely: (1) main clinical themes & consensus/divergences, (2) safety/tolerability & real-world access barriers, (3) 3-4 short exact verbatim quotes with [HH:MM:SS] timestamp, speaker name/label, and Slide N if shown.',
          'Refer to panel clinicians as KOLs or by name. Apply the active Scientific Glossary accurately.'
        ].join('\n');
        const rawMapUser = [glossaryBlock, `### Segment ${idx + 1}/${chunks.length}\n${chunks[idx]}`]
          .filter(Boolean)
          .join('\n\n');

        const mapSystem = privacyCtx.redactText(rawMapSystem).text;
        const mapUser = privacyCtx.redactText(rawMapUser).text;

        const mapRes = await runWithAuditContext(
          {
            purpose: 'executive-summary',
            provider: llmProvider,
            redactionApplied: privacyCtx.wasRedacted()
          },
          () =>
            completeWithActiveLlm(
              cfg,
              secretStore,
              {
                systemPrompt: mapSystem,
                messages: [{ role: 'user', content: mapUser }],
                maxTokens: 1200,
                temperature: 0.1
              },
              llmProvider,
              options.fetchImpl
            )
        );
        chunkNotes.push(`### Chronological Digest ${idx + 1}\n${mapRes.reply}`);
      }
      transcriptDigest = chunkNotes.join('\n\n');
    }

    emit('synthesizing', 68, `Synthesizing executive report & quotes via ${llmProvider.toUpperCase()}...`);

    const slideOverviewBlock =
      slides.length > 0
        ? [
            '### Uploaded AdBoard Deck Slides',
            ...slides.slice(0, 30).map(
              (s) =>
                `- Slide ${s.slideNumber}: ${s.title}${s.summary.dataMetrics.length > 0 ? ` | Metrics: ${s.summary.dataMetrics.join('; ')}` : ''}`
            )
          ].join('\n')
        : '';

    const memoryBlock =
      memoryAtoms.length > 0
        ? [
            '### Per-KOL Tracked Stances (Memory Ledger)',
            ...memoryAtoms.slice(-60).map(
              (m) =>
                `- [${formatDurationMs(m.timestampMs)}] ${m.speakerName || `Speaker ${m.speakerLabel}`} | ${m.entity} (${m.stance}): ${m.claim}`
            )
          ].join('\n')
        : '';

    const insightBlock =
      insights.length > 0
        ? [
            '### Live Copilot Alerts & Bookmarked Signals',
            ...insights.slice(0, 15).map((i) => `- [${i.category}] ${i.title}: ${i.body}`)
          ].join('\n')
        : '';

    const rawSystemPrompt = [
      'You are an Executive Medical Communications Strategy Lead preparing a client-ready Pharma Advisory Board Executive Summary.',
      `Advisory Board: ${meeting.title}`,
      meeting.clientName ? `Pharma Client: ${meeting.clientName}` : '',
      meeting.therapeuticArea ? `Therapeutic Area: ${meeting.therapeuticArea}` : '',
      'Output ONLY valid JSON with this exact schema:',
      '{',
      '  "headline": "Short executive deck title insight",',
      '  "executiveOverview": "3-5 sentence high-impact synthesis for pharma Medical Affairs & commercial leadership",',
      '  "keyTakeaways": [{ "title": "...", "detail": "1-2 sentences", "priority": "high|medium|info" }],',
      '  "clinicalThemes": [{ "theme": "...", "summary": "2 sentences", "consensusLevel": "strong|moderate|mixed|divergent", "supportingPoints": ["..."], "slideRef": 1, "quotes": [{ "quote": "exact verbatim snippet from transcript", "speakerLabel": "A", "speakerName": "Name", "timestampMs": 12000, "slideNumber": 1 }] }],',
      '  "consensusPoints": ["Areas where KOLs clearly aligned"],',
      '  "divergencePoints": [{ "topic": "...", "viewA": "...", "viewB": "...", "implication": "..." }],',
      '  "safetyAndBarriers": ["Safety, tolerability, payer/access, or workflow barriers"],',
      '  "strategicRecommendations": [{ "action": "...", "rationale": "...", "owner": "Medical Affairs / Clinical / Commercial", "timeframe": "Immediate|Q1-Q2|Long-term" }],',
      '  "keyQuotes": [{ "quote": "exact verbatim snippet copied word-for-word from the transcript", "speakerLabel": "A", "speakerName": "Name", "timestampMs": 12000, "slideNumber": 1 }]',
      '}',
      'Critical Accuracy Rules:',
      '- Every `quote` MUST be copied verbatim from the transcript without paraphrasing so automatic verification locks the exact timestamp.',
      '- Aim for 3-5 keyTakeaways, 3-5 clinicalThemes, 3-5 strategicRecommendations, and 4-8 keyQuotes.',
      '- Refer to panel clinicians as KOLs or by name — advisory boards include varied HCPs (NPs, PAs, nurses, clinical specialists).'
    ]
      .filter(Boolean)
      .join('\n');

    const rawUserPrompt = [
      glossaryBlock,
      slideOverviewBlock,
      memoryBlock,
      insightBlock,
      '### Advisory Board Transcript',
      transcriptDigest
    ]
      .filter(Boolean)
      .join('\n\n');

    const systemPrompt = privacyCtx.redactText(rawSystemPrompt).text;
    const userPrompt = privacyCtx.redactText(rawUserPrompt).text;

    const synthRes = await runWithAuditContext(
      {
        purpose: 'executive-summary',
        provider: llmProvider,
        redactionApplied: privacyCtx.wasRedacted()
      },
      () =>
        completeWithActiveLlm(
          cfg,
          secretStore,
          {
            systemPrompt,
            messages: [{ role: 'user', content: userPrompt }],
            maxTokens: 3200,
            temperature: 0.15
          },
          llmProvider,
          options.fetchImpl
        )
    );

    emit('verifying', 86, 'Verifying verbatim KOL quotes against transcript...');

    const parsed = extractSummaryJson(synthRes.reply);
    if (!parsed || !parsed.executiveOverview) {
      summaryData = buildDeterministicFallbackSummary({
        meeting,
        turns,
        participants,
        slides,
        memoryAtoms,
        insights
      });
    } else {
      const rehydrateRawQuote = (
        rq: NonNullable<RawLlmSummaryJson['keyQuotes']>[number]
      ) => {
        const matchedP = privacyCtx.resolveParticipantFromSpeaker(
          (rq.speakerName ?? rq.speakerLabel ?? '').trim()
        );
        return {
          ...rq,
          quote: rq.quote ? privacyCtx.rehydrateText(rq.quote) : rq.quote,
          speakerLabel: matchedP?.speakerLabel ?? rq.speakerLabel,
          speakerName: rq.speakerName
            ? privacyCtx.rehydrateText(rq.speakerName)
            : matchedP?.name
        };
      };

      const validConsensus = new Set(['strong', 'moderate', 'mixed', 'divergent']);
      const verifiedKeyQuotes = verifyVerbatimQuotes(
        (parsed.keyQuotes ?? []).map(rehydrateRawQuote),
        turns,
        participants
      );

      const themes: ClinicalThemeSection[] = (parsed.clinicalThemes ?? [])
        .filter((t) => t.theme && t.summary)
        .slice(0, 6)
        .map((t) => ({
          theme: privacyCtx.rehydrateText(t.theme!.trim()),
          summary: privacyCtx.rehydrateText(t.summary!.trim()),
          consensusLevel: validConsensus.has((t.consensusLevel ?? '').toLowerCase())
            ? (t.consensusLevel!.toLowerCase() as ClinicalThemeSection['consensusLevel'])
            : 'moderate',
          supportingPoints: (t.supportingPoints ?? [])
            .map((p) => privacyCtx.rehydrateText(String(p).trim()))
            .filter(Boolean),
          slideRef:
            typeof t.slideRef === 'number' && validSlideNumbers.has(t.slideRef)
              ? t.slideRef
              : null,
          quotes: verifyVerbatimQuotes(
            (t.quotes ?? []).map(rehydrateRawQuote),
            turns,
            participants
          )
        }));

      summaryData = {
        headline: parsed.headline?.trim()
          ? privacyCtx.rehydrateText(parsed.headline.trim())
          : `${meeting.title} — Executive Insights`,
        executiveOverview: privacyCtx.rehydrateText(parsed.executiveOverview.trim()),
        keyTakeaways: (parsed.keyTakeaways ?? [])
          .filter((k) => k.title && k.detail)
          .slice(0, 6)
          .map((k) => ({
            title: privacyCtx.rehydrateText(k.title!.trim()),
            detail: privacyCtx.rehydrateText(k.detail!.trim()),
            priority:
              k.priority === 'high' || k.priority === 'medium' || k.priority === 'info'
                ? k.priority
                : 'medium'
          })),
        clinicalThemes: themes,
        consensusPoints: (parsed.consensusPoints ?? [])
          .map((c) => privacyCtx.rehydrateText(String(c)))
          .filter(Boolean),
        divergencePoints: (parsed.divergencePoints ?? [])
          .filter((d) => d.topic && d.viewA && d.viewB)
          .map((d) => ({
            topic: privacyCtx.rehydrateText(d.topic!.trim()),
            viewA: privacyCtx.rehydrateText(d.viewA!.trim()),
            viewB: privacyCtx.rehydrateText(d.viewB!.trim()),
            implication: privacyCtx.rehydrateText((d.implication ?? '').trim())
          })),
        safetyAndBarriers: (parsed.safetyAndBarriers ?? [])
          .map((s) => privacyCtx.rehydrateText(String(s)))
          .filter(Boolean),
        strategicRecommendations: (parsed.strategicRecommendations ?? [])
          .filter((r) => r.action)
          .map((r) => ({
            action: privacyCtx.rehydrateText(r.action!.trim()),
            rationale: privacyCtx.rehydrateText((r.rationale ?? '').trim()),
            owner: privacyCtx.rehydrateText((r.owner ?? 'Medical Affairs').trim()),
            timeframe: privacyCtx.rehydrateText((r.timeframe ?? 'Near-Term').trim())
          })),
        keyQuotes:
          verifiedKeyQuotes.length > 0
            ? verifiedKeyQuotes
            : verifyVerbatimQuotes(
                turns
                  .filter((t) => t.isBookmarked)
                  .slice(0, 6)
                  .map((t) => ({ quote: t.text })),
                turns,
                participants
              ),
        generatedAt: new Date().toISOString(),
        provider: synthRes.provider,
        model: synthRes.model,
        llmUsed: true
      };
    }
  }

  const prev = db.getMeetingSummary(meetingId);
  const effectiveAnonymize =
    options.anonymizeKols !== undefined
      ? options.anonymizeKols
      : prev?.anonymizeKols ?? false;

  const stored = db.upsertMeetingSummary(meetingId, summaryData, effectiveAnonymize);
  workspaceManager.writeMeetingSummarySnapshot(meeting, stored);
  emit('completed', 100, 'Executive summary generated and quotes verified.');
  return stored;
}
