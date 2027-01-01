import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  AudioLines,
  BookOpen,
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderInput,
  FolderOpen,
  HardDrive,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { formatBytes } from '../../../shared/format';
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS,
  DEFAULT_VOICEPRINT_SETTINGS,
  LLM_PROVIDER_OPTIONS,
  STT_PROVIDER_OPTIONS
} from '../../../shared/providers';
import type {
  AppThemeMode,
  BootstrapConfig,
  BrandKit,
  BuiltInOntologyStats,
  GlossaryCategory,
  GlossaryTermEntry,
  LicenseStatus,
  LlmProviderId,
  NetworkAuditEntry,
  PrivacyPolicyTestResult,
  ProviderKeyStatus,
  SavedVoiceLibraryEntry,
  SecretProviderId,
  SttProviderId,
  UpdateCheckResult,
  UpsertBrandKitInput,
  UpsertGlossaryTermInput,
  VoiceprintModelStatus,
  WorkspaceStats
} from '../../../shared/types';
import type { SettingsTabId } from '../store/app-store';
import { ConfirmDialog } from './ConfirmDialog';
import { ProviderKeyForm } from './ProviderKeyForm';

interface SettingsModalProps {
  initialTab: SettingsTabId;
  config: BootstrapConfig;
  workspaceStats: WorkspaceStats | null;
  keyStatuses: ProviderKeyStatus[];
  voiceprintStatus: VoiceprintModelStatus | null;
  voiceLibrary: SavedVoiceLibraryEntry[];
  ontologyStats: BuiltInOntologyStats | null;
  agencyGlossary: GlossaryTermEntry[];
  brandKits: BrandKit[];
  licenseStatus: LicenseStatus | null;
  privacyAudit: NetworkAuditEntry[];
  isRecordingActive: boolean;
  onDownloadVoiceprintModel: () => Promise<VoiceprintModelStatus>;
  onDeleteVoiceLibraryEntry: (id: string) => Promise<void>;
  onUpsertAgencyGlossaryTerm: (entry: UpsertGlossaryTermInput) => Promise<void>;
  onDeleteAgencyGlossaryTerm: (id: string) => Promise<void>;
  onImportAgencyGlossaryFile: () => Promise<{ canceled: boolean; importedCount: number }>;
  onUpsertBrandKit: (input: UpsertBrandKitInput) => Promise<void>;
  onDeleteBrandKit: (id: string) => Promise<void>;
  onActivateLicense: (licenseKey: string) => Promise<LicenseStatus>;
  onClearLicense: () => Promise<LicenseStatus>;
  onRefreshPrivacyAudit: () => Promise<void>;
  onClearPrivacyAudit: () => Promise<void>;
  onExportSecurityBrief: () => Promise<{ filePath: string; fileName: string }>;
  onClearAllVoiceprints: () => Promise<{
    libraryDeleted: number;
    meetingVoiceprintsDeleted: number;
  }>;
  onClose: () => void;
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

const NAV_ITEMS: Array<{
  id: SettingsTabId;
  label: string;
  description: string;
  icon: typeof KeyRound;
}> = [
  {
    id: 'providers',
    label: 'AI & Transcription',
    description: 'API keys & models',
    icon: KeyRound
  },
  {
    id: 'automation',
    label: 'Speakers & Copilot',
    description: 'Voice ID & alerts',
    icon: Bot
  },
  {
    id: 'glossary',
    label: 'Medical Glossary',
    description: 'Terms & acronyms',
    icon: BookOpen
  },
  {
    id: 'brands',
    label: 'Brand Kits',
    description: 'Client PPTX themes',
    icon: Palette
  },
  {
    id: 'privacy',
    label: 'Privacy & Storage',
    description: 'Vault, shield & logs',
    icon: Shield
  },
  {
    id: 'license',
    label: 'License & Updates',
    description: 'Activation & releases',
    icon: ShieldCheck
  }
];

export function SettingsModal({
  initialTab,
  config,
  workspaceStats,
  keyStatuses,
  voiceprintStatus,
  voiceLibrary,
  ontologyStats,
  agencyGlossary,
  brandKits,
  licenseStatus,
  privacyAudit,
  isRecordingActive,
  onDownloadVoiceprintModel,
  onDeleteVoiceLibraryEntry,
  onUpsertAgencyGlossaryTerm,
  onDeleteAgencyGlossaryTerm,
  onImportAgencyGlossaryFile,
  onUpsertBrandKit,
  onDeleteBrandKit,
  onActivateLicense,
  onClearLicense,
  onRefreshPrivacyAudit,
  onClearPrivacyAudit,
  onExportSecurityBrief,
  onClearAllVoiceprints,
  onClose,
  onRefresh
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [activeProvider, setActiveProvider] = useState<SecretProviderId>('deepgram');
  const [storageMsg, setStorageMsg] = useState<string | null>(null);
  const [storageErr, setStorageErr] = useState<string | null>(null);
  const [vpErr, setVpErr] = useState<string | null>(null);
  const [glossaryMsg, setGlossaryMsg] = useState<string | null>(null);
  const [gTerm, setGTerm] = useState('');
  const [gExpansion, setGExpansion] = useState('');
  const [gTa, setGTa] = useState('');
  const [gCategory, setGCategory] = useState<GlossaryCategory>('acronym');
  const [gAliases, setGAliases] = useState('');
  const [busy, setBusy] = useState(false);

  const firstKit = brandKits[0] ?? null;
  const [editingBrandId, setEditingBrandId] = useState<string | undefined>(firstKit?.id);
  const [bkName, setBkName] = useState(firstKit?.name ?? '');
  const [bkAgencyName, setBkAgencyName] = useState(firstKit?.agencyName ?? '');
  const [bkClientName, setBkClientName] = useState(firstKit?.clientName ?? '');
  const [bkPrimary, setBkPrimary] = useState(firstKit?.primaryColor ?? '#0F294A');
  const [bkAccent, setBkAccent] = useState(firstKit?.accentColor ?? '#0284C7');
  const [bkSecondary, setBkSecondary] = useState(firstKit?.secondaryColor ?? '#1E3A8A');
  const [bkBg, setBkBg] = useState(firstKit?.backgroundColor ?? '#FFFFFF');
  const [bkText, setBkText] = useState(firstKit?.textColor ?? '#0F172A');
  const [bkFontFace, setBkFontFace] = useState(firstKit?.fontFace ?? 'Aptos');
  const [bkFooter, setBkFooter] = useState(
    firstKit?.footerText ?? 'Confidential — Medical Advisory Board'
  );
  const [bkLogoPath, setBkLogoPath] = useState(firstKit?.logoPath ?? '');
  const [bkIsDefault, setBkIsDefault] = useState(firstKit?.isDefault ?? false);
  const [bkMsg, setBkMsg] = useState<string | null>(null);
  const [bkErr, setBkErr] = useState<string | null>(null);
  const [bkBusy, setBkBusy] = useState(false);

  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [licenseMsg, setLicenseMsg] = useState<string | null>(null);
  const [licenseErr, setLicenseErr] = useState<string | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);

  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updatePageErr, setUpdatePageErr] = useState<string | null>(null);

