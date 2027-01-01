import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type {
  ActiveSlideEvent,
  AppThemeMode,
  AudioPurgeResult,
  BatchSttProviderId,
  BootstrapConfig,
  CreateMeetingInput,
  DeckIngestProgressEvent,
  ExecutiveSummaryData,
  ExportFormat,
  InterimTranscriptEvent,
  IntroSuggestionEvent,
  LiveAgentBundle,
  LiveAgentStatusEvent,
  LlmChatMessage,
  LlmProviderId,
  MeetingAudioStats,
  MeetingSubfolder,
  NetworkAuditEntry,
  ParticipantRole,
  RecordingStatsEvent,
  SecretProviderId,
  SttStatusEvent,
  SummaryProgressEvent,
  TalkTimeSummary,
  TranscriptTurn,
  UpdateCheckResult,
  UploadProgressEvent,
  UpsertBrandKitInput,
  UpsertGlossaryTermInput,
  UpsertParticipantInput,
  VoiceprintModelStatus
} from '../shared/types';

function subscribe<T>(channel: string, handler: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

export const adboardApi = {
  // Config
  getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_GET),
  updateConfig: (patch: Partial<BootstrapConfig>) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONFIG_UPDATE, patch),
  completeOnboarding: () => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_COMPLETE_ONBOARDING),

  // Workspace
  pickWorkspaceFolder: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK_FOLDER),
  initializeWorkspace: (folderPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_INITIALIZE, folderPath),
  getWorkspaceStats: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET_STATS),
  openInExplorer: (targetPath?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN_IN_EXPLORER, targetPath),
  revealFileInFolder: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REVEAL_FILE, filePath),
  relocateWorkspace: (newRootPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_RELOCATE, newRootPath),
  switchWorkspace: (targetRootPath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SWITCH, targetRootPath),

  // Secrets & Provider Tests
  setApiKey: (provider: SecretProviderId, apiKey: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SECRETS_SET_KEY, { provider, apiKey }),
  deleteApiKey: (provider: SecretProviderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SECRETS_DELETE_KEY, provider),
  getKeyStatuses: () => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_GET_STATUSES),
  testSttProvider: (provider: BatchSttProviderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_TEST_STT, provider),
  testLlmProvider: (provider: LlmProviderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_TEST_LLM, provider),

  // Meetings
  listMeetings: () => ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_LIST),
  getMeeting: (meetingId: string) => ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_GET, meetingId),
  createMeeting: (input: CreateMeetingInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_CREATE, input),
  updateMeeting: (
    meetingId: string,
    patch: Partial<{
      title: string;
      clientName: string;
      therapeuticArea: string;
      vocabulary: string[];
    }>
  ) => ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_UPDATE, { meetingId, patch }),
  completeMeeting: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_COMPLETE, meetingId),
  deleteMeeting: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_DELETE, meetingId),
  openMeetingFolder: (meetingId: string, subfolder?: MeetingSubfolder) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_OPEN_FOLDER, { meetingId, subfolder }),
  listAudioSegments: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEETINGS_LIST_SEGMENTS, meetingId),

  // Participants & Speaker Labeling
  listParticipants: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PARTICIPANTS_LIST, meetingId),
  upsertParticipant: (input: UpsertParticipantInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.PARTICIPANTS_UPSERT, input),
  assignSpeaker: (payload: {
    meetingId: string;
    speakerLabel: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => ipcRenderer.invoke(IPC_CHANNELS.PARTICIPANTS_ASSIGN_SPEAKER, payload),
  mergeSpeakers: (payload: { meetingId: string; fromLabel: string; toLabel: string }) =>
    ipcRenderer.invoke(IPC_CHANNELS.PARTICIPANTS_MERGE_SPEAKERS, payload),

  // Recording
  startRecording: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.RECORDING_START, meetingId),
  pauseRecording: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDING_PAUSE),
  resumeRecording: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDING_RESUME),
  stopRecording: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDING_STOP),
  getRecordingState: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDING_GET_STATE),
  checkMacPermissions: () =>
    ipcRenderer.invoke(IPC_CHANNELS.RECORDING_CHECK_MAC_PERMISSIONS),
  sendPcmChunk: (chunk: ArrayBuffer | Uint8Array) =>
    ipcRenderer.send(IPC_CHANNELS.AUDIO_PCM_CHUNK, chunk),

  // Uploads
  pickAudioFile: () => ipcRenderer.invoke(IPC_CHANNELS.UPLOAD_PICK_AUDIO_FILE),
  transcribeAudioFile: (payload: {
    filePath: string;
    title: string;
    clientName?: string;
    therapeuticArea?: string;
    vocabulary?: string[];
    provider: BatchSttProviderId;
    existingMeetingId?: string;
  }) => ipcRenderer.invoke(IPC_CHANNELS.UPLOAD_TRANSCRIBE_AUDIO_FILE, payload),

  // Transcript & Export
  listTranscriptTurns: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_LIST, meetingId),
  searchTranscriptTurns: (meetingId: string, query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_SEARCH, { meetingId, query }),
  toggleTurnBookmark: (turnId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_TOGGLE_BOOKMARK, turnId),
  updateTurnSpeaker: (payload: {
    turnId: string;
    speakerLabel: string;
    participantId: string | null;
  }) => ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_UPDATE_TURN_SPEAKER, payload),
  exportTranscript: (meetingId: string, format: ExportFormat) =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_EXPORT, { meetingId, format }),

  // BYOK LLM
  askTranscript: (payload: {
    meetingId: string;
    question: string;
    history: LlmChatMessage[];
    providerOverride?: LlmProviderId;
  }) => ipcRenderer.invoke(IPC_CHANNELS.LLM_ASK_TRANSCRIPT, payload),
  listChatMessages: (meetingId: string): Promise<LlmChatMessage[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.LLM_LIST_CHAT, meetingId),
  clearChatMessages: (meetingId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.LLM_CLEAR_CHAT, meetingId),

  // Voiceprints & Audio Clip Playback
  getVoiceprintStatus: () => ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_GET_STATUS),
  downloadVoiceprintModel: () => ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_DOWNLOAD_MODEL),
  listMeetingVoiceprints: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_LIST_MEETING, meetingId),
  rematchMeetingSpeakers: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_REMATCH_MEETING, meetingId),
  splitTurnSpeaker: (payload: {
    meetingId: string;
    turnId: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_SPLIT_TURN_SPEAKER, payload),
  listVoiceLibrary: () => ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_LIBRARY_LIST),
  saveToVoiceLibrary: (payload: {
    meetingId: string;
    speakerLabel: string;
    name: string;
    role: ParticipantRole;
    affiliation?: string;
  }) => ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_LIBRARY_SAVE, payload),
  deleteVoiceLibraryEntry: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.VOICEPRINT_LIBRARY_DELETE, id),
  getAudioClip: (payload: { meetingId: string; startMs: number; endMs: number }) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUDIO_GET_CLIP, payload),

  // Phase 3: AdBoard Deck, Live Slide Tracking & 3-Layer Scientific Glossary
  pickDeckFile: (kind: 'deck' | 'reference' = 'deck') =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_PICK_FILE, kind),
  ingestDeckFile: (payload: { meetingId: string; filePath: string; kind: 'deck' | 'reference' }) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_INGEST_FILE, payload),
  listMeetingSlides: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_LIST_SLIDES, meetingId),
  listMeetingDocuments: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_LIST_DOCUMENTS, meetingId),
  deleteMeetingDocument: (docId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_DELETE_DOCUMENT, docId),
  getSlideImageDataUrl: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_GET_SLIDE_IMAGE, filePath),
  readDocumentBytes: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_READ_DOCUMENT_BYTES, filePath),
  saveSlideImages: (payload: {
    meetingId: string;
    images: Array<{ slideNumber: number; dataUrl: string }>;
  }) => ipcRenderer.invoke(IPC_CHANNELS.DECK_SAVE_SLIDE_IMAGES, payload),
  setActiveSlide: (meetingId: string, slideNumber: number | null) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_SET_ACTIVE_SLIDE, { meetingId, slideNumber }),
  setAutoFollowSlides: (meetingId: string, enabled: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.DECK_SET_AUTO_FOLLOW, { meetingId, enabled }),

  listMeetingGlossary: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_LIST_MEETING, meetingId),
  upsertMeetingGlossaryTerm: (meetingId: string, entry: UpsertGlossaryTermInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_UPSERT_MEETING, { meetingId, entry }),
  deleteMeetingGlossaryTerm: (meetingId: string, termId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_DELETE_MEETING, { meetingId, termId }),
  rebuildMeetingGlossary: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_REBUILD_MEETING, meetingId),
  listAgencyGlossary: () => ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_LIST_AGENCY),
  upsertAgencyGlossaryTerm: (entry: UpsertGlossaryTermInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_UPSERT_AGENCY, entry),
  deleteAgencyGlossaryTerm: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_DELETE_AGENCY, id),
  importAgencyGlossaryFile: () => ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_IMPORT_AGENCY),
  getOntologyStats: () => ipcRenderer.invoke(IPC_CHANNELS.GLOSSARY_ONTOLOGY_STATS),

  // Phase 4: Live AI Agent Sidebar (Copilot) & Talk-Time Balance
  getAgentState: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_GET_STATE, meetingId),
  analyzeMeetingNow: (meetingId: string, providerOverride?: LlmProviderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_ANALYZE_NOW, { meetingId, providerOverride }),
  resetAndReanalyzeMeeting: (meetingId: string, providerOverride?: LlmProviderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_RESET_AND_REANALYZE, {
      meetingId,
      providerOverride
    }),
  dismissInsight: (meetingId: string, insightId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_DISMISS_INSIGHT, { meetingId, insightId }),
  restoreDismissedInsights: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_RESTORE_INSIGHTS, meetingId),

  // Phase 5: Executive Summary, Branded PPTX Deliverables & Offline Licensing
  getMeetingSummary: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUMMARY_GET, meetingId),
  generateMeetingSummary: (payload: {
    meetingId: string;
    anonymizeKols?: boolean;
    providerOverride?: LlmProviderId;
  }) => ipcRenderer.invoke(IPC_CHANNELS.SUMMARY_GENERATE, payload),
  saveMeetingSummary: (payload: {
    meetingId: string;
    summary: ExecutiveSummaryData;
    anonymizeKols: boolean;
  }) => ipcRenderer.invoke(IPC_CHANNELS.SUMMARY_SAVE, payload),
  exportSummaryReport: (payload: {
    meetingId: string;
    format: 'docx' | 'md';
    anonymizeKols: boolean;
  }) => ipcRenderer.invoke(IPC_CHANNELS.SUMMARY_EXPORT_REPORT, payload),
  exportBrandedPptx: (payload: {
    meetingId: string;
    brandKitId: string;
    anonymizeKols: boolean;
    includeTalkTimeChart?: boolean;
    includeSlideVisuals?: boolean;
    includeQuotesAppendix?: boolean;
  }) => ipcRenderer.invoke(IPC_CHANNELS.DECK_EXPORT_PPTX, payload),
  listDeliverables: (meetingId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELIVERABLES_LIST, meetingId),
  openDeliverableFile: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELIVERABLES_OPEN_FILE, filePath),
  listBrandKits: () => ipcRenderer.invoke(IPC_CHANNELS.BRAND_KITS_LIST),
  upsertBrandKit: (input: UpsertBrandKitInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRAND_KITS_UPSERT, input),
  deleteBrandKit: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRAND_KITS_DELETE, id),
  pickBrandKitLogo: () => ipcRenderer.invoke(IPC_CHANNELS.BRAND_KITS_PICK_LOGO),
  extractBrandKitFromPptx: (payload?: {
    filePath?: string;
    meetingId?: string;
  }) => ipcRenderer.invoke(IPC_CHANNELS.BRAND_KITS_EXTRACT_FROM_PPTX, payload ?? {}),
  syncWindowTheme: (theme: AppThemeMode, isDark: boolean): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SYNC_THEME, { theme, isDark }),
  getLicenseStatus: () => ipcRenderer.invoke(IPC_CHANNELS.LICENSE_GET_STATUS),
  activateLicense: (licenseKey: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.LICENSE_ACTIVATE, licenseKey),
  clearLicense: () => ipcRenderer.invoke(IPC_CHANNELS.LICENSE_CLEAR),

  // Phase 6: Enterprise Security & Privacy Controls
  listPrivacyAudit: (): Promise<NetworkAuditEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_LIST_AUDIT),
  clearPrivacyAudit: (): Promise<NetworkAuditEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_CLEAR_AUDIT),
  exportSecurityBrief: (
    meetingId?: string
  ): Promise<{ filePath: string; fileName: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_EXPORT_SECURITY_BRIEF, { meetingId }),
  getMeetingAudioStats: (meetingId: string): Promise<MeetingAudioStats> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_GET_MEETING_AUDIO_STATS, meetingId),
  purgeMeetingAudio: (meetingId: string): Promise<AudioPurgeResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_PURGE_MEETING_AUDIO, meetingId),
  clearAllVoiceprints: (): Promise<{
    libraryDeleted: number;
    meetingVoiceprintsDeleted: number;
  }> => ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_CLEAR_ALL_VOICEPRINTS),
  testPrivacyPolicy: (
    customHost?: string
  ): Promise<import('../shared/types').PrivacyPolicyTestResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_TEST_POLICY, { customHost }),

  getUpdateInfo: (): Promise<UpdateCheckResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATES_GET_INFO),
  checkForUpdates: (manifestUrl?: string): Promise<UpdateCheckResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATES_CHECK, { manifestUrl }),
  openUpdatesPage: (url?: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATES_OPEN_PAGE, { url }),

  // Live Events
  onInterimTranscript: (cb: (event: InterimTranscriptEvent) => void) =>
    subscribe<InterimTranscriptEvent>(IPC_CHANNELS.EVENT_INTERIM_TRANSCRIPT, cb),
  onFinalTranscript: (cb: (turns: TranscriptTurn[]) => void) =>
    subscribe<TranscriptTurn[]>(IPC_CHANNELS.EVENT_FINAL_TRANSCRIPT, cb),
  onSttStatus: (cb: (status: SttStatusEvent) => void) =>
    subscribe<SttStatusEvent>(IPC_CHANNELS.EVENT_STT_STATUS, cb),
  onRecordingStats: (cb: (stats: RecordingStatsEvent) => void) =>
    subscribe<RecordingStatsEvent>(IPC_CHANNELS.EVENT_RECORDING_STATS, cb),
  onUploadProgress: (cb: (event: UploadProgressEvent) => void) =>
    subscribe<UploadProgressEvent>(IPC_CHANNELS.EVENT_UPLOAD_PROGRESS, cb),
  onVoiceprintDownload: (cb: (status: VoiceprintModelStatus) => void) =>
    subscribe<VoiceprintModelStatus>(IPC_CHANNELS.EVENT_VOICEPRINT_DOWNLOAD, cb),
  onIntroSuggestion: (cb: (event: IntroSuggestionEvent) => void) =>
    subscribe<IntroSuggestionEvent>(IPC_CHANNELS.EVENT_INTRO_SUGGESTION, cb),
  onDeckProgress: (cb: (event: DeckIngestProgressEvent) => void) =>
    subscribe<DeckIngestProgressEvent>(IPC_CHANNELS.EVENT_DECK_PROGRESS, cb),
  onActiveSlide: (cb: (event: ActiveSlideEvent) => void) =>
    subscribe<ActiveSlideEvent>(IPC_CHANNELS.EVENT_ACTIVE_SLIDE, cb),
  onAgentInsights: (cb: (bundle: LiveAgentBundle) => void) =>
    subscribe<LiveAgentBundle>(IPC_CHANNELS.EVENT_AGENT_INSIGHTS, cb),
  onAgentStatus: (cb: (status: LiveAgentStatusEvent) => void) =>
    subscribe<LiveAgentStatusEvent>(IPC_CHANNELS.EVENT_AGENT_STATUS, cb),
  onTalkTime: (cb: (payload: { meetingId: string; talkTime: TalkTimeSummary }) => void) =>
    subscribe<{ meetingId: string; talkTime: TalkTimeSummary }>(
      IPC_CHANNELS.EVENT_TALK_TIME,
      cb
    ),
  onSummaryProgress: (cb: (event: SummaryProgressEvent) => void) =>
    subscribe<SummaryProgressEvent>(IPC_CHANNELS.EVENT_SUMMARY_PROGRESS, cb)
};

contextBridge.exposeInMainWorld('adboardApi', adboardApi);
