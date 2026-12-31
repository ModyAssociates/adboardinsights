import { useEffect, useState } from 'react';
import {
  AudioLines,
  Bot,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  Mic,
  MonitorSpeaker,
  Pause,
  Play,
  Presentation,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2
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
  VoiceprintModelStatus
} from '../../../shared/types';
import { useAudioCapture } from '../hooks/useAudioCapture';
import { AiSidebar, type SidebarTab } from './AiSidebar';
import { HelpTooltip } from './HelpTooltip';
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
  onUpsertGlossaryTerm: (entry: UpsertGlossaryTermInput) => Promise<void>;
  onDeleteGlossaryTerm: (termId: string) => Promise<void>;
  onRebuildGlossary: () => Promise<void>;
  onSaveToAgencyGlossary: (entry: UpsertGlossaryTermInput) => Promise<void>;
  onAnalyzeNow: () => Promise<void>;
  onResetAndReanalyze: () => Promise<void>;
  onDismissInsight: (insightId: string) => Promise<void>;
  onRestoreDismissedInsights: () => Promise<void>;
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
  onUpsertGlossaryTerm,
  onDeleteGlossaryTerm,
  onRebuildGlossary,
  onSaveToAgencyGlossary,
  onAnalyzeNow,
  onResetAndReanalyze,
  onDismissInsight,
  onRestoreDismissedInsights,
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
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [rematching, setRematching] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('copilot');
  const [finishBanner, setFinishBanner] = useState<{
    durationMs: number;
    turnCount: number;
  } | null>(null);

  const { devices, captureActive, startCapture, stopCapture, setPaused } =
    useAudioCapture(onAudioLevel);

  useEffect(() => {
    setFinishBanner(null);
    setRecError(null);
  }, [meeting.id]);

  const isThisMeetingActive = recordingStats.meetingId === meeting.id;
  const isRecording = isThisMeetingActive && recordingStats.state === 'recording';
  const isPaused = isThisMeetingActive && recordingStats.state === 'paused';
  const isActiveControls =
    isRecording ||
    isPaused ||
    (captureActive && (!recordingStats.meetingId || isThisMeetingActive));
  const anotherMeetingRecording =
    recordingStats.state !== 'idle' && recordingStats.meetingId !== meeting.id;

  const displayedDurationMs = isThisMeetingActive
    ? recordingStats.elapsedMs
    : meeting.durationMs;

  const handleStart = async () => {
    setRecError(null);
    setFinishBanner(null);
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
    setShowExportMenu(false);
    const res = await window.adboardApi.exportTranscript(meeting.id, format);
    setExportNotice({
      message: `Saved ${res.turnCount} transcript lines to your Exports folder.`,
      filePath: res.filePath
    });
  };

  const [purgingAudio, setPurgingAudio] = useState(false);

  const privacyCfg = config.privacy ?? DEFAULT_PRIVACY_SETTINGS;
  const isAirGapped =
    privacyCfg.strictDomainAllowlist && (privacyCfg.allowedDomains?.length ?? 0) === 0;
  const audioAgeDays =
    meetingAudioStats?.oldestAudioAt && privacyCfg.audioRetentionDays > 0
      ? (Date.now() - Date.parse(meetingAudioStats.oldestAudioAt)) / (1000 * 60 * 60 * 24)
      : 0;
  const retentionDue =
    Boolean(meetingAudioStats && meetingAudioStats.audioFileCount > 0) &&
    privacyCfg.audioRetentionDays > 0 &&
    audioAgeDays >= privacyCfg.audioRetentionDays;

  const handlePurgeAudio = async () => {
    if (
      !window.confirm(
        `Permanently delete raw audio files (${formatBytes(meetingAudioStats?.audioBytes ?? 0)}) for "${meeting.title}"? Your transcript, insights, uploaded slides, executive summary, and exported decks will NOT be deleted.`
      )
    ) {
      return;
    }
    setPurgingAudio(true);
    setRecError(null);
    try {
      const res = await onPurgeMeetingAudio();
      setExportNotice({
        message: `Deleted ${res.deletedFiles} raw audio file(s) and freed ${formatBytes(res.freedBytes)}. Transcript and decks were kept.`
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setPurgingAudio(false);
    }
  };

  const handleRematch = async () => {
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

  const sttBadge = (() => {
    if (!isThisMeetingActive || !sttStatus || sttStatus.state === 'idle') {
      return config.activeLiveStt === 'deepgram'
        ? {
            label: 'Live Transcription Ready',
            tip: 'Speech will be transcribed live using your configured Deepgram API key.',
            cls: 'bg-slate-100 text-slate-700'
          }
        : {
            label: 'Audio Only Mode',
            tip: 'Saves audio files locally without live text. You can turn on live transcription under Settings -> API Keys.',
            cls: 'bg-slate-100 text-slate-700'
          };
    }
    switch (sttStatus.state) {
      case 'connected':
        return {
          label: 'Transcribing Live',
          tip: `Streaming live speech-to-text (${sttStatus.message || 'Deepgram'}).`,
          cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200'
        };
      case 'connecting':
      case 'reconnecting':
        return {
          label: 'Connecting...',
          tip: sttStatus.message || 'Connecting to live transcription service. Your audio is still being saved safely.',
          cls: 'bg-amber-50 text-amber-700 border border-amber-200'
        };
      case 'local-only':
        return {
          label: 'Audio Only (No Live Text)',
          tip: sttStatus.message || 'Saving audio locally without live transcription.',
          cls: 'bg-slate-100 text-slate-700 border border-slate-200'
        };
      case 'error':
        return {
          label: 'Transcription Warning',
          tip: `${sttStatus.message || 'Live transcription hit an error.'} Your audio is still being saved locally.`,
          cls: 'bg-rose-50 text-rose-700 border border-rose-200'
        };
    }
  })();

  const audioFileCount = isThisMeetingActive ? recordingStats.segmentCount : segments.length;
  const autoSpeakerIdEnabled = config.voiceprint?.enabled !== false;

  return (
    <div className="flex flex-col h-full min-h-0 flex-1">
      {/* Top Workspace Control Bar */}
      <header className="border-b border-slate-200 bg-white px-5 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold text-slate-900 truncate">
                {meeting.title}
              </h1>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                {meeting.status}
              </span>
            </div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
              {meeting.clientName && <span>{meeting.clientName}</span>}
              {meeting.clientName && meeting.therapeuticArea && <span>•</span>}
              {meeting.therapeuticArea && <span>{meeting.therapeuticArea}</span>}
              {(meeting.clientName || meeting.therapeuticArea) && <span>•</span>}
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'audio')}
                title="Open recorded audio folder"
                className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
              >
                <HardDrive className="h-3 w-3" />
                {audioFileCount} audio {audioFileCount === 1 ? 'file' : 'files'} saved locally
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarTab('copilot')}
              title="Open Live Copilot (KOL Talk-Time, Probes & Slide Alerts)"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                insights.length > 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Bot className="h-3 w-3" />
              Copilot{insights.length > 0 ? ` (${insights.length})` : ''}
            </button>

            {slides.length > 0 && (
              <button
                type="button"
                onClick={() => setSidebarTab('slides')}
                title="View or navigate the loaded AdBoard slide deck"
                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer tabular-nums"
              >
                <Presentation className="h-3 w-3" />
                Slide {activeSlideNumber ?? 1} / {slides.length}
              </button>
            )}

            {voiceprintStatus?.ready && autoSpeakerIdEnabled ? (
              <HelpTooltip
                align="right"
                text={`Automatically separates and recognizes each KOL's voice as they speak (${meetingVoiceprints.length} voices tracked in this meeting). Takes effect right away on new speech — click any speaker pill to name them, or click here to adjust settings.`}
              >
                <button
                  type="button"
                  onClick={onOpenVoiceSettings}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                >
                  <AudioLines className="h-3 w-3" />
                  Auto Speaker ID: On
                </button>
              </HelpTooltip>
            ) : voiceprintStatus?.ready ? (
              <HelpTooltip
                align="right"
                text="Auto Speaker ID is currently turned off. Click here to turn it back on — it takes effect right away on new speech without stopping your recording."
              >
                <button
                  type="button"
                  onClick={onOpenVoiceSettings}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  <AudioLines className="h-3 w-3" />
                  Auto Speaker ID: Off
                </button>
              </HelpTooltip>
            ) : voiceprintStatus?.downloading ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-medium text-indigo-700 tabular-nums">
                <Loader2 className="h-3 w-3 animate-spin" />
                Preparing Speaker ID ({voiceprintStatus.progressPercent}%)
              </span>
            ) : (
              <HelpTooltip
                align="right"
                text="Downloads a small private voice recognition engine (28 MB) onto your computer so the app can tell different KOLs apart automatically. You can turn it on before, during, or while paused — it takes effect immediately on new speech."
              >
                <button
                  type="button"
                  onClick={() => void handleDownloadModel()}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-700 transition-colors"
                >
                  <AudioLines className="h-3 w-3" />
                  Turn On Auto Speaker ID (28 MB)
                </button>
              </HelpTooltip>
            )}

            {voiceprintStatus?.ready && !isRecording && turns.length > 0 && (
              <HelpTooltip
                align="right"
                text="Re-scans your recorded audio using the KOLs you've already named to clean up any earlier mislabeled paragraphs."
              >
                <button
                  type="button"
                  disabled={rematching}
                  onClick={() => void handleRematch()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rematching ? 'animate-spin' : ''}`} />
                  {rematching ? 'Updating...' : 'Refresh Speaker Labels'}
                </button>
              </HelpTooltip>
            )}

            <HelpTooltip align="right" text={sttBadge.tip}>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-help ${sttBadge.cls}`}>
                {sttBadge.label}
              </span>
            </HelpTooltip>

            <HelpTooltip
              align="right"
              text={
                isAirGapped
                  ? 'Air-Gapped Local-Only Mode is active: all external internet hosts are blocked (only localhost AI is permitted). Click to adjust Privacy & Security.'
                  : privacyCfg.redactKolNamesBeforeLlm
                    ? 'Pre-AI Privacy Shield is active: PII and KOL names are redacted before any cloud AI call and restored locally.'
                    : privacyCfg.redactPiiBeforeLlm
                      ? 'Pre-AI Privacy Shield is active: emails, phone numbers, MRNs, and patient IDs are scrubbed before AI calls.'
                      : 'Click to configure Privacy Shield, domain allowlists, and network audit logs.'
              }
            >
              <button
                type="button"
                onClick={onOpenPrivacySettings}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  isAirGapped || privacyCfg.redactPiiBeforeLlm || privacyCfg.redactKolNamesBeforeLlm
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                    : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Shield className="h-3 w-3" />
                {isAirGapped
                  ? 'Air-Gapped'
                  : privacyCfg.redactKolNamesBeforeLlm
                    ? 'KOL Names Hidden'
                    : 'Privacy Shield'}
              </button>
            </HelpTooltip>

            <HelpTooltip
              align="right"
              text="Generate a verified Executive Summary, branded PowerPoint (.pptx) deck, or Word (.docx) report from this Advisory Board."
            >
              <button
                type="button"
                disabled={turns.length === 0}
                onClick={onOpenDeliverables}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Summary &amp; PPTX
              </button>
            </HelpTooltip>

            <div className="relative">
              <button
                type="button"
                disabled={turns.length === 0}
                onClick={() => setShowExportMenu((s) => !s)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Export Transcript
              </button>

              {showExportMenu && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white shadow-lg py-1 z-30">
                  {[
                    { fmt: 'md' as ExportFormat, label: 'Formatted Document (.md)' },
                    { fmt: 'txt' as ExportFormat, label: 'Plain Text (.txt)' },
                    { fmt: 'json' as ExportFormat, label: 'Data File (.json)' }
                  ].map(({ fmt, label }) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => void handleExport(fmt)}
                      className="w-full text-left px-3.5 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                    >
                      <span>{label}</span>
                      <span className="text-[10px] text-slate-400">Exports folder</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Recording Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 text-xs">
              <button
                type="button"
                disabled={isActiveControls}
                onClick={() => setCaptureMode('mic')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  captureMode === 'mic'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-60`}
              >
                <Mic className="h-3.5 w-3.5" />
                In-Person Mic
              </button>
              <button
                type="button"
                disabled={isActiveControls}
                onClick={() => setCaptureMode('system-only')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  captureMode === 'system-only'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-60`}
              >
                <MonitorSpeaker className="h-3.5 w-3.5" />
                Computer Audio
              </button>
              <button
                type="button"
                disabled={isActiveControls}
                onClick={() => setCaptureMode('system-and-mic')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  captureMode === 'system-and-mic'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-60`}
              >
                <MonitorSpeaker className="h-3.5 w-3.5" />
                Computer + Mic
              </button>
            </div>

            <HelpTooltip
              align="left"
              text="In-Person Mic: room microphone. Computer Audio: record Zoom, Teams, or a video without picking up your mic. Computer + Mic: record Zoom/Teams while you are also speaking."
            />

            {captureMode !== 'system-only' && (
              <select
                disabled={isActiveControls}
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
                className="max-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 disabled:opacity-60"
              >
                <option value="">Default Microphone</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live Audio Meter & Status Pill */}
            <div className="flex items-center gap-2">
              {isActiveControls && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    isPaused
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isPaused ? 'bg-amber-500' : 'bg-rose-600 animate-pulse'
                    }`}
                  />
                  {isPaused ? 'Paused' : 'REC'}
                </span>
              )}
              <div className="h-2 w-16 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${
                    isRecording ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                  style={{ width: `${Math.round(audioLevel * 100)}%` }}
                />
              </div>
              <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {formatDurationMs(displayedDurationMs)}
              </span>
            </div>

            {!isActiveControls ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={anotherMeetingRecording || stopping}
                  onClick={() => void handleStart()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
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
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Finish AdBoard
                    </button>
                  )}
                {meetingAudioStats && meetingAudioStats.audioFileCount > 0 && (
                  <button
                    type="button"
                    disabled={purgingAudio}
                    onClick={() => void handlePurgeAudio()}
                    title="Delete raw audio files while keeping transcripts, insights, slides, and deliverables"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Audio ({formatBytes(meetingAudioStats.audioBytes)})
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
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={stopping}
                    onClick={() => void handleResume()}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </button>
                )}
                <button
                  type="button"
                  disabled={stopping}
                  onClick={() => void handleStopAndFinish()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-xs disabled:opacity-50"
                >
                  <Square className="h-3 w-3 fill-current" />
                  {stopping ? 'Finishing...' : 'Stop & Finish'}
                </button>
              </div>
            )}
          </div>
        </div>

        {anotherMeetingRecording && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <strong>Audio Retention Reminder:</strong> Raw audio is {Math.floor(audioAgeDays)} days old (policy: {privacyCfg.audioRetentionDays} days, {formatBytes(meetingAudioStats.audioBytes)}). Transcript, insights, and decks are saved separately.
              </span>
            </div>
            <button
              type="button"
              disabled={purgingAudio}
              onClick={() => void handlePurgeAudio()}
              className="inline-flex items-center gap-1 rounded-md bg-white border border-amber-300 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" />
              Delete Raw Audio
            </button>
          </div>
        )}

        {finishBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Advisory Board Finished</strong> — {formatDurationMs(finishBanner.durationMs)} saved locally ({finishBanner.turnCount} transcript {finishBanner.turnCount === 1 ? 'block' : 'blocks'}).
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={turns.length === 0}
                onClick={onOpenDeliverables}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Sparkles className="h-3 w-3" />
                Build Summary &amp; PPTX
              </button>
              <button
                type="button"
                disabled={turns.length === 0}
                onClick={() => void handleExport('md')}
                className="rounded-md bg-white border border-emerald-300 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                Export .MD
              </button>
              <button
                type="button"
                disabled={turns.length === 0}
                onClick={() => void handleExport('txt')}
                className="rounded-md bg-white border border-emerald-300 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                Export .TXT
              </button>
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'audio')}
                className="inline-flex items-center gap-1 rounded-md bg-white border border-emerald-300 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
              >
                <FolderOpen className="h-3 w-3" />
                Audio Folder
              </button>
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'outputs')}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
              >
                <FolderOpen className="h-3 w-3" />
                Exports Folder
              </button>
              <button
                type="button"
                onClick={() => setFinishBanner(null)}
                className="text-emerald-700 hover:text-emerald-950 font-semibold px-1"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {recError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {recError}
          </div>
        )}

        {exportNotice && (
          <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs text-emerald-800">
            <span className="truncate">{exportNotice.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {exportNotice.filePath ? (
                <button
                  type="button"
                  onClick={() => void window.adboardApi.revealFileInFolder(exportNotice.filePath!)}
                  className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                >
                  <FolderOpen className="h-3 w-3" />
                  Show Exported File
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'outputs')}
                  className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                >
                  <FolderOpen className="h-3 w-3" />
                  Open Exports Folder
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
        <div className="flex-1 min-w-0 min-h-0">
          <TranscriptFeed
            turns={turns}
            participants={participants}
            meetingVoiceprints={meetingVoiceprints}
            introSuggestions={introSuggestions}
            interimEvent={interimEvent}
            searchQuery={searchQuery}
            bookmarkedOnly={bookmarkedOnly}
            autoScroll={autoScroll}
            isRecording={isRecording}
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
        </div>

        <AiSidebar
          key={meeting.id}
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          meeting={meeting}
          participants={participants}
          turns={turns}
          segments={segments}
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
          onSetActiveSlide={onSetActiveSlide}
          onSetAutoFollow={onSetAutoFollowSlides}
          onIngestFile={onIngestDeckOrDocument}
          onDeleteDocument={onDeleteDocument}
          onUpsertGlossaryTerm={onUpsertGlossaryTerm}
          onDeleteGlossaryTerm={onDeleteGlossaryTerm}
          onRebuildGlossary={onRebuildGlossary}
          onSaveToAgencyGlossary={onSaveToAgencyGlossary}
          onRefreshMeeting={onRefreshMeeting}
        />
      </div>
    </div>
  );
}
