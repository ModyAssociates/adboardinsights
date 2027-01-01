import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FolderOpen,
  HardDrive,
  Headphones,
  Loader2,
  Mic,
  MonitorSpeaker,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react';
import { formatBytes, formatDurationMs } from '../../../shared/format';
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS
} from '../../../shared/providers';
import type {
  AudioCaptureMode,
  AudioPurgeResult,
  AudioSegment,
  BootstrapConfig,
  DeckIngestProgressEvent,
  ExportFormat,
  GlossaryTermEntry,
  InterimTranscriptEvent,
  IntroSuggestionEvent,
  LiveAgentStatusEvent,
  LiveInsight,
  LlmChatMessage,
  LlmProviderId,
  Meeting,
  MeetingAudioStats,
  MeetingDocument,
  MeetingSlide,
  MeetingVoiceprint,
  MemoryAtom,
  Participant,
  ParticipantRole,
  ProviderKeyStatus,
  RecordingStatsEvent,
  SttStatusEvent,
  TalkTimeSummary,
  TranscriptTurn,
  UpsertGlossaryTermInput,
  UpsertParticipantInput,
  VoiceprintModelStatus
} from '../../../shared/types';
import { useAudioCapture } from '../hooks/useAudioCapture';
import { AiSidebar, type SidebarTab } from './AiSidebar';
import { ConfirmDialog } from './ConfirmDialog';
import { TranscriptFeed } from './TranscriptFeed';

interface LiveWorkspaceProps {
  meeting: Meeting;
  participants: Participant[];
  turns: TranscriptTurn[];
  segments: AudioSegment[];
  slides: MeetingSlide[];
  documents: MeetingDocument[];
  meetingGlossary: GlossaryTermEntry[];
  insights: LiveInsight[];
  memoryAtoms: MemoryAtom[];
  talkTime: TalkTimeSummary | null;
  agentStatus: LiveAgentStatusEvent | null;
  activeSlideNumber: number | null;
  slideAutoFollow: boolean;
  deckProgress: DeckIngestProgressEvent | null;
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  voiceprintStatus: VoiceprintModelStatus | null;
  meetingVoiceprints: MeetingVoiceprint[];
  introSuggestions: IntroSuggestionEvent[];
  interimEvent: InterimTranscriptEvent | null;
  sttStatus: SttStatusEvent | null;
  recordingStats: RecordingStatsEvent;
  activeRecordingMeetingTitle: string | null;
  searchQuery: string;
  bookmarkedOnly: boolean;
  autoScroll: boolean;
  audioLevel: number;
  chatMessages: LlmChatMessage[];
  onAudioLevel: (lvl: number) => void;
  onRecordingStats: (stats: RecordingStatsEvent) => void;
  onJumpToMeeting: (meetingId: string) => void;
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
  onDownloadVoiceprintModel: () => Promise<VoiceprintModelStatus>;
  onRematchSpeakers: () => Promise<number>;
  onConfirmIntro: (suggestion: IntroSuggestionEvent) => Promise<void>;
  onDismissIntro: (speakerLabel: string) => void;
  onSetActiveSlide: (slideNumber: number | null) => Promise<void>;
  onSetAutoFollowSlides: (enabled: boolean) => Promise<void>;
  onIngestDeckOrDocument: (
    filePath: string,
    kind: 'deck' | 'reference'
  ) => Promise<{
    slides: MeetingSlide[];
    document: MeetingDocument;
    llmUsed: boolean;
  } | null>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onUpsertParticipant: (input: UpsertParticipantInput) => Promise<void>;
  onUpdateMeetingMetadata: (patch: {
    title?: string;
    clientName?: string;
    therapeuticArea?: string;
  }) => Promise<void>;
  onUpsertGlossaryTerm: (entry: UpsertGlossaryTermInput) => Promise<void>;
  onDeleteGlossaryTerm: (termId: string) => Promise<void>;
  onRebuildGlossary: () => Promise<void>;
  onSaveToAgencyGlossary: (entry: UpsertGlossaryTermInput) => Promise<void>;
  onAnalyzeNow: () => Promise<void>;
  onResetAndReanalyze: () => Promise<void>;
  onDismissInsight: (insightId: string) => Promise<void>;
  onRestoreDismissedInsights: () => Promise<void>;
  onAskChat: (question: string, providerOverride?: LlmProviderId) => Promise<void>;
  onClearChat: () => Promise<void>;
  onRefreshConfig: () => Promise<void>;
  onRefreshMeeting: () => Promise<void>;
  onOpenSettingsProviders: () => void;
  onOpenVoiceSettings: () => void;
  onOpenCopilotSettings: () => void;
  onOpenDeliverables: () => void;
  meetingAudioStats: MeetingAudioStats | null;
  onPurgeMeetingAudio: () => Promise<AudioPurgeResult>;
  onOpenPrivacySettings: () => void;
}

