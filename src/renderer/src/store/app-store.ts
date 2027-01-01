import { create } from 'zustand';
import type {
  ActiveSlideEvent,
  AudioSegment,
  BootstrapConfig,
  BrandKit,
  BuiltInOntologyStats,
  DeckIngestProgressEvent,
  DeliverableExportRecord,
  ExecutiveSummaryData,
  GlossaryTermEntry,
  InterimTranscriptEvent,
  IntroSuggestionEvent,
  LicenseStatus,
  LiveAgentBundle,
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
  NetworkAuditEntry,
  Participant,
  ParticipantRole,
  ProviderKeyStatus,
  RecordingStatsEvent,
  SavedVoiceLibraryEntry,
  StoredMeetingSummary,
  SttStatusEvent,
  SummaryProgressEvent,
  TalkTimeSummary,
  TranscriptTurn,
  UploadProgressEvent,
  UpsertBrandKitInput,
  UpsertGlossaryTermInput,
  UpsertParticipantInput,
  VoiceprintModelStatus,
  WorkspaceStats
} from '../../../shared/types';

export type SettingsTabId =
  | 'providers'
  | 'automation'
  | 'glossary'
  | 'brands'
  | 'privacy'
  | 'license';

interface AppState {
  bootstrapped: boolean;
  config: BootstrapConfig | null;
  workspaceStats: WorkspaceStats | null;
  keyStatuses: ProviderKeyStatus[];
  voiceprintStatus: VoiceprintModelStatus | null;
  voiceLibrary: SavedVoiceLibraryEntry[];

  meetings: Meeting[];
  activeMeetingId: string | null;
  participants: Participant[];
  turns: TranscriptTurn[];
  segments: AudioSegment[];
  meetingVoiceprints: MeetingVoiceprint[];
  introSuggestions: IntroSuggestionEvent[];
  slides: MeetingSlide[];
  documents: MeetingDocument[];
  meetingGlossary: GlossaryTermEntry[];
  agencyGlossary: GlossaryTermEntry[];
  ontologyStats: BuiltInOntologyStats | null;
  activeSlideNumber: number | null;
  slideAutoFollow: boolean;
  deckProgress: DeckIngestProgressEvent | null;
  insights: LiveInsight[];
  memoryAtoms: MemoryAtom[];
  talkTime: TalkTimeSummary | null;
  agentStatus: LiveAgentStatusEvent | null;
  meetingSummary: StoredMeetingSummary | null;
  deliverables: DeliverableExportRecord[];
  brandKits: BrandKit[];
  licenseStatus: LicenseStatus | null;
  summaryProgress: SummaryProgressEvent | null;
  privacyAudit: NetworkAuditEntry[];
  meetingAudioStats: MeetingAudioStats | null;
  chatMessages: LlmChatMessage[];

  searchQuery: string;
  bookmarkedOnly: boolean;
  autoScroll: boolean;

  interimEvent: InterimTranscriptEvent | null;
  sttStatus: SttStatusEvent | null;
  recordingStats: RecordingStatsEvent;
  uploadProgress: UploadProgressEvent | null;
  audioLevel: number;

  showNewMeetingModal: boolean;
  showUploadModal: boolean;
  showDeliverablesModal: boolean;
  showSettingsModal: boolean;
  settingsTab: SettingsTabId;

  setAudioLevel: (level: number) => void;
  setSearchQuery: (q: string) => void;
  setBookmarkedOnly: (v: boolean) => void;
  setAutoScroll: (v: boolean) => void;
  setShowNewMeetingModal: (open: boolean) => void;
  setShowUploadModal: (open: boolean) => void;
  setShowDeliverablesModal: (open: boolean) => void;
  openSettings: (tab?: SettingsTabId) => void;
  closeSettings: () => void;

  bootstrap: () => Promise<void>;
  refreshConfigAndWorkspace: () => Promise<void>;
  refreshKeyStatuses: () => Promise<void>;
  refreshMeetings: () => Promise<void>;
  selectMeeting: (meetingId: string | null) => Promise<void>;
  refreshActiveMeetingData: () => Promise<void>;
  updateMeetingMetadata: (
    meetingId: string,
    patch: { title?: string; clientName?: string; therapeuticArea?: string }
  ) => Promise<void>;
  upsertParticipant: (input: UpsertParticipantInput) => Promise<void>;
  askMeetingChat: (question: string, providerOverride?: LlmProviderId) => Promise<void>;
  clearMeetingChat: () => Promise<void>;
  runTranscriptSearch: (query: string) => Promise<void>;

