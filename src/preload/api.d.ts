import type {
  ActiveSlideEvent,
  AppThemeMode,
  AudioClipResult,
  AudioPurgeResult,
  AudioSegment,
  BatchSttProviderId,
  BootstrapConfig,
  BrandKit,
  BuiltInOntologyStats,
  CreateMeetingInput,
  DeckIngestProgressEvent,
  DeliverableExportRecord,
  ExecutiveSummaryData,
  ExportFormat,
  GlossaryTermEntry,
  InterimTranscriptEvent,
  IntroSuggestionEvent,
  LicenseStatus,
  LiveAgentBundle,
  LiveAgentStatusEvent,
  LlmAskResult,
  LlmChatMessage,
  LlmProviderId,
  MacPermissionsStatus,
  Meeting,
  MeetingAudioStats,
  MeetingDocument,
  MeetingSlide,
  MeetingSubfolder,
  MeetingVoiceprint,
  NetworkAuditEntry,
  Participant,
  ParticipantRole,
  PrivacyPolicyTestResult,
  ProviderKeyStatus,
  ProviderTestResult,
  RecordingStatsEvent,
  SavedVoiceLibraryEntry,
  SecretProviderId,
  StoredMeetingSummary,
  SttStatusEvent,
  SummaryProgressEvent,
  TalkTimeSummary,
  TranscriptTurn,
  UpdateCheckResult,
  UploadProgressEvent,
  UpsertBrandKitInput,
  UpsertGlossaryTermInput,
  UpsertParticipantInput,
  VoiceprintModelStatus,
  WorkspaceStats
} from '../shared/types';

export interface AdboardBridgeApi {
  getConfig(): Promise<BootstrapConfig>;
  updateConfig(patch: Partial<BootstrapConfig>): Promise<BootstrapConfig>;
  completeOnboarding(): Promise<BootstrapConfig>;

  pickWorkspaceFolder(): Promise<string | null>;
  initializeWorkspace(folderPath: string): Promise<WorkspaceStats>;
  getWorkspaceStats(): Promise<WorkspaceStats>;
  openInExplorer(targetPath?: string): Promise<boolean>;
  revealFileInFolder(filePath: string): Promise<boolean>;
  relocateWorkspace(newRootPath: string): Promise<{
    stats: WorkspaceStats;
    previousRootPath: string;
  }>;
  switchWorkspace(targetRootPath: string): Promise<WorkspaceStats>;

  setApiKey(provider: SecretProviderId, apiKey: string): Promise<ProviderKeyStatus[]>;
  deleteApiKey(provider: SecretProviderId): Promise<ProviderKeyStatus[]>;
  getKeyStatuses(): Promise<ProviderKeyStatus[]>;
  testSttProvider(provider: BatchSttProviderId): Promise<ProviderTestResult>;
  testLlmProvider(provider: LlmProviderId): Promise<ProviderTestResult>;

  listMeetings(): Promise<Meeting[]>;
  getMeeting(meetingId: string): Promise<Meeting | null>;
  createMeeting(input: CreateMeetingInput): Promise<Meeting>;
  updateMeeting(
    meetingId: string,
    patch: Partial<{
      title: string;
      clientName: string;
      therapeuticArea: string;
      vocabulary: string[];
    }>
  ): Promise<Meeting | null>;
  completeMeeting(meetingId: string): Promise<Meeting | null>;
  deleteMeeting(meetingId: string): Promise<boolean>;
  openMeetingFolder(meetingId: string, subfolder?: MeetingSubfolder): Promise<string>;
  listAudioSegments(meetingId: string): Promise<AudioSegment[]>;

  listParticipants(meetingId: string): Promise<Participant[]>;
  upsertParticipant(input: UpsertParticipantInput): Promise<Participant>;
  assignSpeaker(payload: {
    meetingId: string;
    speakerLabel: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }): Promise<{
    participants: Participant[];
    turns: TranscriptTurn[];
    voiceprints: MeetingVoiceprint[];
  }>;
  mergeSpeakers(payload: {
    meetingId: string;
    fromLabel: string;
    toLabel: string;
  }): Promise<{
    mergedCount: number;
    participants: Participant[];
    turns: TranscriptTurn[];
    voiceprints: MeetingVoiceprint[];
  }>;

  startRecording(meetingId: string): Promise<RecordingStatsEvent>;
  pauseRecording(): Promise<RecordingStatsEvent>;
  resumeRecording(): Promise<RecordingStatsEvent>;
  stopRecording(): Promise<{ meeting: Meeting | null; stats: RecordingStatsEvent }>;
  getRecordingState(): Promise<RecordingStatsEvent>;
  checkMacPermissions(): Promise<MacPermissionsStatus>;
  sendPcmChunk(chunk: ArrayBuffer | Uint8Array): void;

