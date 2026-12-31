import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BootstrapStore } from '../src/main/config/bootstrap-store';
import { SecretStore, type SafeStorageLike } from '../src/main/config/secret-store';
import { WorkspaceManager } from '../src/main/storage/workspace-manager';

describe('WorkspaceManager & Stores', () => {
  let tempDir: string;
  let bootPath: string;
  let vaultA: string;
  let vaultB: string;
  let workspaceManager: WorkspaceManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-ws-test-'));
    bootPath = path.join(tempDir, 'userData', 'bootstrap.json');
    vaultA = path.join(tempDir, 'VaultA');
    vaultB = path.join(tempDir, 'VaultB');
    const boot = new BootstrapStore(bootPath);
    workspaceManager = new WorkspaceManager(boot);
  });

  afterEach(() => {
    workspaceManager.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('initializes local folder hierarchy and creates unique meeting folders', () => {
    const stats = workspaceManager.initializeWorkspace(vaultA);
    expect(stats.exists).toBe(true);
    expect(fs.existsSync(path.join(vaultA, 'workspace.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(vaultA, 'brand-kits'))).toBe(true);
    expect(fs.existsSync(path.join(vaultA, 'adboards'))).toBe(true);

    const first = workspaceManager.createMeetingWithFolder({ title: 'Oncology AdBoard' });
    const second = workspaceManager.createMeetingWithFolder({ title: 'Oncology AdBoard' });

    expect(first.meeting.folderName).not.toBe(second.meeting.folderName);
    expect(fs.existsSync(first.paths.audioSegments)).toBe(true);
    expect(fs.existsSync(first.paths.uploads)).toBe(true);
    expect(fs.existsSync(first.paths.outputs)).toBe(true);
    expect(fs.existsSync(first.paths.voiceprintsDir)).toBe(true);
    expect(fs.existsSync(first.paths.meetingJson)).toBe(true);
    expect(fs.existsSync(first.paths.voiceprintsJson)).toBe(true);

    const db = workspaceManager.getDb();
    const doc = db.upsertParticipant({
      meetingId: first.meeting.id,
      name: 'Dr. Jordan Lee',
      role: 'kol',
      speakerLabel: 'A'
    });
    db.upsertMeetingVoiceprint(first.meeting.id, {
      speakerLabel: 'A',
      participantId: doc.id,
      centroid: [0.6, 0.8],
      exemplars: [[0.6, 0.8]],
      sampleCount: 4,
      totalVoicedMs: 9200,
      isConfirmed: true
    });
    workspaceManager.writeVoiceprintsSnapshot(first.meeting);
    const vpSnapshot = JSON.parse(fs.readFileSync(first.paths.voiceprintsJson, 'utf8'));
    expect(vpSnapshot.speakers).toHaveLength(1);
    expect(vpSnapshot.speakers[0]).toMatchObject({
      speakerLabel: 'A',
      name: 'Dr. Jordan Lee',
      confirmed: true,
      clipSamples: 4
    });
  });

  it('relocates workspace cleanly to a new folder and switches vaults', () => {
    workspaceManager.initializeWorkspace(vaultA);
    const { meeting, paths } = workspaceManager.createMeetingWithFolder({
      title: 'Cardiology Panel',
      clientName: 'PharmaCorp'
    });
    fs.writeFileSync(path.join(paths.outputs, 'notes.txt'), 'client notes', 'utf8');
    workspaceManager.getDb().insertTranscriptTurn(meeting.id, {
      speakerLabel: 'A',
      text: 'Relocation verification turn.',
      startMs: 500,
      endMs: 1500,
      sourceProvider: 'deepgram'
    });

    const relocated = workspaceManager.relocateWorkspace(vaultB);
    expect(relocated.previousRootPath).toBe(path.resolve(vaultA));
    expect(relocated.stats.rootPath).toBe(path.resolve(vaultB));
    expect(relocated.stats.meetingCount).toBe(1);

    const movedTurn = workspaceManager.getDb().listTranscriptTurns(meeting.id);
    expect(movedTurn).toHaveLength(1);
    expect(movedTurn[0].text).toBe('Relocation verification turn.');
    expect(
      fs.existsSync(path.join(vaultB, 'adboards', meeting.folderName, 'outputs', 'notes.txt'))
    ).toBe(true);

    expect(() => workspaceManager.relocateWorkspace(vaultB)).toThrow();
    expect(() => workspaceManager.relocateWorkspace(path.join(vaultB, 'nested'))).toThrow();

    // Switching to fresh Vault C starts an independent vault
    const vaultC = path.join(tempDir, 'VaultC');
    const cStats = workspaceManager.switchWorkspace(vaultC);
    expect(cStats.meetingCount).toBe(0);
  });

  it('encrypts secrets via safeStorage and never writes plaintext keys when unavailable', () => {
    const mockSafeStorage: SafeStorageLike = {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(`ENC:${s}`, 'utf8'),
      decryptString: (b) => b.toString('utf8').replace(/^ENC:/, '')
    };

    const secretFile = path.join(tempDir, 'secrets.enc.json');
    const store = new SecretStore(secretFile, mockSafeStorage);
    store.setApiKey('deepgram', 'dg_secret_123');
    expect(store.getApiKey('deepgram')).toBe('dg_secret_123');
    expect(fs.readFileSync(secretFile, 'utf8')).not.toContain('dg_secret_123');

    // Unavailable encryption falls back to volatile memory only (zero plaintext on disk)
    const unencryptedFile = path.join(tempDir, 'secrets_fallback.json');
    const fallbackStore = new SecretStore(unencryptedFile);
    const res = fallbackStore.setApiKey('openai', 'sk-test-volatile');
    expect(res.storedEncrypted).toBe(false);
    expect(fallbackStore.getApiKey('openai')).toBe('sk-test-volatile');
    expect(fs.readFileSync(unencryptedFile, 'utf8')).not.toContain('sk-test-volatile');
  });
});