  assignSpeaker: (payload: {
    speakerLabel: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => Promise<void>;
  mergeSpeakers: (fromLabel: string, toLabel: string) => Promise<void>;
  splitTurnSpeaker: (payload: {
    turnId: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => Promise<string | null>;
  rematchMeetingSpeakers: () => Promise<number>;
  downloadVoiceprintModel: () => Promise<VoiceprintModelStatus>;
  saveSpeakerToVoiceLibrary: (payload: {
    speakerLabel: string;
    name: string;
    role: ParticipantRole;
    affiliation?: string;
  }) => Promise<void>;
  deleteVoiceLibraryEntry: (id: string) => Promise<void>;
  confirmIntroSuggestion: (suggestion: IntroSuggestionEvent) => Promise<void>;
  dismissIntroSuggestion: (speakerLabel: string) => void;

  toggleBookmark: (turnId: string) => Promise<void>;
  updateSingleTurnSpeaker: (
    turnId: string,
    speakerLabel: string,
    participantId: string | null
  ) => Promise<void>;

  handleInterimEvent: (ev: InterimTranscriptEvent) => void;
  handleFinalTurns: (incoming: TranscriptTurn[]) => void;
  handleSttStatus: (status: SttStatusEvent) => void;
  handleRecordingStats: (stats: RecordingStatsEvent) => void;
  handleUploadProgress: (ev: UploadProgressEvent | null) => void;
  handleVoiceprintDownload: (status: VoiceprintModelStatus) => void;
  handleIntroSuggestion: (ev: IntroSuggestionEvent) => void;
  handleDeckProgress: (ev: DeckIngestProgressEvent | null) => void;
  handleActiveSlide: (ev: ActiveSlideEvent) => void;
  handleAgentInsights: (bundle: LiveAgentBundle) => void;
  handleAgentStatus: (status: LiveAgentStatusEvent) => void;
  handleTalkTime: (payload: { meetingId: string; talkTime: TalkTimeSummary }) => void;

  analyzeMeetingNow: (providerOverride?: LlmProviderId) => Promise<void>;
  resetAndReanalyzeMeeting: (providerOverride?: LlmProviderId) => Promise<void>;
  dismissInsight: (insightId: string) => Promise<void>;
  restoreDismissedInsights: () => Promise<void>;

  setActiveSlide: (slideNumber: number | null) => Promise<void>;
  setSlideAutoFollow: (enabled: boolean) => Promise<void>;
  ingestDeckOrDocument: (
    filePath: string,
    kind: 'deck' | 'reference'
  ) => Promise<{
    slides: MeetingSlide[];
    document: MeetingDocument;
    llmUsed: boolean;
  } | null>;
  deleteDocument: (docId: string) => Promise<void>;
  upsertMeetingGlossaryTerm: (entry: UpsertGlossaryTermInput) => Promise<void>;
  deleteMeetingGlossaryTerm: (termId: string) => Promise<void>;
  rebuildMeetingGlossary: () => Promise<void>;
  upsertAgencyGlossaryTerm: (entry: UpsertGlossaryTermInput) => Promise<void>;
  deleteAgencyGlossaryTerm: (id: string) => Promise<void>;
  importAgencyGlossaryFile: () => Promise<{ canceled: boolean; importedCount: number }>;

  handleSummaryProgress: (ev: SummaryProgressEvent | null) => void;
  generateSummary: (options?: {
    anonymizeKols?: boolean;
    providerOverride?: LlmProviderId;
  }) => Promise<StoredMeetingSummary | null>;
  saveSummary: (summary: ExecutiveSummaryData, anonymizeKols: boolean) => Promise<void>;
  exportSummaryReport: (
    format: 'docx' | 'md',
    anonymizeKols: boolean
  ) => Promise<{ filePath: string; fileName: string } | null>;
  exportBrandedPptx: (payload: {
    brandKitId: string;
    anonymizeKols: boolean;
    includeTalkTimeChart?: boolean;
    includeSlideVisuals?: boolean;
    includeQuotesAppendix?: boolean;
  }) => Promise<{ filePath: string; fileName: string; slideCount: number } | null>;
  upsertBrandKit: (input: UpsertBrandKitInput) => Promise<void>;
  deleteBrandKit: (id: string) => Promise<void>;
  activateLicense: (licenseKey: string) => Promise<LicenseStatus>;
  clearLicense: () => Promise<LicenseStatus>;

  refreshPrivacyAudit: () => Promise<void>;
  clearPrivacyAudit: () => Promise<void>;
  exportSecurityBrief: (
    meetingId?: string
  ) => Promise<{ filePath: string; fileName: string }>;
  refreshMeetingAudioStats: (meetingId?: string) => Promise<void>;
  purgeMeetingAudio: (
    meetingId: string
  ) => Promise<{
    meetingId: string;
    deletedFiles: number;
    freedBytes: number;
    clearedSegments: number;
  }>;
  clearAllVoiceprints: () => Promise<{
    libraryDeleted: number;
    meetingVoiceprintsDeleted: number;
  }>;
}

export const useAppStore = create<AppState>((set, get) => ({
  bootstrapped: false,
  config: null,
  workspaceStats: null,
  keyStatuses: [],
  voiceprintStatus: null,
  voiceLibrary: [],

  meetings: [],
  activeMeetingId: null,
  participants: [],
  turns: [],
  segments: [],
  meetingVoiceprints: [],
  introSuggestions: [],
  slides: [],
  documents: [],
  meetingGlossary: [],
  agencyGlossary: [],
  ontologyStats: null,
  activeSlideNumber: null,
  slideAutoFollow: true,
  deckProgress: null,
  insights: [],
  memoryAtoms: [],
  talkTime: null,
  agentStatus: null,
  meetingSummary: null,
  deliverables: [],
  brandKits: [],
  licenseStatus: null,
  summaryProgress: null,
  privacyAudit: [],
  meetingAudioStats: null,
  chatMessages: [],

  searchQuery: '',
  bookmarkedOnly: false,
  autoScroll: true,

  interimEvent: null,
  sttStatus: null,
  recordingStats: {
    meetingId: '',
    state: 'idle',
    elapsedMs: 0,
    segmentCount: 0
  },
  uploadProgress: null,
  audioLevel: 0,

  showNewMeetingModal: false,
  showUploadModal: false,
  showDeliverablesModal: false,
  showSettingsModal: false,
  settingsTab: 'providers',

  setAudioLevel: (audioLevel) => set({ audioLevel }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setBookmarkedOnly: (bookmarkedOnly) => set({ bookmarkedOnly }),
  setAutoScroll: (autoScroll) => set({ autoScroll }),
  setShowNewMeetingModal: (showNewMeetingModal) => set({ showNewMeetingModal }),
  setShowUploadModal: (showUploadModal) => set({ showUploadModal }),
  setShowDeliverablesModal: (showDeliverablesModal) => set({ showDeliverablesModal }),
  openSettings: (tab = 'providers') => {
    set({ showSettingsModal: true, settingsTab: tab });
    void get().refreshPrivacyAudit();
  },
  closeSettings: () => set({ showSettingsModal: false }),

  bootstrap: async () => {
    const [
      config,
      workspaceStats,
      keyStatuses,
      recordingStats,
      voiceprintStatus,
      voiceLibrary,
      ontologyStats,
      agencyGlossary,
      brandKits,
      licenseStatus
    ] = await Promise.all([
      window.adboardApi.getConfig(),
      window.adboardApi.getWorkspaceStats(),
      window.adboardApi.getKeyStatuses(),
      window.adboardApi.getRecordingState(),
      window.adboardApi.getVoiceprintStatus(),
      window.adboardApi.listVoiceLibrary(),
      window.adboardApi.getOntologyStats(),
      window.adboardApi.listAgencyGlossary(),
      window.adboardApi.listBrandKits(),
      window.adboardApi.getLicenseStatus()
    ]);

    const meetings = workspaceStats.exists
      ? await window.adboardApi.listMeetings()
      : [];

    const firstId =
      recordingStats.state !== 'idle' && recordingStats.meetingId
        ? recordingStats.meetingId
        : null;

    set({
      bootstrapped: true,
      config,
      workspaceStats,
      keyStatuses,
      voiceprintStatus,
      voiceLibrary,
      ontologyStats,
      agencyGlossary,
      brandKits,
      licenseStatus,
      meetings,
      recordingStats,
      activeMeetingId: firstId
    });

    if (firstId) {
      await get().selectMeeting(firstId);
    }
  },

  refreshConfigAndWorkspace: async () => {
    const [
      config,
      workspaceStats,
      keyStatuses,
      voiceprintStatus,
      voiceLibrary,
      agencyGlossary,
      brandKits,
      licenseStatus,
      privacyAudit
    ] = await Promise.all([
      window.adboardApi.getConfig(),
      window.adboardApi.getWorkspaceStats(),
      window.adboardApi.getKeyStatuses(),
      window.adboardApi.getVoiceprintStatus(),
      window.adboardApi.listVoiceLibrary(),
      window.adboardApi.listAgencyGlossary(),
      window.adboardApi.listBrandKits(),
      window.adboardApi.getLicenseStatus(),
      window.adboardApi.listPrivacyAudit()
    ]);
    const meetings = workspaceStats.exists
      ? await window.adboardApi.listMeetings()
      : [];
    const currentActiveId = get().activeMeetingId;
    const stillExists =
      currentActiveId && meetings.some((m) => m.id === currentActiveId);

    set({
      config,
      workspaceStats,
      keyStatuses,
      voiceprintStatus,
      voiceLibrary,
      agencyGlossary,
      brandKits,
      licenseStatus,
      privacyAudit,
      meetings
    });

    if (currentActiveId && !stillExists) {
      await get().selectMeeting(null);
    }
  },

  refreshKeyStatuses: async () => {
    const keyStatuses = await window.adboardApi.getKeyStatuses();
    set({ keyStatuses });
  },

  refreshMeetings: async () => {
    const workspaceStats = await window.adboardApi.getWorkspaceStats();
    const meetings = workspaceStats.exists
      ? await window.adboardApi.listMeetings()
      : [];
    set({ meetings, workspaceStats });
  },

  selectMeeting: async (meetingId) => {
    if (!meetingId) {
      set({
        activeMeetingId: null,
        participants: [],
        turns: [],
        segments: [],
        meetingVoiceprints: [],
        introSuggestions: [],
        slides: [],
        documents: [],
        meetingGlossary: [],
        activeSlideNumber: null,
        insights: [],
        meetingAudioStats: null,
        chatMessages: [],
        memoryAtoms: [],
        talkTime: null,
        agentStatus: null,
        meetingSummary: null,
        deliverables: [],
        summaryProgress: null,
        interimEvent: null,
        searchQuery: ''
      });
      return;
    }

    const meetingMeta = get().meetings.find((m) => m.id === meetingId);
    set({
      activeMeetingId: meetingId,
      searchQuery: '',
      interimEvent: null,
      introSuggestions: [],
      summaryProgress: null,
      activeSlideNumber: meetingMeta?.activeSlideNumber ?? null
    });
    const [
      participants,
      turns,
      segments,
      recordingStats,
      meetingVoiceprints,
      slides,
      documents,
      meetingGlossary,
      agentBundle,
      meetingSummary,
      deliverables,
      meetingAudioStats,
      chatMessages
    ] = await Promise.all([
      window.adboardApi.listParticipants(meetingId),
      window.adboardApi.listTranscriptTurns(meetingId),
      window.adboardApi.listAudioSegments(meetingId),
      window.adboardApi.getRecordingState(),
      window.adboardApi.listMeetingVoiceprints(meetingId),
      window.adboardApi.listMeetingSlides(meetingId),
      window.adboardApi.listMeetingDocuments(meetingId),
      window.adboardApi.listMeetingGlossary(meetingId),
      window.adboardApi.getAgentState(meetingId),
      window.adboardApi.getMeetingSummary(meetingId),
      window.adboardApi.listDeliverables(meetingId),
      window.adboardApi.getMeetingAudioStats(meetingId),
      window.adboardApi.listChatMessages(meetingId)
    ]);

    if (get().activeMeetingId === meetingId) {
      set({
        participants,
        turns,
        segments,
        recordingStats,
        meetingVoiceprints,
        slides,
        documents,
        meetingGlossary,
        insights: agentBundle.insights,
        memoryAtoms: agentBundle.memoryAtoms,
        talkTime: agentBundle.talkTime,
        agentStatus: agentBundle.status,
        meetingSummary,
        deliverables,
        meetingAudioStats,
        chatMessages,
        activeSlideNumber:
          meetingMeta?.activeSlideNumber ?? (slides[0]?.slideNumber ?? null)
      });
    }
  },

  refreshActiveMeetingData: async () => {
    const id = get().activeMeetingId;
    if (!id) return;
    const [
      participants,
      turns,
      segments,
      meetings,
      meetingVoiceprints,
      slides,
      documents,
      meetingGlossary,
      agentBundle,
      meetingSummary,
      deliverables,
      meetingAudioStats,
      chatMessages
    ] = await Promise.all([
      window.adboardApi.listParticipants(id),
      get().searchQuery.trim()
        ? window.adboardApi.searchTranscriptTurns(id, get().searchQuery)
        : window.adboardApi.listTranscriptTurns(id),
      window.adboardApi.listAudioSegments(id),
      window.adboardApi.listMeetings(),
      window.adboardApi.listMeetingVoiceprints(id),
      window.adboardApi.listMeetingSlides(id),
      window.adboardApi.listMeetingDocuments(id),
      window.adboardApi.listMeetingGlossary(id),
      window.adboardApi.getAgentState(id),
      window.adboardApi.getMeetingSummary(id),
      window.adboardApi.listDeliverables(id),
      window.adboardApi.getMeetingAudioStats(id),
      window.adboardApi.listChatMessages(id)
    ]);
    const refreshedMeeting = meetings.find((m) => m.id === id);
    set({
      participants,
      turns,
      segments,
      meetings,
      meetingVoiceprints,
      slides,
      documents,
      meetingGlossary,
      insights: agentBundle.insights,
      memoryAtoms: agentBundle.memoryAtoms,
      talkTime: agentBundle.talkTime,
      agentStatus: agentBundle.status,
      meetingSummary,
      deliverables,
      meetingAudioStats,
      chatMessages,
      activeSlideNumber:
        refreshedMeeting?.activeSlideNumber ?? (slides[0]?.slideNumber ?? null)
    });
  },

  updateMeetingMetadata: async (meetingId, patch) => {
    await window.adboardApi.updateMeeting(meetingId, patch);
    await get().refreshActiveMeetingData();
  },

  upsertParticipant: async (input) => {
    await window.adboardApi.upsertParticipant(input);
    await get().refreshActiveMeetingData();
  },

  askMeetingChat: async (question, providerOverride) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const trimmed = question.trim();
    if (!trimmed) return;
    const prevMessages = get().chatMessages;
    const userMsg: LlmChatMessage = {
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString()
    };
    set({ chatMessages: [...prevMessages, userMsg] });
    try {
      const res = await window.adboardApi.askTranscript({
        meetingId,
        question: trimmed,
        history: prevMessages,
        providerOverride
      });
      if (get().activeMeetingId === meetingId) {
        set((state) => ({
          chatMessages: [
            ...state.chatMessages,
            {
              role: 'assistant',
              content: res.reply,
              timestamp: new Date().toISOString(),
              provider: res.provider,
              model: res.model
            }
          ]
        }));
      }
    } catch (err) {
      if (get().activeMeetingId === meetingId) {
        set({ chatMessages: prevMessages });
      }
      throw err;
    }
  },

  clearMeetingChat: async () => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    await window.adboardApi.clearChatMessages(meetingId);
    if (get().activeMeetingId === meetingId) {
      set({ chatMessages: [] });
    }
  },

  runTranscriptSearch: async (query) => {
    set({ searchQuery: query });
    const id = get().activeMeetingId;
    if (!id) return;
    const turns = query.trim()
      ? await window.adboardApi.searchTranscriptTurns(id, query)
      : await window.adboardApi.listTranscriptTurns(id);
    if (get().activeMeetingId === id && get().searchQuery === query) {
      set({ turns });
    }
  },

  assignSpeaker: async ({ speakerLabel, participantId, newParticipant }) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const res = await window.adboardApi.assignSpeaker({
      meetingId,
      speakerLabel,
      participantId,
      newParticipant
    });
    const q = get().searchQuery.trim();
    const turns = q
      ? await window.adboardApi.searchTranscriptTurns(meetingId, q)
      : res.turns;
    set((state) => ({
      participants: res.participants,
      turns,
      meetingVoiceprints: res.voiceprints,
      introSuggestions: state.introSuggestions.filter(
        (s) => s.speakerLabel !== speakerLabel
      )
    }));
  },

  mergeSpeakers: async (fromLabel, toLabel) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const res = await window.adboardApi.mergeSpeakers({
      meetingId,
      fromLabel,
      toLabel
    });
    const q = get().searchQuery.trim();
    const turns = q
      ? await window.adboardApi.searchTranscriptTurns(meetingId, q)
      : res.turns;
    set({
      participants: res.participants,
      turns,
      meetingVoiceprints: res.voiceprints
    });
  },

  splitTurnSpeaker: async ({ turnId, participantId, newParticipant }) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return null;
    const res = await window.adboardApi.splitTurnSpeaker({
      meetingId,
      turnId,
      participantId,
      newParticipant
    });
    const q = get().searchQuery.trim();
    const turns = q
      ? await window.adboardApi.searchTranscriptTurns(meetingId, q)
      : res.turns;
    set({
      participants: res.participants,
      turns,
      meetingVoiceprints: res.voiceprints
    });
    return res.targetLabel;
  },

  rematchMeetingSpeakers: async () => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return 0;
    const res = await window.adboardApi.rematchMeetingSpeakers(meetingId);
    const q = get().searchQuery.trim();
    const turns = q
      ? await window.adboardApi.searchTranscriptTurns(meetingId, q)
      : res.turns;
    set({
      participants: res.participants,
      turns,
      meetingVoiceprints: res.voiceprints
    });
    return res.updatedCount;
  },

  downloadVoiceprintModel: async () => {
    const status = await window.adboardApi.downloadVoiceprintModel();
    const config = await window.adboardApi.getConfig();
    set({ voiceprintStatus: status, config });
    return status;
  },

  saveSpeakerToVoiceLibrary: async (payload) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const voiceLibrary = await window.adboardApi.saveToVoiceLibrary({
      meetingId,
      ...payload
    });
    set({ voiceLibrary });
  },

