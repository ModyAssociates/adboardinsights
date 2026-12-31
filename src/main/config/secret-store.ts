import fs from 'node:fs';
import path from 'node:path';
import type { ProviderKeyStatus, SecretProviderId } from '../../shared/types';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface ProviderMeta {
  lastTestedOk?: boolean;
  lastTestedAt?: string;
  lastError?: string;
}

interface PersistedSecretsFile {
  encrypted: Partial<Record<SecretProviderId, string>>;
  meta: Partial<Record<SecretProviderId, ProviderMeta>>;
}

const ALL_SECRET_PROVIDERS: SecretProviderId[] = [
  'deepgram',
  'openai',
  'anthropic',
  'gemini',
  'azure-openai',
  'local-llm'
];

export class SecretStore {
  private readonly filePath: string;
  private readonly safeStorage?: SafeStorageLike;
  private readonly volatileMemory = new Map<SecretProviderId, string>();

  constructor(filePath: string, safeStorage?: SafeStorageLike) {
    this.filePath = filePath;
    this.safeStorage = safeStorage;
  }

  isEncryptionAvailable(): boolean {
    try {
      return Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  setApiKey(provider: SecretProviderId, rawKey: string): { storedEncrypted: boolean } {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      this.deleteApiKey(provider);
      return { storedEncrypted: this.isEncryptionAvailable() };
    }

    const data = this.readFile();
    if (this.isEncryptionAvailable() && this.safeStorage) {
      const cipher = this.safeStorage.encryptString(trimmed);
      data.encrypted[provider] = cipher.toString('base64');
      this.volatileMemory.delete(provider);
      data.meta[provider] = {
        ...data.meta[provider],
        lastError: undefined
      };
      this.writeFile(data);
      return { storedEncrypted: true };
    }

    // Never persist plaintext keys to disk if OS keychain encryption is unavailable
    this.volatileMemory.set(provider, trimmed);
    this.writeFile(data);
    return { storedEncrypted: false };
  }

  getApiKey(provider: SecretProviderId): string | null {
    const inMem = this.volatileMemory.get(provider);
    if (inMem) {
      return inMem;
    }

    const data = this.readFile();
    const b64 = data.encrypted[provider];
    if (!b64) {
      return null;
    }

    if (!this.isEncryptionAvailable() || !this.safeStorage) {
      return null;
    }

    try {
      return this.safeStorage.decryptString(Buffer.from(b64, 'base64'));
    } catch {
      return null;
    }
  }

  deleteApiKey(provider: SecretProviderId): void {
    this.volatileMemory.delete(provider);
    const data = this.readFile();
    delete data.encrypted[provider];
    delete data.meta[provider];
    this.writeFile(data);
  }

  recordTestResult(provider: SecretProviderId, ok: boolean, error?: string): void {
    const data = this.readFile();
    data.meta[provider] = {
      lastTestedOk: ok,
      lastTestedAt: new Date().toISOString(),
      lastError: ok ? undefined : error
    };
    this.writeFile(data);
  }

  getKeyStatuses(): ProviderKeyStatus[] {
    const data = this.readFile();
    const encryptionAvailable = this.isEncryptionAvailable();

    return ALL_SECRET_PROVIDERS.map((provider) => {
      const hasEncrypted = Boolean(data.encrypted[provider]);
      const hasVolatile = this.volatileMemory.has(provider);
      const meta = data.meta[provider];
      return {
        provider,
        hasKey: hasEncrypted || hasVolatile,
        lastTestedOk: meta?.lastTestedOk,
        lastTestedAt: meta?.lastTestedAt,
        lastError: meta?.lastError,
        encryptionAvailable
      };
    });
  }

  private readFile(): PersistedSecretsFile {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedSecretsFile>;
        return {
          encrypted: parsed.encrypted ?? {},
          meta: parsed.meta ?? {}
        };
      }
    } catch {
      // Ignore corrupt secret store file and recover cleanly
    }
    return { encrypted: {}, meta: {} };
  }

  private writeFile(data: PersistedSecretsFile): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }
}