  pickAudioFile(): Promise<string | null>;
  transcribeAudioFile(payload: {
    filePath: string;
    title: string;
    clientName?: string;
    therapeuticArea?: string;
    vocabulary?: string[];
    provider: BatchSttProviderId;
    existingMeetingId?: string;
  }): Promise<{ meeting: Meeting; turnCount: number }>;

  listTranscriptTurns(meetingId: string): Promise<TranscriptTurn[]>;
  searchTranscriptTurns(meetingId: string, query: string): Promise<TranscriptTurn[]>;
  toggleTurnBookmark(turnId: string): Promise<TranscriptTurn | null>;
  updateTurnSpeaker(payload: {
    turnId: string;
    speakerLabel: string;
    participantId: string | null;
  }): Promise<TranscriptTurn | null>;
  exportTranscript(
    meetingId: string,
    format: ExportFormat
  ): Promise<{ filePath: string; format: ExportFormat; turnCount: number }>;

  askTranscript(payload: {
    meetingId: string;
    question: string;
    history: LlmChatMessage[];
    providerOverride?: LlmProviderId;
  }): Promise<LlmAskResult>;
  listChatMessages(meetingId: string): Promise<LlmChatMessage[]>;
  clearChatMessages(meetingId: string): Promise<boolean>;

  getVoiceprintStatus(): Promise<VoiceprintModelStatus>;
  downloadVoiceprintModel(): Promise<VoiceprintModelStatus>;
  listMeetingVoiceprints(meetingId: string): Promise<MeetingVoiceprint[]>;
  rematchMeetingSpeakers(meetingId: string): Promise<{
    updatedCount: number;
    participants: Participant[];
    turns: TranscriptTurn[];
    voiceprints: MeetingVoiceprint[];
  }>;
  splitTurnSpeaker(payload: {
    meetingId: string;
    turnId: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }): Promise<{
    targetLabel: string;
    participants: Participant[];
    turns: TranscriptTurn[];
    voiceprints: MeetingVoiceprint[];
  }>;
  listVoiceLibrary(): Promise<SavedVoiceLibraryEntry[]>;
  saveToVoiceLibrary(payload: {
    meetingId: string;
    speakerLabel: string;
    name: string;
    role: ParticipantRole;
    affiliation?: string;
  }): Promise<SavedVoiceLibraryEntry[]>;
  deleteVoiceLibraryEntry(id: string): Promise<SavedVoiceLibraryEntry[]>;
  getAudioClip(payload: {
    meetingId: string;
    startMs: number;
    endMs: number;
  }): Promise<AudioClipResult>;

  pickDeckFile(kind?: 'deck' | 'reference'): Promise<string | null>;
  ingestDeckFile(payload: {
    meetingId: string;
    filePath: string;
    kind: 'deck' | 'reference';
  }): Promise<{
    meeting: Meeting;
    document: MeetingDocument;
    slides: MeetingSlide[];
    participants: Participant[];
    glossary: GlossaryTermEntry[];
    llmUsed: boolean;
  }>;
  listMeetingSlides(meetingId: string): Promise<MeetingSlide[]>;
  listMeetingDocuments(meetingId: string): Promise<MeetingDocument[]>;
  deleteMeetingDocument(docId: string): Promise<{ deleted: boolean }>;
  getSlideImageDataUrl(filePath: string): Promise<string | null>;
  readDocumentBytes(filePath: string): Promise<Uint8Array | null>;
  saveSlideImages(payload: {
    meetingId: string;
    images: Array<{ slideNumber: number; dataUrl: string }>;
  }): Promise<MeetingSlide[]>;
  setActiveSlide(meetingId: string, slideNumber: number | null): Promise<Meeting | null>;
  setAutoFollowSlides(meetingId: string, enabled: boolean): Promise<boolean>;

  listMeetingGlossary(meetingId: string): Promise<GlossaryTermEntry[]>;
  upsertMeetingGlossaryTerm(
    meetingId: string,
    entry: UpsertGlossaryTermInput
  ): Promise<{
    term: GlossaryTermEntry;
    glossary: GlossaryTermEntry[];
    meeting: Meeting;
  }>;
  deleteMeetingGlossaryTerm(
    meetingId: string,
    termId: string
  ): Promise<{ meeting: Meeting; glossary: GlossaryTermEntry[] }>;
  rebuildMeetingGlossary(
    meetingId: string
  ): Promise<{ meeting: Meeting; glossary: GlossaryTermEntry[] }>;
  listAgencyGlossary(): Promise<GlossaryTermEntry[]>;
  upsertAgencyGlossaryTerm(entry: UpsertGlossaryTermInput): Promise<GlossaryTermEntry[]>;
  deleteAgencyGlossaryTerm(id: string): Promise<GlossaryTermEntry[]>;
  importAgencyGlossaryFile(): Promise<{
    canceled: boolean;
    importedCount: number;
    terms: GlossaryTermEntry[];
  }>;
  getOntologyStats(): Promise<BuiltInOntologyStats>;