  deleteVoiceLibraryEntry: async (id) => {
    const voiceLibrary = await window.adboardApi.deleteVoiceLibraryEntry(id);
    set({ voiceLibrary });
  },

  confirmIntroSuggestion: async (suggestion) => {
    if (suggestion.matchedParticipantId) {
      await get().assignSpeaker({
        speakerLabel: suggestion.speakerLabel,
        participantId: suggestion.matchedParticipantId
      });
    } else {
      await get().assignSpeaker({
        speakerLabel: suggestion.speakerLabel,
        newParticipant: {
          name: suggestion.suggestedName,
          role: suggestion.role ?? 'kol'
        }
      });
    }
  },

  dismissIntroSuggestion: (speakerLabel) => {
    set((state) => ({
      introSuggestions: state.introSuggestions.filter(
        (s) => s.speakerLabel !== speakerLabel
      )
    }));
  },

  toggleBookmark: async (turnId) => {
    const updated = await window.adboardApi.toggleTurnBookmark(turnId);
    if (!updated) return;
    set((state) => ({
      turns: state.turns.map((t) => (t.id === turnId ? updated : t))
    }));
  },

  updateSingleTurnSpeaker: async (turnId, speakerLabel, participantId) => {
    const updated = await window.adboardApi.updateTurnSpeaker({
      turnId,
      speakerLabel,
      participantId
    });
    if (!updated) return;
    set((state) => ({
      turns: state.turns.map((t) => (t.id === turnId ? updated : t))
    }));
  },

