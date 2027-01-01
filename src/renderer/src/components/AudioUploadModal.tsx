import { useEffect, useState } from 'react';
import { FileAudio, Loader2, Upload, X } from 'lucide-react';
import type {
  BatchSttProviderId,
  Meeting,
  ProviderKeyStatus,
  UploadProgressEvent
} from '../../../shared/types';

interface AudioUploadModalProps {
  defaultProvider: BatchSttProviderId;
  keyStatuses: ProviderKeyStatus[];
  uploadProgress: UploadProgressEvent | null;
  onClose: () => void;
  onCompleted: (meeting: Meeting) => Promise<void>;
  onOpenSettings: () => void;
}

export function AudioUploadModal({
  defaultProvider,
  keyStatuses,
  uploadProgress,
  onClose,
  onCompleted,
  onOpenSettings
}: AudioUploadModalProps) {
  const [filePath, setFilePath] = useState('');
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [therapeuticArea, setTherapeuticArea] = useState('');
  const [vocabularyText, setVocabularyText] = useState('');
  const [provider, setProvider] = useState<BatchSttProviderId>(defaultProvider);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, onClose]);

  const hasKeyForProvider = Boolean(
    keyStatuses.find((k) => k.provider === provider)?.hasKey
  );

  const handlePickFile = async () => {
    setError(null);
    const picked = await window.adboardApi.pickAudioFile();
    if (!picked) return;
    setFilePath(picked);
    if (!title.trim()) {
      const base = picked.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, '') ?? 'Uploaded AdBoard';
      setTitle(base.replace(/[_-]+/g, ' '));
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filePath) {
      setError('Please select an audio or video recording file.');
      return;
    }
    if (!title.trim()) {
      setError('Please enter a title for this advisory board.');
      return;
    }
    if (!hasKeyForProvider) {
      setError(`No API key configured for ${provider}. Add your key in Settings -> AI & Transcription.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const vocabulary = vocabularyText
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await window.adboardApi.transcribeAudioFile({
        filePath,
        title: title.trim(),
        clientName: clientName.trim(),
        therapeuticArea: therapeuticArea.trim(),
        vocabulary,
        provider
      });

      await onCompleted(res.meeting);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Upload className="h-4 w-4 text-indigo-600" />
            Upload &amp; Transcribe Recording (Up to 8 Hours)
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleStart} className="p-6 space-y-4">
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileAudio className="h-6 w-6 text-indigo-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 truncate">
                    {filePath || 'No file selected (.mp3, .wav, .m4a, .mp4, .webm, .ogg)'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Copied into your local AdBoard folder and prepared automatically for long recordings
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handlePickFile}
                className="rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 shrink-0"
              >
                Choose File...
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Advisory Board Title *
            </label>
            <input
              type="text"
              disabled={submitting}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. EU Immunology AdBoard Recording"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pharma Client
              </label>
              <input
                type="text"
                disabled={submitting}
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Therapeutic Area
              </label>
              <input
                type="text"
                disabled={submitting}
                value={therapeuticArea}
                onChange={(e) => setTherapeuticArea(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Transcription Service
            </label>
            <select
              disabled={submitting}
              value={provider}
              onChange={(e) => setProvider(e.target.value as BatchSttProviderId)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="deepgram">
                Deepgram (Speaker Diarization + Medical Terminology — Recommended)
              </option>
              <option value="openai">OpenAI (GPT-4o Transcribe / Whisper)</option>
            </select>
            {!hasKeyForProvider && (
              <div className="mt-1.5 flex items-center justify-between text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                <span>No API key configured for {provider}.</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                  className="font-semibold underline"
                >
                  Add Key in Settings
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Medical Vocabulary Hints (Optional)
            </label>
            <input
              type="text"
              disabled={submitting}
              value={vocabularyText}
              onChange={(e) => setVocabularyText(e.target.value)}
              placeholder="Comma-separated drug names, trial names, KOL names"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          {submitting && uploadProgress && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-indigo-900">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {uploadProgress.message}
                </span>
                <span className="tabular-nums">{uploadProgress.percent}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-indigo-200 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-300"
                  style={{ width: `${uploadProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !filePath}
              className="rounded-lg bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Transcribing...' : 'Start Transcription'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
