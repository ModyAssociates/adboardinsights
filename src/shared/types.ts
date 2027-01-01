export type SttProviderId = 'deepgram' | 'openai' | 'local-only';
export type BatchSttProviderId = 'deepgram' | 'openai';
export type LlmProviderId = 'openai' | 'anthropic' | 'gemini' | 'azure-openai' | 'local-llm';
export type SecretProviderId =
  | 'deepgram'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'azure-openai'
  | 'local-llm';

export type ParticipantRole = 'kol' | 'client' | 'agency' | 'unknown';
export type MeetingStatus = 'draft' | 'recording' | 'paused' | 'processing' | 'completed';
export type MeetingSourceType = 'live' | 'upload';
export type AudioCaptureMode = 'mic' | 'system-only' | 'system-and-mic';
export type ExportFormat = 'md' | 'txt' | 'json';
export type AppThemeMode = 'light' | 'dark' | 'system';

export interface DeepgramSettings {
  model: 'nova-3-medical' | 'nova-3' | 'nova-2-medical';
}

export interface OpenAiSettings {
  model: string;
  baseUrl?: string;
  sttModel: 'gpt-4o-transcribe' | 'whisper-1';
}

export interface AnthropicSettings {
  model: string;
}

export interface GeminiSettings {
  model: string;
}

export interface AzureOpenAiSettings {
  endpoint: string;
  deployment: string;
  apiVersion: string;
}

export interface LocalLlmSettings {
  baseUrl: string;
  model: string;
}

export interface ProviderSettingsMap {
  deepgram: DeepgramSettings;
  openai: OpenAiSettings;
  anthropic: AnthropicSettings;
  gemini: GeminiSettings;
  azureOpenai: AzureOpenAiSettings;
  localLlm?: LocalLlmSettings;
}

export interface PrivacySettings {
  redactPiiBeforeLlm: boolean;
  redactKolNamesBeforeLlm: boolean;
  strictDomainAllowlist: boolean;
  allowedDomains: string[];
  audioRetentionDays: number;
}

export interface VoiceprintSettings {
  enabled: boolean;
  matchThreshold: number;
  autoEnrollFromLibrary: boolean;
}

export interface LiveAgentSettings {
  enabled: boolean;
  intervalSeconds: number;
  dominanceThresholdPct: number;
  includeTalkTimeAlerts: boolean;
  includeSlideDataCards: boolean;
}

export interface BootstrapConfig {
  workspaceRootPath: string | null;
  activeLiveStt: SttProviderId;
  activeBatchStt: BatchSttProviderId;
  activeLlm: LlmProviderId;
  providerSettings: ProviderSettingsMap;
  voiceprint?: VoiceprintSettings;
  agent?: LiveAgentSettings;
  privacy?: PrivacySettings;
  theme?: AppThemeMode;
  onboardingCompleted: boolean;
}

export interface ProviderKeyStatus {
  provider: SecretProviderId;
  hasKey: boolean;
  lastTestedOk?: boolean;
  lastTestedAt?: string;
  lastError?: string;
  encryptionAvailable: boolean;
}

