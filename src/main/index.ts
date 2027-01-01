import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  Menu,
  nativeTheme,
  safeStorage,
  session
} from 'electron';
import PptxGenJS from 'pptxgenjs';
import type { AppThemeMode } from '../shared/types';
import { LiveAgentEngine } from './agent/live-agent';
import { computeTalkTimeMetrics } from './agent/talk-time';
import { SegmentRecorder } from './audio/segment-recorder';
import { BootstrapStore } from './config/bootstrap-store';
import { SecretStore } from './config/secret-store';
import { LiveSlideTracker } from './deck/slide-tracker';
import { normalizeTranscriptWithGlossary } from './glossary/glossary-engine';
import { registerIpcHandlers } from './ipc/register-handlers';
import { LicenseManager, signLicensePayload } from './licensing/license-manager';
import { SttRecordingManager } from './providers/stt/stt-manager';
import {
  NetworkAuditLogger,
  configureGlobalNetworkGuard,
  inferEndpointMeta,
  isHostAllowed
} from './security/network-guard';
import { createLlmPrivacyContext } from './security/redaction';
import { WorkspaceManager } from './storage/workspace-manager';
import { extractFbankFeatures } from './voiceprint/fbank';
import { VoiceprintModelManager } from './voiceprint/model-manager';
import { OnnxSpeakerEmbedder } from './voiceprint/onnx-embedder';

const mainDir = path.dirname(fileURLToPath(import.meta.url));
const isSmokeTest = process.argv.includes('--smoke-test');

let mainWindow: BrowserWindow | null = null;
let workspaceManager: WorkspaceManager | null = null;
let sttManager: SttRecordingManager | null = null;
let liveAgent: LiveAgentEngine | null = null;
let speakerEmbedder: OnnxSpeakerEmbedder | null = null;

function resolvePreloadPath(): string {
  const candidates = [
    path.join(mainDir, '../preload/index.mjs'),
    path.join(mainDir, '../preload/index.js'),
    path.join(mainDir, '../preload/index.cjs')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function resolveAppIconPath(): string | undefined {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(mainDir, '../../build/icon.ico'),
          path.join(process.resourcesPath ?? '', 'icon.ico'),
          path.join(mainDir, '../../build/icon.png')
        ]
      : [
          path.join(mainDir, '../../build/icon.png'),
          path.join(process.resourcesPath ?? '', 'icon.png')
        ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function configureApplicationMenu(): void {
  if (process.platform === 'darwin') {
    const template: Electron.MenuItemConstructorOptions[] = [
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'windowMenu' }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }
}

function createMainWindow(
  showWindow = true,
  initialTheme: AppThemeMode = 'light'
): BrowserWindow {
  const initialDark =
    initialTheme === 'dark' ||
    (initialTheme === 'system' && nativeTheme.shouldUseDarkColors);

  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: showWindow,
    autoHideMenuBar: true,
    icon: resolveAppIconPath(),
    title: 'AdBoard Insights',
    backgroundColor: initialDark ? '#0B1120' : '#F8FAFB',
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 10 }
        }
      : process.platform === 'win32'
        ? {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: {
              color: initialDark ? '#0F172A' : '#F1F5F9',
              symbolColor: initialDark ? '#CBD5E1' : '#334155',
              height: 34
            }
          }
        : {}),
    webPreferences: {
      preload: resolvePreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devOrigin = process.env.ELECTRON_RENDERER_URL
      ? new URL(process.env.ELECTRON_RENDERER_URL).origin
      : null;
    if (devOrigin && targetUrl.startsWith(devOrigin)) {
      return;
    }
    if (targetUrl.startsWith('file://')) {
      return;
    }
    event.preventDefault();
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(path.join(mainDir, '../renderer/index.html'));
  }

  return win;
}

function configureContentSecurityPolicy(): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  const devOrigin = devUrl ? new URL(devUrl).origin : null;
  const devWsOrigin = devOrigin ? devOrigin.replace(/^http:/i, 'ws:') : null;

  const cspHeader = devOrigin
    ? [
        `default-src 'self' ${devOrigin}`,
        `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${devOrigin}`,
        `style-src 'self' 'unsafe-inline' ${devOrigin}`,
        `font-src 'self' data: ${devOrigin}`,
        `img-src 'self' data: blob: ${devOrigin}`,
        `media-src 'self' data: blob: ${devOrigin}`,
        `connect-src 'self' ${devOrigin} ${devWsOrigin ?? ''}`,
        `worker-src 'self' blob: ${devOrigin}`
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "img-src 'self' data: blob:",
        "media-src 'self' data: blob:",
        "connect-src 'self'",
        "worker-src 'self' blob:"
      ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isLocalRenderer =
      details.url.startsWith('file://') ||
      (devOrigin ? details.url.startsWith(devOrigin) : false);

    if (!isLocalRenderer) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }

    const headers = { ...(details.responseHeaders ?? {}) };
    headers['Content-Security-Policy'] = [cspHeader];
    callback({ responseHeaders: headers });
  });
}

function configureMediaPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'display-capture') {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => {
        if (sources.length > 0) {
          callback({ video: sources[0], audio: 'loopback' });
        } else {
          callback({});
        }
      })
      .catch(() => callback({}));
  });
}

function configureSessionNetworkFirewall(
  bootstrapStore: BootstrapStore,
  networkAuditLogger: NetworkAuditLogger
): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  const devOrigin = devUrl ? new URL(devUrl).origin : null;

  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const rawUrl = details.url;
    if (
      rawUrl.startsWith('file://') ||
      rawUrl.startsWith('devtools://') ||
      rawUrl.startsWith('data:') ||
      rawUrl.startsWith('blob:') ||
      rawUrl.startsWith('chrome-extension://') ||
      (devOrigin && rawUrl.startsWith(devOrigin))
    ) {
      callback({ cancel: false });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      callback({ cancel: true });
      return;
    }

    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'ws:' ||
      parsed.protocol === 'wss:'
    ) {
      const privacy = bootstrapStore.getConfig().privacy;
      const check = isHostAllowed(parsed.hostname, privacy);
      if (!check.allowed) {
        const meta = inferEndpointMeta(rawUrl);
        networkAuditLogger.record({
          host: meta.host,
          protocol: meta.protocol,
          purpose: 'renderer-request',
          provider: meta.provider,
          status: 'blocked',
          bytesSent: 0,
          redactionApplied: Boolean(privacy?.redactPiiBeforeLlm),
          error: check.reason
        });
        callback({ cancel: true });
        return;
      }
    }

    callback({ cancel: false });
  });
}