  const privacySettings = config.privacy ?? DEFAULT_PRIVACY_SETTINGS;
  const [domainsText, setDomainsText] = useState(
    (privacySettings.allowedDomains ?? []).join('\n')
  );
  const [allowlistMsg, setAllowlistMsg] = useState<string | null>(null);
  const [customHostInput, setCustomHostInput] = useState('');
  const [testingPolicy, setTestingPolicy] = useState(false);
  const [policyTestResult, setPolicyTestResult] =
    useState<PrivacyPolicyTestResult | null>(null);
  const [privacyMsg, setPrivacyMsg] = useState<string | null>(null);
  const [privacyBriefPath, setPrivacyBriefPath] = useState<string | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [auditMsg, setAuditMsg] = useState<string | null>(null);
  const [confirmWipeVoiceprintsOpen, setConfirmWipeVoiceprintsOpen] = useState(false);

  useEffect(() => {
    setDomainsText((config.privacy?.allowedDomains ?? []).join('\n'));
  }, [config.privacy?.allowedDomains]);

  useEffect(() => {
    setTab(initialTab);
    if (initialTab === 'privacy') {
      void onRefreshPrivacyAudit();
    }
  }, [initialTab, onRefreshPrivacyAudit]);

  useEffect(() => {
    if (tab === 'license' && !updateInfo) {
      void window.adboardApi.getUpdateInfo().then(setUpdateInfo).catch(() => {});
    }
  }, [tab, updateInfo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmWipeVoiceprintsOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmWipeVoiceprintsOpen, onClose]);

  const loadBrandIntoForm = (kit?: BrandKit) => {
    setBkMsg(null);
    setBkErr(null);
    if (!kit) {
      setEditingBrandId(undefined);
      setBkName('');
      setBkAgencyName('');
      setBkClientName('');
      setBkPrimary('#0F294A');
      setBkAccent('#0284C7');
      setBkSecondary('#1E3A8A');
      setBkBg('#FFFFFF');
      setBkText('#0F172A');
      setBkFontFace('Aptos');
      setBkFooter('Confidential — Medical Advisory Board');
      setBkLogoPath('');
      setBkIsDefault(brandKits.length === 0);
      return;
    }
    setEditingBrandId(kit.id);
    setBkName(kit.name);
    setBkAgencyName(kit.agencyName);
    setBkClientName(kit.clientName);
    setBkPrimary(kit.primaryColor);
    setBkAccent(kit.accentColor);
    setBkSecondary(kit.secondaryColor);
    setBkBg(kit.backgroundColor);
    setBkText(kit.textColor);
    setBkFontFace(kit.fontFace);
    setBkFooter(kit.footerText);
    setBkLogoPath(kit.logoPath);
    setBkIsDefault(kit.isDefault);
  };

  const vpSettings = config.voiceprint ?? DEFAULT_VOICEPRINT_SETTINGS;
  const agentSettings = config.agent ?? DEFAULT_AGENT_SETTINGS;
  const activeNavMeta = NAV_ITEMS.find((n) => n.id === tab) ?? NAV_ITEMS[0];

