import { useState } from 'react';
import {
  Bot,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  MessageSquareText,
  Presentation,
  Send,
  Sparkles,
  Trash2,
  Users
} from 'lucide-react';
import { formatDurationMs } from '../../../shared/format';
import { LLM_PROVIDER_OPTIONS, isLlmProviderReady } from '../../../shared/providers';
import type {
  AudioSegment,
  BootstrapConfig,
  DeckIngestProgressEvent,
  GlossaryTermEntry,
  LiveAgentStatusEvent,
  LiveInsight,
  LlmChatMessage,
  LlmProviderId,
  Meeting,
  MeetingDocument,
  MeetingSlide,
  MemoryAtom,
  Participant,
  ProviderKeyStatus,
  TalkTimeSummary,
  TranscriptTurn,
  UpsertGlossaryTermInput
} from '../../../shared/types';
import { GlossaryPanel } from './GlossaryPanel';
import { LiveCopilotPanel } from './LiveCopilotPanel';
import { SlideDeckPanel } from './SlideDeckPanel';

export type SidebarTab = 'copilot' | 'ai' | 'slides' | 'roster';

interface AiSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  meeting: Meeting;
  participants: Participant[];
  turns: TranscriptTurn[];
  segments: AudioSegment[];
  slides: MeetingSlide[];
  documents: MeetingDocument[];
  glossary: GlossaryTermEntry[];
  insights: LiveInsight[];
  memoryAtoms: MemoryAtom[];
  talkTime: TalkTimeSummary | null;
  agentStatus: LiveAgentStatusEvent | null;
  activeSlideNumber: number | null;
  slideAutoFollow: boolean;
  deckProgress: DeckIngestProgressEvent | null;
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  onOpenSettingsProviders: () => void;
  onOpenCopilotSettings: () => void;
  onToggleCopilotEnabled: (enabled: boolean) => Promise<void>;
  onAnalyzeNow: () => Promise<void>;
  onResetAndReanalyze: () => Promise<void>;
  onDismissInsight: (insightId: string) => Promise<void>;
  onRestoreDismissedInsights: () => Promise<void>;
  onSetActiveSlide: (slideNumber: number | null) => Promise<void>;
  onSetAutoFollow: (enabled: boolean) => Promise<void>;
  onIngestFile: (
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
  onRefreshMeeting: () => Promise<void>;
}

const STARTER_PROMPTS = [
  'Summarize the key clinical themes discussed so far.',
  'Which KOLs raised safety or tolerability concerns, and what were they?',
  'List points of consensus vs. disagreement across speakers.'
];

