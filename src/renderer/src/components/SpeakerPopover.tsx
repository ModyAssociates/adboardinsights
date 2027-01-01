import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  GitMerge,
  Loader2,
  Play,
  Square,
  UserCheck,
  UserPlus,
  X
} from 'lucide-react';
import type {
  MeetingVoiceprint,
  Participant,
  ParticipantRole,
  TranscriptTurn
} from '../../../shared/types';

interface SpeakerPopoverProps {
  turn: TranscriptTurn;
  participants: Participant[];
  otherLabels: string[];
  voiceprint?: MeetingVoiceprint;
  onClose: () => void;
  onAssignExisting: (speakerLabel: string, participantId: string) => Promise<void>;
  onCreateAndAssign: (
    speakerLabel: string,
    name: string,
    role: ParticipantRole,
    affiliation: string
  ) => Promise<void>;
  onMergeSpeakers: (fromLabel: string, toLabel: string) => Promise<void>;
  onSplitSingleTurn: (payload: {
    turnId: string;
    participantId?: string;
    newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
  }) => Promise<string | null>;
  onSaveToLibrary: (payload: {
    speakerLabel: string;
    name: string;
    role: ParticipantRole;
    affiliation?: string;
  }) => Promise<void>;
}

export function SpeakerPopover({
  turn,
  participants,
  otherLabels,
  voiceprint,
  onClose,
  onAssignExisting,
  onCreateAndAssign,
  onMergeSpeakers,
  onSplitSingleTurn,
  onSaveToLibrary
}: SpeakerPopoverProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<ParticipantRole>('kol');
  const [affiliation, setAffiliation] = useState('');
  const [singleTurnMode, setSingleTurnMode] = useState(false);
  const [saveToLibrary, setSaveToLibrary] = useState(false);
  const [busy, setBusy] = useState(false);

  const [loadingClip, setLoadingClip] = useState(false);
  const [playingClip, setPlayingClip] = useState(false);
  const [clipError, setClipError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const handleToggleClip = async () => {
    if (playingClip && audioRef.current) {
      audioRef.current.pause();
      setPlayingClip(false);
      return;
    }
    setClipError(null);
    setLoadingClip(true);
    try {
      const clip = await window.adboardApi.getAudioClip({
        meetingId: turn.meetingId,
        startMs: turn.startMs,
        endMs: turn.endMs
      });
      const audio = new Audio(`data:audio/wav;base64,${clip.wavBase64}`);
      audioRef.current = audio;
      audio.onended = () => setPlayingClip(false);
      audio.onerror = () => {
        setPlayingClip(false);
        setClipError('Unable to play audio clip.');
      };
      setPlayingClip(true);
      await audio.play();
    } catch (err) {
      setClipError(err instanceof Error ? err.message : String(err));
      setPlayingClip(false);
    } finally {
      setLoadingClip(false);
    }
  };

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const trimmedName = name.trim();
      const trimmedAff = affiliation.trim();
      let finalLabel = turn.speakerLabel;

      if (singleTurnMode) {
        const splitLabel = await onSplitSingleTurn({
          turnId: turn.id,
          newParticipant: { name: trimmedName, role, affiliation: trimmedAff }
        });
        if (splitLabel) finalLabel = splitLabel;
      } else {
        await onCreateAndAssign(turn.speakerLabel, trimmedName, role, trimmedAff);
      }

      if (saveToLibrary) {
        await onSaveToLibrary({
          speakerLabel: finalLabel,
          name: trimmedName,
          role,
          affiliation: trimmedAff
        }).catch(() => undefined);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Identify Speaker "{turn.speakerLabel}"
            </h3>
            <p className="text-[11px] text-slate-500">
              {turn.participantName
                ? `Currently labeled as ${turn.participantName}`
                : 'Names this speaker across the transcript and teaches the app their voice'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {/* Voice Sample Replay & Local Voiceprint Status */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs text-slate-700">
                <AudioLines className="h-4 w-4 text-indigo-600 shrink-0" />
                {voiceprint ? (
                  <span>
                    Voice learned (<strong>{voiceprint.sampleCount}</strong>{' '}
                    {voiceprint.sampleCount === 1 ? 'clip' : 'clips'}) — recognized automatically
                  </span>
                ) : (
                  <span className="text-slate-500">Voice will be learned once you name this speaker</span>
                )}
              </div>

              <button
                type="button"
                disabled={loadingClip}
                onClick={() => void handleToggleClip()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  playingClip
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {loadingClip ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : playingClip ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Play className="h-3 w-3 fill-current" />
                )}
                {playingClip ? 'Stop Clip' : 'Play Voice Sample'}
              </button>
            </div>
            {clipError && <div className="text-[11px] text-rose-600">{clipError}</div>}
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div>
              <div className="text-xs font-medium text-slate-800">
                Wrong speaker on just this paragraph?
              </div>
              <div className="text-[10px] text-slate-500">
                Reassigns only this paragraph and teaches the app that KOL&apos;s voice
              </div>
            </div>
            <input
              type="checkbox"
              checked={singleTurnMode}
              onChange={(e) => setSingleTurnMode(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
          </div>

          {participants.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                {singleTurnMode
                  ? 'Move this turn to participant'
                  : 'Assign from Meeting Roster'}
              </div>
              <div className="grid grid-cols-1 gap-1.5 max-h-40 overflow-y-auto">
                {participants.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        if (singleTurnMode) {
                          await onSplitSingleTurn({
                            turnId: turn.id,
                            participantId: p.id
                          });
                        } else {
                          await onAssignExisting(turn.speakerLabel, p.id);
                          if (saveToLibrary) {
                            await onSaveToLibrary({
                              speakerLabel: turn.speakerLabel,
                              name: p.name,
                              role: p.role,
                              affiliation: p.affiliation
                            }).catch(() => undefined);
                          }
                        }
                        onClose();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:border-indigo-400 hover:bg-indigo-50/50 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="font-medium text-slate-900 truncate">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        {p.role}
                      </span>
                      {p.speakerLabel && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {p.speakerLabel}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmitNew} className="space-y-2.5 border-t border-slate-200 pt-3">
            <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <UserPlus className="h-3.5 w-3.5 text-indigo-600" />
              {singleTurnMode ? 'Split into New Participant' : 'Name New Participant'}
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name (e.g. Sarah Chen, NP / James Miller, MD)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-hidden"
              autoFocus
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as ParticipantRole)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="kol">KOL (Key Opinion Leader)</option>
                <option value="client">Pharma Client</option>
                <option value="agency">Agency / Moderator</option>
                <option value="unknown">Other</option>
              </select>
              <input
                type="text"
                value={affiliation}
                onChange={(e) => setAffiliation(e.target.value)}
                placeholder="Affiliation (Optional)"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToLibrary}
                onChange={(e) => setSaveToLibrary(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-indigo-600"
              />
              Remember this voice for future AdBoards (saved locally)
            </label>

            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="w-full rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {singleTurnMode
                ? 'Reassign Paragraph & Learn Voice'
                : `Label Speaker "${turn.speakerLabel}"`}
            </button>
          </form>

          {!singleTurnMode && otherLabels.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-200 pt-3">
              <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <GitMerge className="h-3.5 w-3.5 text-amber-600" />
                Merge "{turn.speakerLabel}" into another voice label
              </div>
              <div className="flex flex-wrap gap-1.5">
                {otherLabels.map((lbl) => {
                  const holder = participants.find((p) => p.speakerLabel === lbl);
                  return (
                    <button
                      key={lbl}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onMergeSpeakers(turn.speakerLabel, lbl);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-amber-50 hover:border-amber-300"
                    >
                      Merge → {holder ? `${holder.name} (${lbl})` : `Speaker ${lbl}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