  getAgentState(meetingId: string): Promise<LiveAgentBundle>;
  analyzeMeetingNow(
    meetingId: string,
    providerOverride?: LlmProviderId
  ): Promise<LiveAgentBundle>;
  resetAndReanalyzeMeeting(
    meetingId: string,
    providerOverride?: LlmProviderId
  ): Promise<LiveAgentBundle>;
  dismissInsight(meetingId: string, insightId: string): Promise<LiveAgentBundle>;
  restoreDismissedInsights(meetingId: string): Promise<LiveAgentBundle>;

  getMeetingSummary(meetingId: string): Promise<StoredMeetingSummary | null>;
  generateMeetingSummary(payload: {
    meetingId: string;
    anonymizeKols?: boolean;
    providerOverride?: LlmProviderId;
  }): Promise<StoredMeetingSummary>;
  saveMeetingSummary(payload: {
    meetingId: string;
    summary: ExecutiveSummaryData;
    anonymizeKols: boolean;
  }): Promise<StoredMeetingSummary>;
  exportSummaryReport(payload: {
    meetingId: string;
    format: 'docx' | 'md';
    anonymizeKols: boolean;
  }): Promise<{
    filePath: string;
    fileName: string;
    record: DeliverableExportRecord;
  }>;
  exportBrandedPptx(payload: {
    meetingId: string;
    brandKitId: string;
    anonymizeKols: boolean;
    includeTalkTimeChart?: boolean;
    includeSlideVisuals?: boolean;
    includeQuotesAppendix?: boolean;
  }): Promise<{
    filePath: string;
    fileName: string;
    slideCount: number;
    record: DeliverableExportRecord;
  }>;
  listDeliverables(meetingId: string): Promise<DeliverableExportRecord[]>;
  openDeliverableFile(filePath: string): Promise<boolean>;
  listBrandKits(): Promise<BrandKit[]>;
  upsertBrandKit(input: UpsertBrandKitInput): Promise<BrandKit[]>;
  deleteBrandKit(id: string): Promise<BrandKit[]>;
  pickBrandKitLogo(): Promise<string | null>;
  extractBrandKitFromPptx(payload?: {
    filePath?: string;
    meetingId?: string;
  }): Promise<{
    canceled: boolean;
    draft?: UpsertBrandKitInput;
    sourceFileName?: string;
  }>;
  syncWindowTheme(theme: AppThemeMode, isDark: boolean): Promise<boolean>;
  getLicenseStatus(): Promise<LicenseStatus>;
  activateLicense(licenseKey: string): Promise<LicenseStatus>;
  clearLicense(): Promise<LicenseStatus>;

  listPrivacyAudit(): Promise<NetworkAuditEntry[]>;
  clearPrivacyAudit(): Promise<NetworkAuditEntry[]>;
  exportSecurityBrief(
    meetingId?: string
  ): Promise<{ filePath: string; fileName: string }>;
  getMeetingAudioStats(meetingId: string): Promise<MeetingAudioStats>;
  purgeMeetingAudio(meetingId: string): Promise<AudioPurgeResult>;
  clearAllVoiceprints(): Promise<{
    libraryDeleted: number;
    meetingVoiceprintsDeleted: number;
  }>;
  testPrivacyPolicy(customHost?: string): Promise<PrivacyPolicyTestResult>;

  getUpdateInfo(): Promise<UpdateCheckResult>;
  checkForUpdates(manifestUrl?: string): Promise<UpdateCheckResult>;
  openUpdatesPage(url?: string): Promise<boolean>;

  onInterimTranscript(cb: (event: InterimTranscriptEvent) => void): () => void;
  onFinalTranscript(cb: (turns: TranscriptTurn[]) => void): () => void;
  onSttStatus(cb: (status: SttStatusEvent) => void): () => void;
  onRecordingStats(cb: (stats: RecordingStatsEvent) => void): () => void;
  onUploadProgress(cb: (event: UploadProgressEvent) => void): () => void;
  onVoiceprintDownload(cb: (status: VoiceprintModelStatus) => void): () => void;
  onIntroSuggestion(cb: (event: IntroSuggestionEvent) => void): () => void;
  onDeckProgress(cb: (event: DeckIngestProgressEvent) => void): () => void;
  onActiveSlide(cb: (event: ActiveSlideEvent) => void): () => void;
  onAgentInsights(cb: (bundle: LiveAgentBundle) => void): () => void;
  onAgentStatus(cb: (status: LiveAgentStatusEvent) => void): () => void;
  onTalkTime(
    cb: (payload: { meetingId: string; talkTime: TalkTimeSummary }) => void
  ): () => void;
  onSummaryProgress(cb: (event: SummaryProgressEvent) => void): () => void;
}

declare global {
  interface Window {
    adboardApi: AdboardBridgeApi;
  }
}