const CAPTURE_MODE_OPTIONS: Array<{
  id: AudioCaptureMode;
  shortLabel: string;
  title: string;
  description: string;
}> = [
  {
    id: 'mic',
    shortLabel: 'Room Mic',
    title: 'In-Person Room Mic',
    description: 'Captures your laptop or conference table microphone'
  },
  {
    id: 'system-only',
    shortLabel: 'Zoom / Teams',
    title: 'Computer Audio (Zoom / Teams)',
    description: 'Captures virtual meeting or video audio without your mic'
  },
  {
    id: 'system-and-mic',
    shortLabel: 'Computer + Mic',
    title: 'Computer + My Mic',
    description: 'Captures Zoom/Teams audio plus your own voice'
  }
];

export function LiveWorkspace({
  meeting,
  participants,
  turns,
  segments,
  slides,
  documents,
  meetingGlossary,
  insights,
  memoryAtoms,
  talkTime,
  agentStatus,
  activeSlideNumber,
  slideAutoFollow,
  deckProgress,
  config,
  keyStatuses,
  voiceprintStatus,
  meetingVoiceprints,
  introSuggestions,
  interimEvent,
  sttStatus,
  recordingStats,
  activeRecordingMeetingTitle,
  searchQuery,
  bookmarkedOnly,
  autoScroll,
  audioLevel,
  chatMessages,
  onAudioLevel,
  onRecordingStats,
  onJumpToMeeting,
  onSearchChange,
  onToggleBookmarkedOnly,
  onToggleAutoScroll,
  onToggleBookmark,
  onAssignSpeaker,
  onMergeSpeakers,
  onSplitTurnSpeaker,
  onSaveToLibrary,
  onDownloadVoiceprintModel,
  onRematchSpeakers,
  onConfirmIntro,
  onDismissIntro,
  onSetActiveSlide,
  onSetAutoFollowSlides,
  onIngestDeckOrDocument,
  onDeleteDocument,
  onUpsertParticipant,
  onUpdateMeetingMetadata,
  onUpsertGlossaryTerm,
  onDeleteGlossaryTerm,
  onRebuildGlossary,
  onSaveToAgencyGlossary,
  onAnalyzeNow,
  onResetAndReanalyze,
  onDismissInsight,
  onRestoreDismissedInsights,
  onAskChat,
  onClearChat,
  onRefreshConfig,
  onRefreshMeeting,
  onOpenSettingsProviders,
  onOpenVoiceSettings,
  onOpenCopilotSettings,
  onOpenDeliverables,
  meetingAudioStats,
  onPurgeMeetingAudio,
  onOpenPrivacySettings
}: LiveWorkspaceProps) {
  const [captureMode, setCaptureMode] = useState<AudioCaptureMode>('mic');
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [recError, setRecError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    message: string;
    filePath?: string;
  } | null>(null);
  const [openPopover, setOpenPopover] = useState<
    'status' | 'more' | 'audioSource' | null
  >(null);
  const [stopping, setStopping] = useState(false);
  const [rematching, setRematching] = useState(false);
  const [purgingAudio, setPurgingAudio] = useState(false);
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('copilot');
  const [showDockOverride, setShowDockOverride] = useState(false);
  const [finishBanner, setFinishBanner] = useState<{
    durationMs: number;
    turnCount: number;
  } | null>(null);

  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState(meeting.title);
  const [metaClient, setMetaClient] = useState(meeting.clientName);
  const [metaTa, setMetaTa] = useState(meeting.therapeuticArea);
  const [savingMeta, setSavingMeta] = useState(false);

  const statusPopoverRef = useRef<HTMLDivElement | null>(null);
  const morePopoverRef = useRef<HTMLDivElement | null>(null);
  const audioSourcePopoverRef = useRef<HTMLDivElement | null>(null);

  const { devices, captureActive, startCapture, stopCapture, setPaused } =
    useAudioCapture(onAudioLevel);

  useEffect(() => {
    setFinishBanner(null);
    setRecError(null);
    setShowDockOverride(false);
    setEditingMeta(false);
    setOpenPopover(null);
    setMetaTitle(meeting.title);
    setMetaClient(meeting.clientName);
    setMetaTa(meeting.therapeuticArea);
  }, [meeting.id]);

  useEffect(() => {
    if (!editingMeta) {
      setMetaTitle(meeting.title);
      setMetaClient(meeting.clientName);
      setMetaTa(meeting.therapeuticArea);
    }
  }, [meeting.title, meeting.clientName, meeting.therapeuticArea, editingMeta]);

  useEffect(() => {
    if (!openPopover) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        openPopover === 'status' &&
        statusPopoverRef.current?.contains(target)
      ) {
        return;
      }
      if (openPopover === 'more' && morePopoverRef.current?.contains(target)) {
        return;
      }
      if (
        openPopover === 'audioSource' &&
        audioSourcePopoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpenPopover(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPopover]);

  const isThisMeetingActive = recordingStats.meetingId === meeting.id;
  const isRecording = isThisMeetingActive && recordingStats.state === 'recording';
  const isPaused = isThisMeetingActive && recordingStats.state === 'paused';
  const isActiveControls =
    isRecording ||
    isPaused ||
    (captureActive && (!recordingStats.meetingId || isThisMeetingActive));
  const anotherMeetingRecording =
    recordingStats.state !== 'idle' && recordingStats.meetingId !== meeting.id;

  useEffect(() => {
    if (!isActiveControls) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = /mac/i.test(navigator.platform) ? e.metaKey : e.ctrlKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'p' && !stopping) {
        e.preventDefault();
        if (isPaused) {
          void handleResume();
        } else {
          void handlePause();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActiveControls, isPaused, stopping]);

  const displayedDurationMs = isThisMeetingActive
    ? recordingStats.elapsedMs
    : meeting.durationMs;

  const showFloatingDock =
    isActiveControls || meeting.status !== 'completed' || showDockOverride;

  const handleSaveMeta = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmedTitle = metaTitle.trim();
    if (!trimmedTitle) return;
    setSavingMeta(true);
    try {
      await onUpdateMeetingMetadata({
        title: trimmedTitle,
        clientName: metaClient.trim(),
        therapeuticArea: metaTa.trim()
      });
      setEditingMeta(false);
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingMeta(false);
    }
  };

  const handleStart = async () => {
    setRecError(null);
    setFinishBanner(null);
    setOpenPopover(null);
    try {
      const perms = await window.adboardApi.checkMacPermissions();
      if (
        captureMode !== 'system-only' &&
        perms.platform === 'darwin' &&
        perms.microphone === 'denied'
      ) {
        setRecError(
          'Microphone permission is denied on macOS. Allow AdBoard Insights in System Settings -> Privacy & Security -> Microphone.'
        );
        return;
      }

      const startedStats = await window.adboardApi.startRecording(meeting.id);
      onRecordingStats(startedStats);
      try {
        await startCapture(captureMode, selectedMicId || undefined);
      } catch (captureErr) {
        const stopped = await window.adboardApi.stopRecording();
        onRecordingStats(stopped.stats);
        throw captureErr;
      }
      await onRefreshMeeting();
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePause = async () => {
    setPaused(true);
    const stats = await window.adboardApi.pauseRecording();
    onRecordingStats(stats);
    await onRefreshMeeting();
  };

  const handleResume = async () => {
    setPaused(false);
    const stats = await window.adboardApi.resumeRecording();
    onRecordingStats(stats);
    await onRefreshMeeting();
  };

  const handleStopAndFinish = async () => {
    setStopping(true);
    setRecError(null);
    try {
      await stopCapture();
      const res = await window.adboardApi.stopRecording();
      onRecordingStats(res.stats);
      await onRefreshMeeting();
      setShowDockOverride(false);
      setFinishBanner({
        durationMs: res.meeting?.durationMs ?? res.stats.elapsedMs,
        turnCount: turns.length
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setStopping(false);
    }
  };

  const handleFinishExisting = async () => {
    setStopping(true);
    setRecError(null);
    try {
      const updated = await window.adboardApi.completeMeeting(meeting.id);
      await onRefreshMeeting();
      setShowDockOverride(false);
      setFinishBanner({
        durationMs: updated?.durationMs ?? meeting.durationMs,
        turnCount: turns.length
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setStopping(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setOpenPopover(null);
    const res = await window.adboardApi.exportTranscript(meeting.id, format);
    setExportNotice({
      message: `Saved ${res.turnCount} transcript lines to your Exports folder.`,
      filePath: res.filePath
    });
  };

  const privacyCfg = config.privacy ?? DEFAULT_PRIVACY_SETTINGS;
  const isAirGapped =
    privacyCfg.strictDomainAllowlist &&
    (privacyCfg.allowedDomains?.length ?? 0) === 0;
  const audioAgeDays =
    meetingAudioStats?.oldestAudioAt && privacyCfg.audioRetentionDays > 0
      ? (Date.now() - Date.parse(meetingAudioStats.oldestAudioAt)) /
        (1000 * 60 * 60 * 24)
      : 0;
  const retentionDue =
    Boolean(meetingAudioStats && meetingAudioStats.audioFileCount > 0) &&
    privacyCfg.audioRetentionDays > 0 &&
    audioAgeDays >= privacyCfg.audioRetentionDays;

  const handleConfirmPurgeAudio = async () => {
    setPurgingAudio(true);
    setRecError(null);
    try {
      const res = await onPurgeMeetingAudio();
      setConfirmPurgeOpen(false);
      setExportNotice({
        message: `Deleted ${res.deletedFiles} raw audio file(s) and freed ${formatBytes(res.freedBytes)}. Transcript and deliverables were kept.`
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setPurgingAudio(false);
    }
  };

  const handleRematch = async () => {
    setOpenPopover(null);
    setRematching(true);
    setRecError(null);
    try {
      const updated = await onRematchSpeakers();
      setExportNotice({
        message:
          updated > 0
            ? `Updated ${updated} earlier paragraph${updated === 1 ? '' : 's'} using your named speakers' voices.`
            : 'All speaker labels already match the recognized voices in this meeting.'
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setRematching(false);
    }
  };

  const handleDownloadModel = async () => {
    setRecError(null);
    try {
      const status = await onDownloadVoiceprintModel();
      if (status.ready) {
        await onRefreshMeeting();
      }
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    }
  };

  const sttSummary = (() => {
    if (!isThisMeetingActive || !sttStatus || sttStatus.state === 'idle') {
      return config.activeLiveStt === 'deepgram'
        ? {
            short: 'Ready',
            label: 'Deepgram Live Ready',
            dotCls: 'bg-emerald-500',
            pillCls: 'bg-emerald-50 text-emerald-700 border-emerald-200'
          }
        : {
            short: 'Audio Only',
            label: 'Audio Only (No Live Text)',
            dotCls: 'bg-slate-400',
            pillCls: 'bg-slate-100 text-slate-600 border-slate-200'
          };
    }
    switch (sttStatus.state) {
      case 'connected':
        return {
          short: 'Transcribing',
          label: 'Transcribing Live',
          dotCls: 'bg-emerald-500',
          pillCls: 'bg-emerald-50 text-emerald-700 border-emerald-200'
        };
      case 'connecting':
      case 'reconnecting':
        return {
          short: 'Connecting...',
          label: sttStatus.message || 'Connecting to transcription...',
          dotCls: 'bg-amber-500',
          pillCls: 'bg-amber-50 text-amber-700 border-amber-200'
        };
      case 'local-only':
        return {
          short: 'Audio Only',
          label: 'Audio Only (Saved Locally)',
          dotCls: 'bg-slate-400',
          pillCls: 'bg-slate-100 text-slate-600 border-slate-200'
        };
      case 'error':
        return {
          short: 'Warning',
          label: sttStatus.message || 'Transcription warning (audio still saving)',
          dotCls: 'bg-rose-500',
          pillCls: 'bg-rose-50 text-rose-700 border-rose-200'
        };
    }
  })();

  const audioFileCount = isThisMeetingActive
    ? recordingStats.segmentCount
    : meetingAudioStats?.audioFileCount ?? segments.length;
  const autoSpeakerIdEnabled = config.voiceprint?.enabled !== false;
  const needsVoiceprintDownload =
    Boolean(voiceprintStatus) &&
    !voiceprintStatus?.ready &&
    !voiceprintStatus?.downloading;

  const statusButtonLabel = isAirGapped
    ? 'Air-Gapped'
    : privacyCfg.redactKolNamesBeforeLlm
      ? 'KOL Names Hidden'
      : privacyCfg.redactPiiBeforeLlm
        ? 'Privacy On'
        : 'Status';

  const statusProtected =
    isAirGapped ||
    privacyCfg.redactPiiBeforeLlm ||
    privacyCfg.redactKolNamesBeforeLlm;

  const activeCaptureOption =
    CAPTURE_MODE_OPTIONS.find((o) => o.id === captureMode) ??
    CAPTURE_MODE_OPTIONS[0];

  return (
    <div className="flex flex-col h-full min-h-0 flex-1 bg-white">
      {/* Single Clean 56px Top Workspace Bar */}
      <header className="border-b border-slate-200/90 bg-white px-5 py-2.5 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-4 min-h-[40px]">
          {/* Left: Meeting Identity (Inline Editable) */}
          <div className="min-w-0 flex-1">
            {editingMeta ? (
              <form
                onSubmit={handleSaveMeta}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingMeta(false);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={metaTitle}
                  onChange={(e) => setMetaTitle(e.target.value)}
                  placeholder="Advisory Board Title"
                  className="min-w-[200px] flex-1 max-w-sm rounded-lg border border-indigo-400 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:outline-hidden"
                  autoFocus
                />
                <input
                  type="text"
                  value={metaClient}
                  onChange={(e) => setMetaClient(e.target.value)}
                  placeholder="Pharma Client"
                  className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-indigo-400 focus:outline-hidden"
                />
                <input
                  type="text"
                  value={metaTa}
                  onChange={(e) => setMetaTa(e.target.value)}
                  placeholder="Therapeutic Area"
                  className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-indigo-400 focus:outline-hidden"
                />
                <button
                  type="submit"
                  disabled={savingMeta || !metaTitle.trim()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingMeta(false)}
                  className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div>
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setEditingMeta(true)}
                    title="Click to edit title, client, or therapeutic area"
                    className="group inline-flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
                  >
                    <h1 className="text-[15px] font-semibold text-slate-900 truncate group-hover:text-indigo-700 transition-colors">
                      {meeting.title}
                    </h1>
                    <Pencil className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </button>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                      isRecording
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : meeting.status === 'completed'
                          ? 'bg-slate-100 text-slate-600'
                          : 'bg-indigo-50 text-indigo-700'
                    }`}
                  >
                    {isRecording ? 'Live' : meeting.status}
                  </span>
                </div>
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                  {meeting.clientName && <span>{meeting.clientName}</span>}
                  {meeting.clientName && meeting.therapeuticArea && (
                    <span className="text-slate-300">·</span>
                  )}
                  {meeting.therapeuticArea && <span>{meeting.therapeuticArea}</span>}
                  {(meeting.clientName || meeting.therapeuticArea) && (
                    <span className="text-slate-300">·</span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void window.adboardApi.openMeetingFolder(meeting.id, 'audio')
                    }
                    title="Open local audio folder"
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-indigo-600 transition-colors cursor-pointer"
                  >
                    <HardDrive className="h-3 w-3" />
                    {audioFileCount} audio {audioFileCount === 1 ? 'file' : 'files'}
                    {meetingAudioStats && meetingAudioStats.audioBytes > 0
                      ? ` (${formatBytes(meetingAudioStats.audioBytes)})`
                      : ''}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: 3 Clean Controls (Status Popover, Primary Deliverables CTA, More Menu) */}
          <div className="flex items-center gap-2 shrink-0">
            <div ref={statusPopoverRef} className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === 'status' ? null : 'status'))
                }
                className={`relative inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  statusProtected
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Shield
                  className={`h-3.5 w-3.5 ${
                    statusProtected ? 'text-emerald-600' : 'text-slate-400'
                  }`}
                />
                <span>{statusButtonLabel}</span>
                {needsVoiceprintDownload && (
                  <span
                    title="Auto Speaker ID available to download"
                    className="h-1.5 w-1.5 rounded-full bg-indigo-500"
                  />
                )}
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>

              {openPopover === 'status' && (
                <div className="absolute right-0 mt-1.5 w-80 rounded-2xl border border-slate-200 bg-white shadow-xl p-3.5 space-y-3 z-40">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Session Readiness &amp; Privacy
                  </div>

                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 rounded-full ${sttSummary.dotCls}`}
                        />
                        Live Transcription
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {sttSummary.label}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPopover(null);
                        onOpenSettingsProviders();
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline shrink-0 cursor-pointer"
                    >
                      Configure
                    </button>
                  </div>

                  <div className="flex items-start justify-between gap-2 text-xs border-t border-slate-100 pt-2.5">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <AudioLines className="h-3.5 w-3.5 text-indigo-600" />
                        Auto Speaker ID
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {voiceprintStatus?.downloading
                          ? `Downloading local model (${voiceprintStatus.progressPercent}%)...`
                          : voiceprintStatus?.ready
                            ? autoSpeakerIdEnabled
                              ? `Active · ${meetingVoiceprints.length} voices tracked locally`
                              : 'Turned off (enable anytime)'
                            : 'One-time 28 MB local download to separate KOL voices'}
                      </div>
                    </div>
                    {voiceprintStatus?.ready ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenPopover(null);
                          onOpenVoiceSettings();
                        }}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline shrink-0 cursor-pointer"
                      >
                        Settings
                      </button>
                    ) : voiceprintStatus?.downloading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 shrink-0 mt-0.5" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleDownloadModel()}
                        className="rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 shrink-0 cursor-pointer"
                      >
                        Turn On
                      </button>
                    )}
                  </div>

                  <div className="flex items-start justify-between gap-2 text-xs border-t border-slate-100 pt-2.5">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <Shield className="h-3.5 w-3.5 text-emerald-600" />
                        Privacy Shield
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isAirGapped
                          ? 'Air-Gapped Local-Only (external hosts blocked)'
                          : privacyCfg.redactKolNamesBeforeLlm
                            ? 'PII & KOL names redacted before external AI'
                            : privacyCfg.redactPiiBeforeLlm
                              ? 'Emails, phone numbers & patient IDs scrubbed'
                              : 'Standard local storage'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPopover(null);
                        onOpenPrivacySettings();
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline shrink-0 cursor-pointer"
                    >
                      Settings
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={turns.length === 0}
              onClick={onOpenDeliverables}
              title="Generate verified Executive Summary, branded PowerPoint (.pptx), or Word (.docx)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 shadow-2xs transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Deliverables
            </button>

            <div ref={morePopoverRef} className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === 'more' ? null : 'more'))
                }
                title="More actions, exports, and local folders"
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {openPopover === 'more' && (
                <div className="absolute right-0 mt-1.5 w-64 rounded-2xl border border-slate-200 bg-white shadow-xl py-1.5 z-40 text-xs">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Export Transcript
                  </div>
                  {(
                    [
                      { fmt: 'md' as ExportFormat, label: 'Formatted Markdown (.md)' },
                      { fmt: 'txt' as ExportFormat, label: 'Plain Text (.txt)' },
                      { fmt: 'json' as ExportFormat, label: 'Structured Data (.json)' }
                    ] as const
                  ).map(({ fmt, label }) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={turns.length === 0}
                      onClick={() => void handleExport(fmt)}
                      className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-400" />
                      <span>{label}</span>
                    </button>
                  ))}

                  <div className="my-1 border-t border-slate-100" />
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Meeting Tools
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPopover(null);
                      setEditingMeta(true);
                    }}
                    className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5 text-slate-400" />
                    <span>Edit Meeting Details</span>
                  </button>
                  {meeting.status === 'completed' &&
                    !isActiveControls &&
                    !showDockOverride && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenPopover(null);
                          setShowDockOverride(true);
                        }}
                        className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <Mic className="h-3.5 w-3.5 text-rose-500" />
                        <span>Resume / Add Recording</span>
                      </button>
                    )}
                  {voiceprintStatus?.ready && !isRecording && turns.length > 0 && (
                    <button
                      type="button"
                      disabled={rematching}
                      onClick={() => void handleRematch()}
                      className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 text-slate-400 ${
                          rematching ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {rematching
                          ? 'Refreshing Speaker Labels...'
                          : 'Refresh Speaker Labels'}
                      </span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-100" />
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Open Local Folders
                  </div>
                  {(
                    [
                      { key: 'audio', label: 'Audio Files' },
                      { key: 'deck', label: 'Slides & Glossary' },
                      { key: 'outputs', label: 'Exports & Decks' },
                      { key: 'voiceprints', label: 'Speaker Profiles' }
                    ] as const
                  ).map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setOpenPopover(null);
                        void window.adboardApi.openMeetingFolder(meeting.id, key);
                      }}
                      className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-indigo-500" />
                      <span>{label}</span>
                    </button>
                  ))}

                  {meetingAudioStats &&
                    meetingAudioStats.audioFileCount > 0 &&
                    !isActiveControls && (
                      <>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPopover(null);
                            setConfirmPurgeOpen(true);
                          }}
                          className="w-full text-left px-3 py-1.5 text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer font-medium"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            Delete Raw Audio ({formatBytes(meetingAudioStats.audioBytes)})
                          </span>
                        </button>
                      </>
                    )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Contextual Banners */}
        {anotherMeetingRecording && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
            <span>
              Recording currently active on{' '}
              <strong className="font-semibold">
                {activeRecordingMeetingTitle || 'another advisory board'}
              </strong>
              .
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {recordingStats.meetingId && (
                <button
                  type="button"
                  onClick={() => onJumpToMeeting(recordingStats.meetingId)}
                  className="rounded-md bg-white border border-amber-300 px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
                >
                  Go to Recording
                </button>
              )}
              <button
                type="button"
                disabled={stopping}
                onClick={() => void handleStopAndFinish()}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop &amp; Finish
              </button>
            </div>
          </div>
        )}

        {retentionDue && !isThisMeetingActive && meetingAudioStats && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <strong>Audio Retention Reminder:</strong> Raw audio is{' '}
                {Math.floor(audioAgeDays)} days old (policy:{' '}
                {privacyCfg.audioRetentionDays} days,{' '}
                {formatBytes(meetingAudioStats.audioBytes)}). Transcript, insights,
                and deliverables remain saved.
              </span>
            </div>
            <button
              type="button"
              disabled={purgingAudio}
              onClick={() => setConfirmPurgeOpen(true)}
              className="inline-flex items-center gap-1 rounded-md bg-white border border-amber-300 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" />
              Delete Raw Audio
            </button>
          </div>
        )}

        {finishBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Advisory Board Finished</strong> —{' '}
                {formatDurationMs(finishBanner.durationMs)} saved locally (
                {finishBanner.turnCount} transcript{' '}
                {finishBanner.turnCount === 1 ? 'block' : 'blocks'}).
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={turns.length === 0}
                onClick={onOpenDeliverables}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                Open Deliverables
              </button>
              <button
                type="button"
                onClick={() =>
                  void window.adboardApi.openMeetingFolder(meeting.id, 'outputs')
                }
                className="inline-flex items-center gap-1 rounded-md bg-white border border-emerald-300 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <FolderOpen className="h-3 w-3" />
                Exports Folder
              </button>
              <button
                type="button"
                onClick={() => setFinishBanner(null)}
                className="text-emerald-700 hover:text-emerald-950 font-semibold px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {recError && (
          <div className="flex items-center justify-between rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            <span>{recError}</span>
            <button
              type="button"
              onClick={() => setRecError(null)}
              className="font-semibold px-1 hover:text-rose-950"
            >
              ×
            </button>
          </div>
        )}

        {exportNotice && (
          <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs text-emerald-800">
            <span className="truncate">{exportNotice.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {exportNotice.filePath ? (
                <button
                  type="button"
                  onClick={() =>
                    void window.adboardApi.revealFileInFolder(exportNotice.filePath!)
                  }
                  className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                >
                  <FolderOpen className="h-3 w-3" />
                  Show File
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    void window.adboardApi.openMeetingFolder(meeting.id, 'outputs')
                  }
                  className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                >
                  <FolderOpen className="h-3 w-3" />
                  Open Exports
                </button>
              )}
              <button
                type="button"
                onClick={() => setExportNotice(null)}
                className="text-emerald-700 hover:text-emerald-950 font-semibold"
              >
                ×
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Split Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
          <TranscriptFeed
            turns={turns}
            participants={participants}
            slides={slides}
            meetingVoiceprints={meetingVoiceprints}
            introSuggestions={introSuggestions}
            interimEvent={interimEvent}
            searchQuery={searchQuery}
            bookmarkedOnly={bookmarkedOnly}
            autoScroll={autoScroll}
            isRecording={isRecording}
            hasFloatingDock={showFloatingDock}
            onSearchChange={onSearchChange}
            onToggleBookmarkedOnly={onToggleBookmarkedOnly}
            onToggleAutoScroll={onToggleAutoScroll}
            onToggleBookmark={onToggleBookmark}
            onAssignSpeaker={onAssignSpeaker}
            onMergeSpeakers={onMergeSpeakers}
            onSplitTurnSpeaker={onSplitTurnSpeaker}
            onSaveToLibrary={onSaveToLibrary}
            onConfirmIntro={onConfirmIntro}
            onDismissIntro={onDismissIntro}
            onJumpToSlide={(slideNum) => {
              void onSetActiveSlide(slideNum);
              setSidebarTab('slides');
            }}
          />

          {/* Floating Bottom Recording Dock */}
          {showFloatingDock && (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xl px-3.5 py-2">
                <div ref={audioSourcePopoverRef} className="relative">
                  <button
                    type="button"
                    disabled={isActiveControls}
                    onClick={() =>
                      setOpenPopover((p) =>
                        p === 'audioSource' ? null : 'audioSource'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-55 transition-colors cursor-pointer"
                  >
                    {captureMode === 'mic' ? (
                      <Mic className="h-3.5 w-3.5 text-indigo-600" />
                    ) : captureMode === 'system-only' ? (
                      <MonitorSpeaker className="h-3.5 w-3.5 text-indigo-600" />
                    ) : (
                      <Headphones className="h-3.5 w-3.5 text-indigo-600" />
                    )}
                    <span>{activeCaptureOption.shortLabel}</span>
                    <ChevronUp className="h-3 w-3 text-slate-400" />
                  </button>

                  {openPopover === 'audioSource' && !isActiveControls && (
                    <div className="absolute bottom-full left-0 mb-2 w-72 rounded-2xl border border-slate-200 bg-white shadow-2xl p-2 space-y-1.5 z-40">
                      <div className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Audio Capture Source
                      </div>
                      {CAPTURE_MODE_OPTIONS.map((opt) => {
                        const selected = captureMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCaptureMode(opt.id)}
                            className={`w-full text-left rounded-xl px-2.5 py-2 transition-colors cursor-pointer ${
                              selected
                                ? 'bg-indigo-50 border border-indigo-200'
                                : 'hover:bg-slate-50 border border-transparent'
                            }`}
                          >
                            <div className="text-xs font-semibold text-slate-900 flex items-center justify-between">
                              <span>{opt.title}</span>
                              {selected && (
                                <Check className="h-3.5 w-3.5 text-indigo-600" />
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {opt.description}
                            </div>
                          </button>
                        );
                      })}

                      {captureMode !== 'system-only' && (
                        <div className="border-t border-slate-100 pt-2 px-1.5 pb-1">
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                            Microphone Device
                          </label>
                          <select
                            value={selectedMicId}
                            onChange={(e) => setSelectedMicId(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
                          >
                            <option value="">Default Microphone</option>
                            {devices.map((d) => (
                              <option key={d.deviceId} value={d.deviceId}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="h-5 w-px bg-slate-200" />

                <div className="flex items-center gap-2">
                  {isActiveControls && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        isPaused
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isPaused
                            ? 'bg-amber-500'
                            : 'bg-rose-600 animate-pulse'
                        }`}
                      />
                      {isPaused ? 'Paused' : 'REC'}
                    </span>
                  )}

                  {/* 5-Bar Live Voice Equalizer */}
                  <div
                    className="flex items-center gap-[2.5px] h-4 w-6 justify-center"
                    aria-label="Audio input level"
                  >
                    {[0.45, 0.85, 1.0, 0.72, 0.42].map((mult, idx) => {
                      const barPct = isRecording
                        ? Math.max(
                            22,
                            Math.min(100, Math.round(audioLevel * 100 * mult + 18))
                          )
                        : 22;
                      return (
                        <span
                          key={idx}
                          className={`w-[3px] rounded-full transition-all duration-100 ${
                            isRecording ? 'bg-indigo-500' : 'bg-slate-300'
                          }`}
                          style={{ height: `${barPct}%` }}
                        />
                      );
                    })}
                  </div>

                  <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {formatDurationMs(displayedDurationMs)}
                  </span>

                  {isActiveControls && (
                    <span
                      title={sttSummary.label}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${sttSummary.pillCls}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${sttSummary.dotCls}`}
                      />
                      {sttSummary.short}
                    </span>
                  )}
                </div>

                {!isActiveControls ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={anotherMeetingRecording || stopping}
                      onClick={() => void handleStart()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40 shadow-2xs cursor-pointer"
                    >
                      <span className="h-2 w-2 rounded-full bg-white" />
                      {segments.length > 0 ? 'Continue Recording' : 'Record Live'}
                    </button>
                    {meeting.status !== 'completed' &&
                      (segments.length > 0 || turns.length > 0) && (
                        <button
                          type="button"
                          disabled={stopping}
                          onClick={() => void handleFinishExisting()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Finish
                        </button>
                      )}
                    {showDockOverride && meeting.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => setShowDockOverride(false)}
                        title="Hide recording bar"
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    {!isPaused ? (
                      <button
                        type="button"
                        disabled={stopping}
                        onClick={() => void handlePause()}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        Pause
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={stopping}
                        onClick={() => void handleResume()}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Resume
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={stopping}
                      onClick={() => void handleStopAndFinish()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-2xs disabled:opacity-50 cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      {stopping ? 'Finishing...' : 'Stop & Finish'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <AiSidebar
          key={meeting.id}
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          meeting={meeting}
          participants={participants}
          turns={turns}
          slides={slides}
          documents={documents}
          glossary={meetingGlossary}
          insights={insights}
          memoryAtoms={memoryAtoms}
          talkTime={talkTime}
          agentStatus={agentStatus}
          activeSlideNumber={activeSlideNumber}
          slideAutoFollow={slideAutoFollow}
          deckProgress={deckProgress}
          chatMessages={chatMessages}
          config={config}
          keyStatuses={keyStatuses}
          onOpenSettingsProviders={onOpenSettingsProviders}
          onOpenCopilotSettings={onOpenCopilotSettings}
          onToggleCopilotEnabled={async (enabled) => {
            await window.adboardApi.updateConfig({
              agent: {
                ...DEFAULT_AGENT_SETTINGS,
                ...(config.agent ?? {}),
                enabled
              }
            });
            await onRefreshConfig();
          }}
          onAnalyzeNow={() => onAnalyzeNow()}
          onResetAndReanalyze={() => onResetAndReanalyze()}
          onDismissInsight={onDismissInsight}
          onRestoreDismissedInsights={onRestoreDismissedInsights}
          onAskChat={onAskChat}
          onClearChat={onClearChat}
          onSetActiveSlide={onSetActiveSlide}
          onSetAutoFollow={onSetAutoFollowSlides}
          onIngestFile={onIngestDeckOrDocument}
          onDeleteDocument={onDeleteDocument}
          onUpsertParticipant={onUpsertParticipant}
          onUpsertGlossaryTerm={onUpsertGlossaryTerm}
          onDeleteGlossaryTerm={onDeleteGlossaryTerm}
          onRebuildGlossary={onRebuildGlossary}
          onSaveToAgencyGlossary={onSaveToAgencyGlossary}
          onRefreshMeeting={onRefreshMeeting}
        />
      </div>

      <ConfirmDialog
        open={confirmPurgeOpen}
        title="Delete raw audio files?"
        description={`Permanently delete ${formatBytes(meetingAudioStats?.audioBytes ?? 0)} of raw audio for "${meeting.title}"? Your transcript, Copilot insights, uploaded slides, executive summary, and exported decks will NOT be deleted.`}
        confirmLabel="Delete Raw Audio"
        busy={purgingAudio}
        onCancel={() => setConfirmPurgeOpen(false)}
        onConfirm={handleConfirmPurgeAudio}
      />
    </div>
  );
}
