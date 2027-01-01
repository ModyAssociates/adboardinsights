import { useState } from 'react';
import {
  Bot,
  Loader2,
  Pencil,
  Plus,
  Presentation,
  Send,
  Sparkles,
  Trash2,
  Users
} from 'lucide-react';
import { isLlmProviderReady } from '../../../shared/providers';
import type {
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
  ParticipantRole,
  ProviderKeyStatus,
  TalkTimeSummary,
  TranscriptTurn,
  UpsertGlossaryTermInput,
  UpsertParticipantInput
} from '../../../shared/types';
import { GlossaryPanel } from './GlossaryPanel';
import { LiveCopilotPanel } from './LiveCopilotPanel';
import { SlideDeckPanel } from './SlideDeckPanel';

export type SidebarTab = 'copilot' | 'slides' | 'people';

interface AiSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  meeting: Meeting;
  participants: Participant[];
  turns: TranscriptTurn[];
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
  chatMessages: LlmChatMessage[];
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  onOpenSettingsProviders: () => void;
  onOpenCopilotSettings: () => void;
  onToggleCopilotEnabled: (enabled: boolean) => Promise<void>;
  onAnalyzeNow: () => Promise<void>;
  onResetAndReanalyze: () => Promise<void>;
  onDismissInsight: (insightId: string) => Promise<void>;
  onRestoreDismissedInsights: () => Promise<void>;
  onAskChat: (question: string, providerOverride?: LlmProviderId) => Promise<void>;
  onClearChat: () => Promise<void>;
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
  onUpsertParticipant: (input: UpsertParticipantInput) => Promise<void>;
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
  chatMessages,
  config,
  keyStatuses,
  onOpenSettingsProviders,
  onOpenCopilotSettings,
  onToggleCopilotEnabled,
  onAnalyzeNow,
  onResetAndReanalyze,
  onDismissInsight,
  onRestoreDismissedInsights,
  onAskChat,
  onClearChat,
  onSetActiveSlide,
  onSetAutoFollow,
  onIngestFile,
  onDeleteDocument,
  onUpsertParticipant,
  onUpsertGlossaryTerm,
  onDeleteGlossaryTerm,
  onRebuildGlossary,
  onSaveToAgencyGlossary,
  onRefreshMeeting
}: AiSidebarProps) {
  const [copilotMode, setCopilotMode] = useState<'insights' | 'ask'>('insights');
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [showParticipantForm, setShowParticipantForm] = useState(false);
  const [editingParticipantId, setEditingParticipantId] = useState<
    string | undefined
  >(undefined);
  const [pName, setPName] = useState('');
  const [pRole, setPRole] = useState<ParticipantRole>('kol');
  const [pAffiliation, setPAffiliation] = useState('');
  const [savingParticipant, setSavingParticipant] = useState(false);

  const activeLlm = config.activeLlm;
  const hasLlmKey = isLlmProviderReady(activeLlm, config, keyStatuses);

  const handleAsk = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || asking) return;
    if (!hasLlmKey) {
      setChatError(
        `No API key configured for ${activeLlm}. Add your key in Settings -> AI & Transcription.`
      );
      return;
    }

    setInput('');
    setChatError(null);
    setAsking(true);

    try {
      await onAskChat(trimmed, activeLlm);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
    } finally {
      setAsking(false);
    }
  };

  const openAddParticipant = () => {
    setEditingParticipantId(undefined);
    setPName('');
    setPRole('kol');
    setPAffiliation('');
    setShowParticipantForm(true);
  };

  const openEditParticipant = (p: Participant) => {
    setEditingParticipantId(p.id);
    setPName(p.name);
    setPRole(p.role);
    setPAffiliation(p.affiliation);
    setShowParticipantForm(true);
  };

  const handleSaveParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    setSavingParticipant(true);
    try {
      const existing = editingParticipantId
        ? participants.find((x) => x.id === editingParticipantId)
        : undefined;
      await onUpsertParticipant({
        id: editingParticipantId,
        meetingId: meeting.id,
        name: pName.trim(),
        role: pRole,
        affiliation: pAffiliation.trim(),
        speakerLabel: existing?.speakerLabel ?? undefined,
        color: existing?.color
      });
      setShowParticipantForm(false);
      setEditingParticipantId(undefined);
      setPName('');
      setPAffiliation('');
    } finally {
      setSavingParticipant(false);
    }
  };

  const docsBadgeCount = slides.length > 0 ? slides.length : documents.length;

  return (
    <aside className="flex flex-col h-full border-l border-slate-200/90 bg-slate-50/60 w-[360px] xl:w-[410px] shrink-0 min-h-0">
      {/* 3 Spacious, Clear Navigation Tabs */}
      <div className="flex items-center border-b border-slate-200/90 bg-white px-2 pt-2">
        <button
          type="button"
          onClick={() => onTabChange('copilot')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 pb-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'copilot'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          Copilot
          {insights.length > 0 && (
            <span className="rounded-full bg-indigo-100 px-1.5 py-0.2 text-[10px] font-bold text-indigo-700 tabular-nums">
              {insights.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('slides')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 pb-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'slides'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Presentation className="h-3.5 w-3.5" />
          Slides &amp; Docs
          {docsBadgeCount > 0 && (
            <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
              ({docsBadgeCount})
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('people')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 pb-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'people'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          People &amp; Terms
        </button>
      </div>

      {/* Tab 1: Unified Copilot (Live Insights + Persisted Ask AI) */}
      {activeTab === 'copilot' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="border-b border-slate-200/80 bg-white px-3 py-2">
            <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setCopilotMode('insights')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1 font-semibold transition-all cursor-pointer ${
                  copilotMode === 'insights'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Bot className="h-3 w-3 text-indigo-600" />
                Live Insights
                {insights.length > 0 && (
                  <span className="tabular-nums text-[10px] text-indigo-600">
                    ({insights.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCopilotMode('ask')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1 font-semibold transition-all cursor-pointer ${
                  copilotMode === 'ask'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="h-3 w-3 text-indigo-600" />
                Ask AI
                {chatMessages.length > 0 && (
                  <span className="tabular-nums text-[10px] text-slate-400">
                    ({chatMessages.length})
                  </span>
                )}
              </button>
            </div>
          </div>

          {copilotMode === 'insights' ? (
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
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              {!hasLlmKey && (
                <div className="mx-3 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 flex items-center justify-between gap-2">
                  <span>No API key saved for {activeLlm}.</span>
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
                {chatMessages.length === 0 ? (
                  <div className="space-y-2.5 pt-2">
                    <p className="text-xs text-slate-500 px-1 leading-relaxed">
                      Ask questions across the transcript, slide deck, and{' '}
                      {glossary.length} active scientific terms. Conversations are
                      saved locally with this advisory board.
                    </p>
                    <div className="space-y-1.5">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          disabled={turns.length === 0 && slides.length === 0}
                          onClick={() => void handleAsk(prompt)}
                          className="w-full text-left rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-45 transition-colors cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  chatMessages.map((m, i) => (
                    <div
                      key={`${m.timestamp}-${i}`}
                      className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-indigo-600 text-white ml-6'
                          : 'bg-white border border-slate-200 text-slate-800 mr-2'
                      }`}
                    >
                      <div className="whitespace-pre-wrap select-text">
                        {m.content}
                      </div>
                      {m.model && (
                        <div className="mt-1.5 text-[10px] text-slate-400">
                          {m.provider} · {m.model}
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

                {chatError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {chatError}
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk(input);
                }}
                className="border-t border-slate-200/90 bg-white p-3 space-y-2"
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
                      asking ||
                      !input.trim() ||
                      (turns.length === 0 && slides.length === 0)
                    }
                    className="rounded-lg bg-indigo-600 p-2 text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
                  <span>
                    Active model:{' '}
                    <button
                      type="button"
                      onClick={onOpenSettingsProviders}
                      className="font-semibold text-slate-600 hover:text-indigo-600 uppercase cursor-pointer"
                    >
                      {activeLlm === 'local-llm' ? 'Local AI' : activeLlm}
                    </button>
                  </span>
                  {chatMessages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void onClearChat()}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                      Clear chat
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Slides & Reference Documents */}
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
          onDeleteDocument={onDeleteDocument}
          onRefreshMeeting={onRefreshMeeting}
        />
      )}

      {/* Tab 3: People & Scientific Terms */}
      {activeTab === 'people' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Editable Participant Roster */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Participants ({participants.length})
              </h4>
              <button
                type="button"
                onClick={() =>
                  showParticipantForm
                    ? setShowParticipantForm(false)
                    : openAddParticipant()
                }
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Add Person
              </button>
            </div>

            {showParticipantForm && (
              <form
                onSubmit={handleSaveParticipant}
                className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2"
              >
                <div className="text-[11px] font-semibold text-slate-800">
                  {editingParticipantId ? 'Edit Participant' : 'Add Participant'}
                </div>
                <input
                  type="text"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Full name (e.g. Sarah Chen, NP)"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-hidden"
                  autoFocus
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={pRole}
                    onChange={(e) => setPRole(e.target.value as ParticipantRole)}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                  >
                    <option value="kol">KOL (Key Opinion Leader)</option>
                    <option value="client">Pharma Client</option>
                    <option value="agency">Agency / Moderator</option>
                    <option value="unknown">Other</option>
                  </select>
                  <input
                    type="text"
                    value={pAffiliation}
                    onChange={(e) => setPAffiliation(e.target.value)}
                    placeholder="Institution / Title"
                    className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                  />
                </div>
                <div className="flex justify-end gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowParticipantForm(false)}
                    className="rounded-md px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-200/70"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingParticipant || !pName.trim()}
                    className="rounded-md bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {savingParticipant ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>
            )}

            {participants.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                No participants added yet. Add KOLs, clients, and moderators here, upload a deck, or click any speaker bubble in the transcript.
              </p>
            ) : (
              <div className="space-y-1.5">
                {participants.map((p) => (
                  <div
                    key={p.id}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {p.name}
                        </div>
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
                      <button
                        type="button"
                        onClick={() => openEditParticipant(p)}
                        title="Edit participant"
                        className="opacity-0 group-hover:opacity-100 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 transition-opacity cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200/80 pt-4">
            <GlossaryPanel
              meeting={meeting}
              glossary={glossary}
              onUpsertTerm={onUpsertGlossaryTerm}
              onDeleteTerm={onDeleteGlossaryTerm}
              onRebuildGlossary={onRebuildGlossary}
              onSaveToAgencyGlossary={onSaveToAgencyGlossary}
            />
          </div>
        </div>
      )}
    </aside>
  );
}