export interface Meeting {
  id: string;
  title: string;
  clientName: string;
  therapeuticArea: string;
  folderName: string;
  status: MeetingStatus;
  sourceType: MeetingSourceType;
  vocabulary: string[];
  durationMs: number;
  activeSlideNumber?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMeetingInput {
  title: string;
  clientName?: string;
  therapeuticArea?: string;
  sourceType?: MeetingSourceType;
  vocabulary?: string[];
  participants?: Array<{
    name: string;
    role: ParticipantRole;
    affiliation?: string;
  }>;
}

export interface Participant {
  id: string;
  meetingId: string;
  name: string;
  role: ParticipantRole;
  affiliation: string;
  speakerLabel: string | null;
  color: string;
  voiceprintJson: string | null;
  createdAt: string;
}

export interface UpsertParticipantInput {
  id?: string;
  meetingId: string;
  name: string;
  role: ParticipantRole;
  affiliation?: string;
  speakerLabel?: string | null;
  color?: string;
}

export interface AudioSegment {
  id: string;
  meetingId: string;
  segmentIndex: number;
  filePath: string;
  startMs: number;
  durationMs: number;
  sampleRate: number;
  status: 'recording' | 'closed' | 'repaired';
  createdAt: string;
}

export interface TranscriptTurn {
  id: string;
  meetingId: string;
  speakerLabel: string;
  participantId: string | null;
  participantName?: string | null;
  participantRole?: ParticipantRole | null;
  text: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  voiceConfidence?: number | null;
  slideNumber: number | null;
  isBookmarked: boolean;
  sourceProvider: string;
  createdAt: string;
}

export interface TranscriptTurnInput {
  speakerLabel: string;
  participantId?: string | null;
  text: string;
  startMs: number;
  endMs: number;
  confidence?: number | null;
  voiceConfidence?: number | null;
  slideNumber?: number | null;
  sourceProvider: string;
}

export interface InterimTranscriptEvent {
  meetingId: string;
  speakerLabel: string;
  text: string;
  startMs: number;
}

export interface SttStatusEvent {
  meetingId: string;
  provider: SttProviderId;
  state: 'connected' | 'connecting' | 'reconnecting' | 'local-only' | 'error' | 'idle';
  message?: string;
}

export interface RecordingStatsEvent {
  meetingId: string;
  state: 'idle' | 'recording' | 'paused';
  elapsedMs: number;
  segmentCount: number;
  activeSegmentPath?: string;
}

export interface UploadProgressEvent {
  jobId: string;
  meetingId: string;
  stage: 'copying' | 'chunking' | 'transcribing' | 'saving' | 'completed' | 'error';
  percent: number;
  message: string;
  currentChunk?: number;
  totalChunks?: number;
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  modelUsed?: string;
  message: string;
  error?: string;
}

export interface LlmChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  provider?: LlmProviderId;
  model?: string;
}