export function AiSidebar({
  activeTab,
  onTabChange,
  meeting,
  participants,
  turns,
  segments,
  slides,
  documents,
  glossary,
  insights,
  memoryAtoms,
  talkTime,
  agentStatus,
  activeSlideNumber,
  slideAutoFollow,
  deckProgress,
  config,
  keyStatuses,
  onOpenSettingsProviders,
  onOpenCopilotSettings,
  onToggleCopilotEnabled,
  onAnalyzeNow,
  onResetAndReanalyze,
  onDismissInsight,
  onRestoreDismissedInsights,
  onSetActiveSlide,
  onSetAutoFollow,
  onIngestFile,
  onDeleteDocument,
  onUpsertGlossaryTerm,
  onDeleteGlossaryTerm,
  onRebuildGlossary,
  onSaveToAgencyGlossary,
  onRefreshMeeting
}: AiSidebarProps) {
  const [selectedLlm, setSelectedLlm] = useState<LlmProviderId>(config.activeLlm);
  const [messages, setMessages] = useState<LlmChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasLlmKey = isLlmProviderReady(selectedLlm, config, keyStatuses);

  const handleAsk = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || asking) return;
    if (!hasLlmKey) {
      setError(`No API key configured for ${selectedLlm}. Add your key in Settings -> API Keys.`);
      return;
    }

    const userMsg: LlmChatMessage = {
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString()
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setError(null);
    setAsking(true);

    try {
      const res = await window.adboardApi.askTranscript({
        meetingId: meeting.id,
        question: trimmed,
        history: messages,
        providerOverride: selectedLlm
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply,
          timestamp: new Date().toISOString(),
          provider: res.provider,
          model: res.model
        }
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAsking(false);
    }
  };

  return (
    <aside className="flex flex-col h-full border-l border-slate-200 bg-slate-50/70 w-[360px] xl:w-[420px] shrink-0 min-h-0">
      <div className="flex items-center border-b border-slate-200 bg-white px-1.5 pt-2.5">
        <button
          type="button"
          onClick={() => onTabChange('copilot')}
          className={`flex-1 inline-flex items-center justify-center gap-1 pb-2.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'copilot'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          Copilot
          {insights.length > 0 && (
            <span className="rounded-full bg-indigo-100 px-1.5 py-0.2 text-[9px] font-bold text-indigo-700 tabular-nums">
              {insights.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => onTabChange('ai')}
          className={`flex-1 inline-flex items-center justify-center gap-1 pb-2.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'ai'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Ask AI
        </button>
        <button
          type="button"
          onClick={() => onTabChange('slides')}
          className={`flex-1 inline-flex items-center justify-center gap-1 pb-2.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'slides'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Presentation className="h-3.5 w-3.5" />
          Slides ({slides.length})
        </button>
        <button
          type="button"
          onClick={() => onTabChange('roster')}
          className={`flex-1 inline-flex items-center justify-center gap-1 pb-2.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'roster'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          KOLs
        </button>
      </div>

      {activeTab === 'copilot' && (
        <LiveCopilotPanel
          meeting={meeting}
          turns={turns}
          slides={slides}
          insights={insights}
          memoryAtoms={memoryAtoms}
          talkTime={talkTime}
          agentStatus={agentStatus}
          config={config}
          keyStatuses={keyStatuses}
          onAnalyzeNow={onAnalyzeNow}
          onResetAndReanalyze={onResetAndReanalyze}
          onDismissInsight={onDismissInsight}
          onRestoreDismissed={onRestoreDismissedInsights}
          onJumpToSlide={(slideNum) => {
            void onSetActiveSlide(slideNum);
            onTabChange('slides');
          }}
          onToggleCopilotEnabled={onToggleCopilotEnabled}
          onOpenCopilotSettings={onOpenCopilotSettings}
          onOpenSettingsProviders={onOpenSettingsProviders}
        />
      )}

      {activeTab === 'ai' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="border-b border-slate-200 bg-white px-3.5 py-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600">AI Model</span>
            <select
              value={selectedLlm}
              onChange={(e) => setSelectedLlm(e.target.value as LlmProviderId)}
              className="rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800"
            >
              {LLM_PROVIDER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="mx-3 mt-3 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-3 text-[11px] text-indigo-900 leading-relaxed space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <MessageSquareText className="h-3.5 w-3.5 text-indigo-600" />
              Transcript &amp; Deck Q&amp;A Assistant
            </div>
            <p>
              Ask questions about what KOLs and attendees have said so far using your configured {selectedLlm.toUpperCase()} API key.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
              {activeSlideNumber ? (
                <button
                  type="button"
                  onClick={() => onTabChange('slides')}
                  className="rounded-full bg-white border border-indigo-200 px-2 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Following Slide {activeSlideNumber}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onTabChange('roster')}
                className="rounded-full bg-white border border-indigo-200 px-2 py-0.5 font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {glossary.length} scientific terms active
              </button>
            </div>
          </div>

          {!hasLlmKey && (
            <div className="mx-3 mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 flex items-center justify-between gap-2">
              <span>No key saved for {selectedLlm}.</span>
              <button
                type="button"
                onClick={onOpenSettingsProviders}
                className="font-semibold underline shrink-0"
              >
                Add Key
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.length === 0 ? (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                  Quick Prompts
                </div>
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={turns.length === 0 && slides.length === 0}
                    onClick={() => void handleAsk(prompt)}
                    className="w-full text-left rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-45 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={`${m.timestamp}-${i}`}
                  className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white ml-6'
                      : 'bg-white border border-slate-200 text-slate-800 mr-2'
                  }`}
                >
                  <div className="whitespace-pre-wrap select-text">{m.content}</div>
                  {m.model && (
                    <div className="mt-1.5 text-[10px] text-slate-400">
                      {m.provider} • {m.model}
                    </div>
                  )}
                </div>
              ))
            )}

            {asking && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                Analyzing transcript &amp; slides...
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(input);
            }}
            className="border-t border-slate-200 bg-white p-3"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={asking || (turns.length === 0 && slides.length === 0)}
                placeholder={
                  turns.length === 0 && slides.length === 0
                    ? 'Record, upload audio, or load a deck first...'
                    : 'Ask about this discussion or slides...'
                }
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={
                  asking || !input.trim() || (turns.length === 0 && slides.length === 0)
                }
                className="rounded-lg bg-indigo-600 p-2 text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'slides' && (
        <SlideDeckPanel
          meeting={meeting}
          slides={slides}
          documents={documents}
          activeSlideNumber={activeSlideNumber}
          slideAutoFollow={slideAutoFollow}
          deckProgress={deckProgress}
          onSetActiveSlide={onSetActiveSlide}
          onSetAutoFollow={onSetAutoFollow}
          onIngestFile={onIngestFile}
          onRefreshMeeting={onRefreshMeeting}
        />
      )}

      {activeTab === 'roster' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Quick Exact Subfolder Shortcuts */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Open Exact Local Folders
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'audio')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                Audio Files
              </button>
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'deck')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                Slides &amp; Glossary
              </button>
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'outputs')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                Exports
              </button>
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'voiceprints')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                Speaker Profiles
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Participants ({participants.length})
              </h4>
            </div>
            {participants.length === 0 ? (
              <p className="text-xs text-slate-500">
                No participants assigned yet. Upload an AdBoard deck or click any speaker bubble (A, B...) in the transcript to name KOLs, clients, and moderators.
              </p>
            ) : (
              <div className="space-y-1.5">
                {participants.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{p.name}</div>
                        {p.affiliation && (
                          <div className="text-[10px] text-slate-500 truncate">
                            {p.affiliation}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        {p.role}
                      </span>
                      {p.speakerLabel && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          {p.speakerLabel}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3-Layer Disambiguated Scientific Glossary */}
          <GlossaryPanel
            meeting={meeting}
            glossary={glossary}
            onUpsertTerm={onUpsertGlossaryTerm}
            onDeleteTerm={onDeleteGlossaryTerm}
            onRebuildGlossary={onRebuildGlossary}
            onSaveToAgencyGlossary={onSaveToAgencyGlossary}
          />

          {/* Uploaded Decks & Reference Papers */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              Uploaded Decks &amp; Docs ({documents.length})
            </h4>
            {documents.length === 0 ? (
              <p className="text-xs text-slate-500">No deck or reference documents uploaded yet.</p>
            ) : (
              <div className="space-y-1.5">
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => void window.adboardApi.revealFileInFolder(doc.storedPath)}
                      className="min-w-0 text-left hover:underline text-slate-800 truncate mr-2"
                      title="Show file in Explorer / Finder"
                    >
                      <span className="font-medium">{doc.fileName}</span>
                      <span className="ml-1.5 text-[10px] text-slate-400">
                        • {doc.kind === 'deck' ? `${doc.pageCount} slides` : `${doc.pageCount} pages`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteDocument(doc.id)}
                      title="Remove document"
                      className="text-slate-300 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5" />
              Recorded Audio Files ({segments.length})
            </h4>
            {segments.length === 0 ? (
              <p className="text-xs text-slate-500">No recorded audio files yet.</p>
            ) : (
              <div className="space-y-1.5">
                {segments.map((seg) => (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => void window.adboardApi.revealFileInFolder(seg.filePath)}
                    title="Show this audio file in Explorer / Finder"
                    className="w-full flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] hover:border-indigo-300 hover:bg-indigo-50/40 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 font-mono text-slate-800">
                      <FolderOpen className="h-3 w-3 text-indigo-600" />
                      seg_{String(seg.segmentIndex).padStart(4, '0')}.wav
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {formatDurationMs(seg.durationMs)} • {seg.status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
