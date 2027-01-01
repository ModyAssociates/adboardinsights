import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileAudio,
  FileText,
  FolderOpen,
  HardDrive,
  KeyRound,
  Presentation,
  ShieldCheck
} from 'lucide-react';
import { LLM_PROVIDER_OPTIONS, STT_PROVIDER_OPTIONS } from '../../../shared/providers';
import type {
  BootstrapConfig,
  LlmProviderId,
  ProviderKeyStatus,
  SecretProviderId,
  SttProviderId
} from '../../../shared/types';
import { BrandMark } from './BrandMark';
import { ProviderKeyForm } from './ProviderKeyForm';

interface OnboardingWizardProps {
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  onRefresh: () => Promise<void>;
}

const ALL_PROVIDERS: SecretProviderId[] = [
  'deepgram',
  'openai',
  'anthropic',
  'gemini',
  'azure-openai',
  'local-llm'
];

export function OnboardingWizard({
  config,
  keyStatuses,
  onRefresh
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(config.workspaceRootPath ? 2 : 1);
  const [selectedFolder, setSelectedFolder] = useState(config.workspaceRootPath ?? '');
  const [focusedProvider, setFocusedProvider] = useState<SecretProviderId>('deepgram');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handlePickFolder = async () => {
    setError(null);
    const chosen = await window.adboardApi.pickWorkspaceFolder();
    if (!chosen) return;
    setBusy(true);
    try {
      await window.adboardApi.initializeWorkspace(chosen);
      setSelectedFolder(chosen);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleContinueFromStep1 = async () => {
    if (!selectedFolder.trim()) {
      setError('Please select a local folder where your advisory board files will be stored.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await window.adboardApi.initializeWorkspace(selectedFolder.trim());
      await onRefresh();
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = async () => {
    setBusy(true);
    try {
      await window.adboardApi.completeOnboarding();
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const configuredCount = keyStatuses.filter((k) => k.hasKey).length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="titlebar-drag h-[34px] shrink-0" />

      <div className="flex-1 flex items-center justify-center px-6 pb-8 pt-2 overflow-y-auto">
        <div className="w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          {/* Calm Obsidian & Bio-Teal Brand Header */}
          <div className="border-b border-slate-200/80 bg-slate-100/75 px-8 py-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <BrandMark size={42} className="shrink-0 shadow-xs" />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-semibold tracking-tight text-slate-900">
                    AdBoard Insights
                  </span>
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Local Setup
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Private advisory board workspace · Built by Kepler26
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              {[
                { n: 1 as const, label: 'Vault' },
                { n: 2 as const, label: 'Keys' },
                { n: 3 as const, label: 'Ready' }
              ].map(({ n, label }) => (
                <div
                  key={n}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${
                    step === n
                      ? 'bg-indigo-600 text-white'
                      : step > n
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                        : 'bg-white border border-slate-200 text-slate-400'
                  }`}
                >
                  <span>{step > n ? '✓' : n}</span>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="p-8">
            {step === 1 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                    <HardDrive className="h-5 w-5 text-indigo-600" />
                    Choose where your advisory board files live
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Recordings, live transcripts, uploaded slide decks, and exported client deliverables are stored inside this local folder on your computer.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      readOnly
                      value={selectedFolder}
                      placeholder="No local folder selected yet..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={handlePickFolder}
                      disabled={busy}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 shrink-0 cursor-pointer"
                    >
                      <FolderOpen className="h-4 w-4" />
                      Choose Folder...
                    </button>
                  </div>

                  {/* Clean Visual Breakdown (replaces technical file tree) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <FileAudio className="h-4 w-4 text-rose-500 shrink-0" />
                        Audio &amp; Recordings
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Crash-safe audio segments saved locally for sessions up to 8 hours.
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <FileText className="h-4 w-4 text-indigo-600 shrink-0" />
                        Transcripts &amp; Slides
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Searchable transcripts, participant labels, and uploaded decks.
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <Presentation className="h-4 w-4 text-emerald-600 shrink-0" />
                        Client Deliverables
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Executive summaries, Word reports, and branded PowerPoint decks.
                      </p>
                    </div>
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    100% local — move or switch folders anytime in Settings
                  </span>
                  <button
                    type="button"
                    disabled={busy || !selectedFolder}
                    onClick={handleContinueFromStep1}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    Continue to API Keys
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                    <KeyRound className="h-5 w-5 text-indigo-600" />
                    Connect your speech &amp; AI keys
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    API keys stay encrypted in your OS keychain (Windows DPAPI / macOS Keychain). Pick your services below and add a key whenever you&apos;re ready.
                  </p>
                </div>

                {/* Guided 2-Card Service Selection */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Step A · Live Transcription Mode
                    </div>
                    <select
                      value={config.activeLiveStt}
                      onChange={async (e) => {
                        const val = e.target.value as SttProviderId;
                        await window.adboardApi.updateConfig({
                          activeLiveStt: val
                        });
                        if (val === 'deepgram') setFocusedProvider('deepgram');
                        await onRefresh();
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {STT_PROVIDER_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Step B · AI Analysis Model
                    </div>
                    <select
                      value={config.activeLlm}
                      onChange={async (e) => {
                        const val = e.target.value as LlmProviderId;
                        await window.adboardApi.updateConfig({ activeLlm: val });
                        setFocusedProvider(val);
                        await onRefresh();
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {LLM_PROVIDER_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Focused Provider Key Switcher */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-700">
                      Configure Provider Key:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_PROVIDERS.map((p) => {
                        const st = keyStatuses.find((k) => k.provider === p);
                        const active = focusedProvider === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setFocusedProvider(p)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            <span className="capitalize">
                              {p === 'azure-openai'
                                ? 'Azure OpenAI'
                                : p === 'local-llm'
                                  ? 'Local AI'
                                  : p}
                            </span>
                            {(st?.hasKey || p === 'local-llm') && (
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  active ? 'bg-emerald-300' : 'bg-emerald-500'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <ProviderKeyForm
                    key={focusedProvider}
                    provider={focusedProvider}
                    config={config}
                    status={keyStatuses.find((k) => k.provider === focusedProvider)}
                    onUpdated={onRefresh}
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    ← Back to Folder
                  </button>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Skip remaining keys for now
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
                    >
                      Review &amp; Finish
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-6">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      Your local workspace is ready
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Start recording a live advisory board immediately or upload existing audio and video files.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Local Storage Folder
                    </div>
                    <div className="mt-1.5 font-mono text-xs text-slate-900 break-all">
                      {config.workspaceRootPath}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                      Key Security
                    </div>
                    <div className="mt-1.5 text-xs text-slate-700">
                      {configuredCount} API key{configuredCount === 1 ? '' : 's'} saved securely in your system keychain. Active AI:{' '}
                      <span className="font-semibold uppercase">
                        {config.activeLlm === 'local-llm'
                          ? 'Local AI'
                          : config.activeLlm}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    ← Back to Keys
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleFinish}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    Launch AdBoard Insights
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