  handleInterimEvent: (ev) => {
    if (ev.meetingId === get().activeMeetingId) {
      set({ interimEvent: ev });
    }
  },

  handleFinalTurns: (incoming) => {
    if (incoming.length === 0) return;
    const activeId = get().activeMeetingId;
    const matching = incoming.filter((t) => t.meetingId === activeId);
    if (matching.length > 0 && !get().searchQuery.trim()) {
      set((state) => {
        const nextTurns = [...state.turns];
        const indexById = new Map<string, number>();
        for (let i = 0; i < nextTurns.length; i++) {
          indexById.set(nextTurns[i].id, i);
        }
        for (const t of matching) {
          const idx = indexById.get(t.id);
          if (idx !== undefined) {
            nextTurns[idx] = t;
          } else {
            indexById.set(t.id, nextTurns.length);
            nextTurns.push(t);
          }
        }
        return {
          turns: nextTurns,
          interimEvent: null
        };
      });
    } else if (matching.length > 0) {
      set({ interimEvent: null });
    }
  },

  handleSttStatus: (status) => {
    if (!status.meetingId || status.meetingId === get().activeMeetingId) {
      set({ sttStatus: status });
    }
  },

  handleRecordingStats: (stats) => {
    set({ recordingStats: stats });
  },

  handleUploadProgress: (uploadProgress) => {
    set({ uploadProgress });
  },

