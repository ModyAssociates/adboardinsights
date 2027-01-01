import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  NetworkAuditEntry,
  PrivacyHostCheckResult,
  PrivacySettings
} from '../../shared/types';
import type { BootstrapStore } from '../config/bootstrap-store';
import type { AppFetch } from '../providers/http-client';

interface AuditContextValue {
  purpose?: string;
  provider?: string;
  redactionApplied?: boolean;
}

const auditAls = new AsyncLocalStorage<AuditContextValue>();

export function runWithAuditContext<T>(
  ctx: AuditContextValue,
  fn: () => T
): T {
  const prev = auditAls.getStore();
  return auditAls.run(
    {
      purpose: ctx.purpose ?? prev?.purpose,
      provider: ctx.provider ?? prev?.provider,
      redactionApplied: ctx.redactionApplied ?? prev?.redactionApplied
    },
    fn
  );
}

export function normalizeHost(rawHost: string): string {
  return rawHost.trim().replace(/^\[|\]$/g, '').toLowerCase();
}

export function isLoopbackHost(host: string): boolean {
  const clean = normalizeHost(host);
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
}

export function normalizeAllowedDomainPattern(raw: string): string {
  let s = raw.trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z]+:\/\//, '');
  s = s.split('/')[0] ?? s;
  s = s.split(':')[0] ?? s;
  return s.replace(/\.+$/, '');
}

export function isHostAllowed(
  host: string,
  privacy?: Partial<PrivacySettings>
): { allowed: boolean; reason?: string } {
  const cleanHost = normalizeHost(host);
  if (!cleanHost) {
    return { allowed: false, reason: 'Invalid empty target hostname.' };
  }

  if (isLoopbackHost(cleanHost)) {
    return { allowed: true };
  }

  if (!privacy?.strictDomainAllowlist) {
    return { allowed: true };
  }

  const patterns = (privacy.allowedDomains ?? [])
    .map(normalizeAllowedDomainPattern)
    .filter(Boolean);

  if (patterns.length === 0) {
    return {
      allowed: false,
      reason: `Air-Gapped Local-Only Mode is active: outbound connection to "${cleanHost}" was blocked. Only local AI servers (localhost) are permitted.`
    };
  }

  for (const pat of patterns) {
    if (pat.startsWith('*.')) {
      const base = pat.slice(2);
      if (cleanHost === base || cleanHost.endsWith(`.${base}`)) {
        return { allowed: true };
      }
    } else if (cleanHost === pat) {
      return { allowed: true };
    }
  }

  return {
    allowed: false,
    reason: `Blocked by IT Domain Allowlist: "${cleanHost}" is not in your approved domains list (Settings -> Privacy & Storage).`
  };
}

export function evaluateOutboundPolicy(
  hosts: string[],
  privacy?: Partial<PrivacySettings>
): {
  mode: 'permissive' | 'allowlist' | 'air-gapped';
  results: PrivacyHostCheckResult[];
} {
  const patterns = (privacy?.allowedDomains ?? [])
    .map(normalizeAllowedDomainPattern)
    .filter(Boolean);
  const mode: 'permissive' | 'allowlist' | 'air-gapped' =
    !privacy?.strictDomainAllowlist
      ? 'permissive'
      : patterns.length === 0
        ? 'air-gapped'
        : 'allowlist';

  const results: PrivacyHostCheckResult[] = hosts
    .map((h) => normalizeHost(h))
    .filter(Boolean)
    .map((host) => {
      const check = isHostAllowed(host, privacy);
      return {
        host,
        allowed: check.allowed,
        ...(check.reason ? { reason: check.reason } : {})
      };
    });

  return { mode, results };
}

export function inferEndpointMeta(urlStr: string): {
  host: string;
  protocol: NetworkAuditEntry['protocol'];
  provider: string;
  purpose: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {
      host: 'unknown',
      protocol: 'https',
      provider: 'custom',
      purpose: 'outbound-request'
    };
  }

  const host = normalizeHost(parsed.hostname);
  const protoRaw = parsed.protocol.replace(/:$/, '').toLowerCase();
  const protocol: NetworkAuditEntry['protocol'] =
    protoRaw === 'wss' || protoRaw === 'ws' || protoRaw === 'http'
      ? protoRaw
      : 'https';
  const pathname = parsed.pathname.toLowerCase();

  let provider = 'custom';
  if (isLoopbackHost(host)) {
    provider = 'local-llm';
  } else if (host.endsWith('deepgram.com')) {
    provider = 'deepgram';
  } else if (host.endsWith('openai.com')) {
    provider = 'openai';
  } else if (host.endsWith('anthropic.com')) {
    provider = 'anthropic';
  } else if (host.endsWith('googleapis.com')) {
    provider = 'gemini';
  } else if (host.endsWith('openai.azure.com')) {
    provider = 'azure-openai';
  } else if (
    host === 'github.com' ||
    host.endsWith('githubusercontent.com')
  ) {
    provider = 'voiceprint-model';
  }

  let purpose = 'outbound-request';
  if (pathname.includes('/listen')) {
    purpose = protocol === 'wss' || protocol === 'ws' ? 'live-stt' : 'batch-stt';
  } else if (pathname.includes('/audio/transcriptions')) {
    purpose = 'batch-stt';
  } else if (
    pathname.includes('/chat/completions') ||
    pathname.includes('/messages') ||
    pathname.includes('generatecontent')
  ) {
    purpose = 'llm';
  } else if (pathname.endsWith('/models') || pathname.endsWith('/projects')) {
    purpose = 'provider-test';
  } else if (pathname.endsWith('.onnx')) {
    purpose = 'voiceprint-model';
  }

  return { host, protocol, provider, purpose };
}

