import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BootstrapStore } from '../src/main/config/bootstrap-store';
import { SecretStore, type SafeStorageLike } from '../src/main/config/secret-store';
import { generateExecutiveSummary } from '../src/main/deliverables/summary-generator';
import {
  askAboutTranscript,
  completeWithActiveLlm
} from '../src/main/providers/llm/llm-router';
import {
  NetworkAuditLogger,
  createGuardedFetch,
  isHostAllowed
} from '../src/main/security/network-guard';
import { createLlmPrivacyContext, scrubPii } from '../src/main/security/redaction';
import { exportSecurityArchitectureBrief } from '../src/main/security/security-brief';
import { WorkspaceManager } from '../src/main/storage/workspace-manager';
import { DEFAULT_BOOTSTRAP_CONFIG } from '../src/shared/providers';
import type { BootstrapConfig, Participant, TranscriptTurn } from '../src/shared/types';

function createMemorySafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText: string) =>
      Buffer.from(`enc:${Buffer.from(plainText, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (cipher: Buffer) => {
      const s = cipher.toString('utf8');
      if (!s.startsWith('enc:')) throw new Error('Invalid cipher');
      return Buffer.from(s.slice(4), 'base64').toString('utf8');
    }
  };
}

describe('Phase 6 Enterprise Security & Privacy Hardening', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-security-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('scrubs PII and redacts KOL names pre-LLM while preserving agency/client names and re-hydrating locally', () => {
    const participants: Participant[] = [
      {
        id: 'p-mod',
        meetingId: 'm1',
        name: 'Alex Rivera',
        role: 'agency',
        affiliation: 'MedComms',
        speakerLabel: 'A',
        color: '#64748B',
        voiceprintJson: null,
        createdAt: ''
      },
      {
        id: 'p-client',
        meetingId: 'm1',
        name: 'Jordan Chen',
        role: 'client',
        affiliation: 'BioPharma',
        speakerLabel: 'B',
        color: '#0EA5E9',
        voiceprintJson: null,
        createdAt: ''
      },
      {
        id: 'p-kol1',
        meetingId: 'm1',
        name: 'Sarah Patel, NP',
        role: 'kol',
        affiliation: 'Dana-Farber',
        speakerLabel: 'C',
        color: '#4F46E5',
        voiceprintJson: null,
        createdAt: ''
      }
    ];

    const piiOnly = scrubPii(
      'Email sarah.p@clinic.org, phone (617) 555-0199, SSN 123-45-6789, MRN: PT-88412, DOB: 04/12/1971 at 00:14:22.'
    );
    expect(piiOnly.text).not.toContain('sarah.p@clinic.org');
    expect(piiOnly.text).not.toContain('555-0199');
    expect(piiOnly.text).not.toContain('123-45-6789');
    expect(piiOnly.text).not.toContain('PT-88412');
    expect(piiOnly.text).not.toContain('04/12/1971');
    expect(piiOnly.text).toContain('[REDACTED_EMAIL]');
    expect(piiOnly.text).toContain('[REDACTED_PHONE]');
    expect(piiOnly.text).toContain('[REDACTED_SSN]');
    expect(piiOnly.text).toContain('[REDACTED_ID]');
    expect(piiOnly.text).toContain('[REDACTED_DOB]');
    expect(piiOnly.text).toContain('00:14:22'); // Timestamps preserved

    const ctx = createLlmPrivacyContext({
      privacy: { redactPiiBeforeLlm: true, redactKolNamesBeforeLlm: true },
      participants
    });

    const input =
      'Alex Rivera and Jordan Chen asked Dr. Patel (Sarah Patel, NP) about MRN: M-77412 and clinic@example.org.';
    const redacted = ctx.redactText(input);
    expect(redacted.text).not.toContain('Patel');
    expect(redacted.text).not.toContain('clinic@example.org');
    expect(redacted.text).not.toContain('M-77412');
    expect(redacted.text).toContain('KOL 1');
    expect(redacted.text).toContain('Alex Rivera');
    expect(redacted.text).toContain('Jordan Chen');

    const rehydrated = ctx.rehydrateText('KOL 1 noted [REDACTED_ID] and [REDACTED_EMAIL].');
    expect(rehydrated).toBe('Sarah Patel, NP noted [REDACTED_ID] and [REDACTED_EMAIL].');
  });

  it('redacts outbound prompts in askAboutTranscript and generateExecutiveSummary before HTTP and restores KOL names locally', async () => {
    const userDataDir = path.join(tempDir, 'userdata');
    const vaultDir = path.join(tempDir, 'vault');
    const boot = new BootstrapStore(path.join(userDataDir, 'bootstrap.json'));
    const secrets = new SecretStore(
      path.join(userDataDir, 'secrets.enc.json'),
      createMemorySafeStorage()
    );
    secrets.setApiKey('openai', 'sk-test-redaction');
    boot.updateConfig({
      activeLlm: 'openai',
      privacy: {
        redactPiiBeforeLlm: true,
        redactKolNamesBeforeLlm: true,
        strictDomainAllowlist: false,
        allowedDomains: [],
        audioRetentionDays: 30
      }
    });

    const ws = new WorkspaceManager(boot);
    ws.initializeWorkspace(vaultDir);

    try {
      const db = ws.getDb();
      const { meeting } = ws.createMeetingWithFolder({
        title: 'Blinded Oncology AdBoard',
        clientName: 'BioPharma',
        therapeuticArea: 'Oncology'
      });

      const kol = db.upsertParticipant({
        meetingId: meeting.id,
        name: 'Sarah Patel, NP',
        role: 'kol',
        speakerLabel: 'A'
      });

      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'A',
        participantId: kol.id,
        text: 'Early GI toxicity on Drug A resolved with prophylactic antiemetics in clinic.',
        startMs: 12_000,
        endMs: 28_000,
        sourceProvider: 'deepgram'
      });

      const turns: TranscriptTurn[] = db.listTranscriptTurns(meeting.id);
      const sentBodies: string[] = [];

      const mockQaFetch: typeof fetch = async (_url, init) => {
        sentBodies.push(String(init?.body ?? ''));
        return new Response(
          JSON.stringify({
            model: 'gpt-4.1-mini',
            choices: [
              {
                message: {
                  content: 'KOL 1 emphasized prophylactic antiemetics for early GI toxicity.'
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const qaRes = await askAboutTranscript({
        meeting,
        turns,
        participants: [kol],
        question: 'What did Sarah Patel, NP recommend for patient@clinic.org and (617) 555-0100?',
        history: [],
        config: boot.getConfig(),
        secretStore: secrets,
        fetchImpl: mockQaFetch
      });

      expect(sentBodies[0]).not.toContain('Sarah Patel');
      expect(sentBodies[0]).not.toContain('patient@clinic.org');
      expect(sentBodies[0]).not.toContain('555-0100');
      expect(sentBodies[0]).toContain('KOL 1');
      expect(sentBodies[0]).toContain('[REDACTED_EMAIL]');
      expect(sentBodies[0]).toContain('[REDACTED_PHONE]');
      expect(qaRes.reply).toContain('Sarah Patel, NP');
      expect(qaRes.reply).not.toContain('KOL 1');

      const summaryBodies: string[] = [];
      const mockSummaryFetch: typeof fetch = async (_url, init) => {
        summaryBodies.push(String(init?.body ?? ''));
        return new Response(
          JSON.stringify({
            model: 'gpt-4.1-mini',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    headline: 'KOL 1 backs early GI prophylaxis',
                    executiveOverview: 'KOL 1 aligned on antiemetic protocols.',
                    keyTakeaways: [
                      {
                        title: 'Antiemetic Prophylaxis',
                        detail: 'KOL 1 uses baseline prophylaxis.',
                        priority: 'high'
                      }
                    ],
                    clinicalThemes: [],
                    consensusPoints: [],
                    divergencePoints: [],
                    safetyAndBarriers: [],
                    strategicRecommendations: [],
                    keyQuotes: [
                      {
                        quote: 'Early GI toxicity on Drug A resolved with prophylactic antiemetics',
                        speakerLabel: 'KOL 1',
                        speakerName: 'KOL 1',
                        timestampMs: 12_000,
                        slideNumber: null
                      }
                    ]
                  })
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const stored = await generateExecutiveSummary({
        workspaceManager: ws,
        bootstrapStore: boot,
        secretStore: secrets,
        meetingId: meeting.id,
        fetchImpl: mockSummaryFetch
      });

      expect(summaryBodies[0]).not.toContain('Sarah Patel');
      expect(summaryBodies[0]).toContain('KOL 1');
      expect(stored.summary.headline).toContain('Sarah Patel, NP');
      expect(stored.summary.keyQuotes[0].verified).toBe(true);
      expect(stored.summary.keyQuotes[0].speakerName).toBe('Sarah Patel, NP');
    } finally {
      ws.close();
    }
  });

  it('routes Local AI (local-llm) with zero API keys and enforces IT domain allowlist + metadata-only JSONL audit', async () => {
    const userDataDir = path.join(tempDir, 'userdata');
    const boot = new BootstrapStore(path.join(userDataDir, 'bootstrap.json'));
    const secrets = new SecretStore(
      path.join(userDataDir, 'secrets.enc.json'),
      createMemorySafeStorage()
    );
    const auditPath = path.join(tempDir, 'network-audit.jsonl');
    const auditLogger = new NetworkAuditLogger(auditPath);

    // 1. Air-gapped check blocks public domains while permitting localhost/127.0.0.1
    expect(
      isHostAllowed('api.openai.com', { strictDomainAllowlist: true, allowedDomains: [] }).allowed
    ).toBe(false);
    expect(
      isHostAllowed('127.0.0.1', { strictDomainAllowlist: true, allowedDomains: [] }).allowed
    ).toBe(true);
    expect(
      isHostAllowed('pharma.openai.azure.com', {
        strictDomainAllowlist: true,
        allowedDomains: ['*.openai.azure.com']
      }).allowed
    ).toBe(true);

    boot.updateConfig({
      activeLlm: 'local-llm',
      privacy: {
        redactPiiBeforeLlm: true,
        redactKolNamesBeforeLlm: false,
        strictDomainAllowlist: true,
        allowedDomains: [], // Air-gapped!
        audioRetentionDays: 30
      },
      providerSettings: {
        ...DEFAULT_BOOTSTRAP_CONFIG.providerSettings,
        localLlm: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'llama3.1:8b'
        }
      }
    });

    const guardedFetch = createGuardedFetch(
      async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('127.0.0.1')) {
          return new Response(
            JSON.stringify({
              model: 'llama3.1:8b',
              choices: [{ message: { content: 'Local Ollama offline response.' } }]
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Should never reach internet', { status: 500 });
      },
      { bootstrapStore: boot, logger: auditLogger }
    );

    const cfg: BootstrapConfig = boot.getConfig();
    const localRes = await completeWithActiveLlm(
      cfg,
      secrets,
      {
        messages: [{ role: 'user', content: 'SECRET_PROMPT_DO_NOT_LOG' }],
        maxTokens: 64
      },
      'local-llm',
      guardedFetch
    );
    expect(localRes.provider).toBe('local-llm');
    expect(localRes.reply).toBe('Local Ollama offline response.');

    await expect(
      guardedFetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        body: 'sk-should-not-log'
      })
    ).rejects.toThrow(/Air-Gapped/i);

    const entries = auditLogger.list();
    expect(entries.length).toBe(2);
    expect(entries.some((e) => e.host === 'api.openai.com' && e.status === 'blocked')).toBe(true);
    expect(entries.some((e) => e.host === '127.0.0.1' && e.status === 'allowed')).toBe(true);

    const rawAuditText = fs.readFileSync(auditPath, 'utf8');
    expect(rawAuditText).not.toContain('SECRET_PROMPT_DO_NOT_LOG');
    expect(rawAuditText).not.toContain('sk-should-not-log');
  });

  it('purges raw audio files while preserving slides, transcripts, summaries, clears voiceprints, and exports Security Brief', async () => {
    const userDataDir = path.join(tempDir, 'userdata');
    const vaultDir = path.join(tempDir, 'vault');
    const boot = new BootstrapStore(path.join(userDataDir, 'bootstrap.json'));
    const secrets = new SecretStore(
      path.join(userDataDir, 'secrets.enc.json'),
      createMemorySafeStorage()
    );
    const ws = new WorkspaceManager(boot);
    ws.initializeWorkspace(vaultDir);

    try {
      const db = ws.getDb();
      const { meeting, paths } = ws.createMeetingWithFolder({
        title: 'Cardiology Retention AdBoard',
        clientName: 'CardioSponsor',
        therapeuticArea: 'Cardiology'
      });

      const segFile = path.join(paths.audioSegments, 'seg_0001.wav');
      const uploadedAudio = path.join(paths.uploads, 'original-recording.mp3');
      const uploadedDeck = path.join(paths.uploads, 'adboard-deck.pdf');
      fs.writeFileSync(segFile, Buffer.alloc(2048));
      fs.writeFileSync(uploadedAudio, Buffer.alloc(4096));
      fs.writeFileSync(uploadedDeck, Buffer.from('%PDF-1.4 demo deck'));

      db.createAudioSegment({
        meetingId: meeting.id,
        segmentIndex: 1,
        filePath: segFile,
        startMs: 0
      });
      const kol = db.upsertParticipant({
        meetingId: meeting.id,
        name: 'Elena Kim, MD',
        role: 'kol',
        speakerLabel: 'A'
      });
      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'A',
        participantId: kol.id,
        text: 'Longitudinal outcomes remain favorable.',
        startMs: 1_000,
        endMs: 5_000,
        sourceProvider: 'deepgram'
      });
      db.upsertMeetingVoiceprint(meeting.id, {
        speakerLabel: 'A',
        participantId: kol.id,
        centroid: [0.1, 0.2, 0.3],
        exemplars: [[0.1, 0.2, 0.3]],
        sampleCount: 2,
        totalVoicedMs: 4000,
        isConfirmed: true
      });
      db.saveVoiceLibraryEntry({
        name: 'Elena Kim, MD',
        role: 'kol',
        centroid: [0.1, 0.2, 0.3],
        exemplars: [[0.1, 0.2, 0.3]],
        sampleCount: 2
      });

      const statsBefore = ws.getMeetingAudioStats(meeting);
      expect(statsBefore.audioFileCount).toBe(2);
      expect(statsBefore.audioBytes).toBe(2048 + 4096);

      const purge = ws.purgeMeetingAudio(meeting);
      expect(purge.deletedFiles).toBe(2);
      expect(purge.freedBytes).toBe(2048 + 4096);
      expect(purge.clearedSegments).toBe(1);
      expect(fs.existsSync(segFile)).toBe(false);
      expect(fs.existsSync(uploadedAudio)).toBe(false);
      expect(fs.existsSync(uploadedDeck)).toBe(true); // Deck preserved!
      expect(db.listTranscriptTurns(meeting.id)).toHaveLength(1);

      const vpCleared = db.clearAllVoiceprints();
      expect(vpCleared.libraryDeleted).toBe(1);
      expect(vpCleared.meetingVoiceprintsDeleted).toBe(1);
      expect(db.listVoiceLibraryEntries()).toHaveLength(0);
      expect(db.listParticipants(meeting.id)).toHaveLength(1);

      secrets.setApiKey('openai', 'sk-secret-never-export');
      const brief = exportSecurityArchitectureBrief({
        workspaceRootPath: vaultDir,
        config: boot.getConfig(),
        keyStatuses: secrets.getKeyStatuses(),
        auditEntries: [],
        outputsDir: paths.outputs
      });
      expect(fs.existsSync(brief.filePath)).toBe(true);
      const briefMd = fs.readFileSync(brief.filePath, 'utf8');
      expect(briefMd).toContain('AdBoard Insights — Security, Privacy & Data Governance Overview');
      expect(briefMd).not.toContain('sk-secret-never-export');
    } finally {
      ws.close();
    }
  });
});