export interface LlmAskResult {
  reply: string;
  provider: LlmProviderId;
  model: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export interface WorkspaceStats {
  rootPath: string;
  meetingCount: number;
  totalBytes: number;
  exists: boolean;
}

export type MeetingSubfolder =
  | 'root'
  | 'audio'
  | 'outputs'
  | 'uploads'
  | 'voiceprints'
  | 'deck';

export interface MeetingPaths {
  root: string;
  audioSegments: string;
  uploads: string;
  deckCache: string;
  outputs: string;
  voiceprintsDir: string;
  meetingJson: string;
  voiceprintsJson: string;
}

export interface MacPermissionsStatus {
  platform: string;
  microphone: 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown' | 'not-applicable';
  screenCapture: 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown' | 'not-applicable';
}

export interface VoiceprintModelStatus {
  ready: boolean;
  downloading: boolean;
  progressPercent: number;
  modelName: string;
  filePath: string;
  fileSizeBytes: number;
  error?: string;
}

export interface MeetingVoiceprint {
  speakerLabel: string;
  participantId: string | null;
  sampleCount: number;
  totalVoicedMs: number;
  isConfirmed: boolean;
}

export interface SavedVoiceLibraryEntry {
  id: string;
  name: string;
  role: ParticipantRole;
  affiliation: string;
  sampleCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface IntroSuggestionEvent {
  meetingId: string;
  turnId: string;
  speakerLabel: string;
  suggestedName: string;
  matchedParticipantId?: string | null;
  role?: ParticipantRole;
}

export interface AudioClipResult {
  wavBase64: string;
  durationMs: number;
}

// --- Phase 3: AdBoard Deck Ingestion, Live Slide Tracking & 3-Layer Scientific Glossary ---

export type GlossaryCategory =
  | 'acronym'
  | 'drug'
  | 'class'
  | 'biomarker'
  | 'endpoint'
  | 'procedure'
  | 'disease'
  | 'organization'
  | 'custom';

export type GlossarySource = 'deck' | 'ontology' | 'agency' | 'manual' | 'llm';

export interface GlossaryTermEntry {
  id: string;
  meetingId?: string;
  term: string;
  expansion: string;
  therapeuticArea: string;
  category: GlossaryCategory;
  aliases: string[];
  source: GlossarySource;
  boostStt: boolean;
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface UpsertGlossaryTermInput {
  id?: string;
  term: string;
  expansion: string;
  therapeuticArea?: string;
  category?: GlossaryCategory;
  aliases?: string[];
  source?: GlossarySource;
  boostStt?: boolean;
  notes?: string;
}

export interface SlideSummaryData {
  summary: string;
  keyPoints: string[];
  dataMetrics: string[];
  discussionQuestions: string[];
  keyTerms: string[];
  visualNotes: string;
  bodyText: string;
  notesText: string;
  assetPaths: string[];
}

export interface MeetingSlide {
  id: string;
  meetingId: string;
  slideNumber: number;
  title: string;
  imagePath: string;
  summary: SlideSummaryData;
  createdAt: string;
}

export interface MeetingDocument {
  id: string;
  meetingId: string;
  kind: 'deck' | 'reference';
  fileName: string;
  storedPath: string;
  fileType: 'pptx' | 'pdf' | 'docx' | 'txt';
  pageCount: number;
  createdAt: string;
}

export interface DeckIngestProgressEvent {
  meetingId: string;
  stage: 'copying' | 'parsing' | 'glossary' | 'analyzing' | 'saving' | 'completed' | 'error';
  percent: number;
  message: string;
}

export interface ActiveSlideEvent {
  meetingId: string;
  slideNumber: number | null;
  confidence: number;
  reason: string;
  manual: boolean;
}

export interface BuiltInOntologyStats {
  termCount: number;
  therapeuticAreas: string[];
  attributions: string[];
}

// --- Phase 4: Live AI Agent Sidebar (Copilot), Per-KOL Memory Ledger & Talk-Time Balance ---

export type MemoryAtomStance = 'positive' | 'negative' | 'mixed' | 'neutral' | 'question';

export interface MemoryAtom {
  id: string;
  meetingId: string;
  participantId: string | null;
  speakerLabel: string;
  speakerName?: string | null;
  timestampMs: number;
  slideNumber: number | null;
  entity: string;
  stance: MemoryAtomStance;
  claim: string;
  quoteRef: string;
  createdAt: string;
}

export type InsightCategory =
  | 'probe'
  | 'contradiction'
  | 'balance'
  | 'slide_data'
  | 'consensus'
  | 'risk';

export type InsightSeverity = 'high' | 'medium' | 'info';

export interface LiveInsight {
  id: string;
  meetingId: string;
  category: InsightCategory;
  severity: InsightSeverity;
  title: string;
  body: string;
  suggestedPrompt: string;
  slideNumber: number | null;
  relatedSpeakers: string[];
  evidence: string[];
  timestampMs: number;
  isDismissed: boolean;
  createdAt: string;
}

export interface SpeakerTalkMetric {
  speakerLabel: string;
  participantId: string | null;
  name: string;
  role: ParticipantRole;
  color: string;
  talkMs: number;
  wordCount: number;
  turnCount: number;
  sharePct: number;
  kolSharePct: number;
  lastSpokeMs: number;
}

export interface TalkTimeSummary {
  totalTalkMs: number;
  totalKolTalkMs: number;
  speakers: SpeakerTalkMetric[];
  dominantSpeakerLabel: string | null;
  quietKolNames: string[];
}

export interface LiveAgentStatusEvent {
  meetingId: string;
  state: 'idle' | 'analyzing' | 'error' | 'no-key';
  lastAnalyzedAt?: string;
  message?: string;
}

export interface LiveAgentBundle {
  meetingId: string;
  insights: LiveInsight[];
  memoryAtoms: MemoryAtom[];
  talkTime: TalkTimeSummary;
  status: LiveAgentStatusEvent;
}

// --- Phase 5: Executive Summary Studio, Branded Client PPTX Builder & Offline Licensing ---

export interface VerifiedQuote {
  quote: string;
  speakerLabel: string;
  speakerName: string;
  role: ParticipantRole;
  timestampMs: number;
  slideNumber: number | null;
  turnId: string | null;
  verified: boolean;
}

export interface ExecutiveTakeaway {
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'info';
}

export interface ClinicalThemeSection {
  theme: string;
  summary: string;
  consensusLevel: 'strong' | 'moderate' | 'mixed' | 'divergent';
  supportingPoints: string[];
  slideRef: number | null;
  quotes: VerifiedQuote[];
}

export interface DivergenceItem {
  topic: string;
  viewA: string;
  viewB: string;
  implication: string;
}

export interface StrategicRecommendation {
  action: string;
  rationale: string;
  owner: string;
  timeframe: string;
}

export interface ExecutiveSummaryData {
  headline: string;
  executiveOverview: string;
  keyTakeaways: ExecutiveTakeaway[];
  clinicalThemes: ClinicalThemeSection[];
  consensusPoints: string[];
  divergencePoints: DivergenceItem[];
  safetyAndBarriers: string[];
  strategicRecommendations: StrategicRecommendation[];
  keyQuotes: VerifiedQuote[];
  generatedAt: string;
  provider: string;
  model: string;
  llmUsed: boolean;
}

export interface StoredMeetingSummary {
  meetingId: string;
  summary: ExecutiveSummaryData;
  anonymizeKols: boolean;
  updatedAt: string;
}

export interface BrandKit {
  id: string;
  name: string;
  agencyName: string;
  clientName: string;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  fontFace: string;
  footerText: string;
  logoPath: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertBrandKitInput {
  id?: string;
  name: string;
  agencyName?: string;
  clientName?: string;
  primaryColor?: string;
  accentColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  textColor?: string;
  fontFace?: string;
  footerText?: string;
  logoPath?: string;
  isDefault?: boolean;
}

export interface DeliverableExportRecord {
  id: string;
  meetingId: string;
  kind: 'pptx' | 'docx' | 'md';
  fileName: string;
  filePath: string;
  brandKitName: string;
  anonymized: boolean;
  createdAt: string;
}

export interface SummaryProgressEvent {
  meetingId: string;
  stage:
    | 'preparing'
    | 'mapping'
    | 'synthesizing'
    | 'verifying'
    | 'building'
    | 'completed'
    | 'error';
  percent: number;
  message: string;
}

export type LicenseTier = 'solo' | 'agency' | 'enterprise';

export interface LicensePayload {
  licenseId: string;
  licenseeName: string;
  company: string;
  email: string;
  tier: LicenseTier;
  seats: number;
  issuedAt: string;
  expiresAt: string | null;
  updatesUntil?: string | null;
}

export interface LicenseStatus {
  status: 'licensed' | 'evaluation' | 'invalid';
  payload: LicensePayload | null;
  updatesActive?: boolean;
  rawKeyPreview?: string;
  error?: string;
}

export interface AppReleaseNote {
  version: string;
  releasedAt: string;
  title: string;
  summary: string;
  whyUpgrade: string[];
  highlights: string[];
  downloadUrl?: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  checkedAt: string;
  updatesPageUrl: string;
  latestRelease: AppReleaseNote | null;
  releases: AppReleaseNote[];
  source: 'remote' | 'local';
  error?: string;
}

// --- Phase 6: Enterprise Security & Privacy Hardening ---

export interface NetworkAuditEntry {
  id: string;
  timestamp: string;
  host: string;
  protocol: 'https' | 'http' | 'wss' | 'ws';
  purpose: string;
  provider: string;
  status: 'allowed' | 'blocked' | 'error';
  bytesSent: number;
  redactionApplied: boolean;
  error?: string;
}

export interface MeetingAudioStats {
  meetingId: string;
  audioBytes: number;
  audioFileCount: number;
  oldestAudioAt: string | null;
}

export interface AudioPurgeResult {
  meetingId: string;
  deletedFiles: number;
  freedBytes: number;
  clearedSegments: number;
}

export interface PrivacyHostCheckResult {
  host: string;
  allowed: boolean;
  reason?: string;
}

export interface PrivacyPolicyTestResult {
  mode: 'permissive' | 'allowlist' | 'air-gapped';
  results: PrivacyHostCheckResult[];
  auditEntries: NetworkAuditEntry[];
}