async function runSmokeTest(): Promise<void> {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-smoke-'));
  const userDataDir = path.join(tempRoot, 'userdata');
  const vaultDir = path.join(tempRoot, 'vault');

  const log = (msg: string) => {
    process.stdout.write(`${msg}\n`);
  };

  try {
    const boot = new BootstrapStore(path.join(userDataDir, 'bootstrap.json'));
    const secrets = new SecretStore(path.join(userDataDir, 'secrets.enc.json'), safeStorage);
    const ws = new WorkspaceManager(boot);
    const stats = ws.initializeWorkspace(vaultDir);

    const { meeting, paths } = ws.createMeetingWithFolder({
      title: 'Smoke Test Oncology AdBoard',
      clientName: 'BioPharma Demo',
      therapeuticArea: 'NSCLC',
      vocabulary: ['osimertinib', 'EGFR']
    });

    const db = ws.getDb();
    const kol = db.upsertParticipant({
      meetingId: meeting.id,
      name: 'Dr. Elena Rostova',
      role: 'kol',
      speakerLabel: 'A'
    });
    db.insertTranscriptTurn(meeting.id, {
      speakerLabel: 'A',
      participantId: kol.id,
      text: 'Patients reported grade 2 nausea after switching therapy.',
      startMs: 1000,
      endMs: 4500,
      sourceProvider: 'smoke-test'
    });
    const ftsHits = db.searchTranscriptTurns(meeting.id, 'nausea');
    if (ftsHits.length !== 1) {
      throw new Error(`Expected 1 FTS5 hit, got ${ftsHits.length}`);
    }

    const recorder = new SegmentRecorder({
      segmentsDir: paths.audioSegments,
      segmentDurationMs: 1000
    });
    recorder.start();
    recorder.appendPcm(Buffer.alloc(1600));
    const recSummary = recorder.stop();
    if (recSummary.segmentCount < 1) {
      throw new Error('SegmentRecorder failed to create WAV segment.');
    }

    // Verify onnxruntime-node & Fbank DSP inside Electron runtime
    const ort = await import('onnxruntime-node');
    const ortOk = typeof ort.InferenceSession?.create === 'function';
    const synth = new Int16Array(16000);
    for (let i = 0; i < synth.length; i++) {
      synth[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / 16000) * 8000);
    }
    const fbank = extractFbankFeatures(synth, 16000);
    if (!ortOk || fbank.frames < 50 || fbank.bins !== 80) {
      throw new Error(`Voiceprint runtime check failed: ortOk=${ortOk} frames=${fbank.frames}`);
    }

    // Verify Phase 3 deck parsers & scientific glossary inside Electron runtime
    const jszip = await import('jszip');
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    if (typeof jszip.default?.loadAsync !== 'function' || typeof pdfjs.getDocument !== 'function') {
      throw new Error('Phase 3 deck parser imports failed in Electron runtime.');
    }
    const normCheck = normalizeTranscriptWithGlossary('On glp 1s and hba 1c', [
      { term: 'GLP-1', aliases: ['glp 1'] },
      { term: 'HbA1c', aliases: ['hba 1c'] }
    ]);
    const slideTrackerCheck = new LiveSlideTracker([]);
    if (normCheck !== 'On GLP-1s and HbA1c' || slideTrackerCheck.hasSlides()) {
      throw new Error(`Phase 3 runtime self-check failed: ${normCheck}`);
    }

    // Verify Phase 4 Talk-Time, Migration v4 Memory Ledger / Insights & LiveAgentEngine
    db.insertMemoryAtoms(meeting.id, [
      {
        participantId: kol.id,
        speakerLabel: 'A',
        timestampMs: 1200,
        slideNumber: 1,
        entity: 'Drug A',
        stance: 'negative',
        claim: 'Reported nausea after switching therapy.',
        quoteRef: 'grade 2 nausea'
      }
    ]);
    db.insertInsights(meeting.id, [
      {
        category: 'probe',
        severity: 'medium',
        title: 'Probe nausea driver',
        body: 'Ask KOL if nausea caused discontinuation.',
        suggestedPrompt: 'Did nausea lead to stopping Drug A?',
        slideNumber: 1,
        relatedSpeakers: ['Dr. Elena Rostova'],
        evidence: ['[00:00:01]'],
        timestampMs: 4500
      }
    ]);
    const talkCheck = computeTalkTimeMetrics(
      db.listTranscriptTurns(meeting.id),
      db.listParticipants(meeting.id)
    );
    const smokeAgent = new LiveAgentEngine({
      workspaceManager: ws,
      bootstrapStore: boot,
      secretStore: secrets,
      getWindow: () => null
    });
    const bundleCheck = smokeAgent.getMeetingBundle(meeting.id);
    if (
      talkCheck.speakers.length !== 1 ||
      bundleCheck.memoryAtoms.length !== 1 ||
      bundleCheck.insights.length !== 1
    ) {
      throw new Error('Phase 4 LiveAgentEngine runtime self-check failed.');
    }

    // Verify Phase 5 pptxgenjs, Brand Kits seed & Ed25519 offline licensing
    const PptxCtor =
      (PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS;
    const smokePptx = new PptxCtor();
    const smokeSlide = smokePptx.addSlide();
    smokeSlide.addText('Smoke Test Slide', { x: 1, y: 1, w: 6, h: 1 });
    const smokePptxBuf = (await smokePptx.write({ outputType: 'nodebuffer' })) as Buffer;
    const seededKits = db.listBrandKits();
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const smokeLicMgr = new LicenseManager(
      path.join(userDataDir, 'smoke-license.json'),
      publicKey.export({ type: 'spki', format: 'pem' }).toString()
    );
    const signedKey = signLicensePayload(
      {
        licenseId: 'SMOKE-01',
        licenseeName: 'Smoke Tester',
        company: 'MedComms Lab',
        email: 'smoke@example.com',
        tier: 'agency',
        seats: 5,
        issuedAt: new Date().toISOString(),
        expiresAt: null
      },
      privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    );
    const licAct = smokeLicMgr.activate(signedKey);
    if (
      smokePptxBuf.length < 1000 ||
      seededKits.length < 3 ||
      licAct.status !== 'licensed'
    ) {
      throw new Error('Phase 5 runtime self-check failed.');
    }

    // Verify Phase 6 pre-LLM PII/KOL redaction & strict domain allowlist guard
    const smokePrivacy = createLlmPrivacyContext({
      privacy: { redactPiiBeforeLlm: true, redactKolNamesBeforeLlm: true },
      participants: [kol]
    });
    const redactedSample = smokePrivacy.redactText(
      'Dr. Elena Rostova saw john@clinic.example (555-234-5678, MRN: M-99812).'
    ).text;
    const rehydratedSample = smokePrivacy.rehydrateText(redactedSample);
    const blockedPublic = isHostAllowed('api.openai.com', {
      strictDomainAllowlist: true,
      allowedDomains: []
    });
    const allowedLocal = isHostAllowed('127.0.0.1', {
      strictDomainAllowlist: true,
      allowedDomains: []
    });
    if (
      redactedSample.includes('Rostova') ||
      redactedSample.includes('john@clinic.example') ||
      redactedSample.includes('555-234-5678') ||
      redactedSample.includes('M-99812') ||
      !rehydratedSample.includes('Dr. Elena Rostova') ||
      blockedPublic.allowed ||
      !allowedLocal.allowed
    ) {
      throw new Error('Phase 6 privacy self-check failed.');
    }

    ws.close();

    // Verify built renderer HTML boots cleanly with zero errors
    const smokeWin = createMainWindow(false);
    const consoleErrors: string[] = [];
    let loadFailed: string | null = null;

    smokeWin.webContents.on('console-message', (_event, level, message) => {
      if (level >= 3) {
        consoleErrors.push(message);
      }
    });
    smokeWin.webContents.on('did-fail-load', (_event, code, desc) => {
      loadFailed = `did-fail-load (${code}): ${desc}`;
    });

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Renderer load timed out')), 15_000);
      smokeWin.webContents.once('did-finish-load', () => {
        clearTimeout(timeout);
        resolve();
      });
    });

    // Give React one micro-tick to mount and verify preload bridge
    await new Promise((r) => setTimeout(r, 400));
    const smokeCheck = (await smokeWin.webContents.executeJavaScript(
      '({ rootHtmlLen: document.getElementById("root")?.innerHTML.length ?? 0, hasBridge: typeof window.adboardApi === "object" && typeof window.adboardApi.getConfig === "function" })'
    )) as { rootHtmlLen: number; hasBridge: boolean };

    if (loadFailed) throw new Error(loadFailed);
    if (consoleErrors.length > 0) {
      throw new Error(`Renderer console errors: ${consoleErrors.join('; ')}`);
    }
    if (!smokeCheck.hasBridge) {
      throw new Error('Preload bridge window.adboardApi is missing in renderer.');
    }
    if (smokeCheck.rootHtmlLen <= 0) {
      throw new Error('React root mounted empty HTML.');
    }

    smokeWin.destroy();
    log(
      `SMOKE_TEST_PASSED | electron=${process.versions.electron} | node=${process.versions.node} | safeStorage=${secrets.isEncryptionAvailable()} | ortOk=true | hasBridge=${smokeCheck.hasBridge} | vaultMeetings=${stats.meetingCount === 0 ? 1 : stats.meetingCount} | rootHtmlLen=${smokeCheck.rootHtmlLen}`
    );
    app.exit(0);
  } catch (err) {
    process.stderr.write(
      `SMOKE_TEST_FAILED: ${err instanceof Error ? err.stack || err.message : String(err)}\n`
    );
    app.exit(1);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

app.whenReady().then(() => {
  app.setName('AdBoard Insights');
  configureContentSecurityPolicy();
  configureMediaPermissions();

  const userDataDir = app.getPath('userData');
  const bootstrapStore = new BootstrapStore(path.join(userDataDir, 'bootstrap.json'));
  const secretStore = new SecretStore(
    path.join(userDataDir, 'secrets.enc.json'),
    safeStorage
  );
  const voiceprintModelManager = new VoiceprintModelManager(
    path.join(userDataDir, 'models')
  );
  speakerEmbedder = new OnnxSpeakerEmbedder(voiceprintModelManager);

  workspaceManager = new WorkspaceManager(bootstrapStore);
  const initialAuditPath = workspaceManager.getRootPath()
    ? path.join(workspaceManager.getRootPath()!, 'network-audit.jsonl')
    : path.join(userDataDir, 'network-audit.jsonl');
  const networkAuditLogger = new NetworkAuditLogger(initialAuditPath);
  configureGlobalNetworkGuard({ bootstrapStore, logger: networkAuditLogger });
  configureSessionNetworkFirewall(bootstrapStore, networkAuditLogger);

  const licenseManager = new LicenseManager(path.join(userDataDir, 'license.json'));
  liveAgent = new LiveAgentEngine({
    workspaceManager,
    bootstrapStore,
    secretStore,
    getWindow: () => mainWindow
  });
  sttManager = new SttRecordingManager({
    workspaceManager,
    bootstrapStore,
    secretStore,
    speakerEmbedder,
    getWindow: () => mainWindow,
    onTurnsSaved: (meetingId) => liveAgent?.onTurnsAppended(meetingId),
    onRecordingStopped: (meetingId) => liveAgent?.stopMeeting(meetingId)
  });

  registerIpcHandlers({
    bootstrapStore,
    secretStore,
    workspaceManager,
    sttManager,
    liveAgent,
    licenseManager,
    networkAuditLogger,
    voiceprintModelManager,
    speakerEmbedder,
    getWindow: () => mainWindow
  });

  if (isSmokeTest) {
    void runSmokeTest();
    return;
  }

  const initialTheme = bootstrapStore.getConfig().theme ?? 'light';
  nativeTheme.themeSource = initialTheme;
  configureApplicationMenu();
  mainWindow = createMainWindow(true, initialTheme);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const currentTheme = bootstrapStore.getConfig().theme ?? 'light';
      mainWindow = createMainWindow(true, currentTheme);
    }
  });
});

app.on('before-quit', async () => {
  liveAgent?.shutdown();
  await sttManager?.shutdown();
  await speakerEmbedder?.dispose();
  workspaceManager?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
