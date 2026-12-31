import type { ParticipantRole, TranscriptTurn } from './types';

export interface GroupedTranscriptBlock {
  id: string;
  turnIds: string[];
  primaryTurn: TranscriptTurn;
  speakerLabel: string;
  participantId: string | null;
  participantName: string | null;
  participantRole: ParticipantRole | null;
  startMs: number;
  endMs: number;
  text: string;
  isBookmarked: boolean;
}

export interface CoalesceOptions {
  maxGapMs?: number;
  maxChars?: number;
}

const DEFAULT_MAX_GAP_MS = 15_000;
const DEFAULT_MAX_CHARS = 1_200;

export function smartJoinTranscriptText(existing: string, next: string): string {
  const left = existing.trim();
  const right = next.trim();
  if (!left) return right;
  if (!right) return left;
  if (/^[,.;:!?)\]]/.test(right)) {
    return `${left}${right}`;
  }
  return `${left} ${right}`;
}

export function groupConsecutiveTurns(
  turns: TranscriptTurn[],
  options?: CoalesceOptions
): GroupedTranscriptBlock[] {
  const maxGapMs = options?.maxGapMs ?? DEFAULT_MAX_GAP_MS;
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHARS;
  const blocks: GroupedTranscriptBlock[] = [];

  for (const turn of turns) {
    const cleanText = turn.text.trim();
    if (!cleanText) continue;

    const prev = blocks[blocks.length - 1];
    const canMerge =
      prev &&
      prev.speakerLabel === turn.speakerLabel &&
      prev.participantId === turn.participantId &&
      prev.primaryTurn.slideNumber === turn.slideNumber &&
      turn.startMs - prev.endMs <= maxGapMs &&
      prev.text.length + 1 + cleanText.length <= maxChars;

    if (canMerge) {
      prev.turnIds.push(turn.id);
      prev.text = smartJoinTranscriptText(prev.text, cleanText);
      prev.endMs = Math.max(prev.endMs, turn.endMs);
      if (turn.isBookmarked) {
        prev.isBookmarked = true;
      }
    } else {
      blocks.push({
        id: turn.id,
        turnIds: [turn.id],
        primaryTurn: turn,
        speakerLabel: turn.speakerLabel,
        participantId: turn.participantId,
        participantName: turn.participantName ?? null,
        participantRole: turn.participantRole ?? null,
        startMs: turn.startMs,
        endMs: turn.endMs,
        text: cleanText,
        isBookmarked: turn.isBookmarked
      });
    }
  }

  return blocks;
}