  handleVoiceprintDownload: (voiceprintStatus) => {
    set({ voiceprintStatus });
  },

  handleIntroSuggestion: (ev) => {
    if (ev.meetingId !== get().activeMeetingId) return;
    set((state) => {
      if (state.introSuggestions.some((s) => s.speakerLabel === ev.speakerLabel)) {
        return state;
      }
      return {
        introSuggestions: [...state.introSuggestions, ev]
      };
    });
  },

  handleDeckProgress: (deckProgress) => {
    set({ deckProgress });
  },

  handleActiveSlide: (ev) => {
    if (ev.meetingId !== get().activeMeetingId) return;
    set((state) => ({
      activeSlideNumber: ev.slideNumber,
      meetings: state.meetings.map((m) =>
        m.id === ev.meetingId ? { ...m, activeSlideNumber: ev.slideNumber } : m
      )
    }));
  },

  setActiveSlide: async (slideNumber) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const updated = await window.adboardApi.setActiveSlide(meetingId, slideNumber);
    set((state) => ({
      activeSlideNumber: slideNumber,
      meetings: updated
        ? state.meetings.map((m) => (m.id === meetingId ? updated : m))
        : state.meetings
    }));
  },

  setSlideAutoFollow: async (enabled) => {
    const meetingId = get().activeMeetingId;
    set({ slideAutoFollow: enabled });
    if (meetingId) {
      await window.adboardApi.setAutoFollowSlides(meetingId, enabled);
    }
  },

  ingestDeckOrDocument: async (filePath, kind) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return null;
    const res = await window.adboardApi.ingestDeckFile({
      meetingId,
      filePath,
      kind
    });
    const documents = await window.adboardApi.listMeetingDocuments(meetingId);
    set((state) => ({
      slides: res.slides,
      documents,
      participants: res.participants,
      meetingGlossary: res.glossary,
      activeSlideNumber: res.meeting.activeSlideNumber ?? (res.slides[0]?.slideNumber ?? null),
      meetings: state.meetings.map((m) => (m.id === meetingId ? res.meeting : m))
    }));
    return {
      slides: res.slides,
      document: res.document,
      llmUsed: res.llmUsed
    };
  },

  deleteDocument: async (docId) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    await window.adboardApi.deleteMeetingDocument(docId);
    await get().refreshActiveMeetingData();
  },

  upsertMeetingGlossaryTerm: async (entry) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const res = await window.adboardApi.upsertMeetingGlossaryTerm(meetingId, entry);
    set((state) => ({
      meetingGlossary: res.glossary,
      meetings: state.meetings.map((m) => (m.id === meetingId ? res.meeting : m))
    }));
  },

  deleteMeetingGlossaryTerm: async (termId) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const res = await window.adboardApi.deleteMeetingGlossaryTerm(meetingId, termId);
    set((state) => ({
      meetingGlossary: res.glossary,
      meetings: state.meetings.map((m) => (m.id === meetingId ? res.meeting : m))
    }));
  },

  rebuildMeetingGlossary: async () => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const res = await window.adboardApi.rebuildMeetingGlossary(meetingId);
    set((state) => ({
      meetingGlossary: res.glossary,
      meetings: state.meetings.map((m) => (m.id === meetingId ? res.meeting : m))
    }));
  },

  upsertAgencyGlossaryTerm: async (entry) => {
    const agencyGlossary = await window.adboardApi.upsertAgencyGlossaryTerm(entry);
    set({ agencyGlossary });
    if (get().activeMeetingId) {
      await get().rebuildMeetingGlossary();
    }
  },

  deleteAgencyGlossaryTerm: async (id) => {
    const agencyGlossary = await window.adboardApi.deleteAgencyGlossaryTerm(id);
    set({ agencyGlossary });
    if (get().activeMeetingId) {
      await get().rebuildMeetingGlossary();
    }
  },

  importAgencyGlossaryFile: async () => {
    const res = await window.adboardApi.importAgencyGlossaryFile();
    set({ agencyGlossary: res.terms });
    if (!res.canceled && res.importedCount > 0 && get().activeMeetingId) {
      await get().rebuildMeetingGlossary();
    }
    return { canceled: res.canceled, importedCount: res.importedCount };
  },

  handleAgentInsights: (bundle) => {
    if (bundle.meetingId !== get().activeMeetingId) return;
    set({
      insights: bundle.insights,
      memoryAtoms: bundle.memoryAtoms,
      talkTime: bundle.talkTime,
      agentStatus: bundle.status
    });
  },

  handleAgentStatus: (status) => {
    if (status.meetingId !== get().activeMeetingId) return;
    set({ agentStatus: status });
  },

  handleTalkTime: (payload) => {
    if (payload.meetingId !== get().activeMeetingId) return;
    set({ talkTime: payload.talkTime });
  },

  analyzeMeetingNow: async (providerOverride) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const bundle = await window.adboardApi.analyzeMeetingNow(meetingId, providerOverride);
    if (get().activeMeetingId === meetingId) {
      set({
        insights: bundle.insights,
        memoryAtoms: bundle.memoryAtoms,
        talkTime: bundle.talkTime,
        agentStatus: bundle.status
      });
    }
  },

  resetAndReanalyzeMeeting: async (providerOverride) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const bundle = await window.adboardApi.resetAndReanalyzeMeeting(
      meetingId,
      providerOverride
    );
    if (get().activeMeetingId === meetingId) {
      set({
        insights: bundle.insights,
        memoryAtoms: bundle.memoryAtoms,
        talkTime: bundle.talkTime,
        agentStatus: bundle.status
      });
    }
  },

  dismissInsight: async (insightId) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const bundle = await window.adboardApi.dismissInsight(meetingId, insightId);
    if (get().activeMeetingId === meetingId) {
      set({
        insights: bundle.insights,
        memoryAtoms: bundle.memoryAtoms,
        talkTime: bundle.talkTime,
        agentStatus: bundle.status
      });
    }
  },

  restoreDismissedInsights: async () => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const bundle = await window.adboardApi.restoreDismissedInsights(meetingId);
    if (get().activeMeetingId === meetingId) {
      set({
        insights: bundle.insights,
        memoryAtoms: bundle.memoryAtoms,
        talkTime: bundle.talkTime,
        agentStatus: bundle.status
      });
    }
  },

  handleSummaryProgress: (summaryProgress) => {
    set({ summaryProgress });
  },

  generateSummary: async (options) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return null;
    const stored = await window.adboardApi.generateMeetingSummary({
      meetingId,
      anonymizeKols: options?.anonymizeKols,
      providerOverride: options?.providerOverride
    });
    if (get().activeMeetingId === meetingId) {
      set({ meetingSummary: stored });
    }
    return stored;
  },

  saveSummary: async (summary, anonymizeKols) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return;
    const stored = await window.adboardApi.saveMeetingSummary({
      meetingId,
      summary,
      anonymizeKols
    });
    if (get().activeMeetingId === meetingId) {
      set({ meetingSummary: stored });
    }
  },

  exportSummaryReport: async (format, anonymizeKols) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return null;
    const res = await window.adboardApi.exportSummaryReport({
      meetingId,
      format,
      anonymizeKols
    });
    const deliverables = await window.adboardApi.listDeliverables(meetingId);
    if (get().activeMeetingId === meetingId) {
      set({ deliverables });
    }
    return { filePath: res.filePath, fileName: res.fileName };
  },

  exportBrandedPptx: async (payload) => {
    const meetingId = get().activeMeetingId;
    if (!meetingId) return null;
    const res = await window.adboardApi.exportBrandedPptx({
      meetingId,
      ...payload
    });
    const deliverables = await window.adboardApi.listDeliverables(meetingId);
    if (get().activeMeetingId === meetingId) {
      set({ deliverables });
    }
    return {
      filePath: res.filePath,
      fileName: res.fileName,
      slideCount: res.slideCount
    };
  },

  upsertBrandKit: async (input) => {
    const brandKits = await window.adboardApi.upsertBrandKit(input);
    set({ brandKits });
  },

  deleteBrandKit: async (id) => {
    const brandKits = await window.adboardApi.deleteBrandKit(id);
    set({ brandKits });
  },

  activateLicense: async (licenseKey) => {
    const licenseStatus = await window.adboardApi.activateLicense(licenseKey);
    set({ licenseStatus });
    return licenseStatus;
  },

  clearLicense: async () => {
    const licenseStatus = await window.adboardApi.clearLicense();
    set({ licenseStatus });
    return licenseStatus;
  },

  refreshPrivacyAudit: async () => {
    const privacyAudit = await window.adboardApi.listPrivacyAudit();
    set({ privacyAudit });
  },

  clearPrivacyAudit: async () => {
    const privacyAudit = await window.adboardApi.clearPrivacyAudit();
    set({ privacyAudit });
  },

  exportSecurityBrief: async (meetingId) => {
    return window.adboardApi.exportSecurityBrief(meetingId);
  },

  refreshMeetingAudioStats: async (meetingId) => {
    const id = meetingId ?? get().activeMeetingId;
    if (!id) return;
    const meetingAudioStats = await window.adboardApi.getMeetingAudioStats(id);
    if (get().activeMeetingId === id) {
      set({ meetingAudioStats });
    }
  },

  purgeMeetingAudio: async (meetingId) => {
    const res = await window.adboardApi.purgeMeetingAudio(meetingId);
    await get().refreshActiveMeetingData();
    await get().refreshMeetings();
    return res;
  },

  clearAllVoiceprints: async () => {
    const res = await window.adboardApi.clearAllVoiceprints();
    await get().refreshConfigAndWorkspace();
    if (get().activeMeetingId) {
      await get().refreshActiveMeetingData();
    }
    return res;
  }
}));
