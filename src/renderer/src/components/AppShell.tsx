import {
  FileAudio,
  FolderOpen,
  Mic,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react';
import { formatDurationMs } from '../../../shared/format';
import { useAppStore } from '../store/app-store';
import { AudioUploadModal } from './AudioUploadModal';
import { DeliverablesStudioModal } from './DeliverablesStudioModal';
import { LiveWorkspace } from './LiveWorkspace';
import { NewMeetingModal } from './NewMeetingModal';
import { SettingsModal } from './SettingsModal';

export function AppShell() {
  const store = useAppStore();
  const config = store.config!;
  const activeMeeting =
    store.meetings.find((m) => m.id === store.activeMeetingId) ?? null;

  const isRecordingActive = store.recordingStats.state !== 'idle';
  const activeRecordingMeeting = isRecordingActive
    ? store.meetings.find((m) => m.id === store.recordingStats.meetingId) ?? null
    : null;

  const handleDeleteMeeting = async (
    e: React.MouseEvent,
    meetingId: string,
    title: string
  ) => {
    e.stopPropagation();
    if (!window.confirm(`Move "${title}" and its local folder to Trash?`)) {
      return;
    }
    await window.adboardApi.deleteMeeting(meetingId);
    await store.refreshMeetings();
    if (store.activeMeetingId === meetingId) {
      const next = useAppStore.getState().meetings[0]?.id ?? null;
      await store.selectMeeting(next);
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Left Navigation Sidebar */}
      <aside className="w-72 shrink-0 border-r border-slate-200 bg-slate-900 text-slate-100 flex flex-col">
        <div className="px-4 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-xl bg-indigo-500 flex items-center justify-center text-white shadow-sm">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-white">
                AdBoard Insights
              </div>
              <div className="text-[10px] text-slate-400">
                Local-First BYOK MedComms
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => store.setShowNewMeetingModal(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              New Live
            </button>
            <button
              type="button"
              onClick={() => store.setShowUploadModal(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload
            </button>
          </div>
        </div>

        {/* Meetings List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Advisory Boards ({store.meetings.length})
          </div>

          {store.meetings.length === 0 ? (
            <div className="px-2 py-4 text-xs text-slate-400 leading-relaxed">
              No advisory boards yet. Start a live recording or upload an audio file.
            </div>
          ) : (
            store.meetings.map((m) => {
              const selected = m.id === store.activeMeetingId;
              const isLive =
                store.recordingStats.state !== 'idle' &&
                store.recordingStats.meetingId === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => void store.selectMeeting(m.id)}
                  className={`group relative rounded-xl px-3 py-2.5 cursor-pointer transition-colors ${
                    selected
                      ? 'bg-slate-800 text-white ring-1 ring-indigo-500/60'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium truncate pr-4">{m.title}</div>
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteMeeting(e, m.id, m.title)}
                      title="Delete meeting"
                      className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 transition-opacity"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                    <span className="truncate max-w-[130px]">
                      {m.clientName || (m.sourceType === 'upload' ? 'Uploaded Audio' : 'Live Session')}
                    </span>
                    <span className="tabular-nums flex items-center gap-1">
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
            })
          )}
        </div>

        {/* Local Folder Footer & Settings */}
        <div className="border-t border-slate-800 p-3 space-y-2 bg-slate-950/50">
          <button
            type="button"
            onClick={() => window.adboardApi.openInExplorer()}
            title={config.workspaceRootPath ?? ''}
            className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-300 hover:bg-slate-800 transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-slate-500 uppercase font-semibold">
                Local Folder
              </div>
              <div className="truncate font-mono text-[10px] text-slate-300">
                {config.workspaceRootPath}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => store.openSettings('providers')}
            className="w-full flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Settings className="h-3.5 w-3.5 text-slate-400" />
              Settings &amp; API Keys
            </span>
            <span className="text-[10px] uppercase text-indigo-400 font-semibold">
              {config.activeLlm}
            </span>
          </button>

          <button
            type="button"
            onClick={() => store.openSettings('license')}
            className="w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <ShieldCheck
                className={`h-3.5 w-3.5 ${
                  store.licenseStatus?.status === 'licensed'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              />
              {store.licenseStatus?.status === 'licensed'
                ? 'Commercial License'
                : 'Open-Source (AGPL-3.0)'}
            </span>
            <span
              className={`text-[10px] font-semibold uppercase ${
                store.licenseStatus?.status === 'licensed'
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {store.licenseStatus?.status === 'licensed'
                ? store.licenseStatus.payload?.tier ?? 'pro'
                : 'License'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0">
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
              activeRecordingMeeting && activeRecordingMeeting.id !== activeMeeting.id
                ? activeRecordingMeeting.title
                : null
            }
            searchQuery={store.searchQuery}
            bookmarkedOnly={store.bookmarkedOnly}
            autoScroll={store.autoScroll}
            audioLevel={store.audioLevel}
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
            onUpsertGlossaryTerm={store.upsertMeetingGlossaryTerm}
            onDeleteGlossaryTerm={store.deleteMeetingGlossaryTerm}
            onRebuildGlossary={store.rebuildMeetingGlossary}
            onSaveToAgencyGlossary={store.upsertAgencyGlossaryTerm}
            onAnalyzeNow={store.analyzeMeetingNow}
            onResetAndReanalyze={store.resetAndReanalyzeMeeting}
            onDismissInsight={store.dismissInsight}
            onRestoreDismissedInsights={store.restoreDismissedInsights}
            onRefreshConfig={store.refreshConfigAndWorkspace}
            onRefreshMeeting={store.refreshActiveMeetingData}
            onOpenSettingsProviders={() => store.openSettings('providers')}
            onOpenVoiceSettings={() => store.openSettings('voiceprints')}
            onOpenCopilotSettings={() => store.openSettings('copilot')}
            onOpenDeliverables={() => store.setShowDeliverablesModal(true)}
            meetingAudioStats={store.meetingAudioStats}
            onPurgeMeetingAudio={() => store.purgeMeetingAudio(activeMeeting.id)}
            onOpenPrivacySettings={() => store.openSettings('privacy')}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="max-w-xl w-full text-center space-y-6">
              <div>
                <h1 className="text-2xl font-semibold text-slate-900">
                  Welcome to AdBoard Insights
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                  Start recording a live advisory board (up to 8 hours, crash-safe to your local folder) or upload an existing recording to transcribe.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
                <button
                  type="button"
                  onClick={() => store.setShowNewMeetingModal(true)}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs hover:border-indigo-400 hover:shadow-md transition-all"
                >
                  <div className="h-10 w-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mb-3">
                    <Mic className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    New Live Advisory Board
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Record in-person room mics or Zoom/Teams system audio with live transcription and speaker labeling.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => store.setShowUploadModal(true)}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs hover:border-indigo-400 hover:shadow-md transition-all"
                >
                  <div className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
                    <FileAudio className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    Upload Existing Recording
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Import .mp3, .wav, .m4a, or .mp4 files up to 8 hours long and transcribe with your Deepgram or OpenAI key.
                  </p>
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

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
    </div>
  );
}
