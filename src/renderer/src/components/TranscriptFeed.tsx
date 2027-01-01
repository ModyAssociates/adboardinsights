import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownToLine,
  Check,
  Mic,
  Presentation,
  Search,
  Sparkles,
  Star,
  X
} from 'lucide-react';
import {
  formatDurationMs,
  getSpeakerBadgeStyle,
  getSpeakerColor,
  pickDistinctSpeakerColor
} from '../../../shared/format';
import { groupConsecutiveTurns } from '../../../shared/transcript-utils';
import type {
  InterimTranscriptEvent,
  IntroSuggestionEvent,
  MeetingSlide,
  MeetingVoiceprint,
  Participant,
  ParticipantRole,
  TranscriptTurn
} from '../../../shared/types';
import { SpeakerPopover } from './SpeakerPopover';

interface TranscriptFeedProps {
  turns: TranscriptTurn[];
  participants: Participant[];
  slides: MeetingSlide[];
  meetingVoiceprints: MeetingVoiceprint[];
  introSuggestions: IntroSuggestionEvent[];
  interimEvent: InterimTranscriptEvent | null;
  searchQuery: string;
  bookmarkedOnly: boolean;
  autoScroll: boolean;
  isRecording: boolean;
  hasFloatingDock?: boolean;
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
  slides,
  meetingVoiceprints,
  introSuggestions,
  interimEvent,
  searchQuery,
  bookmarkedOnly,
  autoScroll,
  isRecording,
  hasFloatingDock = false,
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [editingTurn, setEditingTurn] = useState<TranscriptTurn | null>(null);
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    const syncDark = () =>
      setIsDark(document.documentElement.classList.contains('dark'));
    syncDark();
    const observer = new MutationObserver(syncDark);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class']
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onFocusSearch = () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener('adboard:focus-search', onFocusSearch);
    return () => window.removeEventListener('adboard:focus-search', onFocusSearch);
  }, []);

  const visibleTurns = useMemo(() => {
    if (!bookmarkedOnly) return turns;
    return turns.filter((t) => t.isBookmarked);
  }, [turns, bookmarkedOnly]);

  const blocks = useMemo(() => groupConsecutiveTurns(visibleTurns), [visibleTurns]);

  const slideTitleByNumber = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of slides) {
      map.set(s.slideNumber, s.title);
    }
    return map;
  }, [slides]);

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
      const candidate =
        p.color && !used.has(p.color.toUpperCase())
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
    estimateSize: () => 104,
    paddingEnd: hasFloatingDock ? 104 : 24,
    overscan: 12
  });

  useEffect(() => {
    if (autoScroll && blocks.length > 0) {
      virtualizer.scrollToIndex(blocks.length - 1, { align: 'end' });
    }
  }, [
    autoScroll,
    blocks.length,
    blocks[blocks.length - 1]?.text.length,
    interimEvent?.text,
    virtualizer
  ]);

  return (
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* Compact Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-5 py-2.5 bg-white">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search transcript or speaker name..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50/80 pl-8 pr-8 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-400 focus:outline-hidden"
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
          <span className="text-[11px] text-slate-500 tabular-nums mr-1">
            {blocks.length} {blocks.length === 1 ? 'paragraph' : 'paragraphs'}
          </span>

          <button
            type="button"
            onClick={onToggleBookmarkedOnly}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
              bookmarkedOnly
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${
                bookmarkedOnly ? 'fill-amber-400 text-amber-500' : ''
              }`}
            />
            Key Moments
          </button>

          <button
            type="button"
            onClick={onToggleAutoScroll}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
              autoScroll
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            Auto-scroll
          </button>
        </div>
      </div>

      {/* Editorial Transcript Stream */}
      <div ref={parentRef} className="flex-1 overflow-y-auto px-6 py-4 select-text">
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
                : 'Click Record Live below to stream speech-to-text here. Click any speaker bubble (A, B, C...) at any time to label KOLs, pharma clients, and agency moderators.'}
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
              const prevBlock = vRow.index > 0 ? blocks[vRow.index - 1] : null;
              const currentSlideNum = block.primaryTurn.slideNumber;
              const showSlideDivider =
                currentSlideNum != null &&
                (vRow.index === 0 ||
                  prevBlock?.primaryTurn.slideNumber !== currentSlideNum);
              const slideTitle =
                currentSlideNum != null
                  ? slideTitleByNumber.get(currentSlideNum)
                  : undefined;

              const pillColor =
                (block.participantId
                  ? resolvedSpeakerColors.byParticipantId.get(block.participantId)
                  : undefined) ??
                resolvedSpeakerColors.byLabel.get(block.speakerLabel) ??
                getSpeakerColor(block.speakerLabel);
              const badgeStyle = getSpeakerBadgeStyle(pillColor, isDark);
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
                >
                  <div className="max-w-3xl mx-auto">
                    {showSlideDivider && currentSlideNum != null && (
                      <div className="flex items-center gap-3 pt-3 pb-2">
                        <div className="h-px flex-1 bg-slate-200/80" />
                        <button
                          type="button"
                          onClick={() => onJumpToSlide?.(currentSlideNum)}
                          title={`Open Slide ${currentSlideNum}`}
                          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 hover:bg-indigo-50 border border-slate-200/90 hover:border-indigo-200 px-3 py-0.5 text-[11px] font-medium text-slate-600 hover:text-indigo-700 transition-colors cursor-pointer max-w-md"
                        >
                          <Presentation className="h-3 w-3 text-indigo-600 shrink-0" />
                          <span className="truncate">
                            Slide {currentSlideNum}
                            {slideTitle ? ` · ${slideTitle}` : ''}
                          </span>
                        </button>
                        <div className="h-px flex-1 bg-slate-200/80" />
                      </div>
                    )}

                    <div
                      className={`group rounded-xl px-4 py-3.5 transition-colors border-b border-slate-100 ${
                        block.isBookmarked
                          ? 'border-l-2 border-l-amber-400 bg-amber-50/45 hover:bg-amber-50/70'
                          : 'hover:bg-slate-50/85'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setEditingTurn(block.primaryTurn)}
                            title="Click to assign or rename speaker"
                            className="inline-flex items-center gap-1.5 rounded-full border pl-1 pr-2.5 py-0.5 text-xs font-semibold hover:opacity-85 transition-opacity cursor-pointer"
                            style={{
                              backgroundColor: badgeStyle.bg,
                              borderColor: badgeStyle.border,
                              color: badgeStyle.text
                            }}
                          >
                            <span
                              className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full text-[10px] font-bold text-white shrink-0"
                              style={{ backgroundColor: badgeStyle.dot }}
                            >
                              {block.speakerLabel}
                            </span>
                            <span className="truncate max-w-[200px]">
                              {displaySpeaker}
                            </span>
                          </button>

                          {block.participantRole &&
                            block.participantRole !== 'unknown' && (
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                {block.participantRole}
                              </span>
                            )}

                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formatDurationMs(block.startMs)}
                          </span>

                          {(() => {
                            const suggestion = !block.participantId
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
                                  className="ml-0.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-700 inline-flex items-center gap-0.5"
                                >
                                  <Check className="h-2.5 w-2.5" />
                                  Yes, label
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onDismissIntro(suggestion.speakerLabel)
                                  }
                                  className="text-indigo-600 hover:text-indigo-900 px-0.5 font-semibold"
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
                          title={
                            block.isBookmarked
                              ? 'Remove bookmark'
                              : 'Bookmark key moment'
                          }
                          className={`rounded-md p-1 transition-colors cursor-pointer ${
                            block.isBookmarked
                              ? 'text-amber-500 hover:bg-amber-100'
                              : 'text-slate-300 opacity-0 group-hover:opacity-100 hover:bg-slate-100 hover:text-amber-500'
                          }`}
                        >
                          <Star
                            className={`h-4 w-4 ${
                              block.isBookmarked ? 'fill-amber-400' : ''
                            }`}
                          />
                        </button>
                      </div>

                      <p className="text-[14.5px] leading-[1.68] text-slate-800 whitespace-pre-wrap">
                        {block.text}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Interim Streaming Bar */}
      {interimEvent && (
        <div
          className={`border-t border-indigo-200/80 bg-indigo-50/75 px-6 py-2.5 ${
            hasFloatingDock ? 'pb-20' : ''
          }`}
        >
          <div className="max-w-3xl mx-auto">
            <div className="flex items-center gap-2 text-xs text-indigo-700 font-medium mb-1">
              <span className="h-2 w-2 rounded-full bg-indigo-600 animate-pulse" />
              <span>Live Speaker {interimEvent.speakerLabel}</span>
              <span className="text-indigo-500 tabular-nums">
                {formatDurationMs(interimEvent.startMs)}
              </span>
            </div>
            <p className="text-sm text-slate-700 italic">{interimEvent.text}</p>
          </div>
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
