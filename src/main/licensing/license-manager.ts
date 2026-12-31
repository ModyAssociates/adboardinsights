import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LicensePayload, LicenseStatus } from '../../shared/types';

// Founder Ed25519 public key (ModyAssociates / Kepler26) for offline license signature verification.
export const DEFAULT_LICENSE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAPBr6tra6zxw/r+ZvIHIcJHizkLOoqdsgOYzguSQdG8E=
-----END PUBLIC KEY-----`;

const KEY_PREFIX = 'ADB1';

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

function fromBase64Url(str: string): Buffer {
  return Buffer.from(str, 'base64url');
}

export function signLicensePayload(
  payload: LicensePayload,
  privateKeyPem: string
): string {
  const payloadB64 = toBase64Url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const signature = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), privateKeyPem);
  return `${KEY_PREFIX}.${payloadB64}.${toBase64Url(signature)}`;
}

export function verifyLicenseKey(
  rawKey: string,
  publicKeyPem = DEFAULT_LICENSE_PUBLIC_KEY_PEM
): { valid: boolean; payload: LicensePayload | null; error?: string } {
  const clean = rawKey.trim();
  if (!clean) {
    return { valid: false, payload: null, error: 'License key is empty.' };
  }

  const parts = clean.split('.');
  if (parts.length !== 3 || parts[0] !== KEY_PREFIX) {
    return {
      valid: false,
      payload: null,
      error: `Invalid license format (expected ${KEY_PREFIX}.<payload>.<signature>).`
    };
  }

  try {
    const [, payloadB64, sigB64] = parts;
    const signature = fromBase64Url(sigB64);
    const verified = crypto.verify(
      null,
      Buffer.from(payloadB64, 'utf8'),
      publicKeyPem,
      signature
    );

    if (!verified) {
      return {
        valid: false,
        payload: null,
        error: 'License signature check failed.'
      };
    }

    const parsed = JSON.parse(fromBase64Url(payloadB64).toString('utf8')) as LicensePayload;
    if (!parsed.licenseId || !parsed.licenseeName || !parsed.tier) {
      return {
        valid: false,
        payload: null,
        error: 'License payload is missing required fields.'
      };
    }

    if (parsed.expiresAt && Date.parse(parsed.expiresAt) < Date.now()) {
      return {
        valid: false,
        payload: parsed,
        error: `License expired on ${parsed.expiresAt.slice(0, 10)}.`
      };
    }

    return { valid: true, payload: parsed };
  } catch (err) {
    return {
      valid: false,
      payload: null,
      error: err instanceof Error ? err.message : 'Unable to parse license key.'
    };
  }
}

export function isUpdatesPassActive(payload: LicensePayload | null): boolean {
  if (!payload) return false;
  if (!payload.updatesUntil) return true;
  const ts = Date.parse(payload.updatesUntil);
  return Number.isFinite(ts) ? ts >= Date.now() : false;
}

export class LicenseManager {
  private readonly filePath: string;
  private readonly publicKeyPem: string;

  constructor(filePath: string, publicKeyPem = DEFAULT_LICENSE_PUBLIC_KEY_PEM) {
    this.filePath = filePath;
    this.publicKeyPem = publicKeyPem;
  }

  getStatus(): LicenseStatus {
    if (!fs.existsSync(this.filePath)) {
      return { status: 'evaluation', payload: null };
    }

    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as {
        licenseKey?: string;
      };
      const key = (raw.licenseKey ?? '').trim();
      if (!key) {
        return { status: 'evaluation', payload: null };
      }

      const check = verifyLicenseKey(key, this.publicKeyPem);
      const preview = `${key.slice(0, 12)}...${key.slice(-8)}`;
      if (check.valid && check.payload) {
        return {
          status: 'licensed',
          payload: check.payload,
          updatesActive: isUpdatesPassActive(check.payload),
          rawKeyPreview: preview
        };
      }
      return {
        status: 'invalid',
        payload: check.payload,
        updatesActive: false,
        rawKeyPreview: preview,
        error: check.error
      };
    } catch {
      return {
        status: 'invalid',
        payload: null,
        error: 'Saved license file is unreadable.'
      };
    }
  }

  activate(rawKey: string): LicenseStatus {
    const check = verifyLicenseKey(rawKey, this.publicKeyPem);
    if (!check.valid || !check.payload) {
      return {
        status: 'invalid',
        payload: check.payload,
        error: check.error ?? 'Invalid license key.'
      };
    }

    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.tmp`;
    fs.writeFileSync(
      temp,
      JSON.stringify(
        { licenseKey: rawKey.trim(), activatedAt: new Date().toISOString() },
        null,
        2
      ),
      'utf8'
    );
    fs.renameSync(temp, this.filePath);

    return this.getStatus();
  }

  clear(): LicenseStatus {
    if (fs.existsSync(this.filePath)) {
      fs.rmSync(this.filePath, { force: true });
    }
    return { status: 'evaluation', payload: null };
  }
}
