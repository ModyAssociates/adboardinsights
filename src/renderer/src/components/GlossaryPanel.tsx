import { useState } from 'react';
import {
  BookOpen,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2
} from 'lucide-react';
import type {
  GlossaryCategory,
  GlossaryTermEntry,
  Meeting,
  UpsertGlossaryTermInput
} from '../../../shared/types';

interface GlossaryPanelProps {
  meeting: Meeting;
  glossary: GlossaryTermEntry[];
  onUpsertTerm: (entry: UpsertGlossaryTermInput) => Promise<void>;
  onDeleteTerm: (termId: string) => Promise<void>;
  onRebuildGlossary: () => Promise<void>;
  onSaveToAgencyGlossary: (entry: UpsertGlossaryTermInput) => Promise<void>;
}

const SOURCE_BADGES: Record<GlossaryTermEntry['source'], { label: string; cls: string }> = {
  deck: { label: 'Deck', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  llm: { label: 'AI Deck', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  agency: { label: 'Agency', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  ontology: { label: 'Medical Pack', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  manual: { label: 'Custom', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
};

export function GlossaryPanel({
  meeting,
  glossary,
  onUpsertTerm,
  onDeleteTerm,
  onRebuildGlossary,
  onSaveToAgencyGlossary
}: GlossaryPanelProps) {
  const [filter, setFilter] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [term, setTerm] = useState('');
  const [expansion, setExpansion] = useState('');
  const [aliasesText, setAliasesText] = useState('');
  const [category, setCategory] = useState<GlossaryCategory>('acronym');
  const [rebuilding, setRebuilding] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const visibleTerms = glossary.filter((g) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return (
      g.term.toLowerCase().includes(q) ||
      g.expansion.toLowerCase().includes(q) ||
      g.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!term.trim()) return;
    await onUpsertTerm({
      term: term.trim(),
      expansion: expansion.trim(),
      therapeuticArea: meeting.therapeuticArea,
      category,
      aliases: aliasesText
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
      source: 'manual',
      boostStt: true
    });
    setTerm('');
    setExpansion('');
    setAliasesText('');
    setShowAdd(false);
  };

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      await onRebuildGlossary();
    } finally {
      setRebuilding(false);
    }
  };

  const handlePromoteToAgency = async (entry: GlossaryTermEntry) => {
    await onSaveToAgencyGlossary({
      term: entry.term,
      expansion: entry.expansion,
      therapeuticArea: entry.therapeuticArea || meeting.therapeuticArea,
      category: entry.category,
      aliases: entry.aliases,
      source: 'agency',
      boostStt: true,
      notes: entry.notes
    });
    setSavedNotice(`Saved "${entry.term}" to your reusable Agency Glossary.`);
    setTimeout(() => setSavedNotice(null), 2600);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
          Scientific Terms ({glossary.length})
        </h4>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={rebuilding}
            onClick={() => void handleRebuild()}
            title="Re-match acronyms from uploaded docs, therapeutic area, and saved agency glossary"
            className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${rebuilding ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3 w-3" />
            Add Term
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] text-emerald-800">
          {savedNotice}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 space-y-2"
        >
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Term (e.g. TLIF, HbA1c)"
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
              autoFocus
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as GlossaryCategory)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
            >
              <option value="acronym">Acronym</option>
              <option value="drug">Drug / Asset</option>
              <option value="class">Drug Class</option>
              <option value="biomarker">Biomarker</option>
              <option value="endpoint">Endpoint</option>
              <option value="procedure">Procedure</option>
              <option value="disease">Disease</option>
              <option value="custom">Custom</option>
            </select>
          </div>
          <input
            type="text"
            value={expansion}
            onChange={(e) => setExpansion(e.target.value)}
            placeholder="Full meaning in this TA (e.g. Atopic Dermatitis)"
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
          />
          <input
            type="text"
            value={aliasesText}
            onChange={(e) => setAliasesText(e.target.value)}
            placeholder="Spoken variations / mishearings (e.g. T-lift, tea lift)"
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-md px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-200/70"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
            >
              Save Term
            </button>
          </div>
        </form>
      )}

      {glossary.length > 5 && (
        <div className="relative">
          <Search className="h-3 w-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter acronyms or drug names..."
            className="w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2.5 py-1 text-[11px] text-slate-800 focus:border-indigo-400 focus:outline-hidden"
          />
        </div>
      )}

      {visibleTerms.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          No matching terms. Upload a slide deck, pick a therapeutic area, or add terms manually.
        </p>
      ) : (
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
          {visibleTerms.map((g) => {
            const badge = SOURCE_BADGES[g.source] ?? SOURCE_BADGES.manual;
            return (
              <div
                key={g.id}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] space-y-0.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">{g.term}</span>
                    {g.expansion && (
                      <span className="text-slate-600"> — {g.expansion}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {g.source !== 'agency' && (
                      <button
                        type="button"
                        onClick={() => void handlePromoteToAgency(g)}
                        title="Save to reusable Agency Glossary across future meetings"
                        className="text-slate-300 hover:text-amber-500 p-0.5"
                      >
                        <Star className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteTerm(g.id)}
                      title="Remove from this meeting's glossary"
                      className="text-slate-300 hover:text-rose-600 p-0.5"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span
                    className={`rounded border px-1.5 py-0.2 text-[9px] font-semibold ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                  {g.therapeuticArea && (
                    <span className="text-[10px] text-slate-400 truncate max-w-[140px]">
                      {g.therapeuticArea}
                    </span>
                  )}
                  {g.aliases.length > 0 && (
                    <span className="text-[10px] text-slate-400 truncate max-w-[180px]">
                      Heard as: {g.aliases.slice(0, 3).join(', ')}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
