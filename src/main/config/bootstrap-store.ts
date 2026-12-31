import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_BOOTSTRAP_CONFIG,
  DEFAULT_PRIVACY_SETTINGS,
  DEFAULT_PROVIDER_SETTINGS,
  DEFAULT_VOICEPRINT_SETTINGS
} from '../../shared/providers';
import type { BootstrapConfig, ProviderSettingsMap } from '../../shared/types';

function mergeProviderSettings(
  incoming?: Partial<ProviderSettingsMap>
): ProviderSettingsMap {
  return {
    deepgram: { ...DEFAULT_PROVIDER_SETTINGS.deepgram, ...(incoming?.deepgram ?? {}) },
    openai: { ...DEFAULT_PROVIDER_SETTINGS.openai, ...(incoming?.openai ?? {}) },
    anthropic: { ...DEFAULT_PROVIDER_SETTINGS.anthropic, ...(incoming?.anthropic ?? {}) },
    gemini: { ...DEFAULT_PROVIDER_SETTINGS.gemini, ...(incoming?.gemini ?? {}) },
    azureOpenai: { ...DEFAULT_PROVIDER_SETTINGS.azureOpenai, ...(incoming?.azureOpenai ?? {}) },
    localLlm: {
      baseUrl:
        incoming?.localLlm?.baseUrl ??
        DEFAULT_PROVIDER_SETTINGS.localLlm?.baseUrl ??
        'http://127.0.0.1:11434/v1',
      model:
        incoming?.localLlm?.model ??
        DEFAULT_PROVIDER_SETTINGS.localLlm?.model ??
        'llama3.1:8b'
    }
  };
}

export class BootstrapStore {
  private readonly filePath: string;
  private cached: BootstrapConfig | null = null;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  getConfig(): BootstrapConfig {
    if (this.cached) {
      return this.cached;
    }

    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<BootstrapConfig>;
        this.cached = {
          ...DEFAULT_BOOTSTRAP_CONFIG,
          ...parsed,
          providerSettings: mergeProviderSettings(parsed.providerSettings),
          voiceprint: {
            ...DEFAULT_VOICEPRINT_SETTINGS,
            ...(parsed.voiceprint ?? {})
          },
          agent: {
            ...DEFAULT_AGENT_SETTINGS,
            ...(parsed.agent ?? {})
          },
          privacy: {
            ...DEFAULT_PRIVACY_SETTINGS,
            ...(parsed.privacy ?? {})
          }
        };
        return this.cached;
      }
    } catch {
      // Corrupt bootstrap file falls back to safe defaults without crashing app startup
    }

    this.cached = {
      ...DEFAULT_BOOTSTRAP_CONFIG,
      providerSettings: mergeProviderSettings(),
      voiceprint: { ...DEFAULT_VOICEPRINT_SETTINGS },
      agent: { ...DEFAULT_AGENT_SETTINGS },
      privacy: { ...DEFAULT_PRIVACY_SETTINGS }
    };
    return this.cached;
  }

  updateConfig(patch: Partial<BootstrapConfig>): BootstrapConfig {
    const current = this.getConfig();
    const next: BootstrapConfig = {
      ...current,
      ...patch,
      providerSettings: patch.providerSettings
        ? mergeProviderSettings({
            deepgram: { ...current.providerSettings.deepgram, ...patch.providerSettings.deepgram },
            openai: { ...current.providerSettings.openai, ...patch.providerSettings.openai },
            anthropic: { ...current.providerSettings.anthropic, ...patch.providerSettings.anthropic },
            gemini: { ...current.providerSettings.gemini, ...patch.providerSettings.gemini },
            azureOpenai: {
              ...current.providerSettings.azureOpenai,
              ...patch.providerSettings.azureOpenai
            },
            localLlm: {
              baseUrl:
                patch.providerSettings.localLlm?.baseUrl ??
                current.providerSettings.localLlm?.baseUrl ??
                DEFAULT_PROVIDER_SETTINGS.localLlm?.baseUrl ??
                'http://127.0.0.1:11434/v1',
              model:
                patch.providerSettings.localLlm?.model ??
                current.providerSettings.localLlm?.model ??
                DEFAULT_PROVIDER_SETTINGS.localLlm?.model ??
                'llama3.1:8b'
            }
          })
        : current.providerSettings,
      voiceprint: patch.voiceprint
        ? { ...DEFAULT_VOICEPRINT_SETTINGS, ...(current.voiceprint ?? {}), ...patch.voiceprint }
        : current.voiceprint ?? { ...DEFAULT_VOICEPRINT_SETTINGS },
      agent: patch.agent
        ? { ...DEFAULT_AGENT_SETTINGS, ...(current.agent ?? {}), ...patch.agent }
        : current.agent ?? { ...DEFAULT_AGENT_SETTINGS },
      privacy: patch.privacy
        ? { ...DEFAULT_PRIVACY_SETTINGS, ...(current.privacy ?? {}), ...patch.privacy }
        : current.privacy ?? { ...DEFAULT_PRIVACY_SETTINGS }
    };

    this.persist(next);
    return next;
  }

  setWorkspaceRoot(rootPath: string | null): BootstrapConfig {
    return this.updateConfig({ workspaceRootPath: rootPath });
  }

  completeOnboarding(): BootstrapConfig {
    return this.updateConfig({ onboardingCompleted: true });
  }

  private persist(config: BootstrapConfig): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(config, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
    this.cached = config;
  }
}
