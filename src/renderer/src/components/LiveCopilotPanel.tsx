import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  GitCompareArrows,
  Lightbulb,
  Loader2,
  MoreHorizontal,
  Presentation,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import { formatDurationMs } from '../../../shared/format';
import { DEFAULT_AGENT_SETTINGS, isLlmProviderReady } from '../../../shared/providers';
import type {
  BootstrapConfig,
  InsightCategory,
  LiveAgentStatusEvent,
  LiveInsight,
  Meeting,
  MeetingSlide,
  MemoryAtom,
  MemoryAtomStance,
  ProviderKeyStatus,
  TalkTimeSummary,
  TranscriptTurn
} from '../../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface LiveCopilotPanelProps {
  meeting: Meeting;
  turns: TranscriptTurn[];
  slides: MeetingSlide[];
  insights: LiveInsight[];
  memoryAtoms: MemoryAtom[];
  talkTime: TalkTimeSummary | null;
  agentStatus: LiveAgentStatusEvent | null;
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  onAnalyzeNow: () => Promise<void>;
  onResetAndReanalyze: () => Promise<void>;
  onDismissInsight: (insightId: string) => Promise<void>;
  onRestoreDismissed: () => Promise<void>;
  onJumpToSlide: (slideNumber: number) => void;
  onToggleCopilotEnabled: (enabled: boolean) => Promise<void>;
  onOpenCopilotSettings: () => void;
  onOpenSettingsProviders: () => void;
}

const CATEGORY_META: Record<
  InsightCategory,
  { label: string; cls: string; borderCls: string }
> = {
  contradiction: {
    label: 'Connection / Follow-Up',
    cls: 'bg-rose-50 text-rose-700 border-rose-200',
    borderCls: 'border-rose-200'
  },
  probe: {
    label: 'Probe Deeper',
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    borderCls: 'border-indigo-200'
  },
  balance: {
    label: 'Talk-Time Balance',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
    borderCls: 'border-amber-200'
  },
  slide_data: {
    label: 'Relevant Slide Data',
    cls: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    borderCls: 'border-cyan-200'
  },
  consensus: {
    label: 'Panel Alignment',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    borderCls: 'border-emerald-200'
  },
  risk: {
    label: 'Safety / Tolerability',
    cls: 'bg-orange-50 text-orange-800 border-orange-200',
    borderCls: 'border-orange-200'
  }
};

const STANCE_BADGE: Record<MemoryAtomStance, string> = {
  positive: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  negative: 'bg-rose-50 text-rose-700 border-rose-200',
  mixed: 'bg-amber-50 text-amber-800 border-amber-200',
  question: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  neutral: 'bg-slate-100 text-slate-600 border-slate-200'
};

