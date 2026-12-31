import { formatDurationMs, getSpeakerColor } from '../../shared/format';
import type {
  InsightCategory,
  InsightSeverity,
  LiveInsight,
  MeetingSlide,
  Participant,
  ParticipantRole,
  SpeakerTalkMetric,
  TalkTimeSummary,
  TranscriptTurn
} from '../../shared/types';

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function computeTalkTimeMetrics(
  turns: TranscriptTurn[],
  participants: Participant[],
  options?: {
    dominanceThresholdPct?: number;
    minKolTalkMs?: number;
  }
): TalkTimeSummary {
  const dominanceThresholdPct = options?.dominanceThresholdPct ?? 60;
  const minKolTalkMs = options?.minKolTalkMs ?? 45_000;

  const participantById = new Map(participants.map((p) => [p.id, p]));
  const participantByLabel = new Map<string, Participant>();
  for (const p of participants) {
    if (p.speakerLabel) {
      participantByLabel.set(p.speakerLabel, p);
    }
  }

  interface Accumulator {
    key: string;
    speakerLabel: string;
    participantId: string | null;
    name: string;
    role: ParticipantRole;
    color: string;
    talkMs: number;
    wordCount: number;
    turnCount: number;
    lastSpokeMs: number;
  }

  const buckets = new Map<string, Accumulator>();

  // Pre-seed rostered KOLs so quiet/silent KOLs are tracked right away
  for (const p of participants) {
    const key = `pid:${p.id}`;
    buckets.set(key, {
      key,
      speakerLabel: p.speakerLabel ?? '',
      participantId: p.id,
      name: p.name,
      role: p.role,
      color: p.color,
      talkMs: 0,
      wordCount: 0,
      turnCount: 0,
      lastSpokeMs: 0
    });
  }

  for (const turn of turns) {
    const matchedParticipant =
      (turn.participantId ? participantById.get(turn.participantId) : undefined) ??
      participantByLabel.get(turn.speakerLabel);

    const key = matchedParticipant
      ? `pid:${matchedParticipant.id}`
      : `lbl:${turn.speakerLabel}`;

    let acc = buckets.get(key);
    if (!acc) {
      acc = {
        key,
        speakerLabel: turn.speakerLabel,
        participantId: matchedParticipant?.id ?? null,
        name:
          matchedParticipant?.name ??
          turn.participantName ??
          `Speaker ${turn.speakerLabel}`,
        role: matchedParticipant?.role ?? turn.participantRole ?? 'unknown',
        color: matchedParticipant?.color ?? getSpeakerColor(turn.speakerLabel),
        talkMs: 0,
        wordCount: 0,
        turnCount: 0,
        lastSpokeMs: 0
      };
      buckets.set(key, acc);
    } else if (!acc.speakerLabel && turn.speakerLabel) {
      acc.speakerLabel = turn.speakerLabel;
    }

    const words = countWords(turn.text);
    const rawDur = Math.max(0, turn.endMs - turn.startMs);
    const durMs = rawDur >= 250 ? rawDur : Math.max(rawDur, words * 380);

    acc.talkMs += durMs;
    acc.wordCount += words;
    acc.turnCount += 1;
    acc.lastSpokeMs = Math.max(acc.lastSpokeMs, turn.endMs);
  }

  const allAccs = Array.from(buckets.values());
  const totalTalkMs = allAccs.reduce((sum, a) => sum + a.talkMs, 0);

  // Exclude agency moderators and pharma clients from KOL share when panel roles are known
  const hasExplicitKol = allAccs.some((a) => a.role === 'kol');
  const isKolEligible = (role: ParticipantRole): boolean => {
    if (role === 'kol') return true;
    if (role === 'agency' || role === 'client') return false;
    return !hasExplicitKol;
  };

  const totalKolTalkMs = allAccs
    .filter((a) => isKolEligible(a.role))
    .reduce((sum, a) => sum + a.talkMs, 0);

  const speakers: SpeakerTalkMetric[] = allAccs
    .map((a) => {
      const sharePct =
        totalTalkMs > 0 ? Math.round((a.talkMs / totalTalkMs) * 100) : 0;
      const kolSharePct =
        isKolEligible(a.role) && totalKolTalkMs > 0
          ? Math.round((a.talkMs / totalKolTalkMs) * 100)
          : 0;

      return {
        speakerLabel: a.speakerLabel || '—',
        participantId: a.participantId,
        name: a.name,
        role: a.role,
        color: a.color,
        talkMs: a.talkMs,
        wordCount: a.wordCount,
        turnCount: a.turnCount,
        sharePct,
        kolSharePct,
        lastSpokeMs: a.lastSpokeMs
      };
    })
    .sort((a, b) => b.talkMs - a.talkMs || a.name.localeCompare(b.name));

  const kolSpeakers = speakers.filter((s) => isKolEligible(s.role));
  let dominantSpeakerLabel: string | null = null;
  if (kolSpeakers.length >= 2 && totalKolTalkMs >= minKolTalkMs) {
    const top = kolSpeakers[0];
    if (top.kolSharePct >= dominanceThresholdPct && top.turnCount >= 2) {
      dominantSpeakerLabel =
        top.speakerLabel !== '—' ? top.speakerLabel : top.name;
    }
  }

  const quietKolNames =
    kolSpeakers.length >= 2 && totalKolTalkMs >= minKolTalkMs
      ? kolSpeakers
          .filter(
            (s, idx) =>
              idx > 0 &&
              (s.turnCount === 0 || s.kolSharePct <= 12)
          )
          .map((s) => s.name)
      : [];

  return {
    totalTalkMs,
    totalKolTalkMs,
    speakers,
    dominantSpeakerLabel,
    quietKolNames
  };
}