const MAX_AUDIT_ENTRIES = 500;

export class NetworkAuditLogger {
  private auditFilePath: string | null = null;
  private entries: NetworkAuditEntry[] = [];

  constructor(auditFilePath: string | null = null) {
    if (auditFilePath) {
      this.setAuditFilePath(auditFilePath);
    }
  }

  setAuditFilePath(auditFilePath: string | null): void {
    this.auditFilePath = auditFilePath;
    this.entries = [];
    if (!auditFilePath || !fs.existsSync(auditFilePath)) return;

    try {
      const lines = fs
        .readFileSync(auditFilePath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean);
      const recent = lines.slice(-MAX_AUDIT_ENTRIES);
      for (const line of recent) {
        try {
          const parsed = JSON.parse(line) as NetworkAuditEntry;
          if (parsed && parsed.id && parsed.host) {
            this.entries.push(parsed);
          }
        } catch {
          // Ignore corrupted JSONL line
        }
      }
    } catch {
      // Ignore unreadable audit file on startup
    }
  }

  record(
    input: Omit<NetworkAuditEntry, 'id' | 'timestamp'> & {
      id?: string;
      timestamp?: string;
    }
  ): NetworkAuditEntry {
    const entry: NetworkAuditEntry = {
      id: input.id ?? randomUUID(),
      timestamp: input.timestamp ?? new Date().toISOString(),
      host: input.host,
      protocol: input.protocol,
      purpose: input.purpose,
      provider: input.provider,
      status: input.status,
      bytesSent: input.bytesSent,
      redactionApplied: input.redactionApplied,
      ...(input.error ? { error: input.error } : {})
    };

    this.entries.push(entry);
    if (this.entries.length > MAX_AUDIT_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_AUDIT_ENTRIES);
    }

    if (this.auditFilePath) {
      try {
        fs.mkdirSync(path.dirname(this.auditFilePath), { recursive: true });
        fs.appendFileSync(this.auditFilePath, `${JSON.stringify(entry)}\n`, 'utf8');
      } catch {
        // Non-fatal if disk write fails
      }
    }

    return entry;
  }

  list(limit = 200): NetworkAuditEntry[] {
    return this.entries.slice(-limit).reverse();
  }

  clear(): void {
    this.entries = [];
    if (this.auditFilePath && fs.existsSync(this.auditFilePath)) {
      try {
        fs.writeFileSync(this.auditFilePath, '', 'utf8');
      } catch {
        // Ignore clear error
      }
    }
  }
}

interface GlobalGuardState {
  bootstrapStore?: BootstrapStore;
  logger?: NetworkAuditLogger;
}

const globalGuard: GlobalGuardState = {};

export function configureGlobalNetworkGuard(options: {
  bootstrapStore: BootstrapStore;
  logger: NetworkAuditLogger;
}): void {
  globalGuard.bootstrapStore = options.bootstrapStore;
  globalGuard.logger = options.logger;
}

export function assertOutboundUrlAllowed(
  urlStr: string,
  meta?: {
    provider?: string;
    purpose?: string;
    protocol?: NetworkAuditEntry['protocol'];
    redactionApplied?: boolean;
    bytesSent?: number;
    recordIfAllowed?: boolean;
  }
): { host: string; protocol: NetworkAuditEntry['protocol']; provider: string; purpose: string } {
  const inferred = inferEndpointMeta(urlStr);
  const als = auditAls.getStore();
  const provider = meta?.provider ?? als?.provider ?? inferred.provider;
  const purpose = meta?.purpose ?? als?.purpose ?? inferred.purpose;
  const protocol = meta?.protocol ?? inferred.protocol;
  const redactionApplied = meta?.redactionApplied ?? als?.redactionApplied ?? false;

  const privacy = globalGuard.bootstrapStore?.getConfig().privacy;
  const check = isHostAllowed(inferred.host, privacy);

  if (!check.allowed) {
    globalGuard.logger?.record({
      host: inferred.host,
      protocol,
      purpose,
      provider,
      status: 'blocked',
      bytesSent: 0,
      redactionApplied,
      error: check.reason
    });
    throw new Error(check.reason ?? `Outbound connection to ${inferred.host} blocked.`);
  }

  if (meta?.recordIfAllowed) {
    globalGuard.logger?.record({
      host: inferred.host,
      protocol,
      purpose,
      provider,
      status: 'allowed',
      bytesSent: meta.bytesSent ?? 0,
      redactionApplied
    });
  }

  return { host: inferred.host, protocol, provider, purpose };
}

function extractUrlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function estimateBodyBytes(input: RequestInfo | URL, init?: RequestInit): number {
  const body = init?.body;
  if (typeof body === 'string') return Buffer.byteLength(body, 'utf8');
  if (body instanceof Uint8Array) return body.byteLength;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (typeof input === 'object' && 'headers' in input && input.headers) {
    const cl = input.headers.get('content-length');
    if (cl && Number.isFinite(Number(cl))) return Number(cl);
  }
  return 0;
}

export function createGuardedFetch(
  baseFetch: AppFetch,
  options?: {
    bootstrapStore?: BootstrapStore;
    logger?: NetworkAuditLogger;
    getPrivacy?: () => PrivacySettings | undefined;
  }
): AppFetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = extractUrlString(input);
    const inferred = inferEndpointMeta(urlStr);
    const als = auditAls.getStore();
    const provider = als?.provider ?? inferred.provider;
    const purpose = als?.purpose ?? inferred.purpose;
    const redactionApplied = als?.redactionApplied ?? false;
    const logger = options?.logger ?? globalGuard.logger;
    const privacy =
      options?.getPrivacy?.() ??
      options?.bootstrapStore?.getConfig().privacy ??
      globalGuard.bootstrapStore?.getConfig().privacy;

    const check = isHostAllowed(inferred.host, privacy);
    const bytesSent = estimateBodyBytes(input, init);

    if (!check.allowed) {
      logger?.record({
        host: inferred.host,
        protocol: inferred.protocol,
        purpose,
        provider,
        status: 'blocked',
        bytesSent: 0,
        redactionApplied,
        error: check.reason
      });
      throw new Error(check.reason ?? `Outbound connection to ${inferred.host} blocked.`);
    }

    const maxRedirects = 5;
    let currentUrl = urlStr;
    let currentInit: RequestInit | undefined = privacy?.strictDomainAllowlist
      ? { ...(init ?? {}), redirect: 'manual' }
      : init;
    let currentInput: RequestInfo | URL = input;

    try {
      let response = await baseFetch(currentInput, currentInit);
      let hops = 0;

      while (
        privacy?.strictDomainAllowlist &&
        response.status >= 300 &&
        response.status < 400
      ) {
        const location = response.headers.get('location');
        if (!location) break;
        hops += 1;
        if (hops > maxRedirects) {
          throw new Error(
            `Exceeded maximum redirects (${maxRedirects}) under IT Domain Allowlist.`
          );
        }
        const resolvedNext = new URL(location, currentUrl).toString();
        const nextMeta = inferEndpointMeta(resolvedNext);
        const hopCheck = isHostAllowed(nextMeta.host, privacy);
        if (!hopCheck.allowed) {
          logger?.record({
            host: nextMeta.host,
            protocol: nextMeta.protocol,
            purpose: `${purpose}-redirect`,
            provider: nextMeta.provider,
            status: 'blocked',
            bytesSent: 0,
            redactionApplied,
            error: hopCheck.reason
          });
          throw new Error(
            hopCheck.reason ??
              `Redirect to "${nextMeta.host}" blocked by IT Domain Allowlist.`
          );
        }

        currentUrl = resolvedNext;
        currentInput = resolvedNext;
        if (
          response.status === 303 ||
          ((response.status === 301 || response.status === 302) &&
            currentInit?.method?.toUpperCase() === 'POST')
        ) {
          currentInit = {
            ...(currentInit ?? {}),
            method: 'GET',
            body: undefined,
            redirect: 'manual'
          };
        }
        response = await baseFetch(currentInput, currentInit);
      }

      logger?.record({
        host: inferred.host,
        protocol: inferred.protocol,
        purpose,
        provider,
        status: response.ok ? 'allowed' : 'error',
        bytesSent,
        redactionApplied,
        ...(response.ok ? {} : { error: `HTTP ${response.status}` })
      });
      return response;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const alreadyBlocked =
        msg.includes('Air-Gapped Local-Only Mode') ||
        msg.includes('Blocked by IT Domain Allowlist');
      if (!alreadyBlocked) {
        logger?.record({
          host: inferred.host,
          protocol: inferred.protocol,
          purpose,
          provider,
          status: 'error',
          bytesSent,
          redactionApplied,
          error: msg
        });
      }
      throw err;
    }
  };
}