function InsightSlideCard({
  slide,
  onJumpToSlide
}: {
  slide: MeetingSlide;
  onJumpToSlide: (slideNumber: number) => void;
}) {
  const [imgUrl, setImgUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!slide.imagePath) {
      setImgUrl(null);
      return;
    }
    void window.adboardApi
      .getSlideImageDataUrl(slide.imagePath)
      .then((url) => {
        if (!cancelled) setImgUrl(url);
      })
      .catch(() => {
        if (!cancelled) setImgUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slide.id, slide.imagePath]);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/90 p-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 text-[10px] font-semibold text-slate-700">
          <Presentation className="h-3 w-3 text-indigo-600 shrink-0" />
          <span className="truncate">
            Slide {slide.slideNumber}: {slide.title}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onJumpToSlide(slide.slideNumber)}
          className="text-[10px] font-semibold text-indigo-600 hover:underline shrink-0"
        >
          Open Slide
        </button>
      </div>
      {imgUrl && (
        <button
          type="button"
          onClick={() => onJumpToSlide(slide.slideNumber)}
          className="block w-full rounded overflow-hidden border border-slate-200 bg-white"
        >
          <img
            src={imgUrl}
            alt={`Slide ${slide.slideNumber}`}
            className="w-full max-h-28 object-contain mx-auto"
          />
        </button>
      )}
      {slide.summary.dataMetrics.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {slide.summary.dataMetrics.slice(0, 3).map((m, idx) => (
            <span
              key={idx}
              className="rounded bg-white border border-indigo-200 px-1.5 py-0.2 text-[10px] font-medium text-indigo-800"
            >
              {m}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function LiveCopilotPanel({
  meeting,
  turns,
  slides,
  insights,
  memoryAtoms,
  talkTime,
  agentStatus,
  config,
  keyStatuses,
  onAnalyzeNow,
  onResetAndReanalyze,
  onDismissInsight,
  onRestoreDismissed,
  onJumpToSlide,
  onToggleCopilotEnabled,
  onOpenCopilotSettings,
  onOpenSettingsProviders
}: LiveCopilotPanelProps) {
  const [filter, setFilter] = useState<'all' | 'probes' | 'balance' | 'slides'>('all');
  const [showLedger, setShowLedger] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const agentCfg = config.agent ?? DEFAULT_AGENT_SETTINGS;
  const hasLlmKey = isLlmProviderReady(config.activeLlm, config, keyStatuses);
  const isAnalyzing = agentStatus?.state === 'analyzing';

  const slideByNumber = new Map(slides.map((s) => [s.slideNumber, s]));

  const filteredInsights = insights.filter((ins) => {
    if (filter === 'all') return true;
    if (filter === 'probes') {
      return (
        ins.category === 'probe' ||
        ins.category === 'contradiction' ||
        ins.category === 'risk'
      );
    }
    if (filter === 'balance') return ins.category === 'balance';
    return ins.category === 'slide_data' || ins.category === 'consensus';
  });

  const kolSpeakers = (talkTime?.speakers ?? []).filter(
    (s) => s.kolSharePct > 0 || s.role === 'kol'
  );
  const allSpeakers = talkTime?.speakers ?? [];

  const handleCopyPrompt = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Fallback copy unavailable in headless environment
    }
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      await onResetAndReanalyze();
      setConfirmResetOpen(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Clean Copilot Control Strip */}
      <div className="border-b border-slate-200/80 bg-white px-3 py-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void onToggleCopilotEnabled(!agentCfg.enabled)}
            title="Turn automatic background moderation analysis on or off"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors cursor-pointer ${
              agentCfg.enabled
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Bot className="h-3 w-3" />
            {agentCfg.enabled ? 'Auto: On' : 'Auto: Off'}
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isAnalyzing || turns.length === 0}
              onClick={() => void onAnalyzeNow()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
            >
              {isAnalyzing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              {isAnalyzing ? 'Analyzing...' : 'Analyze Now'}
            </button>

            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                title="Copilot options"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 cursor-pointer"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenCopilotSettings();
                    }}
                    className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5 text-slate-400" />
                    <span>Copilot Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void onRestoreDismissed();
                    }}
                    className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-slate-400" />
                    <span>Restore Hidden Insights</span>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    disabled={isAnalyzing || turns.length === 0}
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmResetOpen(true);
                    }}
                    className="w-full text-left px-3 py-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40 flex items-center gap-2 cursor-pointer font-medium"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset &amp; Re-analyze All...</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {!hasLlmKey && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 flex items-center justify-between gap-2">
            <span>Add an AI key for live probe &amp; contradiction alerts.</span>
            <button
              type="button"
              onClick={onOpenSettingsProviders}
              className="font-semibold underline shrink-0"
            >
              Add Key
            </button>
          </div>
        )}

        {agentStatus?.state === 'error' && agentStatus.message && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
            {agentStatus.message}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* KOL Talk-Time Balance Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
              KOL Talk-Time Balance
            </div>
            {talkTime && talkTime.totalKolTalkMs > 0 && (
              <span className="text-[10px] text-slate-500 tabular-nums">
                {formatDurationMs(talkTime.totalKolTalkMs)} KOL total
              </span>
            )}
          </div>

          {allSpeakers.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              Talk-time balance appears here automatically once speaking begins.
            </p>
          ) : (
            <>
              {kolSpeakers.length > 0 &&
                talkTime &&
                talkTime.totalKolTalkMs > 0 && (
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                    {kolSpeakers
                      .filter((s) => s.kolSharePct > 0)
                      .map((s) => (
                        <div
                          key={s.name + s.speakerLabel}
                          title={`${s.name}: ${s.kolSharePct}%`}
                          style={{
                            width: `${s.kolSharePct}%`,
                            backgroundColor: s.color
                          }}
                          className="h-full transition-all duration-300"
                        />
                      ))}
                  </div>
                )}

              <div className="space-y-1.5">
                {allSpeakers.slice(0, 7).map((s) => {
                  const isDom =
                    talkTime?.dominantSpeakerLabel &&
                    (s.speakerLabel === talkTime.dominantSpeakerLabel ||
                      s.name === talkTime.dominantSpeakerLabel);
                  const pctDisplay = s.role === 'kol' ? s.kolSharePct : s.sharePct;
                  return (
                    <div
                      key={s.name + s.speakerLabel}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="font-medium text-slate-800 truncate">
                          {s.name}
                        </span>
                        <span className="rounded bg-slate-100 px-1 py-0.2 text-[9px] font-semibold uppercase text-slate-500 shrink-0">
                          {s.role === 'kol' ? 'KOL' : s.role}
                        </span>
                        {isDom && (
                          <span className="rounded bg-amber-100 px-1 py-0.2 text-[9px] font-semibold text-amber-800 shrink-0">
                            Leading
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-slate-600">
                        <span className="text-[10px] text-slate-400">
                          {formatDurationMs(s.talkMs)}
                        </span>
                        <span className="font-semibold w-8 text-right">
                          {pctDisplay}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {talkTime && talkTime.quietKolNames.length > 0 && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900">
                  <span className="font-semibold">Quiet KOLs: </span>
                  {talkTime.quietKolNames.slice(0, 3).join(', ')}
                </div>
              )}
            </>
          )}
        </div>

        {/* Clean Insights Filter Bar */}
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { id: 'all', label: `All (${insights.length})` },
              { id: 'probes', label: 'Probes' },
              { id: 'balance', label: 'Balance' },
              { id: 'slides', label: 'Slides & Data' }
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Live Copilot Alerts Feed */}
        {filteredInsights.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-5 text-center space-y-2">
            <div className="h-9 w-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
              <Lightbulb className="h-4 w-4" />
            </div>
            <div className="text-xs font-semibold text-slate-800">
              {turns.length === 0
                ? 'Listening for Moderator Opportunities'
                : 'No Active Alerts Right Now'}
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {turns.length === 0
                ? 'Start recording or upload an audio file. Copilot tracks every KOL’s viewpoints across the whole session, watches talk-time balance, and surfaces probe questions and relevant slide data.'
                : 'Click "Analyze Now" above to scan the latest conversation for cross-session probes, talk-time balance, and slide connections.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredInsights.map((ins) => {
              const meta = CATEGORY_META[ins.category] ?? CATEGORY_META.probe;
              const linkedSlide =
                ins.slideNumber != null
                  ? slideByNumber.get(ins.slideNumber) ?? null
                  : null;
              return (
                <div
                  key={ins.id}
                  className={`rounded-xl border bg-white p-3 space-y-2 shadow-2xs ${meta.borderCls}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}
                      >
                        {ins.category === 'contradiction' && (
                          <GitCompareArrows className="h-3 w-3" />
                        )}
                        {ins.category === 'risk' && (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {ins.category === 'balance' && <Users className="h-3 w-3" />}
                        {ins.category === 'slide_data' && (
                          <Presentation className="h-3 w-3" />
                        )}
                        {(ins.category === 'probe' ||
                          ins.category === 'consensus') && (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {formatDurationMs(ins.timestampMs)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onDismissInsight(ins.id)}
                      title="Hide this insight"
                      className="text-slate-300 hover:text-slate-600 p-0.5 shrink-0 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="text-xs font-semibold text-slate-900 leading-snug">
                    {ins.title}
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {ins.body}
                  </p>

                  {ins.suggestedPrompt && (
                    <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/70 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">
                          Suggested Moderator Question
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyPrompt(ins.id, ins.suggestedPrompt)
                          }
                          className="inline-flex items-center gap-1 rounded bg-white border border-indigo-200 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                        >
                          {copiedId === ins.id ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] font-medium text-indigo-950 leading-snug select-text">
                        {ins.suggestedPrompt}
                      </p>
                    </div>
                  )}

                  {linkedSlide && (
                    <InsightSlideCard
                      slide={linkedSlide}
                      onJumpToSlide={onJumpToSlide}
                    />
                  )}

                  {ins.evidence.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {ins.evidence.slice(0, 3).map((ev, idx) => (
                        <span
                          key={idx}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 truncate max-w-full"
                        >
                          {ev}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Collapsible Per-KOL Background Memory Ledger */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLedger((s) => !s)}
            className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              {showLedger ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
              )}
              Tracked KOL Stances ({memoryAtoms.length})
            </span>
            <span className="text-[10px] font-normal text-slate-400">
              {meeting.activeSlideNumber
                ? `Slide ${meeting.activeSlideNumber}`
                : 'Session Memory'}
            </span>
          </button>

          {showLedger && (
            <div className="border-t border-slate-100 p-2.5 space-y-2 max-h-64 overflow-y-auto">
              {memoryAtoms.length === 0 ? (
                <p className="text-[11px] text-slate-500 px-1">
                  As Copilot analyzes speech, key KOL claims and drug/safety stances are logged here so connections can be flagged hours later.
                </p>
              ) : (
                memoryAtoms
                  .slice()
                  .reverse()
                  .map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-2 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-slate-900 truncate">
                          {m.speakerName || `Speaker ${m.speakerLabel}`}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`rounded-full border px-1.5 py-0.2 text-[9px] font-semibold uppercase ${
                              STANCE_BADGE[m.stance] ?? STANCE_BADGE.neutral
                            }`}
                          >
                            {m.stance}
                          </span>
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            {formatDurationMs(m.timestampMs)}
                          </span>
                        </div>
                      </div>
                      {m.entity && (
                        <span className="inline-block rounded bg-white border border-slate-200 px-1.5 py-0.2 text-[10px] font-medium text-indigo-700">
                          {m.entity}
                        </span>
                      )}
                      <p className="text-slate-600 leading-snug">{m.claim}</p>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset & re-analyze this entire session?"
        description="This clears existing Copilot alerts and tracked KOL memory entries for this advisory board, then re-scans the full transcript from the start using your active AI key."
        confirmLabel="Reset & Re-analyze"
        tone="danger"
        busy={resetting}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={handleConfirmReset}
      />
    </div>
  );
}