export function buildDeterministicBalanceInsight(options: {
  talkTime: TalkTimeSummary;
  activeSlide?: MeetingSlide | null;
  existingInsights: LiveInsight[];
  latestTimestampMs: number;
  dominanceThresholdPct?: number;
}): {
  category: InsightCategory;
  severity: InsightSeverity;
  title: string;
  body: string;
  suggestedPrompt: string;
  slideNumber: number | null;
  relatedSpeakers: string[];
  evidence: string[];
  timestampMs: number;
} | null {
  const { talkTime, activeSlide, existingInsights, latestTimestampMs } = options;
  const threshold = options.dominanceThresholdPct ?? 60;

  if (!talkTime.dominantSpeakerLabel || talkTime.totalKolTalkMs < 45_000) {
    return null;
  }

  const kolSpeakers = talkTime.speakers.filter(
    (s) => s.kolSharePct > 0 || s.role === 'kol'
  );
  const dominant = kolSpeakers[0];
  if (!dominant || dominant.kolSharePct < threshold) {
    return null;
  }

  // Cooldown: do not re-emit balance alerts for the same speaker within 2.5 min of transcript progress or 4 min wall clock
  const recentSameSpeaker = existingInsights.find((ins) => {
    if (ins.category !== 'balance') return false;
    const sameSpeaker = ins.relatedSpeakers.includes(dominant.name);
    if (!sameSpeaker) return false;
    const tsClose = Math.abs(latestTimestampMs - ins.timestampMs) < 150_000;
    const wallClose = Date.now() - Date.parse(ins.createdAt) < 240_000;
    return tsClose || wallClose;
  });
  if (recentSameSpeaker) {
    return null;
  }

  const quietList = talkTime.quietKolNames;
  const quietTarget = quietList[0];
  const quietOthersText =
    quietList.length > 0
      ? `${quietList.slice(0, 3).join(', ')} ${quietList.length === 1 ? 'has' : 'have'} spoken very little so far.`
      : 'Other KOL panelists have had minimal airtime so far.';

  const topicSuffix = activeSlide?.title ? ` on "${activeSlide.title}"` : '';
  const suggestedPrompt = quietTarget
    ? `"${quietTarget}, before we move on${topicSuffix}, how does this compare with what you see in your own practice?"`
    : `"We'd love to hear from a few other KOLs around the table${topicSuffix} — how do your clinical experiences compare?"`;

  return {
    category: 'balance',
    severity: dominant.kolSharePct >= 70 ? 'high' : 'medium',
    title: `${dominant.name} is speaking ${dominant.kolSharePct}% of KOL airtime`,
    body: `${dominant.name} has spoken ${formatDurationMs(dominant.talkMs)} (${dominant.kolSharePct}% of panel KOL time). ${quietOthersText}`,
    suggestedPrompt,
    slideNumber: activeSlide?.slideNumber ?? null,
    relatedSpeakers: [dominant.name, ...quietList.slice(0, 3)],
    evidence: [
      `${dominant.name}: ${dominant.kolSharePct}% KOL share (${formatDurationMs(dominant.talkMs)})`,
      ...talkTime.speakers
        .filter((s) => s.name !== dominant.name && s.role === 'kol')
        .slice(0, 2)
        .map((s) => `${s.name}: ${s.kolSharePct}% KOL share (${formatDurationMs(s.talkMs)})`)
    ],
    timestampMs: latestTimestampMs
  };
}