  const handleRelocate = async () => {
    setStorageMsg(null);
    setStorageErr(null);
    const dest = await window.adboardApi.pickWorkspaceFolder();
    if (!dest) return;
    setBusy(true);
    try {
      const res = await window.adboardApi.relocateWorkspace(dest);
      await onRefresh();
      setStorageMsg(
        `Copied all meetings, audio, and database to ${res.stats.rootPath}. (Original backup remains at ${res.previousRootPath}.)`
      );
    } catch (err) {
      setStorageErr(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchWorkspace = async () => {
    setStorageMsg(null);
    setStorageErr(null);
    const target = await window.adboardApi.pickWorkspaceFolder();
    if (!target) return;
    setBusy(true);
    try {
      const stats = await window.adboardApi.switchWorkspace(target);
      await onRefresh();
      setStorageMsg(`Switched active workspace to ${stats.rootPath}.`);
    } catch (err) {
      setStorageErr(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmClearAllVoiceprints = async () => {
    setPrivacyBusy(true);
    try {
      const res = await onClearAllVoiceprints();
      setConfirmWipeVoiceprintsOpen(false);
      setPrivacyMsg(
        `Cleared ${res.libraryDeleted} saved library voiceprint(s) and ${res.meetingVoiceprintsDeleted} meeting voiceprint(s).`
      );
    } catch (err) {
      setPrivacyMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPrivacyBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[86vh] rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Navigation Rail (6 Clean Categories) */}
        <nav className="w-56 shrink-0 border-r border-slate-200 bg-slate-50/90 flex flex-col">
          <div className="px-4 py-4 border-b border-slate-200/80">
            <h2 className="text-sm font-semibold text-slate-900">Settings</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Workspace &amp; preferences
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === 'privacy') {
                      void onRefreshPrivacyAudit();
                    }
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/90'
                      : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-indigo-600' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{item.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Right Detail Pane */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-3.5 shrink-0">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {activeNavMeta.label}
              </h3>
              <p className="text-xs text-slate-500">{activeNavMeta.description}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 p-6 overflow-y-auto space-y-5">
            {tab === 'providers' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4">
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
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {STT_PROVIDER_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Uploaded Recording Service
                    </label>
                    <select
                      value={config.activeBatchStt}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          activeBatchStt: e.target.value as 'deepgram' | 'openai'
                        });
                        await onRefresh();
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="deepgram">
                        Deepgram (Speaker Detection + Medical)
                      </option>
                      <option value="openai">
                        OpenAI (GPT-4o Transcribe / Whisper)
                      </option>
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
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {LLM_PROVIDER_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
                  {ALL_PROVIDERS.map((p) => {
                    const st = keyStatuses.find((k) => k.provider === p);
                    const active = activeProvider === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setActiveProvider(p)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <span>
                          {p === 'azure-openai'
                            ? 'Azure OpenAI'
                            : p === 'local-llm'
                              ? 'Local AI'
                              : p.toUpperCase()}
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
                  key={activeProvider}
                  provider={activeProvider}
                  config={config}
                  status={keyStatuses.find((k) => k.provider === activeProvider)}
                  onUpdated={onRefresh}
                />
              </div>
            )}

            {tab === 'automation' && (
              <div className="space-y-5">
                {/* Speaker Recognition Engine */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <AudioLines className="h-4 w-4 text-indigo-600" />
                        <h4 className="text-sm font-semibold text-slate-900">
                          Automatic Speaker Recognition
                        </h4>
                        {voiceprintStatus?.ready ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Active ({formatBytes(voiceprintStatus.fileSizeBytes)})
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">
                            Not downloaded
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        Runs 100% privately on your computer to tell similar speakers apart and keep track of each KOL&apos;s (Key Opinion Leader&apos;s) name across breaks and long meetings.
                      </p>
                      {voiceprintStatus?.filePath && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-500 break-all">
                            {voiceprintStatus.filePath}
                          </span>
                          {voiceprintStatus.ready && (
                            <button
                              type="button"
                              onClick={() =>
                                void window.adboardApi.revealFileInFolder(
                                  voiceprintStatus.filePath
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 shrink-0"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Show Model File
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {!voiceprintStatus?.ready && (
                      <button
                        type="button"
                        disabled={voiceprintStatus?.downloading}
                        onClick={async () => {
                          setVpErr(null);
                          try {
                            await onDownloadVoiceprintModel();
                            await onRefresh();
                          } catch (err) {
                            setVpErr(
                              err instanceof Error ? err.message : String(err)
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                      >
                        {voiceprintStatus?.downloading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {voiceprintStatus?.downloading
                          ? `Downloading (${voiceprintStatus.progressPercent}%)`
                          : 'Download Model (28 MB)'}
                      </button>
                    )}
                  </div>
                  {vpErr && (
                    <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                      {vpErr}
                    </div>
                  )}
                </div>

                {/* Speaker Options */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Enable automatic speaker recognition
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically matches speakers by voice during live meetings and uploaded recordings
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={vpSettings.enabled}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          voiceprint: { ...vpSettings, enabled: e.target.checked }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-4 cursor-pointer border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Remember saved voices across future meetings
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically labels returning moderators or advisors you&apos;ve saved to your local voice library
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={vpSettings.autoEnrollFromLibrary}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          voiceprint: {
                            ...vpSettings,
                            autoEnrollFromLibrary: e.target.checked
                          }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Voice Separation Sensitivity
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Choose High when two KOLs have similar voices
                      </div>
                    </div>
                    <select
                      value={String(vpSettings.matchThreshold)}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          voiceprint: {
                            ...vpSettings,
                            matchThreshold: Number(e.target.value)
                          }
                        });
                        await onRefresh();
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="0.62">High — Best for similar voices</option>
                      <option value="0.56">
                        Balanced — Recommended for most meetings
                      </option>
                      <option value="0.48">Relaxed — Fewer speaker splits</option>
                    </select>
                  </div>
                </div>

                {/* Live Copilot & Moderation Assistant */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-indigo-600" />
                      <h4 className="text-sm font-semibold text-slate-900">
                        Live Copilot &amp; Moderation Assistant
                      </h4>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tracks per-KOL stances across multi-hour discussions, monitors KOL talk-time balance, and surfaces moderator follow-up questions.
                    </p>
                  </div>

                  <label className="flex items-center justify-between gap-4 cursor-pointer border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Enable automatic live Copilot analysis
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically scans new transcript segments as KOLs speak using your active AI key
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={agentSettings.enabled}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          agent: { ...agentSettings, enabled: e.target.checked }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Background Analysis Cadence
                      </div>
                      <div className="text-[11px] text-slate-500">
                        How often Copilot checks new speech for cross-session connections and probes
                      </div>
                    </div>
                    <select
                      value={String(agentSettings.intervalSeconds)}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          agent: {
                            ...agentSettings,
                            intervalSeconds: Number(e.target.value)
                          }
                        });
                        await onRefresh();
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="30">Every 30 seconds</option>
                      <option value="45">Every 45 seconds (Recommended)</option>
                      <option value="60">Every 60 seconds</option>
                      <option value="90">Every 90 seconds</option>
                      <option value="0">Manual only (Analyze Now button)</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        KOL Dominance Alert Threshold
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Suggest pulling in quieter KOLs when one KOL exceeds this share of KOL airtime
                      </div>
                    </div>
                    <select
                      value={String(agentSettings.dominanceThresholdPct)}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          agent: {
                            ...agentSettings,
                            dominanceThresholdPct: Number(e.target.value)
                          }
                        });
                        await onRefresh();
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="55">55% KOL airtime</option>
                      <option value="60">60% KOL airtime (Recommended)</option>
                      <option value="70">70% KOL airtime</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-4 cursor-pointer border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Include KOL Talk-Time Balance alerts
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically excludes Agency moderators and Pharma Clients from KOL dominance math
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={agentSettings.includeTalkTimeAlerts}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          agent: {
                            ...agentSettings,
                            includeTalkTimeAlerts: e.target.checked
                          }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-4 cursor-pointer border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Surface Relevant Slide Data callouts
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Show inline chart images and clinical metrics when discussion touches pre-loaded deck slides
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={agentSettings.includeSlideDataCards}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          agent: {
                            ...agentSettings,
                            includeSlideDataCards: e.target.checked
                          }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>
                </div>

                {/* Saved Local Voice Library */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Saved Local Voice Library ({voiceLibrary.length})
                  </h4>
                  {voiceLibrary.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No recurring voices saved yet. Click any speaker bubble in a meeting and check &ldquo;Remember this voice for future AdBoards&rdquo; to save them locally.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {voiceLibrary.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-medium text-slate-900">
                              {entry.name}
                            </span>{' '}
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                              {entry.role}
                            </span>
                            <span className="ml-2 text-slate-400">
                              · {entry.sampleCount} samples
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onDeleteVoiceLibraryEntry(entry.id)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'glossary' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Built-In Offline Biomedical Pack
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Disambiguates overlapping medical acronyms automatically by therapeutic area (for example, AD in Dermatology vs. Neurology, PFS in Oncology vs. Immunology, or TLIF in Spine surgery) with zero internet dependency.
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700 shrink-0">
                      {ontologyStats?.termCount ?? 0} Disambiguated Senses Ready
                    </span>
                  </div>
                  {ontologyStats && (
                    <div className="border-t border-slate-200 pt-2.5 text-[11px] text-slate-500 space-y-1">
                      <div className="font-semibold text-slate-600">
                        Open-Data Attributions:
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {ontologyStats.attributions.map((attr) => (
                          <li key={attr}>{attr}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Agency Custom Glossary ({agencyGlossary.length})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Save recurring pipeline molecules, trial acronyms, and client terminology locally so every future advisory board gets them automatically.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await onImportAgencyGlossaryFile();
                        if (!res.canceled) {
                          setGlossaryMsg(
                            `Imported ${res.importedCount} term${res.importedCount === 1 ? '' : 's'} into your local Agency Glossary.`
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import CSV / JSON
                    </button>
                  </div>

                  {glossaryMsg && (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                      {glossaryMsg}
                    </div>
                  )}

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!gTerm.trim()) return;
                      await onUpsertAgencyGlossaryTerm({
                        term: gTerm.trim(),
                        expansion: gExpansion.trim(),
                        therapeuticArea: gTa.trim(),
                        category: gCategory,
                        aliases: gAliases
                          .split(/[,\n]/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                        source: 'agency',
                        boostStt: true
                      });
                      setGTerm('');
                      setGExpansion('');
                      setGTa('');
                      setGAliases('');
                    }}
                    className="grid grid-cols-1 sm:grid-cols-6 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                  >
                    <input
                      type="text"
                      value={gTerm}
                      onChange={(e) => setGTerm(e.target.value)}
                      placeholder="Acronym / Drug *"
                      className="sm:col-span-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={gExpansion}
                      onChange={(e) => setGExpansion(e.target.value)}
                      placeholder="Full Meaning"
                      className="sm:col-span-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={gTa}
                      onChange={(e) => setGTa(e.target.value)}
                      placeholder="Therapeutic Area"
                      className="sm:col-span-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={gAliases}
                      onChange={(e) => setGAliases(e.target.value)}
                      placeholder="Spoken aliases"
                      className="sm:col-span-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex gap-1 sm:col-span-1">
                      <select
                        value={gCategory}
                        onChange={(e) =>
                          setGCategory(e.target.value as GlossaryCategory)
                        }
                        className="rounded-md border border-slate-300 bg-white px-1.5 py-1.5 text-[11px] min-w-0 flex-1"
                      >
                        <option value="acronym">Acronym</option>
                        <option value="drug">Drug</option>
                        <option value="biomarker">Biomarker</option>
                        <option value="endpoint">Endpoint</option>
                        <option value="procedure">Procedure</option>
                        <option value="disease">Disease</option>
                        <option value="custom">Custom</option>
                      </select>
                      <button
                        type="submit"
                        className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </form>

                  {agencyGlossary.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No custom agency terms saved yet. Add terms above or star terms inside any Advisory Board to reuse them automatically.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {agencyGlossary.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 pr-3">
                            <div>
                              <span className="font-semibold text-slate-900">
                                {entry.term}
                              </span>
                              {entry.expansion && (
                                <span className="text-slate-600">
                                  {' '}
                                  — {entry.expansion}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {entry.therapeuticArea || 'All Therapeutic Areas'} ·{' '}
                              {entry.category}
                              {entry.aliases.length > 0
                                ? ` · Heard as: ${entry.aliases.join(', ')}`
                                : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onDeleteAgencyGlossaryTerm(entry.id)}
                            className="text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'brands' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Multi-Client Pharma &amp; Sponsor Brand Kits
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Create a Brand Kit for each pharma or biotech client&apos;s guidelines (colors, fonts, logos, confidentiality footers) and switch clients in one click when exporting PowerPoint decks.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        setBkErr(null);
                        setBkMsg(null);
                        try {
                          const res =
                            await window.adboardApi.extractBrandKitFromPptx();
                          if (res.canceled || !res.draft) return;
                          setEditingBrandId(undefined);
                          setBkName(res.draft.name);
                          setBkAgencyName(res.draft.agencyName ?? '');
                          setBkClientName(res.draft.clientName ?? '');
                          setBkPrimary(res.draft.primaryColor ?? '#0F172A');
                          setBkAccent(res.draft.accentColor ?? '#0D9488');
                          setBkSecondary(res.draft.secondaryColor ?? '#1E293B');
                          setBkBg(res.draft.backgroundColor ?? '#FFFFFF');
                          setBkText(res.draft.textColor ?? '#0F172A');
                          setBkFontFace(res.draft.fontFace ?? 'Aptos');
                          setBkFooter(
                            res.draft.footerText ??
                              'Confidential — Client Advisory Board Deliverable'
                          );
                          setBkLogoPath('');
                          setBkIsDefault(false);
                          setBkMsg(
                            `Extracted theme colors & font (${res.draft.fontFace}) from "${res.sourceFileName}". Review below and click Save Brand Kit.`
                          );
                        } catch (err) {
                          setBkErr(
                            err instanceof Error ? err.message : String(err)
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import Theme from .PPTX
                    </button>
                    <button
                      type="button"
                      onClick={() => loadBrandIntoForm(undefined)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Brand Kit
                    </button>
                  </div>
                </div>

                {bkMsg && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    {bkMsg}
                  </div>
                )}
                {bkErr && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {bkErr}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                  <div className="md:col-span-5 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Saved Kits ({brandKits.length})
                    </div>
                    <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                      {brandKits.map((kit) => {
                        const active = editingBrandId === kit.id;
                        return (
                          <div
                            key={kit.id}
                            onClick={() => loadBrandIntoForm(kit)}
                            className={`rounded-xl border p-3 cursor-pointer transition-colors ${
                              active
                                ? 'border-indigo-500 bg-indigo-50/60'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-semibold text-slate-900 truncate">
                                    {kit.name}
                                  </span>
                                  {kit.isDefault && (
                                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                      Default
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {[kit.agencyName, kit.clientName]
                                    .filter(Boolean)
                                    .join(' · ') || kit.fontFace}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <span
                                  className="h-4 w-4 rounded border border-slate-200"
                                  style={{ backgroundColor: kit.primaryColor }}
                                  title={`Primary ${kit.primaryColor}`}
                                />
                                <span
                                  className="h-4 w-4 rounded border border-slate-200"
                                  style={{ backgroundColor: kit.accentColor }}
                                  title={`Accent ${kit.accentColor}`}
                                />
                                {brandKits.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      setBkErr(null);
                                      setBkMsg(null);
                                      try {
                                        await onDeleteBrandKit(kit.id);
                                        if (editingBrandId === kit.id) {
                                          const remaining = brandKits.find(
                                            (b) => b.id !== kit.id
                                          );
                                          loadBrandIntoForm(remaining);
                                        }
                                        setBkMsg(`Removed "${kit.name}".`);
                                      } catch (err) {
                                        setBkErr(
                                          err instanceof Error
                                            ? err.message
                                            : String(err)
                                        );
                                      }
                                    }}
                                    className="ml-1 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Delete Brand Kit"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="md:col-span-7 rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">
                        {editingBrandId ? 'Edit Brand Kit' : 'Create Brand Kit'}
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bkIsDefault}
                          onChange={(e) => setBkIsDefault(e.target.checked)}
                          className="h-3.5 w-3.5 rounded accent-indigo-600"
                        />
                        Default kit
                      </label>
                    </div>

                    <div
                      className="brand-preview-surface rounded-xl border border-slate-200 overflow-hidden shadow-xs"
                      style={{ backgroundColor: bkBg, color: bkText }}
                    >
                      <div
                        className="px-4 py-2.5 flex items-center justify-between text-white"
                        style={{ backgroundColor: bkPrimary }}
                      >
                        <span className="text-xs font-semibold truncate">
                          {bkName.trim() || 'Executive Advisory Board Summary'}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: bkAccent }}
                        >
                          {bkClientName.trim() || 'Client Deck'}
                        </span>
                      </div>
                      <div className="px-4 py-3 space-y-1.5">
                        <div
                          className="text-xs font-bold"
                          style={{ color: bkSecondary }}
                        >
                          Key Clinical Takeaways &amp; Consensus
                        </div>
                        <div className="text-[11px] opacity-80">
                          Font: {bkFontFace} · Accent bar, KPI cards, and KOL Talk-Time charts match this theme.
                        </div>
                        <div className="pt-1 border-t border-slate-200/70 text-[10px] opacity-65 flex items-center justify-between">
                          <span className="truncate">{bkFooter}</span>
                          <span>{bkAgencyName.trim() || 'MedComms Agency'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Kit Name *
                        </label>
                        <input
                          type="text"
                          value={bkName}
                          onChange={(e) => setBkName(e.target.value)}
                          placeholder="e.g. Acme Oncology"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Agency Name
                        </label>
                        <input
                          type="text"
                          value={bkAgencyName}
                          onChange={(e) => setBkAgencyName(e.target.value)}
                          placeholder="Optional agency header"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Client / Sponsor
                        </label>
                        <input
                          type="text"
                          value={bkClientName}
                          onChange={(e) => setBkClientName(e.target.value)}
                          placeholder="Optional pharma sponsor"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {[
                        { label: 'Primary', val: bkPrimary, set: setBkPrimary },
                        { label: 'Accent', val: bkAccent, set: setBkAccent },
                        { label: 'Secondary', val: bkSecondary, set: setBkSecondary },
                        { label: 'Background', val: bkBg, set: setBkBg },
                        { label: 'Body Text', val: bkText, set: setBkText }
                      ].map(({ label, val, set }) => (
                        <div key={label}>
                          <label className="block text-[10px] font-medium text-slate-600 mb-1">
                            {label}
                          </label>
                          <div className="flex items-center gap-1 rounded-lg border border-slate-300 px-1.5 py-1">
                            <input
                              type="color"
                              value={
                                /^#[0-9a-fA-F]{6}$/.test(val) ? val : '#0F294A'
                              }
                              onChange={(e) => set(e.target.value.toUpperCase())}
                              className="h-5 w-6 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                            />
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => set(e.target.value)}
                              className="w-full min-w-0 font-mono text-[10px] text-slate-800 focus:outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Slide Font
                        </label>
                        <select
                          value={bkFontFace}
                          onChange={(e) => setBkFontFace(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="Aptos">Aptos</option>
                          <option value="Calibri">Calibri</option>
                          <option value="Arial">Arial</option>
                          <option value="Segoe UI">Segoe UI</option>
                          <option value="Georgia">Georgia</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Slide Footer Text
                        </label>
                        <input
                          type="text"
                          value={bkFooter}
                          onChange={(e) => setBkFooter(e.target.value)}
                          placeholder="Confidential — Medical Advisory Board"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const picked = await window.adboardApi.pickBrandKitLogo();
                            if (picked) setBkLogoPath(picked);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          {bkLogoPath ? 'Change Logo' : 'Upload Logo (PNG/JPG)'}
                        </button>
                        {bkLogoPath && (
                          <>
                            <span className="text-[11px] font-mono text-slate-500 truncate max-w-[160px]">
                              {bkLogoPath.split(/[\\/]/).pop()}
                            </span>
                            <button
                              type="button"
                              onClick={() => setBkLogoPath('')}
                              className="text-[11px] text-rose-600 hover:underline"
                            >
                              Clear
                            </button>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={bkBusy || !bkName.trim()}
                        onClick={async () => {
                          setBkBusy(true);
                          setBkErr(null);
                          setBkMsg(null);
                          try {
                            await onUpsertBrandKit({
                              id: editingBrandId,
                              name: bkName.trim(),
                              agencyName: bkAgencyName.trim(),
                              clientName: bkClientName.trim(),
                              primaryColor: bkPrimary.trim(),
                              accentColor: bkAccent.trim(),
                              secondaryColor: bkSecondary.trim(),
                              backgroundColor: bkBg.trim(),
                              textColor: bkText.trim(),
                              fontFace: bkFontFace,
                              footerText: bkFooter.trim(),
                              logoPath: bkLogoPath,
                              isDefault: bkIsDefault
                            });
                            setBkMsg(`Saved brand kit "${bkName.trim()}".`);
                          } catch (err) {
                            setBkErr(
                              err instanceof Error ? err.message : String(err)
                            );
                          } finally {
                            setBkBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                      >
                        {bkBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Save Brand Kit
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'privacy' && (
              <div className="space-y-5">
                {/* Appearance Mode (Light / Boardroom Dark / System) */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Workspace Appearance
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Use Boardroom Dark in dimmed hotel or conference rooms to reduce screen glare.
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                    {(
                      [
                        { id: 'light' as AppThemeMode, label: 'Light', icon: Sun },
                        {
                          id: 'dark' as AppThemeMode,
                          label: 'Boardroom Dark',
                          icon: Moon
                        },
                        { id: 'system' as AppThemeMode, label: 'System', icon: Monitor }
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = (config.theme ?? 'light') === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={async () => {
                            await window.adboardApi.updateConfig({ theme: id });
                            await onRefresh();
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1. Local Workspace Storage */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        <HardDrive className="h-3.5 w-3.5 text-indigo-600" />
                        Active Local Workspace Folder
                      </div>
                      <div className="mt-1 font-mono text-sm text-slate-900 break-all">
                        {workspaceStats?.rootPath || 'Not configured'}
                      </div>
                      <div className="mt-1.5 flex items-center gap-4 text-xs text-slate-600">
                        <span>{workspaceStats?.meetingCount ?? 0} advisory boards</span>
                        <span>
                          {formatBytes(workspaceStats?.totalBytes ?? 0)} stored locally
                        </span>
                      </div>
                    </div>

                    {workspaceStats?.rootPath && (
                      <button
                        type="button"
                        onClick={() => window.adboardApi.openInExplorer()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Folder
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <FolderInput className="h-3.5 w-3.5 text-indigo-600" />
                        Move Workspace Folder
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Copies all recordings, transcripts, brand kits, and client deliverables to a new local directory.
                      </p>
                      <button
                        type="button"
                        disabled={busy || isRecordingActive}
                        onClick={handleRelocate}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                      >
                        Move All Data...
                      </button>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <ArrowRightLeft className="h-3.5 w-3.5 text-indigo-600" />
                        Switch / Open Client Vault
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Open or initialize a separate local folder (for example, dedicated vaults per pharma client).
                      </p>
                      <button
                        type="button"
                        disabled={busy || isRecordingActive}
                        onClick={handleSwitchWorkspace}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        Open / Switch Folder...
                      </button>
                    </div>
                  </div>

                  {isRecordingActive && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                      Stop your active recording before moving or switching workspace folders.
                    </div>
                  )}
                  {storageMsg && (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                      {storageMsg}
                    </div>
                  )}
                  {storageErr && (
                    <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                      {storageErr}
                    </div>
                  )}
                </div>

                {/* 2. Pre-AI Privacy Shield */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5">
                  <div className="flex items-start gap-2.5">
                    <Shield className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Pre-AI Privacy Shield
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        De-identify sensitive details on your computer before text is sent to any external AI model, then restore KOL names automatically in your local workspace.
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Scrub Personal &amp; Patient Identifiers Before AI Calls
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Replaces emails, phone numbers, SSNs, MRNs, Patient/Subject IDs, and DOBs with [REDACTED] placeholders before leaving your device.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={privacySettings.redactPiiBeforeLlm}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          privacy: {
                            ...privacySettings,
                            redactPiiBeforeLlm: e.target.checked
                          }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Hide KOL Names Before AI Calls (Re-Hydrate Locally)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Sends KOL panelists as &ldquo;KOL 1&rdquo;, &ldquo;KOL 2&rdquo; to cloud LLMs and restores real names locally in Copilot insights, Q&amp;A, and Executive Summaries.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={privacySettings.redactKolNamesBeforeLlm}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          privacy: {
                            ...privacySettings,
                            redactKolNamesBeforeLlm: e.target.checked
                          }
                        });
                        await onRefresh();
                      }}
                      className="h-4 w-4 rounded accent-indigo-600"
                    />
                  </label>
                </div>

                {/* 3. Network Lock & IT Domain Allowlist */}
                {(() => {
                  const activePatterns = (privacySettings.allowedDomains ?? [])
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const draftPatterns = domainsText
                    .split(/[\n,]+/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const activePolicyMode = !privacySettings.strictDomainAllowlist
                    ? 'permissive'
                    : activePatterns.length === 0
                      ? 'air-gapped'
                      : 'allowlist';

                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <Lock className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-slate-900">
                                IT Outbound Domain Allowlist &amp; Air-Gapped Mode
                              </h4>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  activePolicyMode === 'air-gapped'
                                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                                    : activePolicyMode === 'allowlist'
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                      : 'bg-slate-100 border-slate-200 text-slate-600'
                                }`}
                              >
                                {activePolicyMode === 'air-gapped'
                                  ? 'Air-Gapped Local-Only'
                                  : activePolicyMode === 'allowlist'
                                    ? `Allowlist Enforced (${activePatterns.length})`
                                    : 'Permissive (Unrestricted)'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Restrict all outbound HTTPS and WebSocket connections strictly to approved corporate domains (including redirects). Localhost AI servers remain permitted.
                            </p>
                          </div>
                        </div>

                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={privacySettings.strictDomainAllowlist}
                            onChange={async (e) => {
                              setAllowlistMsg(null);
                              setPolicyTestResult(null);
                              await window.adboardApi.updateConfig({
                                privacy: {
                                  ...privacySettings,
                                  strictDomainAllowlist: e.target.checked
                                }
                              });
                              await onRefresh();
                            }}
                            className="h-4 w-4 rounded accent-indigo-600"
                          />
                          Enforce Lock
                        </label>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Approved Domains (one per line or comma-separated; supports wildcards like *.openai.azure.com)
                        </label>
                        <textarea
                          rows={3}
                          value={domainsText}
                          onChange={(e) => {
                            setDomainsText(e.target.value);
                            setAllowlistMsg(null);
                          }}
                          placeholder="api.deepgram.com&#10;*.openai.azure.com"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPolicyTestResult(null);
                              const detected = new Set<string>();
                              const configured = new Set(
                                keyStatuses.filter((k) => k.hasKey).map((k) => k.provider)
                              );
                              if (configured.has('deepgram')) {
                                detected.add('api.deepgram.com');
                              }
                              if (configured.has('openai')) {
                                const rawBase = config.providerSettings.openai.baseUrl;
                                if (rawBase) {
                                  try {
                                    const h = new URL(rawBase).hostname
                                      .replace(/^\[|\]$/g, '')
                                      .toLowerCase();
                                    if (
                                      h &&
                                      h !== 'localhost' &&
                                      h !== '127.0.0.1' &&
                                      h !== '::1'
                                    ) {
                                      detected.add(h);
                                    }
                                  } catch {
                                    detected.add('api.openai.com');
                                  }
                                } else {
                                  detected.add('api.openai.com');
                                }
                              }
                              if (configured.has('anthropic')) {
                                detected.add('api.anthropic.com');
                              }
                              if (configured.has('gemini')) {
                                detected.add('generativelanguage.googleapis.com');
                              }
                              if (configured.has('azure-openai')) {
                                const endpoint =
                                  config.providerSettings.azureOpenai.endpoint;
                                if (endpoint) {
                                  try {
                                    detected.add(new URL(endpoint).hostname);
                                  } catch {
                                    detected.add('*.openai.azure.com');
                                  }
                                } else {
                                  detected.add('*.openai.azure.com');
                                }
                              }
                              setDomainsText(Array.from(detected).join('\n'));
                              setAllowlistMsg(
                                detected.size > 0
                                  ? `Filled ${detected.size} domain(s) from your saved API keys. Click "Save & Enforce Allowlist" to activate.`
                                  : 'No cloud API keys saved yet — keep this blank for Air-Gapped Local-Only mode.'
                              );
                            }}
                            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Auto-Fill My Configured Providers
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              setDomainsText('');
                              setPolicyTestResult(null);
                              await window.adboardApi.updateConfig({
                                privacy: {
                                  ...privacySettings,
                                  strictDomainAllowlist: true,
                                  allowedDomains: []
                                }
                              });
                              await onRefresh();
                              setAllowlistMsg(
                                'Air-Gapped Local-Only Mode enabled: all external internet hosts are blocked; localhost AI remains active.'
                              );
                            }}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
                          >
                            Enable Air-Gapped Local Only
                          </button>

                          {privacySettings.strictDomainAllowlist && (
                            <button
                              type="button"
                              onClick={async () => {
                                setPolicyTestResult(null);
                                await window.adboardApi.updateConfig({
                                  privacy: {
                                    ...privacySettings,
                                    strictDomainAllowlist: false
                                  }
                                });
                                await onRefresh();
                                setAllowlistMsg(
                                  'Outbound domain lock disabled (Permissive mode active).'
                                );
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              Disable Lock
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={async () => {
                            setPolicyTestResult(null);
                            const nextDomains = domainsText
                              .split(/[\n,]+/)
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const enforce =
                              nextDomains.length > 0
                                ? true
                                : privacySettings.strictDomainAllowlist;
                            await window.adboardApi.updateConfig({
                              privacy: {
                                ...privacySettings,
                                strictDomainAllowlist: enforce,
                                allowedDomains: nextDomains
                              }
                            });
                            await onRefresh();
                            setAllowlistMsg(
                              nextDomains.length > 0
                                ? `Enforcing IT Allowlist for ${nextDomains.length} approved domain(s). All other external hosts are blocked.`
                                : enforce
                                  ? 'Air-Gapped Local-Only Mode active (0 external domains approved).'
                                  : 'Domain list cleared (Permissive mode active).'
                            );
                          }}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                        >
                          {draftPatterns.length > 0
                            ? 'Save & Enforce Allowlist'
                            : 'Save Domain List'}
                        </button>
                      </div>

                      {allowlistMsg && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                          {allowlistMsg}
                        </div>
                      )}

                      {/* Live Policy Self-Test Bar */}
                      <div className="border-t border-slate-100 pt-3 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={customHostInput}
                            onChange={(e) => setCustomHostInput(e.target.value)}
                            placeholder="Optional hostname to test (e.g. api.openai.com)"
                            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={testingPolicy}
                            onClick={async () => {
                              setTestingPolicy(true);
                              try {
                                const res = await window.adboardApi.testPrivacyPolicy(
                                  customHostInput.trim() || undefined
                                );
                                setPolicyTestResult(res);
                                await onRefreshPrivacyAudit();
                              } finally {
                                setTestingPolicy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
                          >
                            {testingPolicy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5" />
                            )}
                            Test Policy Now
                          </button>
                        </div>

                        {policyTestResult && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                            <div className="text-[11px] font-semibold text-slate-700">
                              Live Policy Check (
                              {policyTestResult.mode === 'air-gapped'
                                ? 'Air-Gapped Local-Only'
                                : policyTestResult.mode === 'allowlist'
                                  ? 'IT Domain Allowlist'
                                  : 'Permissive'}
                              ) — logged below in Outbound Audit Log
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {policyTestResult.results.map((r) => (
                                <span
                                  key={r.host}
                                  title={r.reason || 'Permitted under active policy'}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                    r.allowed
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                      : 'bg-amber-50 border-amber-300 text-amber-800'
                                  }`}
                                >
                                  {r.host}: {r.allowed ? 'ALLOWED' : 'BLOCKED'}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Audio Retention, Voiceprints Wipe & Security Brief */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Raw Audio Retention Reminder
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Remind moderators to purge raw audio recordings after this window (transcripts and reports remain saved).
                      </div>
                    </div>
                    <select
                      value={privacySettings.audioRetentionDays}
                      onChange={async (e) => {
                        await window.adboardApi.updateConfig({
                          privacy: {
                            ...privacySettings,
                            audioRetentionDays: Number(e.target.value)
                          }
                        });
                        await onRefresh();
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value={0}>Off (Keep Indefinitely)</option>
                      <option value={7}>7 Days</option>
                      <option value={14}>14 Days</option>
                      <option value={30}>30 Days</option>
                      <option value={90}>90 Days</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={isRecordingActive || privacyBusy}
                      onClick={() => setConfirmWipeVoiceprintsOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear All Saved Voiceprints
                    </button>

                    <button
                      type="button"
                      disabled={privacyBusy}
                      onClick={async () => {
                        setPrivacyBusy(true);
                        try {
                          const res = await onExportSecurityBrief();
                          setPrivacyBriefPath(res.filePath);
                          setPrivacyMsg(
                            `Exported IT Security & Privacy Brief (${res.fileName}).`
                          );
                        } catch (err) {
                          setPrivacyMsg(
                            err instanceof Error ? err.message : String(err)
                          );
                        } finally {
                          setPrivacyBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export Security Brief (.md)
                    </button>
                  </div>

                  {privacyMsg && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      <span>{privacyMsg}</span>
                      {privacyBriefPath && (
                        <button
                          type="button"
                          onClick={() =>
                            void window.adboardApi.revealFileInFolder(privacyBriefPath)
                          }
                          className="inline-flex items-center gap-1 font-semibold underline"
                        >
                          <FolderOpen className="h-3 w-3" />
                          Show File
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* 5. Outbound Connection Audit Log */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900">
                        Outbound Network Audit Log ({privacyAudit.length})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Metadata only (timestamps, hosts, purpose, status). API keys and meeting content are never logged.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAuditMsg(null);
                          void onRefreshPrivacyAudit();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Refresh
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onClearPrivacyAudit();
                          setAuditMsg('Cleared outbound network audit log.');
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Clear Log
                      </button>
                    </div>
                  </div>

                  {auditMsg && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                      {auditMsg}
                    </div>
                  )}

                  {privacyAudit.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      No outbound network connections recorded yet.
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 text-slate-600 sticky top-0">
                          <tr>
                            <th className="px-2.5 py-1.5 font-semibold">Time</th>
                            <th className="px-2.5 py-1.5 font-semibold">Host</th>
                            <th className="px-2.5 py-1.5 font-semibold">Provider</th>
                            <th className="px-2.5 py-1.5 font-semibold">Purpose</th>
                            <th className="px-2.5 py-1.5 font-semibold">Shield</th>
                            <th className="px-2.5 py-1.5 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {privacyAudit.map((entry) => (
                            <tr key={entry.id} className="hover:bg-slate-50/70">
                              <td className="px-2.5 py-1.5 font-mono text-slate-500 whitespace-nowrap">
                                {entry.timestamp.slice(11, 19)}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono text-slate-800">
                                {entry.host}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-700">
                                {entry.provider}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-600">
                                {entry.purpose}
                              </td>
                              <td className="px-2.5 py-1.5">
                                {entry.redactionApplied ? (
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    Redacted
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    entry.status === 'allowed'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : entry.status === 'blocked'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-rose-50 text-rose-700'
                                  }`}
                                  title={entry.error}
                                >
                                  {entry.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'license' && (
              <div className="space-y-5">
                <div
                  className={`rounded-xl border p-5 space-y-3 ${
                    licenseStatus?.status === 'licensed'
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : licenseStatus?.status === 'invalid'
                        ? 'border-rose-200 bg-rose-50/70'
                        : 'border-amber-200 bg-amber-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {licenseStatus?.status === 'licensed' ? (
                        <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert
                          className={`h-5 w-5 shrink-0 mt-0.5 ${
                            licenseStatus?.status === 'invalid'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {licenseStatus?.status === 'licensed'
                            ? 'Commercial License Active (Perpetual)'
                            : licenseStatus?.status === 'invalid'
                              ? 'License Key Invalid or Expired'
                              : 'Open-Source Mode (GNU AGPL-3.0)'}
                        </div>
                        <p className="text-xs text-slate-700 mt-0.5">
                          {licenseStatus?.status === 'licensed'
                            ? 'Verified 100% offline on your computer using Ed25519 cryptography — clean proprietary rights for agency work with zero phone-home check-ins.'
                            : licenseStatus?.error ??
                              'Every feature runs locally with zero watermarks under GNU AGPL-3.0. Activate a Commercial License key below for proprietary agency rights, signed installers, and annual updates.'}
                        </p>
                      </div>
                    </div>

                    {licenseStatus && licenseStatus.status !== 'evaluation' && (
                      <button
                        type="button"
                        disabled={licenseBusy}
                        onClick={async () => {
                          setLicenseBusy(true);
                          setLicenseErr(null);
                          setLicenseMsg(null);
                          try {
                            await onClearLicense();
                            setLicenseMsg('Removed stored license key.');
                          } catch (err) {
                            setLicenseErr(
                              err instanceof Error ? err.message : String(err)
                            );
                          } finally {
                            setLicenseBusy(false);
                          }
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Remove License
                      </button>
                    )}
                  </div>

                  {licenseStatus?.payload && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-emerald-200 bg-white p-3 text-xs">
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          Licensed To
                        </div>
                        <div className="font-medium text-slate-900">
                          {licenseStatus.payload.licenseeName}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          Organization
                        </div>
                        <div className="font-medium text-slate-900">
                          {licenseStatus.payload.company}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          Plan &amp; Seats
                        </div>
                        <div className="font-medium uppercase text-indigo-700">
                          {licenseStatus.payload.tier} ({licenseStatus.payload.seats}{' '}
                          {licenseStatus.payload.seats === 1 ? 'seat' : 'seats'})
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          License ID
                        </div>
                        <div className="font-mono text-[11px] text-slate-700">
                          {licenseStatus.payload.licenseId}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          Issued
                        </div>
                        <div className="text-slate-700">
                          {licenseStatus.payload.issuedAt.slice(0, 10)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          License Term
                        </div>
                        <div className="text-slate-700">
                          {licenseStatus.payload.expiresAt
                            ? licenseStatus.payload.expiresAt.slice(0, 10)
                            : 'Perpetual (Works Forever)'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-400 font-semibold">
                          Annual Updates Pass
                        </div>
                        <div
                          className={`font-medium ${
                            licenseStatus.updatesActive === false
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {!licenseStatus.payload.updatesUntil
                            ? 'Included (Lifetime)'
                            : licenseStatus.updatesActive === false
                              ? `Expired ${licenseStatus.payload.updatesUntil.slice(0, 10)} (Current version stays active)`
                              : `Active through ${licenseStatus.payload.updatesUntil.slice(0, 10)}`}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-indigo-600" />
                        <h4 className="text-xs font-semibold text-slate-900">
                          What&apos;s New &amp; Annual Updates (v
                          {updateInfo?.currentVersion ?? '1.0.0'})
                        </h4>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        No background phone-home. Click Check for Updates to review new features, AI models, and why an Annual Updates Pass pays for itself on your next engagement.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={checkingUpdates}
                        onClick={async () => {
                          setCheckingUpdates(true);
                          try {
                            const res = await window.adboardApi.checkForUpdates();
                            setUpdateInfo(res);
                          } finally {
                            setCheckingUpdates(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            checkingUpdates ? 'animate-spin' : ''
                          }`}
                        />
                        {checkingUpdates ? 'Checking...' : 'Check for Updates'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setUpdatePageErr(null);
                          try {
                            await window.adboardApi.openUpdatesPage(
                              updateInfo?.updatesPageUrl
                            );
                          } catch (err) {
                            setUpdatePageErr(
                              err instanceof Error ? err.message : String(err)
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Updates Showcase Page
                      </button>
                    </div>
                  </div>

                  {updatePageErr && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                      {updatePageErr}
                    </div>
                  )}

                  {updateInfo?.error && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                      Offline / Blocked ({updateInfo.error}) — showing built-in release notes.
                    </div>
                  )}

                  {updateInfo?.updateAvailable && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 font-medium">
                      Update Available: v{updateInfo.latestVersion} is out! See highlights below or visit the Updates Showcase Page to download.
                    </div>
                  )}

                  {updateInfo?.latestRelease && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          v{updateInfo.latestRelease.version} —{' '}
                          {updateInfo.latestRelease.title}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {updateInfo.latestRelease.releasedAt}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {updateInfo.latestRelease.summary}
                      </p>
                      {updateInfo.latestRelease.whyUpgrade.length > 0 && (
                        <div className="rounded-md border border-indigo-200 bg-indigo-50/70 p-2.5">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 mb-1">
                            Why Agencies Upgrade
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-indigo-950">
                            {updateInfo.latestRelease.whyUpgrade.map((w, idx) => (
                              <li key={idx}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {updateInfo.latestRelease.highlights.length > 0 && (
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                            Release Highlights
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700">
                            {updateInfo.latestRelease.highlights.map((h, idx) => (
                              <li key={idx}>{h}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Activate Offline License Key
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Paste your signed <span className="font-mono">ADB1....</span> license key. Activation works offline with zero server calls.
                    </p>
                  </div>

                  {licenseMsg && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      {licenseMsg}
                    </div>
                  )}
                  {licenseErr && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {licenseErr}
                    </div>
                  )}

                  <textarea
                    rows={3}
                    value={licenseKeyInput}
                    onChange={(e) => setLicenseKeyInput(e.target.value)}
                    placeholder="ADB1...."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={licenseBusy || !licenseKeyInput.trim()}
                      onClick={async () => {
                        setLicenseBusy(true);
                        setLicenseErr(null);
                        setLicenseMsg(null);
                        try {
                          const res = await onActivateLicense(
                            licenseKeyInput.trim()
                          );
                          if (res.status === 'licensed') {
                            setLicenseMsg(
                              `Activated ${res.payload?.tier.toUpperCase()} license for ${res.payload?.company}.`
                            );
                            setLicenseKeyInput('');
                          } else {
                            setLicenseErr(
                              res.error ?? 'License key could not be verified.'
                            );
                          }
                        } catch (err) {
                          setLicenseErr(
                            err instanceof Error ? err.message : String(err)
                          );
                        } finally {
                          setLicenseBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {licenseBusy && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Activate License Key
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmWipeVoiceprintsOpen}
        title="Clear all saved KOL voiceprints?"
        description="This permanently deletes all saved voiceprints from your Voice Library and all advisory boards. Your transcripts and speaker names will NOT be removed."
        confirmLabel="Clear Voiceprints"
        busy={privacyBusy}
        onCancel={() => setConfirmWipeVoiceprintsOpen(false)}
        onConfirm={handleConfirmClearAllVoiceprints}
      />
    </div>
  );
}
