import type { AppReleaseNote, UpdateCheckResult } from '../../shared/types';
import { getAppFetch, type AppFetch } from '../providers/http-client';
import { runWithAuditContext } from '../security/network-guard';

export const DEFAULT_UPDATES_PAGE_URL =
  'https://modyassociates.github.io/adboardinsights/updates.html';
export const DEFAULT_RELEASES_MANIFEST_URL =
  'https://modyassociates.github.io/adboardinsights/releases.json';

export const LOCAL_RELEASES: AppReleaseNote[] = [
  {
    version: '1.0.0',
    releasedAt: '2026-12-31',
    title: 'AdBoard Insights 1.0 — Local-First BYOK Platform',
    summary:
      'Production release for pharma & life sciences agencies covering advisory boards and conferences—with local data residency, multi-client Brand Kits, and offline privacy controls.',
    whyUpgrade: [
      'Signed Windows & Apple-notarized macOS installers ready for non-technical moderators and agency IT deployment.',
      'Multi-Client Brand Kits let teams switch between each pharma sponsor’s colors, fonts, logos, and footers in 1 click.',
      'Pre-AI Privacy Shield scrubs PII and optional KOL names before cloud calls while Local AI supports 100% air-gapped workflows.'
    ],
    highlights: [
      '8-hour crash-safe local audio recording + batch upload transcription (Deepgram / OpenAI)',
      'On-device ONNX KOL voiceprints & therapeutic-area biomedical glossary disambiguation',
      'Live Copilot Sidebar with Per-KOL Memory Ledger, talk-time balance alerts & slide alignment',
      'Verified verbatim-quote Executive Summaries with optional KOL anonymization & .pptx / .docx export'
    ]
  }
];

function parseVersionParts(raw: string): [number, number, number] {
  const clean = raw.trim().replace(/^v/i, '').split('-')[0] ?? '0.0.0';
  const [maj = '0', min = '0', pat = '0'] = clean.split('.');
  return [
    Number.parseInt(maj, 10) || 0,
    Number.parseInt(min, 10) || 0,
    Number.parseInt(pat, 10) || 0
  ];
}

/**
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function getLocalUpdateInfo(currentVersion: string): UpdateCheckResult {
  const latestRelease = LOCAL_RELEASES[0] ?? null;
  return {
    currentVersion,
    latestVersion: latestRelease?.version ?? currentVersion,
    updateAvailable: false,
    checkedAt: new Date().toISOString(),
    updatesPageUrl: DEFAULT_UPDATES_PAGE_URL,
    latestRelease,
    releases: LOCAL_RELEASES,
    source: 'local'
  };
}

interface RemoteReleasesManifest {
  latestVersion?: string;
  updatesPageUrl?: string;
  releases?: AppReleaseNote[];
}

export async function checkForAppUpdates(options: {
  currentVersion: string;
  manifestUrl?: string;
  fetchImpl?: AppFetch;
}): Promise<UpdateCheckResult> {
  const manifestUrl = options.manifestUrl?.trim() || DEFAULT_RELEASES_MANIFEST_URL;
  const fetchImpl = options.fetchImpl ?? getAppFetch();
  const checkedAt = new Date().toISOString();

  try {
    const res = await runWithAuditContext(
      { provider: 'updates', purpose: 'update-check', redactionApplied: false },
      () =>
        fetchImpl(manifestUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' }
        })
    );

    if (!res.ok) {
      throw new Error(`Updates feed returned HTTP ${res.status}.`);
    }

    const parsed = (await res.json()) as RemoteReleasesManifest;
    const releases =
      Array.isArray(parsed.releases) && parsed.releases.length > 0
        ? parsed.releases
        : LOCAL_RELEASES;
    const latestVersion =
      parsed.latestVersion?.trim() || releases[0]?.version || options.currentVersion;
    const updatesPageUrl =
      parsed.updatesPageUrl?.trim() || DEFAULT_UPDATES_PAGE_URL;
    const latestRelease =
      releases.find((r) => r.version === latestVersion) ?? releases[0] ?? null;

    return {
      currentVersion: options.currentVersion,
      latestVersion,
      updateAvailable: compareSemver(latestVersion, options.currentVersion) > 0,
      checkedAt,
      updatesPageUrl,
      latestRelease,
      releases,
      source: 'remote'
    };
  } catch (err) {
    return {
      ...getLocalUpdateInfo(options.currentVersion),
      checkedAt,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to reach updates catalog (using offline release notes).'
    };
  }
}
