import { useEffect, useState } from 'react';
import { FileSpreadsheet, Plus, Trash2, Users, X } from 'lucide-react';
import type { Meeting, ParticipantRole } from '../../../shared/types';
import { renderAndSavePdfSlideThumbnails } from '../utils/pdf-thumbnails';

const TA_SUGGESTIONS = [
  'Endocrinology & Cardiometabolic',
  'Spine & Orthopedics',
  'Oncology & Hematology',
  'Cardiology & Vascular',
  'Neurology & Psychiatry',
  'Immunology & Dermatology',
  'Respiratory & Pulmonology',
  'Gastroenterology',
  'Ophthalmology',
  'Nephrology & Rare Disease',
  'Infectious Disease',
  'Medical Affairs & HEOR'
];

interface NewMeetingModalProps {
  onClose: () => void;
  onCreated: (meeting: Meeting) => Promise<void>;
}

interface DraftParticipant {
  name: string;
  role: ParticipantRole;
  affiliation: string;
}

export function NewMeetingModal({ onClose, onCreated }: NewMeetingModalProps) {
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [therapeuticArea, setTherapeuticArea] = useState('');
  const [vocabularyText, setVocabularyText] = useState('');

  const [pName, setPName] = useState('');
  const [pRole, setPRole] = useState<ParticipantRole>('kol');
  const [pAffiliation, setPAffiliation] = useState('');
  const [participants, setParticipants] = useState<DraftParticipant[]>([]);
  const [deckFilePath, setDeckFilePath] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, onClose]);

  const handleAddParticipant = () => {
    if (!pName.trim()) return;
    setParticipants((prev) => [
      ...prev,
      { name: pName.trim(), role: pRole, affiliation: pAffiliation.trim() }
    ]);
    setPName('');
    setPAffiliation('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter an advisory board title.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const vocabulary = vocabularyText
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);

      setStatusLabel('Creating local AdBoard folder...');
      const meeting = await window.adboardApi.createMeeting({
        title: title.trim(),
        clientName: clientName.trim(),
        therapeuticArea: therapeuticArea.trim(),
        sourceType: 'live',
        vocabulary,
        participants
      });

      if (deckFilePath) {
        setStatusLabel('Reading slide deck, glossary & attendee roster...');
        const ingested = await window.adboardApi.ingestDeckFile({
          meetingId: meeting.id,
          filePath: deckFilePath,
          kind: 'deck'
        });
        if (ingested.document.fileType === 'pdf' && ingested.slides.length > 0) {
          setStatusLabel('Rendering slide previews...');
          await renderAndSavePdfSlideThumbnails(
            meeting.id,
            ingested.document.storedPath
          ).catch(() => false);
        }
      }

      await onCreated(meeting);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">New Advisory Board Session</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Advisory Board Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Phase 3 NSCLC Sequencing US Advisory Board"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-hidden"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pharma Client
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. AstraZeneca / BioPharma Corp"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Therapeutic Area / Drug
              </label>
              <input
                type="text"
                list="ta-presets-list"
                value={therapeuticArea}
                onChange={(e) => setTherapeuticArea(e.target.value)}
                placeholder="e.g. Endocrinology & Cardiometabolic"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-hidden"
              />
              <datalist id="ta-presets-list">
                {TA_SUGGESTIONS.map((ta) => (
                  <option key={ta} value={ta} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
                Attach Pre-Meeting AdBoard Slide Deck (Optional)
              </div>
              <div className="text-[11px] text-slate-600 truncate">
                {deckFilePath
                  ? deckFilePath
                  : 'Automatically extracts KOL roster, clinical acronyms, charts, and enables live slide tracking'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const picked = await window.adboardApi.pickDeckFile('deck');
                  if (picked) setDeckFilePath(picked);
                }}
                className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {deckFilePath ? 'Change Deck' : 'Choose .PPTX / .PDF...'}
              </button>
              {deckFilePath && (
                <button
                  type="button"
                  onClick={() => setDeckFilePath(null)}
                  className="rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-200"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Medical Vocabulary &amp; Keyterms (improves live medical transcription accuracy)
            </label>
            <textarea
              rows={2}
              value={vocabularyText}
              onChange={(e) => setVocabularyText(e.target.value)}
              placeholder="Comma-separated drug names, trials, biomarkers, KOL surnames (e.g. osimertinib, FLAURA2, ctDNA, Patel)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Users className="h-4 w-4 text-indigo-600" />
              Pre-populate Participant Roster (Optional — makes live speaker labeling 1-click)
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddParticipant();
                  }
                }}
                placeholder="Name (e.g. Sarah Chen, NP)"
                className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <select
                value={pRole}
                onChange={(e) => setPRole(e.target.value as ParticipantRole)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="kol">KOL (Key Opinion Leader)</option>
                <option value="client">Pharma Client</option>
                <option value="agency">Agency / Moderator</option>
              </select>
              <input
                type="text"
                value={pAffiliation}
                onChange={(e) => setPAffiliation(e.target.value)}
                placeholder="Institution / Title"
                className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={handleAddParticipant}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>

            {participants.length > 0 && (
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {participants.map((p, idx) => (
                  <div
                    key={`${p.name}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs"
                  >
                    <div>
                      <span className="font-medium text-slate-900">{p.name}</span>{' '}
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700">
                        {p.role}
                      </span>
                      {p.affiliation && (
                        <span className="ml-2 text-slate-500">{p.affiliation}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setParticipants((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? statusLabel || 'Creating...' : 'Create Advisory Board'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
