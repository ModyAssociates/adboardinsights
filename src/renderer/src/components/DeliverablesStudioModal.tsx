import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  FileDown,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  Palette,
  Presentation,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserX,
  X
} from 'lucide-react';
import { formatDurationMs } from '../../../shared/format';
import { LLM_PROVIDER_OPTIONS, isLlmProviderReady } from '../../../shared/providers';
import type {
  BootstrapConfig,
  BrandKit,
  DeliverableExportRecord,
  ExecutiveSummaryData,
  ExecutiveTakeaway,
  LlmProviderId,
  Meeting,
  MeetingDocument,
  MeetingSlide,
  Participant,
  ProviderKeyStatus,
  StoredMeetingSummary,
  StrategicRecommendation,
  SummaryProgressEvent,
  TalkTimeSummary,
  UpsertBrandKitInput
} from '../../../shared/types';

interface DeliverablesStudioModalProps {
  meeting: Meeting;
  participants: Participant[];
  turnCount: number;
  slides: MeetingSlide[];
  documents: MeetingDocument[];
  talkTime: TalkTimeSummary | null;
  storedSummary: StoredMeetingSummary | null;
  deliverables: DeliverableExportRecord[];
  brandKits: BrandKit[];
  summaryProgress: SummaryProgressEvent | null;
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  onGenerateSummary: (options?: {
    anonymizeKols?: boolean;
    providerOverride?: LlmProviderId;
  }) => Promise<StoredMeetingSummary | null>;
  onSaveSummary: (
    summary: ExecutiveSummaryData,
    anonymizeKols: boolean
  ) => Promise<void>;
  onExportReport: (
    format: 'docx' | 'md',
    anonymizeKols: boolean
  ) => Promise<{ filePath: string; fileName: string } | null>;
  onExportPptx: (payload: {
    brandKitId: string;
    anonymizeKols: boolean;
    includeTalkTimeChart?: boolean;
    includeSlideVisuals?: boolean;
    includeQuotesAppendix?: boolean;
  }) => Promise<{ filePath: string; fileName: string; slideCount: number } | null>;
  onUpsertBrandKit: (input: UpsertBrandKitInput) => Promise<void>;
  onOpenBrandKitsSettings: () => void;
  onClose: () => void;
}

const PRIORITY_CYCLE: ExecutiveTakeaway['priority'][] = ['high', 'medium', 'info'];

