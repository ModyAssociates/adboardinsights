import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { DEFAULT_PROVIDER_SETTINGS, PROVIDER_CATALOG } from '../../../shared/providers';
import type {
  BootstrapConfig,
  ProviderKeyStatus,
  ProviderTestResult,
  SecretProviderId
} from '../../../shared/types';

interface ProviderKeyFormProps {
  provider: SecretProviderId;
  config: BootstrapConfig;
  status?: ProviderKeyStatus;
  onUpdated: () => Promise<void>;
}

export function ProviderKeyForm({
  provider,
  config,
  status,
  onUpdated
}: ProviderKeyFormProps) {
  const info = PROVIDER_CATALOG[provider];
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [deepgramModel, setDeepgramModel] = useState(config.providerSettings.deepgram.model);
  const [openaiModel, setOpenaiModel] = useState(config.providerSettings.openai.model);
  const [openaiSttModel, setOpenaiSttModel] = useState(config.providerSettings.openai.sttModel);
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(config.providerSettings.openai.baseUrl ?? '');
  const [anthropicModel, setAnthropicModel] = useState(config.providerSettings.anthropic.model);
  const [geminiModel, setGeminiModel] = useState(config.providerSettings.gemini.model);
  const [azureEndpoint, setAzureEndpoint] = useState(config.providerSettings.azureOpenai.endpoint);
  const [azureDeployment, setAzureDeployment] = useState(
    config.providerSettings.azureOpenai.deployment
  );
  const [azureApiVersion, setAzureApiVersion] = useState(
    config.providerSettings.azureOpenai.apiVersion
  );
  const [localBaseUrl, setLocalBaseUrl] = useState(
    config.providerSettings.localLlm?.baseUrl ??
      DEFAULT_PROVIDER_SETTINGS.localLlm?.baseUrl ??
      'http://127.0.0.1:11434/v1'
  );
  const [localModel, setLocalModel] = useState(
    config.providerSettings.localLlm?.model ??
      DEFAULT_PROVIDER_SETTINGS.localLlm?.model ??
      'llama3.1:8b'
  );

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);

  const persistSettings = async () => {
    if (provider === 'deepgram') {
      await window.adboardApi.updateConfig({
        providerSettings: { ...config.providerSettings, deepgram: { model: deepgramModel } }
      });
    } else if (provider === 'openai') {
      await window.adboardApi.updateConfig({
        providerSettings: {
          ...config.providerSettings,
          openai: {
            model: openaiModel.trim() || 'gpt-4.1-mini',
            sttModel: openaiSttModel,
            baseUrl: openaiBaseUrl.trim() || undefined
          }
        }
      });
    } else if (provider === 'anthropic') {
      await window.adboardApi.updateConfig({
        providerSettings: {
          ...config.providerSettings,
          anthropic: { model: anthropicModel.trim() || 'claude-sonnet-4-5' }
        }
      });
    } else if (provider === 'gemini') {
      await window.adboardApi.updateConfig({
        providerSettings: {
          ...config.providerSettings,
          gemini: { model: geminiModel.trim() || 'gemini-2.5-flash' }
        }
      });
    } else if (provider === 'azure-openai') {
      await window.adboardApi.updateConfig({
        providerSettings: {
          ...config.providerSettings,
          azureOpenai: {
            endpoint: azureEndpoint.trim(),
            deployment: azureDeployment.trim(),
            apiVersion: azureApiVersion.trim() || '2024-10-21'
          }
        }
      });
    } else if (provider === 'local-llm') {
      await window.adboardApi.updateConfig({
        providerSettings: {
          ...config.providerSettings,
          localLlm: {
            baseUrl: localBaseUrl.trim() || 'http://127.0.0.1:11434/v1',
            model: localModel.trim() || 'llama3.1:8b'
          }
        }
      });
    }
  };

  const handleSaveAndTest = async () => {
    setSaving(true);
    setTestResult(null);
    try {
      await persistSettings();
      if (apiKeyInput.trim()) {
        await window.adboardApi.setApiKey(provider, apiKeyInput.trim());
        setApiKeyInput('');
      }
      setTesting(true);
      const res =
        provider === 'deepgram'
          ? await window.adboardApi.testSttProvider('deepgram')
          : await window.adboardApi.testLlmProvider(provider);
      setTestResult(res);
      await onUpdated();
    } finally {
      setSaving(false);
      setTesting(false);
    }
  };

  const handleSaveOnly = async () => {
    setSaving(true);
    try {
      await persistSettings();
      if (apiKeyInput.trim()) {
        await window.adboardApi.setApiKey(provider, apiKeyInput.trim());
        setApiKeyInput('');
      }
      await onUpdated();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteKey = async () => {
    await window.adboardApi.deleteApiKey(provider);
    setTestResult(null);
    await onUpdated();
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-semibold text-slate-900">{info.name}</h4>
            {provider === 'local-llm' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
                <ShieldCheck className="h-3 w-3" />
                100% Local Offline Endpoint
              </span>
            ) : status?.hasKey ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
                <KeyRound className="h-3 w-3" />
                {status.encryptionAvailable ? 'Saved in OS Keychain' : 'Saved (Session Memory)'}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                Not configured
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600">{info.description}</p>
          {info.recommendedFor && (
            <p className="mt-0.5 text-xs font-medium text-indigo-600">{info.recommendedFor}</p>
          )}
        </div>

        {status?.hasKey && (
          <button
            type="button"
            onClick={handleDeleteKey}
            title="Remove saved API key"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-3 space-y-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {provider === 'local-llm'
              ? 'API Key (Optional — leave blank for Ollama / LM Studio)'
              : `API Key ${status?.hasKey ? '(leave blank to keep existing key)' : ''}`}
          </label>
          <div className="relative flex items-center">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={status?.hasKey ? '••••••••••••••••••••••••' : info.keyPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 pr-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-hidden"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute right-2.5 text-slate-400 hover:text-slate-600"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {provider === 'deepgram' && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Deepgram Model
            </label>
            <select
              value={deepgramModel}
              onChange={(e) =>
                setDeepgramModel(e.target.value as 'nova-3-medical' | 'nova-3' | 'nova-2-medical')
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
            >
              <option value="nova-3-medical">nova-3-medical (Recommended for Medical/Pharma)</option>
              <option value="nova-3">nova-3 (General Multilingual)</option>
              <option value="nova-2-medical">nova-2-medical (Legacy Medical)</option>
            </select>
          </div>
        )}

        {provider === 'openai' && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">LLM Model</label>
              <input
                type="text"
                value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)}
                list="openai-llm-models"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
              <datalist id="openai-llm-models">
                {info.defaultModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Batch Audio Model
              </label>
              <select
                value={openaiSttModel}
                onChange={(e) =>
                  setOpenaiSttModel(e.target.value as 'gpt-4o-transcribe' | 'whisper-1')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="gpt-4o-transcribe">gpt-4o-transcribe</option>
                <option value="whisper-1">whisper-1 (word timestamps)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Custom Base URL (Optional)
              </label>
              <input
                type="text"
                value={openaiBaseUrl}
                onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
          </div>
        )}

        {provider === 'anthropic' && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Claude Model</label>
            <input
              type="text"
              value={anthropicModel}
              onChange={(e) => setAnthropicModel(e.target.value)}
              list="anthropic-models"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
            />
            <datalist id="anthropic-models">
              {info.defaultModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        )}

        {provider === 'gemini' && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Gemini Model</label>
            <input
              type="text"
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              list="gemini-models"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
            />
            <datalist id="gemini-models">
              {info.defaultModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        )}

        {provider === 'azure-openai' && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Azure Endpoint
              </label>
              <input
                type="text"
                value={azureEndpoint}
                onChange={(e) => setAzureEndpoint(e.target.value)}
                placeholder="https://my-org.openai.azure.com"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Deployment Name
              </label>
              <input
                type="text"
                value={azureDeployment}
                onChange={(e) => setAzureDeployment(e.target.value)}
                placeholder="gpt-4o"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">API Version</label>
              <input
                type="text"
                value={azureApiVersion}
                onChange={(e) => setAzureApiVersion(e.target.value)}
                placeholder="2024-10-21"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
          </div>
        )}

        {provider === 'local-llm' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600">Quick Presets:</span>
              <button
                type="button"
                onClick={() => {
                  setLocalBaseUrl('http://127.0.0.1:11434/v1');
                  setLocalModel('llama3.1:8b');
                }}
                className="rounded-md border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Ollama (127.0.0.1:11434)
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalBaseUrl('http://127.0.0.1:1234/v1');
                  setLocalModel('local-model');
                }}
                className="rounded-md border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                LM Studio (127.0.0.1:1234)
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Local Server URL (OpenAI-Compatible)
                </label>
                <input
                  type="text"
                  value={localBaseUrl}
                  onChange={(e) => setLocalBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434/v1"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Local Model Name
                </label>
                <input
                  type="text"
                  value={localModel}
                  onChange={(e) => setLocalModel(e.target.value)}
                  list="local-llm-models"
                  placeholder="llama3.1:8b"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                />
                <datalist id="local-llm-models">
                  {info.defaultModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAndTest}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Save & Test Connection
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveOnly}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Save Settings
            </button>
          </div>

          {testResult ? (
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                testResult.ok ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span className="truncate max-w-xs" title={testResult.error ?? testResult.message}>
                {testResult.message}
              </span>
            </div>
          ) : (
            status?.lastTestedOk !== undefined && (
              <span
                className={`text-xs ${status.lastTestedOk ? 'text-emerald-600' : 'text-rose-600'}`}
              >
                {status.lastTestedOk ? 'Last check passed' : status.lastError || 'Last check failed'}
              </span>
            )
          )}
        </div>
      </div>
    </div>
  );
}
