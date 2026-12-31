import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDownToLine, Check, Mic, Search, Sparkles, Star, X } from 'lucide-react';
import {
  formatDurationMs,
  getSpeakerColor,
  pickDistinctSpeakerColor
} from '../../../shared/format';
import { groupConsecutiveTurns } from '../../../shared/transcript-utils';
import type {
  InterimTranscriptEvent,
  IntroSuggestionEvent,
  MeetingVoiceprint,
  Participant,
  ParticipantRole,
  TranscriptTurn
} from '../../../shared/types';
import { SpeakerPopover } from './SpeakerPopover';

interface TranscriptFeedProps {
  turns: TranscriptTurn[];
  participants: Participant[];
  meetingVoiceprints: MeetingVoiceprint[];
  introSuggestions: IntroSuggestionEvent[];
  interimEvent: InterimTranscriptEvent | null;
  searchQuery: string;
  bookmarkedOnly: boolean;
  autoScroll: boolean;
  isRecording: boolean;
  onSearchChange: (q: string) => void;
  onToggleBookmarkedOnly: () => void;
  onToggleAutoScroll: () => void;
  onToggleBookmark: (turnId: string) => Promise<void>;
  onAssignSpeaker: (payload: {
    speakerLabel: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => Promise<void>;
  onMergeSpeakers: (fromLabel: string, toLabel: string) => Promise<void>;
  onSplitTurnSpeaker: (payload: {
    turnId: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => Promise<string | null>;
  onSaveToLibrary: (payload: {
    speakerLabel: string;
    name: string;
    role: ParticipantRole;
    affiliation?: string;
  }) => Promise<void>;
  onConfirmIntro: (suggestion: IntroSuggestionEvent) => Promise<void>;
  onDismissIntro: (speakerLabel: string) => void;
  onJumpToSlide?: (slideNumber: number) => void;
}

export function TranscriptFeed({
  turns,
  participants,
  meetingVoiceprints,
  introSuggestions,
  interimEvent,
  searchQuery,
  bookmarkedOnly,
  autoScroll,
  isRecording,
  onSearchChange,
  onToggleBookmarkedOnly,
  onToggleAutoScroll,
  onToggleBookmark,
  onAssignSpeaker,
  onMergeSpeakers,
  onSplitTurnSpeaker,
  onSaveToLibrary,
  onConfirmIntro,
  onDismissIntro,
  onJumpToSlide
}: TranscriptFeedProps) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const [editingTurn, setEditingTurn] = useState<TranscriptTurn | null>(null);

  const visibleTurns = useMemo(() => {
    if (!bookmarkedOnly) return turns;
    return turns.filter((t) => t.isBookmarked);
  }, [turns, bookmarkedOnly]);

  const blocks = useMemo(() => groupConsecutiveTurns(visibleTurns), [visibleTurns]);

  const allLabels = useMemo(() => {
    const set = new Set<string>();
    for (const t of turns) set.add(t.speakerLabel);
    for (const p of participants) {
      if (p.speakerLabel) set.add(p.speakerLabel);
    }
    return Array.from(set).sort();
  }, [turns, participants]);

  // Ensure every participant and speaker label in this meeting gets a visually distinct color
  const resolvedSpeakerColors = useMemo(() => {
    const byParticipantId = new Map<string, string>();
    const byLabel = new Map<string, string>();
    const used = new Set<string>();

    for (const p of participants) {
      const candidate = p.color && !used.has(p.color.toUpperCase())
        ? p.color
        : pickDistinctSpeakerColor(used, p.speakerLabel ?? p.name);
      used.add(candidate.toUpperCase());
      byParticipantId.set(p.id, candidate);
      if (p.speakerLabel) {
        byLabel.set(p.speakerLabel, candidate);
      }
    }

    for (const label of allLabels) {
      if (!byLabel.has(label)) {
        const color = pickDistinctSpeakerColor(used, label);
        used.add(color.toUpperCase());
        byLabel.set(label, color);
      }
    }

    return { byParticipantId, byLabel };
  }, [participants, allLabels]);

  const turnById = useMemo(() => {
    const map = new Map<string, TranscriptTurn>();
    for (const t of turns) {
      map.set(t.id, t);
    }
    return map;
  }, [turns]);

  const virtualizer = useVirtualizer({
    count: blocks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 96,
    overscan: 12
  });

  useEffect(() => {
    if (autoScroll && blocks.length > 0) {
      virtualizer.scrollToIndex(blocks.length - 1, { align: 'end' });
    }
  }, [autoScroll, blocks.length, blocks[blocks.length - 1]?.text.length, interimEvent?.text, virtualizer]);

  return (
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 bg-slate-50/70">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search transcript or speaker name..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-hidden"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 tabular-nums">
            {blocks.length} {blocks.length === 1 ? 'paragraph' : 'paragraphs'}
          </span>

          <button
            type="button"
            onClick={onToggleBookmarkedOnly}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
              bookmarkedOnly
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${bookmarkedOnly ? 'fill-amber-400 text-amber-500' : ''}`} />
            Key Moments
          </button>

          <button
            type="button"
            onClick={onToggleAutoScroll}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
              autoScroll
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            Auto-scroll
          </button>
        </div>
      </div>

      {/* Virtualized Transcript List */}
      <div ref={parentRef} className="flex-1 overflow-y-auto px-5 py-4 select-text">
        {blocks.length === 0 && !interimEvent ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-12">
            <div className="h-12 w-12 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-600 mb-3">
              <Mic className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              {searchQuery
                ? 'No matching transcript turns found'
                : isRecording
                  ? 'Listening & saving crash-safe local audio...'
                  : 'Ready to record or review this advisory board'}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
              {searchQuery
                ? 'Try another drug name, clinical term, or KOL name.'
                : 'Click Record above to stream live speech-to-text here. Click any speaker bubble (A, B, C...) at any time to label KOLs, pharma clients, and agency moderators.'}
            </p>
          </div>
        ) : (
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative'
            }}
          >
            {virtualizer.getVirtualItems().map((vRow) => {
              const block = blocks[vRow.index];
              const pillColor =
                (block.participantId
                  ? resolvedSpeakerColors.byParticipantId.get(block.participantId)
                  : undefined) ??
                resolvedSpeakerColors.byLabel.get(block.speakerLabel) ??
                getSpeakerColor(block.speakerLabel);
              const displaySpeaker = block.participantName
                ? block.participantName
                : `Speaker ${block.speakerLabel}`;

              const handleToggleBlockBookmark = async () => {
                if (block.isBookmarked) {
                  for (const id of block.turnIds) {
                    if (turnById.get(id)?.isBookmarked) {
                      await onToggleBookmark(id);
                    }
                  }
                } else {
                  await onToggleBookmark(block.primaryTurn.id);
                }
              };

              return (
                <div
                  key={block.id}
                  data-index={vRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vRow.start}px)`
                  }}
                  className="pb-3"
                >
                  <div
                    className={`group rounded-xl border px-4 py-3 transition-colors ${
                      block.isBookmarked
                        ? 'border-amber-200 bg-amber-50/35'
                        : 'border-slate-200/80 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => setEditingTurn(block.primaryTurn)}
                          title="Click to assign or rename speaker"
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white shadow-xs hover:opacity-90 transition-opacity cursor-pointer"
                          style={{ backgroundColor: pillColor }}
                        >
                          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/25 text-[10px] font-bold">
                            {block.speakerLabel}
                          </span>
                          <span className="truncate max-w-[200px]">{displaySpeaker}</span>
                        </button>

                        {block.participantRole && block.participantRole !== 'unknown' && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                            {block.participantRole}
                          </span>
                        )}

                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatDurationMs(block.startMs)}
                        </span>

                        {block.primaryTurn.slideNumber != null && (
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToSlide?.(block.primaryTurn.slideNumber!)
                            }
                            title={`Jump to Slide ${block.primaryTurn.slideNumber}`}
                            className="rounded-md bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 tabular-nums"
                          >
                            Slide {block.primaryTurn.slideNumber}
                          </button>
                        )}

                        {(() => {
                          const suggestion =
                            !block.participantId
                              ? introSuggestions.find(
                                  (s) => s.speakerLabel === block.speakerLabel
                                )
                              : undefined;
                          if (!suggestion) return null;
                          return (
                            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                              <Sparkles className="h-3 w-3 text-indigo-600" />
                              Is this {suggestion.suggestedName}?
                              <button
                                type="button"
                                onClick={() => void onConfirmIntro(suggestion)}
                                className="ml-0.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-700 inline-flex items-center gap-0.5"
                              >
                                <Check className="h-2.5 w-2.5" />
                                Yes, label
                              </button>
                              <button
                                type="button"
                                onClick={() => onDismissIntro(suggestion.speakerLabel)}
                                className="text-indigo-500 hover:text-indigo-900 px-0.5 font-semibold"
                              >
                                ×
                              </button>
                            </span>
                          );
                        })()}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleToggleBlockBookmark()}
                        title={block.isBookmarked ? 'Remove bookmark' : 'Bookmark key insight'}
                        className={`rounded-md p-1 transition-colors ${
                          block.isBookmarked
                            ? 'text-amber-500 hover:bg-amber-100'
                            : 'text-slate-300 opacity-0 group-hover:opacity-100 hover:bg-slate-100 hover:text-amber-500'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${block.isBookmarked ? 'fill-amber-400' : ''}`}
                        />
                      </button>
                    </div>

                    <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                      {block.text}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Interim Streaming Bar */}
      {interimEvent && (
        <div className="border-t border-indigo-200 bg-indigo-50/70 px-5 py-3">
          <div className="flex items-center gap-2 text-xs text-indigo-700 font-medium mb-1">
            <span className="h-2 w-2 rounded-full bg-indigo-600 animate-pulse" />
            <span>Live Speaker {interimEvent.speakerLabel}</span>
            <span className="text-indigo-400 tabular-nums">
              {formatDurationMs(interimEvent.startMs)}
            </span>
          </div>
          <p className="text-sm text-slate-700 italic">{interimEvent.text}</p>
        </div>
      )}

      {editingTurn && (
        <SpeakerPopover
          turn={editingTurn}
          participants={participants}
          otherLabels={allLabels.filter((l) => l !== editingTurn.speakerLabel)}
          voiceprint={meetingVoiceprints.find(
            (v) => v.speakerLabel === editingTurn.speakerLabel
          )}
          onClose={() => setEditingTurn(null)}
          onAssignExisting={async (speakerLabel, participantId) => {
            await onAssignSpeaker({ speakerLabel, participantId });
          }}
          onCreateAndAssign={async (speakerLabel, name, role, affiliation) => {
            await onAssignSpeaker({
              speakerLabel,
              newParticipant: { name, role, affiliation }
            });
          }}
          onMergeSpeakers={onMergeSpeakers}
          onSplitSingleTurn={onSplitTurnSpeaker}
          onSaveToLibrary={onSaveToLibrary}
        />
      )}
    </div>
  );
}
