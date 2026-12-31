import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  KeyRound,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { LLM_PROVIDER_OPTIONS, STT_PROVIDER_OPTIONS } from '../../../shared/providers';
import type {
  BootstrapConfig,
  LlmProviderId,
  ProviderKeyStatus,
  SecretProviderId,
  SttProviderId
} from '../../../shared/types';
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
  const [activeProviderTab, setActiveProviderTab] = useState<SecretProviderId>('deepgram');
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
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 px-8 py-6 text-white flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-indigo-300 text-xs font-semibold uppercase tracking-wider">
              <Sparkles className="h-4 w-4" />
              AdBoard Insights — Quick Local Setup
            </div>
            <h1 className="mt-1 text-xl font-semibold">
              Set up your private advisory board workspace
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              All files stay on your computer. Your API keys are stored securely in your system keychain.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={`flex h-7 w-7 items-center justify-center rounded-full font-semibold ${
                  step === n
                    ? 'bg-indigo-500 text-white'
                    : step > n
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-700 text-slate-300'
                }`}
              >
                {step > n ? '✓' : n}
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
                  1. Choose where all your data will be stored locally
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Every recording, live transcript, uploaded audio file, report, and PowerPoint deck will be saved inside this folder. You can relocate or switch folders anytime in Settings.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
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
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 shrink-0"
                  >
                    <FolderOpen className="h-4 w-4" />
                    Choose Folder...
                  </button>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4 font-mono text-xs text-slate-700 leading-relaxed">
                  <div className="font-sans font-semibold text-slate-800 mb-1.5">
                    Folder structure created inside your chosen location:
                  </div>
                  <div>{selectedFolder || '<YourChosenFolder>'}/</div>
                  <div className="pl-4">├── workspace.sqlite  (meeting search &amp; transcript database)</div>
                  <div className="pl-4">├── brand-kits/       (client logos &amp; presentation themes)</div>
                  <div className="pl-4">└── adboards/         (one organized folder per meeting)</div>
                  <div className="pl-10">└── YYYY-MM-DD_Meeting-Title/ (audio/, exports/, uploads/, voiceprints/)</div>
                </div>
              </div>

              {error && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || !selectedFolder}
                  onClick={handleContinueFromStep1}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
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
                  2. Connect your API keys
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Keys are encrypted in your operating system keychain (macOS Keychain / Windows DPAPI) and never saved in your shared project folder.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl bg-slate-50 border border-slate-200 p-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Live Transcription Service
                  </label>
                  <select
                    value={config.activeLiveStt}
                    onChange={async (e) => {
                      await window.adboardApi.updateConfig({
                        activeLiveStt: e.target.value as SttProviderId
                      });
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

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    AI Assistant Model
                  </label>
                  <select
                    value={config.activeLlm}
                    onChange={async (e) => {
                      await window.adboardApi.updateConfig({
                        activeLlm: e.target.value as LlmProviderId
                      });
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

              <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
                {ALL_PROVIDERS.map((p) => {
                  const st = keyStatuses.find((k) => k.provider === p);
                  const active = activeProviderTab === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setActiveProviderTab(p)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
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

              <ProviderKeyForm
                key={activeProviderTab}
                provider={activeProviderTab}
                config={config}
                status={keyStatuses.find((k) => k.provider === activeProviderTab)}
                onUpdated={onRefresh}
              />

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  ← Back to Folder
                </button>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Skip remaining keys for now
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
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
                    You can start recording live advisory boards immediately or upload existing audio/video files.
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
                    <span className="font-semibold uppercase">{config.activeLlm}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  ← Back to Keys
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleFinish}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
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
  );
}
