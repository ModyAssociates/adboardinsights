import { useEffect, useMemo, useState } from 'react';
import {
  FileAudio,
  FolderOpen,
  Lock,
  Mic,
  Moon,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { formatDurationMs } from '../../../shared/format';
import { DEFAULT_PRIVACY_SETTINGS } from '../../../shared/providers';
import { useAppStore } from '../store/app-store';
import { AudioUploadModal } from './AudioUploadModal';
import { BrandMark } from './BrandMark';
import { ConfirmDialog } from './ConfirmDialog';
import { DeliverablesStudioModal } from './DeliverablesStudioModal';
import { LiveWorkspace } from './LiveWorkspace';
import { NewMeetingModal } from './NewMeetingModal';
import { SettingsModal } from './SettingsModal';

export function AppShell() {
  const store = useAppStore();
  const config = store.config!;
  const activeMeeting =
    store.meetings.find((m) => m.id === store.activeMeetingId) ?? null;

  const isMac =
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const modKey = isMac ? '⌘' : 'Ctrl+';

  const [meetingSearch, setMeetingSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [deletingMeeting, setDeletingMeeting] = useState(false);

  const isRecordingActive = store.recordingStats.state !== 'idle';
  const activeRecordingMeeting = isRecordingActive
    ? store.meetings.find((m) => m.id === store.recordingStats.meetingId) ?? null
    : null;

  const privacyCfg = config.privacy ?? DEFAULT_PRIVACY_SETTINGS;
  const isAirGapped =
    privacyCfg.strictDomainAllowlist &&
    (privacyCfg.allowedDomains?.length ?? 0) === 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === ',') {
        e.preventDefault();
        store.openSettings('providers');
        return;
      }

      if (store.showSettingsModal || store.showDeliverablesModal || store.showNewMeetingModal || store.showUploadModal) {
        return;
      }

      if (key === 'n') {
        e.preventDefault();
        store.setShowNewMeetingModal(true);
      } else if (key === 'u') {
        e.preventDefault();
        store.setShowUploadModal(true);
      } else if (key === 'f' && store.activeMeetingId) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('adboard:focus-search'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isMac,
    store.showSettingsModal,
    store.showDeliverablesModal,
    store.showNewMeetingModal,
    store.showUploadModal,
    store.activeMeetingId
  ]);

  const handleToggleTheme = async () => {
    const currentlyDark = document.documentElement.classList.contains('dark');
    const nextTheme = currentlyDark ? 'light' : 'dark';
    await window.adboardApi.updateConfig({ theme: nextTheme });
    await store.refreshConfigAndWorkspace();
  };

  const filteredMeetings = useMemo(() => {
    const q = meetingSearch.trim().toLowerCase();
    if (!q) return store.meetings;
    return store.meetings.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.clientName.toLowerCase().includes(q) ||
        m.therapeuticArea.toLowerCase().includes(q)
    );
  }, [store.meetings, meetingSearch]);

  const handleConfirmDeleteMeeting = async () => {
    if (!pendingDelete) return;
    setDeletingMeeting(true);
    try {
      const targetId = pendingDelete.id;
      await window.adboardApi.deleteMeeting(targetId);
      await store.refreshMeetings();
      if (store.activeMeetingId === targetId) {
        const next = useAppStore.getState().meetings[0]?.id ?? null;
        await store.selectMeeting(next);
      }
      setPendingDelete(null);
    } finally {
      setDeletingMeeting(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Blended Native Window Titlebar */}
      <div
        className={`titlebar-drag h-[34px] shrink-0 border-b border-slate-200/80 bg-slate-100/90 flex items-center justify-between px-3.5 text-xs select-none ${
          isMac ? 'pl-20' : 'pr-36'
        }`}
      >
        <div className="titlebar-no-drag flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => void store.selectMeeting(null)}
            title="Return to Start Screen"
            className="inline-flex items-center gap-1.5 text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer shrink-0"
          >
            <BrandMark size={16} />
            <span className="font-semibold tracking-tight text-slate-800">
              AdBoard Insights
            </span>
          </button>
          {activeMeeting && (
            <>
              <span className="text-slate-300">/</span>
              <span className="text-slate-500 truncate max-w-[380px]">
                {activeMeeting.title}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] text-slate-400 shrink-0">
          {isAirGapped && (
            <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
              <Lock className="h-3 w-3" />
              Air-Gapped
            </span>
          )}
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Calm Cool-Neutral Navigation Sidebar */}
        <aside className="w-72 shrink-0 border-r border-slate-200/90 bg-slate-100/85 text-slate-900 flex flex-col">
          <div className="px-4 py-3.5 border-b border-slate-200/80">
            <button
              type="button"
              onClick={() => void store.selectMeeting(null)}
              title="Return to Start Screen"
              className="flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <BrandMark size={32} className="shrink-0 shadow-2xs" />
              <div>
                <div className="text-sm font-semibold tracking-tight text-slate-900 group-hover:text-indigo-700 transition-colors">
                  AdBoard Insights
                </div>
                <div className="text-[11px] text-slate-500">
                  Private Local Workspace
                </div>
              </div>
            </button>

            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => store.setShowNewMeetingModal(true)}
                title={`New Live Advisory Board (${modKey}N)`}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-2xs transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                New Live
              </button>
              <button
                type="button"
                onClick={() => store.setShowUploadModal(true)}
                title={`Upload Existing Recording (${modKey}U)`}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white border border-slate-200/90 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 shadow-2xs transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload
              </button>
            </div>
          </div>

          {/* Search & Meetings List */}
          <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-2 min-h-0">
            {store.meetings.length > 0 && (
              <div className="px-1">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={meetingSearch}
                    onChange={(e) => setMeetingSearch(e.target.value)}
                    placeholder="Search advisory boards..."
                    className="w-full rounded-lg border border-slate-200/90 bg-white/85 pl-8 pr-7 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-indigo-400 focus:outline-hidden"
                  />
                  {meetingSearch && (
                    <button
                      type="button"
                      onClick={() => setMeetingSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="px-2 pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Advisory Boards ({filteredMeetings.length})
            </div>

            {store.meetings.length === 0 ? (
              <div className="px-2 py-4 text-xs text-slate-500 leading-relaxed">
                No advisory boards yet. Start a live recording or upload an audio file.
              </div>
            ) : filteredMeetings.length === 0 ? (
              <div className="px-2 py-4 text-xs text-slate-500 leading-relaxed">
                No advisory boards match &ldquo;{meetingSearch}&rdquo;.
              </div>
            ) : (
              <div className="space-y-1">
                {filteredMeetings.map((m) => {
                  const selected = m.id === store.activeMeetingId;
                  const isLive =
                    store.recordingStats.state !== 'idle' &&
                    store.recordingStats.meetingId === m.id;
                  return (
                    <div
                      key={m.id}
                      onClick={() => void store.selectMeeting(m.id)}
                      className={`group relative rounded-xl px-3 py-2.5 cursor-pointer transition-all ${
                        selected
                          ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/90'
                          : 'text-slate-700 hover:bg-white/70 hover:text-slate-900'
                      }`}
                    >
                      {selected && (
                        <span
                          aria-hidden
                          className="absolute left-0 top-2.5 bottom-2.5 w-0.5 rounded-r bg-indigo-600"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold truncate pr-4">
                          {m.title}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDelete({ id: m.id, title: m.title });
                          }}
                          title="Move to Trash"
                          className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600 transition-opacity"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate max-w-[135px]">
                          {m.clientName ||
                            (m.sourceType === 'upload'
                              ? 'Uploaded Audio'
                              : 'Live Session')}
                        </span>
                        <span className="tabular-nums flex items-center gap-1.5">
                          {isLive && (
                            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                          )}
                          {formatDurationMs(
                            isLive ? store.recordingStats.elapsedMs : m.durationMs
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Clean Minimal Footer */}
          <div className="border-t border-slate-200/80 p-3 space-y-2 bg-slate-100/95">
            <button
              type="button"
              onClick={() => store.openSettings('providers')}
              title={`Settings & API Keys (${modKey},)`}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 shadow-2xs transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Settings className="h-3.5 w-3.5 text-slate-500" />
                Settings &amp; API Keys
              </span>
              <span className="text-[11px] uppercase text-indigo-600 font-semibold">
                {config.activeLlm === 'local-llm' ? 'Local AI' : config.activeLlm}
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={() => window.adboardApi.openInExplorer()}
                title={config.workspaceRootPath ?? 'Open local workspace folder'}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 hover:text-indigo-700 transition-colors cursor-pointer truncate"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">Open Vault</span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleToggleTheme()}
                  title="Switch between Light and Boardroom Dark mode"
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  {config.theme === 'dark' ? (
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => store.openSettings('license')}
                  title={
                    store.licenseStatus?.status === 'licensed'
                      ? 'Commercial License active'
                      : 'Open-Source Edition (AGPL-3.0) — click to manage license'
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    store.licenseStatus?.status === 'licensed'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                      : 'bg-slate-200/80 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {store.licenseStatus?.status === 'licensed'
                    ? (store.licenseStatus.payload?.tier ?? 'Licensed').toUpperCase()
                    : 'AGPL-3.0'}
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-white">
          {activeMeeting ? (
            <LiveWorkspace
              meeting={activeMeeting}
              participants={store.participants}
              turns={store.turns}
              segments={store.segments}
              slides={store.slides}
              documents={store.documents}
              meetingGlossary={store.meetingGlossary}
              insights={store.insights}
              memoryAtoms={store.memoryAtoms}
              talkTime={store.talkTime}
              agentStatus={store.agentStatus}
              activeSlideNumber={store.activeSlideNumber}
              slideAutoFollow={store.slideAutoFollow}
              deckProgress={store.deckProgress}
              config={config}
              keyStatuses={store.keyStatuses}
              voiceprintStatus={store.voiceprintStatus}
              meetingVoiceprints={store.meetingVoiceprints}
              introSuggestions={store.introSuggestions}
              interimEvent={store.interimEvent}
              sttStatus={store.sttStatus}
              recordingStats={store.recordingStats}
              activeRecordingMeetingTitle={
                activeRecordingMeeting &&
                activeRecordingMeeting.id !== activeMeeting.id
                  ? activeRecordingMeeting.title
                  : null
              }
              searchQuery={store.searchQuery}
              bookmarkedOnly={store.bookmarkedOnly}
              autoScroll={store.autoScroll}
              audioLevel={store.audioLevel}
              chatMessages={store.chatMessages}
              onAudioLevel={store.setAudioLevel}
              onRecordingStats={store.handleRecordingStats}
              onJumpToMeeting={(id) => void store.selectMeeting(id)}
              onSearchChange={(q) => void store.runTranscriptSearch(q)}
              onToggleBookmarkedOnly={() =>
                store.setBookmarkedOnly(!store.bookmarkedOnly)
              }
              onToggleAutoScroll={() => store.setAutoScroll(!store.autoScroll)}
              onToggleBookmark={store.toggleBookmark}
              onAssignSpeaker={store.assignSpeaker}
              onMergeSpeakers={store.mergeSpeakers}
              onSplitTurnSpeaker={store.splitTurnSpeaker}
              onSaveToLibrary={store.saveSpeakerToVoiceLibrary}
              onDownloadVoiceprintModel={store.downloadVoiceprintModel}
              onRematchSpeakers={store.rematchMeetingSpeakers}
              onConfirmIntro={store.confirmIntroSuggestion}
              onDismissIntro={store.dismissIntroSuggestion}
              onSetActiveSlide={store.setActiveSlide}
              onSetAutoFollowSlides={store.setSlideAutoFollow}
              onIngestDeckOrDocument={store.ingestDeckOrDocument}
              onDeleteDocument={store.deleteDocument}
              onUpsertParticipant={store.upsertParticipant}
              onUpdateMeetingMetadata={(patch) =>
                store.updateMeetingMetadata(activeMeeting.id, patch)
              }
              onUpsertGlossaryTerm={store.upsertMeetingGlossaryTerm}
              onDeleteGlossaryTerm={store.deleteMeetingGlossaryTerm}
              onRebuildGlossary={store.rebuildMeetingGlossary}
              onSaveToAgencyGlossary={store.upsertAgencyGlossaryTerm}
              onAnalyzeNow={store.analyzeMeetingNow}
              onResetAndReanalyze={store.resetAndReanalyzeMeeting}
              onDismissInsight={store.dismissInsight}
              onRestoreDismissedInsights={store.restoreDismissedInsights}
              onAskChat={store.askMeetingChat}
              onClearChat={store.clearMeetingChat}
              onRefreshConfig={store.refreshConfigAndWorkspace}
              onRefreshMeeting={store.refreshActiveMeetingData}
              onOpenSettingsProviders={() => store.openSettings('providers')}
              onOpenVoiceSettings={() => store.openSettings('automation')}
              onOpenCopilotSettings={() => store.openSettings('automation')}
              onOpenDeliverables={() => store.setShowDeliverablesModal(true)}
              meetingAudioStats={store.meetingAudioStats}
              onPurgeMeetingAudio={() => store.purgeMeetingAudio(activeMeeting.id)}
              onOpenPrivacySettings={() => store.openSettings('privacy')}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50/50 relative">
              <div className="max-w-xl w-full text-center space-y-6">
                <div className="space-y-3">
                  <BrandMark size={48} className="mx-auto shadow-sm" />
                  <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                    Start a new recording or upload audio
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Everything stays locally on your computer. Record a live advisory board (up to 8 hours, crash-safe) or import an existing recording to transcribe.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
                  <button
                    type="button"
                    onClick={() => store.setShowNewMeetingModal(true)}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs hover:border-indigo-400 hover:shadow-md transition-all cursor-pointer"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="h-10 w-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                        <Mic className="h-5 w-5" />
                      </div>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                        {modKey}N
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">
                      New Live Advisory Board
                    </div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Record in-person room mics or Zoom/Teams system audio with live transcription and speaker labeling.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => store.setShowUploadModal(true)}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs hover:border-indigo-400 hover:shadow-md transition-all cursor-pointer"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                        <FileAudio className="h-5 w-5" />
                      </div>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                        {modKey}U
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">
                      Upload Existing Recording
                    </div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Import .mp3, .wav, .m4a, or .mp4 files up to 8 hours long and transcribe with your Deepgram or OpenAI key.
                    </p>
                  </button>
                </div>

                {/* Live Local Trust Bar */}
                <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-[11px] text-slate-600 shadow-2xs">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Local Vault Ready
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>OS Keychain Encrypted</span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {isAirGapped
                      ? 'Air-Gapped Mode'
                      : privacyCfg.redactKolNamesBeforeLlm
                        ? 'KOL Names Hidden'
                        : privacyCfg.redactPiiBeforeLlm
                          ? 'Privacy Shield On'
                          : 'Direct BYOK'}
                  </span>
                </div>

                {store.meetings.length > 0 && (
                  <p className="text-xs text-slate-500">
                    Or select a previous advisory board from the sidebar on the left.
                  </p>
                )}
              </div>

              <div className="absolute bottom-4 text-[11px] text-slate-400">
                Built by Kepler26
              </div>
            </div>
          )}
        </main>
      </div>

      {store.showNewMeetingModal && (
        <NewMeetingModal
          onClose={() => store.setShowNewMeetingModal(false)}
          onCreated={async (meeting) => {
            await store.refreshMeetings();
            await store.selectMeeting(meeting.id);
          }}
        />
      )}

      {store.showUploadModal && (
        <AudioUploadModal
          defaultProvider={config.activeBatchStt}
          keyStatuses={store.keyStatuses}
          uploadProgress={store.uploadProgress}
          onClose={() => {
            store.handleUploadProgress(null);
            store.setShowUploadModal(false);
          }}
          onCompleted={async (meeting) => {
            await store.refreshMeetings();
            await store.selectMeeting(meeting.id);
          }}
          onOpenSettings={() => store.openSettings('providers')}
        />
      )}

      {store.showDeliverablesModal && activeMeeting && (
        <DeliverablesStudioModal
          meeting={activeMeeting}
          participants={store.participants}
          turnCount={store.turns.length}
          slides={store.slides}
          documents={store.documents}
          talkTime={store.talkTime}
          storedSummary={store.meetingSummary}
          deliverables={store.deliverables}
          brandKits={store.brandKits}
          summaryProgress={store.summaryProgress}
          config={config}
          keyStatuses={store.keyStatuses}
          onGenerateSummary={store.generateSummary}
          onSaveSummary={store.saveSummary}
          onExportReport={store.exportSummaryReport}
          onExportPptx={store.exportBrandedPptx}
          onUpsertBrandKit={store.upsertBrandKit}
          onOpenBrandKitsSettings={() => {
            store.setShowDeliverablesModal(false);
            store.openSettings('brands');
          }}
          onClose={() => store.setShowDeliverablesModal(false)}
        />
      )}

      {store.showSettingsModal && (
        <SettingsModal
          initialTab={store.settingsTab}
          config={config}
          workspaceStats={store.workspaceStats}
          keyStatuses={store.keyStatuses}
          voiceprintStatus={store.voiceprintStatus}
          voiceLibrary={store.voiceLibrary}
          ontologyStats={store.ontologyStats}
          agencyGlossary={store.agencyGlossary}
          brandKits={store.brandKits}
          licenseStatus={store.licenseStatus}
          privacyAudit={store.privacyAudit}
          isRecordingActive={isRecordingActive}
          onDownloadVoiceprintModel={store.downloadVoiceprintModel}
          onDeleteVoiceLibraryEntry={store.deleteVoiceLibraryEntry}
          onUpsertAgencyGlossaryTerm={store.upsertAgencyGlossaryTerm}
          onDeleteAgencyGlossaryTerm={store.deleteAgencyGlossaryTerm}
          onImportAgencyGlossaryFile={store.importAgencyGlossaryFile}
          onUpsertBrandKit={store.upsertBrandKit}
          onDeleteBrandKit={store.deleteBrandKit}
          onActivateLicense={store.activateLicense}
          onClearLicense={store.clearLicense}
          onRefreshPrivacyAudit={store.refreshPrivacyAudit}
          onClearPrivacyAudit={store.clearPrivacyAudit}
          onExportSecurityBrief={() => store.exportSecurityBrief(activeMeeting?.id)}
          onClearAllVoiceprints={store.clearAllVoiceprints}
          onClose={store.closeSettings}
          onRefresh={store.refreshConfigAndWorkspace}
        />
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Delete "${pendingDelete?.title ?? ''}"?`}
        description="This moves the advisory board folder (audio, transcripts, and exported deliverables) to Trash and removes it from your workspace list."
        confirmLabel="Move to Trash"
        busy={deletingMeeting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDeleteMeeting}
      />
    </div>
  );
}
