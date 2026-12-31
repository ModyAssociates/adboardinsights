import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LicenseManager,
  isUpdatesPassActive,
  signLicensePayload
} from '../src/main/licensing/license-manager';
import {
  checkForAppUpdates,
  compareSemver,
  getLocalUpdateInfo
} from '../src/main/updates/update-checker';

describe('Dual License Annual Updates Pass & Opt-In Update Checker', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-updates-lic-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('keeps perpetual license active forever even after updatesUntil expires', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const activeKey = signLicensePayload(
      {
        licenseId: 'LIC-ACTIVE-UPDATES',
        licenseeName: 'Jordan Vance',
        company: 'MedStrategy Partners',
        email: 'jordan@medstrategy.example',
        tier: 'agency',
        seats: 10,
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: null,
        updatesUntil: '2099-01-01T00:00:00.000Z'
      },
      privPem
    );

    const licMgr1 = new LicenseManager(path.join(tempDir, 'lic1.json'), pubPem);
    const res1 = licMgr1.activate(activeKey);
    expect(res1.status).toBe('licensed');
    expect(res1.updatesActive).toBe(true);

    const pastUpdatesKey = signLicensePayload(
      {
        licenseId: 'LIC-PAST-UPDATES',
        licenseeName: 'Morgan Reid',
        company: 'BioComms Collective',
        email: 'morgan@biocomms.example',
        tier: 'agency',
        seats: 5,
        issuedAt: '2024-01-01T00:00:00.000Z',
        expiresAt: null,
        updatesUntil: '2025-01-01T00:00:00.000Z'
      },
      privPem
    );

    const licMgr2 = new LicenseManager(path.join(tempDir, 'lic2.json'), pubPem);
    const res2 = licMgr2.activate(pastUpdatesKey);
    expect(res2.status).toBe('licensed');
    expect(res2.updatesActive).toBe(false);
    expect(isUpdatesPassActive(res2.payload)).toBe(false);
  });

  it('compares semantic versions accurately across multi-digit components', () => {
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.1.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('1.10.0', '1.2.0')).toBeGreaterThan(0);
    expect(compareSemver('2.0.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBeLessThan(0);
  });

  it('detects remote updates when user checks and falls back locally offline', async () => {
    const localInfo = getLocalUpdateInfo('1.0.0');
    expect(localInfo.source).toBe('local');
    expect(localInfo.updateAvailable).toBe(false);
    expect(localInfo.releases.length).toBeGreaterThan(0);

    const remoteCheck = await checkForAppUpdates({
      currentVersion: '1.0.0',
      manifestUrl: 'https://modyassociates.github.io/adboardinsights/releases.json',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            latestVersion: '1.2.0',
            updatesPageUrl: 'https://modyassociates.github.io/adboardinsights/updates.html',
            releases: [
              {
                version: '1.2.0',
                releasedAt: '2027-03-01',
                title: 'Congress Mode & Offline Whisper v2',
                summary: 'Adds multi-room congress coverage and faster offline STT.',
                whyUpgrade: ['Eliminates per-hour STT API cost for congress sessions'],
                highlights: ['Bundled Whisper ONNX option', 'Congress booth debrief view']
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    });

    expect(remoteCheck.source).toBe('remote');
    expect(remoteCheck.updateAvailable).toBe(true);
    expect(remoteCheck.latestVersion).toBe('1.2.0');
    expect(remoteCheck.latestRelease?.whyUpgrade[0]).toContain('STT API cost');

    const offlineCheck = await checkForAppUpdates({
      currentVersion: '1.0.0',
      manifestUrl: 'https://modyassociates.github.io/adboardinsights/releases.json',
      fetchImpl: async () => {
        throw new Error('Air-Gapped Local-Only Mode is active');
      }
    });

    expect(offlineCheck.source).toBe('local');
    expect(offlineCheck.updateAvailable).toBe(false);
    expect(offlineCheck.error).toContain('Air-Gapped');
    expect(offlineCheck.releases.length).toBeGreaterThan(0);
  });
});