export function DeliverablesStudioModal({
  meeting,
  participants,
  turnCount,
  documents,
  talkTime,
  storedSummary,
  deliverables,
  brandKits,
  summaryProgress,
  config,
  keyStatuses,
  onGenerateSummary,
  onSaveSummary,
  onExportReport,
  onExportPptx,
  onUpsertBrandKit,
  onOpenBrandKitsSettings,
  onClose
}: DeliverablesStudioModalProps) {
  const [selectedLlm, setSelectedLlm] = useState<LlmProviderId>(config.activeLlm);
  const [selectedKitId, setSelectedKitId] = useState<string>(
    () =>
      brandKits.find((k) => k.isDefault)?.id ?? brandKits[0]?.id ?? 'brand-exec-navy'
  );
  const [anonymizeKols, setAnonymizeKols] = useState<boolean>(
    storedSummary?.anonymizeKols ?? false
  );
  const [includeTalkTimeChart, setIncludeTalkTimeChart] = useState(true);
  const [includeSlideVisuals, setIncludeSlideVisuals] = useState(true);
  const [includeQuotesAppendix, setIncludeQuotesAppendix] = useState(true);

  const [draftHeadline, setDraftHeadline] = useState(
    storedSummary?.summary.headline ?? ''
  );
  const [draftOverview, setDraftOverview] = useState(
    storedSummary?.summary.executiveOverview ?? ''
  );
  const [draftTakeaways, setDraftTakeaways] = useState<ExecutiveTakeaway[]>(
    storedSummary?.summary.keyTakeaways ?? []
  );
  const [draftRecs, setDraftRecs] = useState<StrategicRecommendation[]>(
    storedSummary?.summary.strategicRecommendations ?? []
  );

  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [matchingDeckTheme, setMatchingDeckTheme] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [notice, setNotice] = useState<{ message: string; filePath?: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const lastLoadedUpdatedAt = useRef<string | undefined>(storedSummary?.updatedAt);

  useEffect(() => {
    if (storedSummary && storedSummary.updatedAt !== lastLoadedUpdatedAt.current) {
      lastLoadedUpdatedAt.current = storedSummary.updatedAt;
      setDraftHeadline(storedSummary.summary.headline);
      setDraftOverview(storedSummary.summary.executiveOverview);
      setDraftTakeaways(storedSummary.summary.keyTakeaways);
      setDraftRecs(storedSummary.summary.strategicRecommendations);
      setAnonymizeKols(storedSummary.anonymizeKols);
    }
  }, [storedSummary]);

  useEffect(() => {
    if (brandKits.length > 0 && !brandKits.some((k) => k.id === selectedKitId)) {
      setSelectedKitId(brandKits.find((k) => k.isDefault)?.id ?? brandKits[0].id);
    }
  }, [brandKits, selectedKitId]);

  const hasLlmKey = isLlmProviderReady(selectedLlm, config, keyStatuses);
  const currentSummary = storedSummary?.summary ?? null;
  const activeKit =
    brandKits.find((k) => k.id === selectedKitId) ?? brandKits[0] ?? null;

  const isProgressBusy =
    summaryProgress &&
    summaryProgress.meetingId === meeting.id &&
    summaryProgress.stage !== 'completed' &&
    summaryProgress.stage !== 'error';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !generating && !exporting && !isProgressBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [generating, exporting, isProgressBusy, onClose]);

  const buildUpdatedSummary = (
    overrideAnon?: boolean,
    overrideTakeaways?: ExecutiveTakeaway[],
    overrideRecs?: StrategicRecommendation[]
  ): ExecutiveSummaryData | null => {
    if (!currentSummary) return null;
    void overrideAnon;
    return {
      ...currentSummary,
      headline: draftHeadline.trim() || currentSummary.headline,
      executiveOverview:
        draftOverview.trim() || currentSummary.executiveOverview,
      keyTakeaways: overrideTakeaways ?? draftTakeaways,
      strategicRecommendations: overrideRecs ?? draftRecs
    };
  };

  const hasUnsavedDraft = (
    nextSummary: ExecutiveSummaryData,
    nextAnon: boolean
  ): boolean => {
    if (!storedSummary) return false;
    const orig = storedSummary.summary;
    return (
      nextSummary.headline !== orig.headline ||
      nextSummary.executiveOverview !== orig.executiveOverview ||
      JSON.stringify(nextSummary.keyTakeaways) !==
        JSON.stringify(orig.keyTakeaways) ||
      JSON.stringify(nextSummary.strategicRecommendations) !==
        JSON.stringify(orig.strategicRecommendations) ||
      nextAnon !== storedSummary.anonymizeKols
    );
  };

  const persistEdits = async (opts?: {
    anonymize?: boolean;
    takeaways?: ExecutiveTakeaway[];
    recs?: StrategicRecommendation[];
  }) => {
    const nextAnon = opts?.anonymize ?? anonymizeKols;
    const nextSummary = buildUpdatedSummary(
      nextAnon,
      opts?.takeaways,
      opts?.recs
    );
    if (!nextSummary || !hasUnsavedDraft(nextSummary, nextAnon)) return;

    setSaveState('saving');
    setError(null);
    try {
      await onSaveSummary(nextSummary, nextAnon);
      setSaveState('saved');
    } catch (err) {
      setSaveState('idle');
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGenerate = async () => {
    setError(null);
    setNotice(null);
    setGenerating(true);
    setSaveState('idle');
    try {
      const res = await onGenerateSummary({
        anonymizeKols,
        providerOverride: selectedLlm
      });
      if (res) {
        lastLoadedUpdatedAt.current = res.updatedAt;
        setDraftHeadline(res.summary.headline);
        setDraftOverview(res.summary.executiveOverview);
        setDraftTakeaways(res.summary.keyTakeaways);
        setDraftRecs(res.summary.strategicRecommendations);
        setNotice({
          message: res.summary.llmUsed
            ? `Executive Summary generated with ${res.summary.provider.toUpperCase()} (${res.summary.keyQuotes.filter((q) => q.verified).length} verified verbatim quotes).`
            : 'Offline structured summary generated from transcript, Copilot ledger & slides.'
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  };

  const hasPptxDeck = documents.some((d) => d.fileType === 'pptx');

  const handleMatchDeckTheme = async () => {
    setMatchingDeckTheme(true);
    setError(null);
    try {
      const res = await window.adboardApi.extractBrandKitFromPptx({
        meetingId: meeting.id
      });
      if (res.canceled || !res.draft) return;
      const existing = brandKits.find(
        (k) => k.name.toLowerCase() === res.draft!.name.toLowerCase()
      );
      const targetId = existing?.id ?? crypto.randomUUID();
      await onUpsertBrandKit({
        ...res.draft,
        id: targetId
      });
      setSelectedKitId(targetId);
      setNotice({
        message: `Matched Brand Kit "${res.draft.name}" (${res.draft.fontFace}) from ${res.sourceFileName}.`
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMatchingDeckTheme(false);
    }
  };

  const handleBuildPptx = async () => {
    if (!currentSummary) return;
    setExporting(true);
    setError(null);
    try {
      await persistEdits();
      const built = await onExportPptx({
        brandKitId: selectedKitId,
        anonymizeKols,
        includeTalkTimeChart,
        includeSlideVisuals,
        includeQuotesAppendix
      });
      if (built) {
        setNotice({
          message: `Built client-ready PowerPoint deck (${built.slideCount} slides): ${built.fileName}`,
          filePath: built.filePath
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleExportReport = async (format: 'docx' | 'md') => {
    if (!currentSummary) return;
    setExporting(true);
    setError(null);
    try {
      await persistEdits();
      const res = await onExportReport(format, anonymizeKols);
      if (res) {
        setNotice({
          message: `Exported ${res.fileName} to your local Exports folder.`,
          filePath: res.filePath
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const deckOutline = useMemo(() => {
    if (!currentSummary) return [];
    const items: string[] = [
      `Title Slide (${meeting.clientName || meeting.title})`,
      'Executive Overview & Key Takeaways'
    ];
    if (includeTalkTimeChart && (talkTime?.speakers.length ?? 0) > 0) {
      items.push('KOL Engagement & Talk-Time Balance');
    }
    for (const th of currentSummary.clinicalThemes.slice(0, 5)) {
      items.push(`Theme: ${th.theme}`);
    }
    if (
      currentSummary.consensusPoints.length > 0 ||
      currentSummary.divergencePoints.length > 0
    ) {
      items.push('Panel Consensus vs. Divergence');
    }
    if (currentSummary.safetyAndBarriers.length > 0) {
      items.push('Safety, Tolerability & Access Barriers');
    }
    if (draftRecs.length > 0) {
      items.push('Strategic Recommendations & Next Steps');
    }
    if (includeQuotesAppendix && currentSummary.keyQuotes.length > 0) {
      items.push('Appendix: Verified Verbatim KOL Quotes');
    }
    return items;
  }, [
    currentSummary,
    meeting.clientName,
    meeting.title,
    includeTalkTimeChart,
    talkTime,
    draftRecs.length,
    includeQuotesAppendix
  ]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-6xl h-[90vh] rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-3.5 bg-slate-50/90">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Presentation className="h-4 w-4 text-indigo-600" />
              Executive Summary &amp; Deliverables Studio
            </h2>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {meeting.title} · {turnCount} transcript segments ·{' '}
              {participants.length} panel participants
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {currentSummary && (
              <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                {saveState === 'saving' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-indigo-600" />
                    Saving edits...
                  </>
                ) : saveState === 'saved' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    All edits saved locally
                  </>
                ) : (
                  'Edits auto-save on blur'
                )}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Two-Column Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Control Rail */}
          <aside className="w-80 shrink-0 border-r border-slate-200 bg-slate-50/70 p-4 overflow-y-auto space-y-4">
            {/* Step 1: Summary Synthesis */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                1. Generate Executive Summary
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  AI Model (uses your local key)
                </label>
                <select
                  value={selectedLlm}
                  onChange={(e) => setSelectedLlm(e.target.value as LlmProviderId)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {LLM_PROVIDER_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {!hasLlmKey && (
                  <p className="mt-1 text-[10px] text-amber-700">
                    No key configured for {selectedLlm}; will generate structured offline draft.
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={generating || Boolean(isProgressBusy)}
                onClick={() => void handleGenerate()}
                className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                  currentSummary
                    ? 'border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                }`}
              >
                {generating || isProgressBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating || isProgressBusy
                  ? 'Synthesizing...'
                  : currentSummary
                    ? 'Regenerate Summary'
                    : 'Generate Executive Summary'}
              </button>

              {(generating || isProgressBusy) && summaryProgress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-indigo-700 font-medium">
                    <span className="truncate">{summaryProgress.message}</span>
                    <span className="tabular-nums ml-1">
                      {summaryProgress.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-indigo-100 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all"
                      style={{ width: `${summaryProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Compliance & Branded PPTX Studio */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  2. Build Client Deliverables
                </span>
                <button
                  type="button"
                  onClick={onOpenBrandKitsSettings}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  <Palette className="h-3 w-3" />
                  Brand Kits
                </button>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 cursor-pointer">
                <div className="flex items-center gap-2 min-w-0">
                  <UserX className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                  <div>
                    <div className="text-[11px] font-semibold text-slate-800">
                      Anonymize KOL Names
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Exports as KOL 1, KOL 2...
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={anonymizeKols}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAnonymizeKols(checked);
                    void persistEdits({ anonymize: checked });
                  }}
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-medium text-slate-600">
                    Brand Kit Theme
                  </label>
                  {hasPptxDeck && (
                    <button
                      type="button"
                      disabled={matchingDeckTheme}
                      onClick={() => void handleMatchDeckTheme()}
                      title="Extract client colors and font automatically from your uploaded .pptx deck"
                      className="text-[11px] font-semibold text-indigo-600 hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {matchingDeckTheme ? 'Matching...' : 'Match Deck Theme'}
                    </button>
                  )}
                </div>
                <select
                  value={selectedKitId}
                  onChange={(e) => setSelectedKitId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {brandKits.map((kit) => (
                    <option key={kit.id} value={kit.id}>
                      {kit.name}
                    </option>
                  ))}
                </select>
                {activeKit && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                    <span
                      className="h-3 w-3 rounded border border-slate-300"
                      style={{ backgroundColor: activeKit.primaryColor }}
                    />
                    <span
                      className="h-3 w-3 rounded border border-slate-300"
                      style={{ backgroundColor: activeKit.accentColor }}
                    />
                    <span className="truncate">
                      {activeKit.fontFace} · {activeKit.agencyName || 'Custom Theme'}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 text-[11px] text-slate-700 pt-0.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeTalkTimeChart}
                    onChange={(e) => setIncludeTalkTimeChart(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-indigo-600"
                  />
                  Include KOL Talk-Time chart slide
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSlideVisuals}
                    onChange={(e) => setIncludeSlideVisuals(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-indigo-600"
                  />
                  Embed referenced AdBoard visuals
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeQuotesAppendix}
                    onChange={(e) => setIncludeQuotesAppendix(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-indigo-600"
                  />
                  Include verified quotes appendix slide
                </label>
              </div>

              {/* Deck Slide Outline Preview */}
              {deckOutline.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/90 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3 w-3 text-indigo-600" />
                      Deck Outline
                    </span>
                    <span className="tabular-nums text-indigo-700">
                      {deckOutline.length} slides
                    </span>
                  </div>
                  <ol className="space-y-0.5 text-[10.5px] text-slate-600 max-h-36 overflow-y-auto pr-1">
                    {deckOutline.map((label, idx) => (
                      <li key={idx} className="truncate">
                        <span className="font-mono text-[10px] text-slate-400 mr-1.5">
                          {idx + 1}.
                        </span>
                        {label}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <button
                type="button"
                disabled={!currentSummary || exporting}
                onClick={() => void handleBuildPptx()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45 shadow-xs cursor-pointer"
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Presentation className="h-3.5 w-3.5" />
                )}
                Build Branded PowerPoint (.pptx)
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!currentSummary || exporting}
                  onClick={() => void handleExportReport('docx')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                >
                  <FileDown className="h-3.5 w-3.5 text-indigo-600" />
                  Word (.docx)
                </button>
                <button
                  type="button"
                  disabled={!currentSummary || exporting}
                  onClick={() => void handleExportReport('md')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-slate-600" />
                  Report (.md)
                </button>
              </div>
            </div>

            {/* Exported Deliverables History */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Saved Deliverables ({deliverables.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void window.adboardApi.openMeetingFolder(meeting.id, 'outputs')
                  }
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 hover:underline cursor-pointer"
                >
                  <FolderOpen className="h-3 w-3" />
                  Exports Folder
                </button>
              </div>
              {deliverables.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  PowerPoint decks and Word summaries built here are saved in your local Exports folder.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {deliverables.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] space-y-1"
                    >
                      <div
                        className="font-medium text-slate-900 truncate"
                        title={d.fileName}
                      >
                        {d.fileName}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>
                          {d.kind.toUpperCase()}
                          {d.anonymized ? ' · Anonymized' : ''}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void window.adboardApi.openDeliverableFile(d.filePath)
                            }
                            className="font-semibold text-indigo-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            Open
                            <ExternalLink className="h-2.5 w-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void window.adboardApi.revealFileInFolder(d.filePath)
                            }
                            className="font-medium text-slate-600 hover:underline cursor-pointer"
                          >
                            Reveal
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* Right Summary Review & Inline Edit Area */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-white">
            {notice && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{notice.message}</span>
                </div>
                {notice.filePath && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void window.adboardApi.openDeliverableFile(notice.filePath!)
                      }
                      className="rounded-md bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      Open File
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void window.adboardApi.revealFileInFolder(notice.filePath!)
                      }
                      className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      Show in Folder
                    </button>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
                {error}
              </div>
            )}

            {!currentSummary ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-12 space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Ready to Synthesize Executive Deliverables
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Click <strong>Generate Executive Summary</strong> on the left. Every verbatim KOL quote is verified directly against the local transcript with exact timestamps before building your branded PowerPoint deck or Word report.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Inline-Editable Headline & Executive Overview */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Executive Headline &amp; Overview
                    </span>
                    {anonymizeKols && (
                      <span className="text-[11px] font-medium text-indigo-700">
                        KOL anonymization active on export
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={draftHeadline}
                    onChange={(e) => setDraftHeadline(e.target.value)}
                    onBlur={() => void persistEdits()}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                  />
                  <textarea
                    rows={4}
                    value={draftOverview}
                    onChange={(e) => setDraftOverview(e.target.value)}
                    onBlur={() => void persistEdits()}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-hidden"
                  />
                </div>

                {/* Inline-Editable Key Takeaways */}
                {draftTakeaways.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Key Takeaways ({draftTakeaways.length})
                      </h3>
                      <span className="text-[10px] text-slate-400">
                        Click text to edit · Click badge to cycle priority
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {draftTakeaways.map((tk, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={tk.title}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftTakeaways((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, title: val } : item
                                  )
                                );
                              }}
                              onBlur={() => void persistEdits()}
                              className="flex-1 min-w-0 rounded border border-transparent hover:border-slate-200 focus:border-indigo-400 bg-transparent px-1 py-0.5 text-xs font-semibold text-slate-900 focus:outline-hidden"
                            />
                            <button
                              type="button"
                              title="Click to change priority"
                              onClick={() => {
                                const nextPriority =
                                  PRIORITY_CYCLE[
                                    (PRIORITY_CYCLE.indexOf(tk.priority) + 1) %
                                      PRIORITY_CYCLE.length
                                  ];
                                const updated = draftTakeaways.map((item, i) =>
                                  i === idx
                                    ? { ...item, priority: nextPriority }
                                    : item
                                );
                                setDraftTakeaways(updated);
                                void persistEdits({ takeaways: updated });
                              }}
                              className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase shrink-0 cursor-pointer transition-opacity hover:opacity-80 ${
                                tk.priority === 'high'
                                  ? 'bg-rose-50 text-rose-700'
                                  : tk.priority === 'medium'
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {tk.priority}
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={tk.detail}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftTakeaways((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, detail: val } : item
                                )
                              );
                            }}
                            onBlur={() => void persistEdits()}
                            className="w-full rounded border border-transparent hover:border-slate-200 focus:border-indigo-400 bg-transparent px-1 py-0.5 text-[11px] text-slate-600 leading-relaxed focus:outline-hidden resize-none"
                          />
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Clinical Themes & Verified Quotes */}
                {currentSummary.clinicalThemes.length > 0 && (
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Clinical Themes &amp; Verified KOL Quotes
                    </h3>
                    <div className="space-y-3">
                      {currentSummary.clinicalThemes.map((th, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-slate-900">
                              {th.theme}
                            </h4>
                            <div className="flex items-center gap-1.5">
                              {th.slideRef != null && (
                                <span className="rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  Deck Slide {th.slideRef}
                                </span>
                              )}
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                                {th.consensusLevel} consensus
                              </span>
                            </div>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {th.summary}
                          </p>
                          {th.supportingPoints.length > 0 && (
                            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600">
                              {th.supportingPoints.map((pt, pIdx) => (
                                <li key={pIdx}>{pt}</li>
                              ))}
                            </ul>
                          )}
                          {th.quotes.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {th.quotes.map((q, qIdx) => (
                                <div
                                  key={qIdx}
                                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1"
                                >
                                  <div className="italic text-slate-800">
                                    &ldquo;{q.quote}&rdquo;
                                  </div>
                                  <div className="flex items-center justify-between text-[10px]">
                                    <span className="font-semibold text-slate-700">
                                      — {q.speakerName} ·{' '}
                                      {formatDurationMs(q.timestampMs)}
                                    </span>
                                    {q.verified ? (
                                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                        <ShieldCheck className="h-3 w-3" />
                                        Verified in Transcript
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                        <ShieldAlert className="h-3 w-3" />
                                        Paraphrased / Unverified
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Consensus & Divergence */}
                {(currentSummary.consensusPoints.length > 0 ||
                  currentSummary.divergencePoints.length > 0) && (
                  <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2">
                      <h4 className="text-xs font-semibold text-emerald-900">
                        Areas of Consensus
                      </h4>
                      <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                        {currentSummary.consensusPoints.map((c, idx) => (
                          <li key={idx}>{c}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2">
                      <h4 className="text-xs font-semibold text-amber-900">
                        Areas of Divergence
                      </h4>
                      {currentSummary.divergencePoints.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No major clinical divergence recorded.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-slate-700">
                          {currentSummary.divergencePoints.map((d, idx) => (
                            <li key={idx}>
                              <strong>{d.topic}:</strong> {d.viewA} vs. {d.viewB}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>
                )}

                {/* Inline-Editable Strategic Recommendations */}
                {draftRecs.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Strategic Recommendations ({draftRecs.length})
                      </h3>
                      <span className="text-[10px] text-slate-400">
                        Click any cell to edit before exporting
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-100 text-[10px] uppercase text-slate-600">
                          <tr>
                            <th className="px-3 py-2">Action</th>
                            <th className="px-3 py-2">Rationale</th>
                            <th className="px-3 py-2 w-32">Owner</th>
                            <th className="px-3 py-2 w-28">Timeframe</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {draftRecs.map((r, idx) => (
                            <tr key={idx}>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={r.action}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftRecs((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, action: val } : item
                                      )
                                    );
                                  }}
                                  onBlur={() => void persistEdits()}
                                  className="w-full rounded border border-transparent hover:border-slate-200 focus:border-indigo-400 px-1.5 py-1 text-xs font-medium text-slate-900 focus:outline-hidden"
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={r.rationale}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftRecs((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, rationale: val }
                                          : item
                                      )
                                    );
                                  }}
                                  onBlur={() => void persistEdits()}
                                  className="w-full rounded border border-transparent hover:border-slate-200 focus:border-indigo-400 px-1.5 py-1 text-xs text-slate-600 focus:outline-hidden"
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={r.owner}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftRecs((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, owner: val } : item
                                      )
                                    );
                                  }}
                                  onBlur={() => void persistEdits()}
                                  className="w-full rounded border border-transparent hover:border-slate-200 focus:border-indigo-400 px-1.5 py-1 text-xs font-medium text-indigo-700 focus:outline-hidden"
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={r.timeframe}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftRecs((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, timeframe: val }
                                          : item
                                      )
                                    );
                                  }}
                                  onBlur={() => void persistEdits()}
                                  className="w-full rounded border border-transparent hover:border-slate-200 focus:border-indigo-400 px-1.5 py-1 text-xs text-slate-600 focus:outline-hidden"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
