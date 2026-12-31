import type {
  Participant,
  PrivacySettings,
  TranscriptTurn
} from '../../shared/types';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface KolAnonymizationInfo {
  labelToAlias: Map<string, string>;
  participantIdToAlias: Map<string, string>;
  aliasToParticipant: Map<string, Participant>;
  aliasToDisplayName: Map<string, string>;
  replacements: Array<{ pattern: RegExp; alias: string }>;
}

/**
 * Maps KOL panelists sequentially to aliases (KOL 1, KOL 2, ...) while leaving
 * Pharma Clients and Agency moderators un-anonymized.
 */
export function buildKolAnonymizationMap(
  participants: Participant[],
  turns: TranscriptTurn[] = [],
  options?: { minBareSurnameLength?: number }
): KolAnonymizationInfo {
  const minBareSurnameLength = options?.minBareSurnameLength ?? 3;
  const hasExplicitKol = participants.some((p) => p.role === 'kol');
  const kolParticipants = participants.filter(
    (p) => p.role === 'kol' || (!hasExplicitKol && p.role === 'unknown')
  );

  const labelToAlias = new Map<string, string>();
  const participantIdToAlias = new Map<string, string>();
  const aliasToParticipant = new Map<string, Participant>();
  const aliasToDisplayName = new Map<string, string>();
  const rawReplacements: Array<{ needle: string; alias: string }> = [];

  let counter = 1;
  for (const p of kolParticipants) {
    const alias = `KOL ${counter++}`;
    participantIdToAlias.set(p.id, alias);
    aliasToParticipant.set(alias, p);
    aliasToDisplayName.set(alias, p.name);

    if (p.speakerLabel) {
      labelToAlias.set(p.speakerLabel, alias);
      rawReplacements.push({ needle: `Speaker ${p.speakerLabel}`, alias });
    }

    const fullName = p.name.trim();
    if (fullName) {
      rawReplacements.push({ needle: fullName, alias });
      const withoutCreds = fullName
        .replace(/,\s*(MD|DO|NP|PA-C|PA|RN|DNP|PharmD|PhD|FACP|FACC)\b/gi, '')
        .replace(/\b(Dr|Prof)\.?\s+/gi, '')
        .trim();
      if (withoutCreds && withoutCreds !== fullName) {
        rawReplacements.push({ needle: withoutCreds, alias });
      }
      const parts = withoutCreds.split(/\s+/).filter((w) => w.length >= 2);
      const surname = parts[parts.length - 1];
      if (surname && parts.length >= 2) {
        if (surname.length >= 3) {
          rawReplacements.push({ needle: `Dr. ${surname}`, alias });
          rawReplacements.push({ needle: `Dr ${surname}`, alias });
        }
        if (surname.length >= minBareSurnameLength) {
          rawReplacements.push({ needle: surname, alias });
        }
      }
    }
  }

  // Also anonymize any unlabeled transcript speakers not linked to agency/client
  const nonKolLabels = new Set(
    participants
      .filter((p) => p.speakerLabel && (p.role === 'agency' || p.role === 'client'))
      .map((p) => p.speakerLabel!)
  );
  for (const turn of turns) {
    if (
      turn.speakerLabel &&
      !labelToAlias.has(turn.speakerLabel) &&
      !nonKolLabels.has(turn.speakerLabel)
    ) {
      const alias = `KOL ${counter++}`;
      labelToAlias.set(turn.speakerLabel, alias);
      aliasToDisplayName.set(alias, `Speaker ${turn.speakerLabel}`);
      rawReplacements.push({ needle: `Speaker ${turn.speakerLabel}`, alias });
    }
  }

  const deduped = new Map<string, { needle: string; alias: string }>();
  for (const r of rawReplacements) {
    const k = r.needle.toLowerCase();
    if (!deduped.has(k) && r.needle.trim().length >= 3) {
      deduped.set(k, r);
    }
  }

  const replacements = Array.from(deduped.values())
    .sort((a, b) => b.needle.length - a.needle.length)
    .map((r) => ({
      pattern: new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(r.needle)}(?![A-Za-z0-9])`, 'gi'),
      alias: r.alias
    }));

  return {
    labelToAlias,
    participantIdToAlias,
    aliasToParticipant,
    aliasToDisplayName,
    replacements
  };
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const SSN_REGEX = /\b\d{3}-\d{2}-\d{4}\b/g;
const PHONE_REGEX =
  /(?<![\d:[])(?:\+?\d{1,3}[\s.-])?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g;
const ID_TAG_REGEX =
  /\b((?:MRN|Medical\s+Record(?:\s+Number)?|Patient\s+ID|Subject\s+ID|Case\s+ID)\s*(?::|#|=|\bis\b)?\s*)[A-Z0-9][A-Z0-9/-]{3,18}\b/gi;
const DOB_TAG_REGEX =
  /\b((?:DOB|Date\s+of\s+Birth)\s*(?::|=|\bis\b)?\s*)(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2})\b/gi;

export function scrubPii(input: string): { text: string; count: number } {
  let count = 0;
  let text = input;

  text = text.replace(EMAIL_REGEX, () => {
    count += 1;
    return '[REDACTED_EMAIL]';
  });
  text = text.replace(SSN_REGEX, () => {
    count += 1;
    return '[REDACTED_SSN]';
  });
  text = text.replace(DOB_TAG_REGEX, (_full, prefix: string) => {
    count += 1;
    return `${prefix}[REDACTED_DOB]`;
  });
  text = text.replace(ID_TAG_REGEX, (_full, prefix: string) => {
    count += 1;
    return `${prefix}[REDACTED_ID]`;
  });
  text = text.replace(PHONE_REGEX, () => {
    count += 1;
    return '[REDACTED_PHONE]';
  });

  return { text, count };
}

export interface LlmPrivacyContext {
  redactPii: boolean;
  redactKols: boolean;
  kolMap: KolAnonymizationInfo;
  redactText(input: string): { text: string; piiCount: number; kolCount: number };
  rehydrateText(input: string): string;
  formatSpeakerForPrompt(
    speakerLabel: string,
    participant?: Participant | null,
    fallbackName?: string
  ): string;
  resolveParticipantFromSpeaker(rawLabelOrAlias: string): Participant | undefined;
  wasRedacted(): boolean;
  getStats(): { piiRedactions: number; kolNameRedactions: number; redactionApplied: boolean };
}

/**
 * Creates a pre-LLM redaction and local re-hydration context.
 * PII stays permanently scrubbed; KOL aliases (KOL 1, KOL 2) are restored locally when enabled.
 */
export function createLlmPrivacyContext(options: {
  privacy?: Partial<PrivacySettings>;
  participants?: Participant[];
  turns?: TranscriptTurn[];
}): LlmPrivacyContext {
  const redactPii = options.privacy?.redactPiiBeforeLlm ?? true;
  const redactKols = options.privacy?.redactKolNamesBeforeLlm ?? false;
  const kolMap = redactKols
    ? buildKolAnonymizationMap(options.participants ?? [], options.turns ?? [], {
        minBareSurnameLength: 4
      })
    : {
        labelToAlias: new Map<string, string>(),
        participantIdToAlias: new Map<string, string>(),
        aliasToParticipant: new Map<string, Participant>(),
        aliasToDisplayName: new Map<string, string>(),
        replacements: []
      };

  let piiRedactions = 0;
  let kolNameRedactions = 0;

  const participantByLabel = new Map(
    (options.participants ?? [])
      .filter((p) => p.speakerLabel)
      .map((p) => [p.speakerLabel!.toLowerCase(), p])
  );
  const participantByName = new Map(
    (options.participants ?? []).map((p) => [p.name.toLowerCase(), p])
  );

  return {
    redactPii,
    redactKols,
    kolMap,

    redactText(input: string) {
      let text = input;
      let localPii = 0;
      let localKol = 0;

      if (redactPii && text) {
        const scrubbed = scrubPii(text);
        text = scrubbed.text;
        localPii = scrubbed.count;
        piiRedactions += localPii;
      }

      if (redactKols && text && kolMap.replacements.length > 0) {
        for (const { pattern, alias } of kolMap.replacements) {
          text = text.replace(pattern, () => {
            localKol += 1;
            return alias;
          });
        }
        kolNameRedactions += localKol;
      }

      return { text, piiCount: localPii, kolCount: localKol };
    },

    rehydrateText(input: string): string {
      if (!redactKols || !input) return input;
      return input.replace(/\bKOL\s+(\d+)\b/g, (full, num: string) => {
        const key = `KOL ${num}`;
        return kolMap.aliasToDisplayName.get(key) ?? full;
      });
    },

    formatSpeakerForPrompt(speakerLabel, participant, fallbackName) {
      if (redactKols) {
        const byParticipant = participant
          ? kolMap.participantIdToAlias.get(participant.id)
          : undefined;
        const byLabel = speakerLabel
          ? kolMap.labelToAlias.get(speakerLabel)
          : undefined;
        const alias = byParticipant ?? byLabel;
        if (alias) return alias;
      }
      if (participant) return participant.name;
      if (fallbackName) return fallbackName;
      return speakerLabel ? `Speaker ${speakerLabel}` : 'Speaker';
    },

    resolveParticipantFromSpeaker(rawLabelOrAlias: string): Participant | undefined {
      const clean = rawLabelOrAlias.trim();
      if (!clean) return undefined;
      const kolMatch = clean.match(/^KOL\s+(\d+)$/i);
      if (kolMatch) {
        const matched = kolMap.aliasToParticipant.get(`KOL ${kolMatch[1]}`);
        if (matched) return matched;
      }
      return (
        participantByLabel.get(clean.toLowerCase()) ??
        participantByName.get(clean.toLowerCase())
      );
    },

    wasRedacted(): boolean {
      return piiRedactions > 0 || kolNameRedactions > 0;
    },

    getStats() {
      return {
        piiRedactions,
        kolNameRedactions,
        redactionApplied: piiRedactions > 0 || kolNameRedactions > 0
      };
    }
  };
}
