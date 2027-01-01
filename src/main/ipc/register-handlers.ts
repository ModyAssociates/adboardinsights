import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
  systemPreferences,
  type BrowserWindow
} from 'electron';
import { speakerIndexToLabel } from '../../shared/format';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type {
  AppThemeMode,
  AudioClipResult,
  BatchSttProviderId,
  BootstrapConfig,
  CreateMeetingInput,
  DeckIngestProgressEvent,
  ExecutiveSummaryData,
  ExportFormat,
  LlmChatMessage,
  LlmProviderId,
  MacPermissionsStatus,
  Meeting,
  MeetingSubfolder,
  MeetingVoiceprint,
  ParticipantRole,
  ProviderTestResult,
  SavedVoiceLibraryEntry,
  SecretProviderId,
  SummaryProgressEvent,
  UploadProgressEvent,
  UpsertBrandKitInput,
  UpsertGlossaryTermInput,
  UpsertParticipantInput
} from '../../shared/types';
import type { LiveAgentEngine } from '../agent/live-agent';
import { computeTalkTimeMetrics } from '../agent/talk-time';
import { normalizeAndChunkAudio } from '../audio/audio-importer';
import {
  decodeAudioFileToPcm16k,
  pcmInt16ToWavBase64,
  readMeetingAudioPcm
} from '../audio/pcm-window-reader';
import type { BootstrapStore } from '../config/bootstrap-store';
import type { SecretStore } from '../config/secret-store';
import {
  ingestMeetingDocumentFile,
  rebuildMeetingGlossaryFromLocalData
} from '../deck/deck-ingestion';
import { buildBrandedPptxDeck } from '../deliverables/pptx-builder';
import { extractBrandKitFromPptx } from '../deliverables/pptx-theme-extractor';
import {
  exportExecutiveSummaryDocx,
  exportExecutiveSummaryMarkdown
} from '../deliverables/report-exporter';
import { generateExecutiveSummary } from '../deliverables/summary-generator';
import { getBuiltInOntologyStats } from '../glossary/biomedical-seed';
import {
  normalizeTranscriptWithGlossary,
  parseImportedGlossaryFile
} from '../glossary/glossary-engine';
import type { LicenseManager } from '../licensing/license-manager';
import { askAboutTranscript, testLlmProvider } from '../providers/llm/llm-router';
import { getAppFetch } from '../providers/http-client';
import { testDeepgramConnection, transcribeDeepgramBatch } from '../providers/stt/deepgram-stt';
import { testOpenAiSttConnection, transcribeOpenAiBatch } from '../providers/stt/openai-stt';
import type { SttRecordingManager } from '../providers/stt/stt-manager';
import {
  assertOutboundUrlAllowed,
  evaluateOutboundPolicy,
  runWithAuditContext,
  type NetworkAuditLogger
} from '../security/network-guard';
import { exportSecurityArchitectureBrief } from '../security/security-brief';
import {
  DEFAULT_UPDATES_PAGE_URL,
  checkForAppUpdates,
  getLocalUpdateInfo
} from '../updates/update-checker';
import type { AdboardDatabase, StoredMeetingVoiceprint } from '../storage/database';
import { exportMeetingTranscript } from '../storage/transcript-exporter';
import type { WorkspaceManager } from '../storage/workspace-manager';
import type { VoiceprintModelManager } from '../voiceprint/model-manager';
import type { OnnxSpeakerEmbedder } from '../voiceprint/onnx-embedder';
import {
  clusterBatchEmbeddings,
  VoiceprintRegistry
} from '../voiceprint/voiceprint-registry';

export interface HandlerDependencies {
  bootstrapStore: BootstrapStore;
  secretStore: SecretStore;
  workspaceManager: WorkspaceManager;
  sttManager: SttRecordingManager;
  liveAgent: LiveAgentEngine;
  licenseManager: LicenseManager;
  networkAuditLogger: NetworkAuditLogger;
  voiceprintModelManager: VoiceprintModelManager;
  speakerEmbedder: OnnxSpeakerEmbedder;
  getWindow: () => BrowserWindow | null;
}

function toPublicMeetingVoiceprints(rows: StoredMeetingVoiceprint[]): MeetingVoiceprint[] {
  return rows.map((r) => ({
    speakerLabel: r.speakerLabel,
    participantId: r.participantId,
    sampleCount: r.sampleCount,
    totalVoicedMs: r.totalVoicedMs,
    isConfirmed: r.isConfirmed
  }));
}

function toPublicLibraryEntries(db: AdboardDatabase): SavedVoiceLibraryEntry[] {
  return db.listVoiceLibraryEntries().map((e) => ({
    id: e.id,
    name: e.name,
    role: e.role,
    affiliation: e.affiliation,
    sampleCount: e.sampleCount,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt
  }));
}

function pickNextUnusedSpeakerLabel(db: AdboardDatabase, meetingId: string): string {
  const used = new Set<string>();
  for (const p of db.listParticipants(meetingId)) {
    if (p.speakerLabel) used.add(p.speakerLabel);
  }
  for (const t of db.listTranscriptTurns(meetingId)) {
    used.add(t.speakerLabel);
  }
  for (const vp of db.listMeetingVoiceprints(meetingId)) {
    used.add(vp.speakerLabel);
  }
  let idx = 0;
  while (true) {
    const candidate = speakerIndexToLabel(idx);
    if (!used.has(candidate)) return candidate;
    idx += 1;
  }
}

export function registerIpcHandlers(deps: HandlerDependencies): void {
  const {
    bootstrapStore,
    secretStore,
    workspaceManager,
    sttManager,
    liveAgent,
    licenseManager,
    networkAuditLogger,
    voiceprintModelManager,
    speakerEmbedder,
    getWindow
  } = deps;

  const syncAuditFilePath = () => {
    const root = workspaceManager.getRootPath();
    if (root) {
      networkAuditLogger.setAuditFilePath(path.join(root, 'network-audit.jsonl'));
    }
  };

  const enrollSpeakerFromTurnsIfMissing = async (
    meetingId: string,
    speakerLabel: string,
    participantId: string | null
  ) => {
    const db = workspaceManager.getDb();
    const meeting = db.getMeeting(meetingId);
    if (!meeting) return;

    const existingVps = db.listMeetingVoiceprints(meetingId);
    const existing = existingVps.find((v) => v.speakerLabel === speakerLabel);

    if (existing) {
      db.upsertMeetingVoiceprint(meetingId, {
        ...existing,
        participantId,
        isConfirmed: true
      });
      sttManager.syncParticipantLink(meetingId, speakerLabel, participantId);
      return;
    }

    if (!speakerEmbedder.isReady()) return;

    const paths = workspaceManager.getMeetingPaths(meeting);
    const segments = db.listAudioSegments(meetingId);
    const ringBuffer = sttManager.getRingBuffer(meetingId);
    const candidateTurns = db
      .listTranscriptTurns(meetingId)
      .filter((t) => t.speakerLabel === speakerLabel && t.endMs - t.startMs >= 1000)
      .sort((a, b) => (b.endMs - b.startMs) - (a.endMs - a.startMs))
      .slice(0, 2);

    const registry = new VoiceprintRegistry({ initialProfiles: existingVps });
    let enrolled = false;
    for (const turn of candidateTurns) {
      const pcm = await readMeetingAudioPcm({
        segments,
        uploadsDir: paths.uploads,
        startMs: turn.startMs,
        endMs: turn.endMs,
        ringBuffer
      });
      if (!pcm) continue;
      const emb = await speakerEmbedder.extractEmbedding(pcm);
      if (emb) {
        registry.enrollTurnToSpeaker(
          speakerLabel,
          emb.embedding,
          emb.voicedMs,
          participantId,
          true
        );
        sttManager.enrollProfile(
          meetingId,
          speakerLabel,
          emb.embedding,
          emb.voicedMs,
          participantId,
          true
        );
        enrolled = true;
      }
    }

    if (enrolled) {
      const profile = registry.getProfile(speakerLabel);
      if (profile) db.upsertMeetingVoiceprint(meetingId, profile);
    }
  };

  const enrollConfirmedParticipantsForActiveMeeting = async (meetingId: string) => {
    if (!meetingId || !speakerEmbedder.isReady() || !workspaceManager.isInitialized()) {
      return;
    }
    const participants = workspaceManager.getDb().listParticipants(meetingId);
    for (const p of participants) {
      if (p.speakerLabel) {
        await enrollSpeakerFromTurnsIfMissing(meetingId, p.speakerLabel, p.id);
      }
    }
  };

  const emitUploadProgress = (event: UploadProgressEvent) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.EVENT_UPLOAD_PROGRESS, event);
    }
  };

  // --- Config ---
  ipcMain.handle(IPC_CHANNELS.CONFIG_GET, () => bootstrapStore.getConfig());

  ipcMain.handle(IPC_CHANNELS.CONFIG_UPDATE, async (_e, patch: Partial<BootstrapConfig>) => {
    const updated = bootstrapStore.updateConfig(patch);
    sttManager.syncVoiceprintConfig(updated.voiceprint);
    if (patch.privacy) {
      sttManager.enforcePrivacyPolicy();
    }
    if (patch.voiceprint?.enabled === true) {
      const active = sttManager.getState();
      if (active.state !== 'idle' && active.meetingId) {
        await enrollConfirmedParticipantsForActiveMeeting(active.meetingId);
      }
    }
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.CONFIG_COMPLETE_ONBOARDING, () => {
    return bootstrapStore.completeOnboarding();
  });

  // --- Workspace ---
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PICK_FOLDER, async () => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Local Folder for AdBoard Insights',
      properties: ['openDirectory', 'createDirectory']
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return res.filePaths[0];
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_INITIALIZE, (_e, folderPath: string) => {
    const stats = workspaceManager.initializeWorkspace(folderPath);
    syncAuditFilePath();
    return stats;
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET_STATS, () => {
    return workspaceManager.getWorkspaceStats();
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_OPEN_IN_EXPLORER, async (_e, targetPath?: string) => {
    const p = targetPath || workspaceManager.getRootPath();
    if (!p) throw new Error('Workspace folder is not configured.');
    const err = await shell.openPath(p);
    if (err) throw new Error(err);
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_REVEAL_FILE, async (_e, filePath: string) => {
    if (!filePath) throw new Error('File path is missing.');
    const resolved = path.resolve(filePath);
    if (fs.existsSync(resolved)) {
      shell.showItemInFolder(resolved);
      return true;
    }
    const parent = path.dirname(resolved);
    if (fs.existsSync(parent)) {
      const err = await shell.openPath(parent);
      if (err) throw new Error(err);
      return true;
    }
    throw new Error(`Path does not exist: ${resolved}`);
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_RELOCATE, async (_e, newRootPath: string) => {
    if (sttManager.getState().state !== 'idle') {
      throw new Error('Stop the active recording before moving your workspace folder.');
    }
    const res = workspaceManager.relocateWorkspace(newRootPath);
    syncAuditFilePath();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_SWITCH, async (_e, targetRootPath: string) => {
    if (sttManager.getState().state !== 'idle') {
      throw new Error('Stop the active recording before switching workspace folders.');
    }
    const stats = workspaceManager.switchWorkspace(targetRootPath);
    syncAuditFilePath();
    return stats;
  });

  // --- Secrets (OS Keychain via safeStorage) ---
  ipcMain.handle(
    IPC_CHANNELS.SECRETS_SET_KEY,
    (_e, payload: { provider: SecretProviderId; apiKey: string }) => {
      secretStore.setApiKey(payload.provider, payload.apiKey);
      return secretStore.getKeyStatuses();
    }
  );

  ipcMain.handle(IPC_CHANNELS.SECRETS_DELETE_KEY, (_e, provider: SecretProviderId) => {
    secretStore.deleteApiKey(provider);
    return secretStore.getKeyStatuses();
  });

  ipcMain.handle(IPC_CHANNELS.SECRETS_GET_STATUSES, () => {
    return secretStore.getKeyStatuses();
  });

  // --- Provider Tests ---
  ipcMain.handle(
    IPC_CHANNELS.PROVIDERS_TEST_STT,
    async (_e, provider: BatchSttProviderId): Promise<ProviderTestResult> => {
      const apiKey = secretStore.getApiKey(provider) ?? '';
      const cfg = bootstrapStore.getConfig();
      const result =
        provider === 'deepgram'
          ? await testDeepgramConnection(apiKey)
          : await testOpenAiSttConnection(apiKey, cfg.providerSettings.openai.baseUrl);
      secretStore.recordTestResult(provider, result.ok, result.error);
      return result;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PROVIDERS_TEST_LLM,
    async (_e, provider: LlmProviderId): Promise<ProviderTestResult> => {
      const cfg = bootstrapStore.getConfig();
      return testLlmProvider(provider, cfg, secretStore);
    }
  );

  // --- Meetings ---
  ipcMain.handle(IPC_CHANNELS.MEETINGS_LIST, () => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listMeetings();
  });

  ipcMain.handle(IPC_CHANNELS.MEETINGS_GET, (_e, meetingId: string) => {
    return workspaceManager.getDb().getMeeting(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.MEETINGS_CREATE, (_e, input: CreateMeetingInput) => {
    const { meeting } = workspaceManager.createMeetingWithFolder(input);
    const built = rebuildMeetingGlossaryFromLocalData(workspaceManager, meeting.id);
    return built.meeting;
  });

  ipcMain.handle(
    IPC_CHANNELS.MEETINGS_UPDATE,
    (
      _e,
      payload: {
        meetingId: string;
        patch: Partial<{
          title: string;
          clientName: string;
          therapeuticArea: string;
          vocabulary: string[];
        }>;
      }
    ) => {
      const updated = workspaceManager.getDb().updateMeeting(payload.meetingId, payload.patch);
      if (updated) {
        if (
          payload.patch.therapeuticArea !== undefined ||
          payload.patch.vocabulary !== undefined ||
          payload.patch.title !== undefined
        ) {
          const rebuilt = rebuildMeetingGlossaryFromLocalData(
            workspaceManager,
            payload.meetingId
          );
          sttManager.refreshMeetingContext(payload.meetingId);
          return rebuilt.meeting;
        }
        workspaceManager.writeMeetingSnapshot(updated);
      }
      return updated;
    }
  );

  ipcMain.handle(IPC_CHANNELS.MEETINGS_COMPLETE, async (_e, meetingId: string) => {
    const active = sttManager.getState();
    if (active.state !== 'idle' && active.meetingId === meetingId) {
      await sttManager.stopRecording();
    }
    const db = workspaceManager.getDb();
    const updated = db.updateMeeting(meetingId, { status: 'completed' });
    if (updated) {
      workspaceManager.writeMeetingSnapshot(updated);
    }
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.MEETINGS_DELETE, async (_e, meetingId: string) => {
    const active = sttManager.getState();
    if (active.state !== 'idle' && active.meetingId === meetingId) {
      await sttManager.stopRecording();
    }
    const db = workspaceManager.getDb();
    const meeting = db.getMeeting(meetingId);
    if (!meeting) return false;
    const paths = workspaceManager.getMeetingPaths(meeting);
    const deleted = db.deleteMeeting(meetingId);
    if (deleted && fs.existsSync(paths.root)) {
      try {
        await shell.trashItem(paths.root);
      } catch {
        fs.rmSync(paths.root, { recursive: true, force: true });
      }
    }
    return deleted;
  });

  ipcMain.handle(
    IPC_CHANNELS.MEETINGS_OPEN_FOLDER,
    async (
      _e,
      payload: string | { meetingId: string; subfolder?: MeetingSubfolder }
    ) => {
      const meetingId = typeof payload === 'string' ? payload : payload.meetingId;
      const subfolder: MeetingSubfolder =
        typeof payload === 'string' ? 'root' : payload.subfolder ?? 'root';

      const meeting = workspaceManager.getDb().getMeeting(meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const paths = workspaceManager.ensureMeetingDirectories(meeting);

      let targetDir = paths.root;
      if (subfolder === 'audio') targetDir = paths.audioSegments;
      else if (subfolder === 'outputs') targetDir = paths.outputs;
      else if (subfolder === 'uploads') targetDir = paths.uploads;
      else if (subfolder === 'deck') {
        workspaceManager.writeDeckIndexSnapshot(meeting);
        targetDir = paths.deckCache;
      } else if (subfolder === 'voiceprints') {
        workspaceManager.writeVoiceprintsSnapshot(meeting);
        targetDir = paths.voiceprintsDir;
      }

      const err = await shell.openPath(targetDir);
      if (err) throw new Error(err);
      return targetDir;
    }
  );

  ipcMain.handle(IPC_CHANNELS.MEETINGS_LIST_SEGMENTS, (_e, meetingId: string) => {
    return workspaceManager.getDb().listAudioSegments(meetingId);
  });

  // --- Participants & Speaker Labeling ---
  ipcMain.handle(IPC_CHANNELS.PARTICIPANTS_LIST, (_e, meetingId: string) => {
    return workspaceManager.getDb().listParticipants(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.PARTICIPANTS_UPSERT, (_e, input: UpsertParticipantInput) => {
    const db = workspaceManager.getDb();
    const participant = db.upsertParticipant(input);
    const meeting = db.getMeeting(input.meetingId);
    if (meeting) workspaceManager.writeMeetingSnapshot(meeting);
    return participant;
  });

  ipcMain.handle(
    IPC_CHANNELS.PARTICIPANTS_ASSIGN_SPEAKER,
    async (
      _e,
      payload: {
        meetingId: string;
        speakerLabel: string;
        participantId?: string;
        newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
      }
    ) => {
      const db = workspaceManager.getDb();
      let participantId = payload.participantId;

      if (!participantId && payload.newParticipant) {
        const created = db.upsertParticipant({
          meetingId: payload.meetingId,
          name: payload.newParticipant.name,
          role: payload.newParticipant.role,
          affiliation: payload.newParticipant.affiliation,
          speakerLabel: payload.speakerLabel
        });
        participantId = created.id;
      } else if (participantId) {
        db.assignSpeakerLabelToParticipant(
          payload.meetingId,
          payload.speakerLabel,
          participantId
        );
      }

      await enrollSpeakerFromTurnsIfMissing(
        payload.meetingId,
        payload.speakerLabel,
        participantId ?? null
      );

      const meeting = db.getMeeting(payload.meetingId);
      if (meeting) workspaceManager.writeMeetingSnapshot(meeting);
      liveAgent.emitTalkTimeUpdate(payload.meetingId);

      return {
        participants: db.listParticipants(payload.meetingId),
        turns: db.listTranscriptTurns(payload.meetingId),
        voiceprints: toPublicMeetingVoiceprints(db.listMeetingVoiceprints(payload.meetingId))
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PARTICIPANTS_MERGE_SPEAKERS,
    (_e, payload: { meetingId: string; fromLabel: string; toLabel: string }) => {
      const db = workspaceManager.getDb();
      const mergedCount = db.mergeSpeakerLabels(
        payload.meetingId,
        payload.fromLabel,
        payload.toLabel
      );

      // Fuse meeting voiceprint profiles in SQLite & active recording registry
      const existingVps = db.listMeetingVoiceprints(payload.meetingId);
      const registry = new VoiceprintRegistry({ initialProfiles: existingVps });
      const mergedProfile = registry.mergeProfiles(payload.fromLabel, payload.toLabel);
      db.deleteMeetingVoiceprint(payload.meetingId, payload.fromLabel);
      if (mergedProfile) {
        db.upsertMeetingVoiceprint(payload.meetingId, mergedProfile);
      }
      sttManager.mergeRegistryProfiles(payload.meetingId, payload.fromLabel, payload.toLabel);

      const meeting = db.getMeeting(payload.meetingId);
      if (meeting) workspaceManager.writeMeetingSnapshot(meeting);
      liveAgent.emitTalkTimeUpdate(payload.meetingId);
      return {
        mergedCount,
        participants: db.listParticipants(payload.meetingId),
        turns: db.listTranscriptTurns(payload.meetingId),
        voiceprints: toPublicMeetingVoiceprints(db.listMeetingVoiceprints(payload.meetingId))
      };
    }
  );

  // --- Recording & Live PCM Audio ---
  ipcMain.handle(IPC_CHANNELS.RECORDING_START, (_e, meetingId: string) => {
    return sttManager.startRecording(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.RECORDING_PAUSE, () => {
    return sttManager.pauseRecording();
  });

  ipcMain.handle(IPC_CHANNELS.RECORDING_RESUME, () => {
    return sttManager.resumeRecording();
  });

  ipcMain.handle(IPC_CHANNELS.RECORDING_STOP, async () => {
    return sttManager.stopRecording();
  });

  ipcMain.handle(IPC_CHANNELS.RECORDING_GET_STATE, () => {
    return sttManager.getState();
  });

  ipcMain.handle(
    IPC_CHANNELS.RECORDING_CHECK_MAC_PERMISSIONS,
    async (): Promise<MacPermissionsStatus> => {
      if (process.platform !== 'darwin') {
        return {
          platform: process.platform,
          microphone: 'not-applicable',
          screenCapture: 'not-applicable'
        };
      }
      let mic = systemPreferences.getMediaAccessStatus('microphone');
      if (mic === 'not-determined') {
        const granted = await systemPreferences.askForMediaAccess('microphone');
        mic = granted ? 'granted' : 'denied';
      }
      const screen = systemPreferences.getMediaAccessStatus('screen');
      return {
        platform: process.platform,
        microphone: mic,
        screenCapture: screen
      };
    }
  );

  ipcMain.on(IPC_CHANNELS.AUDIO_PCM_CHUNK, (_e, payload: ArrayBuffer | Uint8Array) => {
    if (!payload) return;
    const buf =
      payload instanceof Uint8Array
        ? Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength)
        : Buffer.from(payload);
    sttManager.pushPcmChunk(buf);
  });

  // --- Audio File Upload & Batch Transcription ---
  ipcMain.handle(IPC_CHANNELS.UPLOAD_PICK_AUDIO_FILE, async () => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Advisory Board Recording to Transcribe',
      properties: ['openFile'],
      filters: [
        {
          name: 'Audio & Video Recordings',
          extensions: ['mp3', 'wav', 'm4a', 'mp4', 'webm', 'ogg', 'aac', 'flac', 'mov']
        }
      ]
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return res.filePaths[0];
  });

  ipcMain.handle(
    IPC_CHANNELS.UPLOAD_TRANSCRIBE_AUDIO_FILE,
    async (
      _e,
      payload: {
        filePath: string;
        title: string;
        clientName?: string;
        therapeuticArea?: string;
        vocabulary?: string[];
        provider: BatchSttProviderId;
        existingMeetingId?: string;
      }
    ): Promise<{ meeting: Meeting; turnCount: number }> => {
      if (!fs.existsSync(payload.filePath)) {
        throw new Error('Selected audio file does not exist.');
      }

      const apiKey = secretStore.getApiKey(payload.provider);
      if (!apiKey) {
        throw new Error(
          `No API key found for ${payload.provider}. Configure your key in Settings -> BYOK Providers first.`
        );
      }

      const jobId = randomUUID();
      const db = workspaceManager.getDb();
      const cfg = bootstrapStore.getConfig();

      let meeting: Meeting;
      if (payload.existingMeetingId) {
        const found = db.getMeeting(payload.existingMeetingId);
        if (!found) throw new Error('Target meeting not found.');
        meeting = found;
        db.updateMeeting(meeting.id, { status: 'processing' });
      } else {
        meeting = workspaceManager.createMeetingWithFolder({
          title: payload.title,
          clientName: payload.clientName,
          therapeuticArea: payload.therapeuticArea,
          vocabulary: payload.vocabulary,
          sourceType: 'upload',
          status: 'processing'
        }).meeting;
        meeting = rebuildMeetingGlossaryFromLocalData(workspaceManager, meeting.id).meeting;
      }

      const paths = workspaceManager.ensureMeetingDirectories(meeting);
      const chunksTempDir = path.join(paths.uploads, `_chunks_${jobId.slice(0, 8)}`);

      try {
        emitUploadProgress({
          jobId,
          meetingId: meeting.id,
          stage: 'copying',
          percent: 5,
          message: 'Copying recording into your local AdBoard folder...'
        });

        const destFileName = path.basename(payload.filePath);
        const copiedAudioPath = path.join(paths.uploads, destFileName);
        if (path.resolve(payload.filePath) !== path.resolve(copiedAudioPath)) {
          fs.copyFileSync(payload.filePath, copiedAudioPath);
        }

        emitUploadProgress({
          jobId,
          meetingId: meeting.id,
          stage: 'chunking',
          percent: 15,
          message: 'Normalizing & splitting audio with FFmpeg...'
        });

        const { chunks, totalDurationMs } = await normalizeAndChunkAudio({
          inputPath: copiedAudioPath,
          outputDir: chunksTempDir,
          chunkDurationSec: 600, // 10 min chunks
          format: 'mp3',
          onProgress: (pct, msg) => {
            emitUploadProgress({
              jobId,
              meetingId: meeting.id,
              stage: 'chunking',
              percent: 15 + Math.round(pct * 0.3),
              message: msg
            });
          }
        });

        if (chunks.length === 0) {
          throw new Error('FFmpeg produced no audio chunks from this file.');
        }

        const onSttProgress = (current: number, total: number, msg: string) => {
          const pct = 45 + Math.round((current / Math.max(1, total)) * 45);
          emitUploadProgress({
            jobId,
            meetingId: meeting.id,
            stage: 'transcribing',
            percent: pct,
            message: msg,
            currentChunk: current,
            totalChunks: total
          });
        };

        const turnsInput =
          payload.provider === 'deepgram'
            ? await transcribeDeepgramBatch({
                apiKey,
                model: cfg.providerSettings.deepgram.model,
                chunks,
                vocabulary: meeting.vocabulary,
                onProgress: onSttProgress
              })
            : await transcribeOpenAiBatch({
                apiKey,
                baseUrl: cfg.providerSettings.openai.baseUrl,
                model: cfg.providerSettings.openai.sttModel,
                chunks,
                vocabulary: meeting.vocabulary,
                onProgress: onSttProgress
              });

        let finalTurnsInput = turnsInput;

        // Apply offline ONNX voiceprint clustering across uploaded chunks when model is ready
        if (
          cfg.voiceprint?.enabled !== false &&
          speakerEmbedder.isReady() &&
          turnsInput.length > 0
        ) {
          emitUploadProgress({
            jobId,
            meetingId: meeting.id,
            stage: 'transcribing',
            percent: 91,
            message: 'Clustering KOL voiceprints locally with ONNX...'
          });

          const pcmChunks: Array<{ startMs: number; endMs: number; pcm: Int16Array }> = [];
          for (const chunk of chunks) {
            const decoded = await decodeAudioFileToPcm16k(chunk.filePath);
            if (decoded && decoded.length > 0) {
              pcmChunks.push({
                startMs: chunk.startMs,
                endMs: chunk.startMs + chunk.durationMs,
                pcm: decoded
              });
            }
          }

          const batchItems: Array<{
            id: string;
            embedding: number[] | null;
            voicedMs: number;
          }> = [];

          for (let idx = 0; idx < turnsInput.length; idx++) {
            const t = turnsInput[idx];
            const dur = t.endMs - t.startMs;
            let emb: { embedding: number[]; voicedMs: number } | null = null;
            if (dur >= 900) {
              const ownerChunk = pcmChunks.find(
                (c) => t.startMs >= c.startMs - 500 && t.startMs < c.endMs
              );
              if (ownerChunk) {
                const relStart = Math.max(0, Math.floor(((t.startMs - ownerChunk.startMs) / 1000) * 16000));
                const relEnd = Math.min(
                  ownerChunk.pcm.length,
                  Math.ceil(((t.endMs - ownerChunk.startMs) / 1000) * 16000)
                );
                if (relEnd - relStart >= 12_800) {
                  emb = await speakerEmbedder.extractEmbedding(
                    ownerChunk.pcm.subarray(relStart, relEnd)
                  );
                }
              }
            }
            batchItems.push({
              id: String(idx),
              embedding: emb?.embedding ?? null,
              voicedMs: emb?.voicedMs ?? dur
            });
          }

          const clustered = clusterBatchEmbeddings(
            batchItems,
            cfg.voiceprint?.matchThreshold ?? 0.56
          );
          if (clustered.profiles.length > 0) {
            finalTurnsInput = turnsInput.map((t, idx) => {
              const assigned = clustered.assignments.get(String(idx));
              return assigned
                ? {
                    ...t,
                    speakerLabel: assigned.speakerLabel,
                    voiceConfidence: assigned.confidence
                  }
                : t;
            });
            for (const profile of clustered.profiles) {
              db.upsertMeetingVoiceprint(meeting.id, profile);
            }
          }
        }

        emitUploadProgress({
          jobId,
          meetingId: meeting.id,
          stage: 'saving',
          percent: 95,
          message: `Saving ${finalTurnsInput.length} transcript turns locally...`
        });

        const meetingGlossary = db.listMeetingGlossary(meeting.id);
        const normalizedTurns = finalTurnsInput.map((t) => ({
          ...t,
          text: normalizeTranscriptWithGlossary(t.text, meetingGlossary)
        }));

        db.insertTranscriptTurnsBatch(meeting.id, normalizedTurns);
        const completed = db.updateMeeting(meeting.id, {
          status: 'completed',
          durationMs: totalDurationMs
        })!;
        workspaceManager.writeMeetingSnapshot(completed);

        emitUploadProgress({
          jobId,
          meetingId: meeting.id,
          stage: 'completed',
          percent: 100,
          message: `Completed! ${turnsInput.length} turns transcribed.`
        });

        return { meeting: completed, turnCount: turnsInput.length };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        db.updateMeeting(meeting.id, { status: 'draft' });
        emitUploadProgress({
          jobId,
          meetingId: meeting.id,
          stage: 'error',
          percent: 0,
          message
        });
        throw err;
      } finally {
        if (fs.existsSync(chunksTempDir)) {
          fs.rmSync(chunksTempDir, { recursive: true, force: true });
        }
      }
    }
  );

  // --- Transcript ---
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_LIST, (_e, meetingId: string) => {
    return workspaceManager.getDb().listTranscriptTurns(meetingId);
  });

  ipcMain.handle(
    IPC_CHANNELS.TRANSCRIPT_SEARCH,
    (_e, payload: { meetingId: string; query: string }) => {
      return workspaceManager.getDb().searchTranscriptTurns(payload.meetingId, payload.query);
    }
  );

  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_TOGGLE_BOOKMARK, (_e, turnId: string) => {
    return workspaceManager.getDb().toggleTurnBookmark(turnId);
  });

  ipcMain.handle(
    IPC_CHANNELS.TRANSCRIPT_UPDATE_TURN_SPEAKER,
    (_e, payload: { turnId: string; speakerLabel: string; participantId: string | null }) => {
      return workspaceManager
        .getDb()
        .updateTurnSpeaker(payload.turnId, payload.speakerLabel, payload.participantId);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.TRANSCRIPT_EXPORT,
    (_e, payload: { meetingId: string; format: ExportFormat }) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const participants = db.listParticipants(meeting.id);
      const turns = db.listTranscriptTurns(meeting.id);
      const paths = workspaceManager.ensureMeetingDirectories(meeting);

      return exportMeetingTranscript({
        meeting,
        participants,
        turns,
        outputsDir: paths.outputs,
        format: payload.format
      });
    }
  );

  // --- BYOK LLM Ask Transcript ---
  ipcMain.handle(
    IPC_CHANNELS.LLM_ASK_TRANSCRIPT,
    async (
      _e,
      payload: {
        meetingId: string;
        question: string;
        history: LlmChatMessage[];
        providerOverride?: LlmProviderId;
      }
    ) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const turns = db.listTranscriptTurns(meeting.id);
      const participants = db.listParticipants(meeting.id);
      const glossary = db.listMeetingGlossary(meeting.id);
      const slides = db.listMeetingSlides(meeting.id);
      const bundle = liveAgent.getMeetingBundle(meeting.id);
      const cfg = bootstrapStore.getConfig();

      const res = await askAboutTranscript({
        meeting,
        turns,
        participants,
        question: payload.question,
        history: payload.history,
        config: cfg,
        secretStore,
        glossary,
        slides,
        activeSlideNumber: meeting.activeSlideNumber ?? null,
        memoryAtoms: bundle.memoryAtoms,
        talkTime: bundle.talkTime,
        providerOverride: payload.providerOverride
      });

      const userTs = new Date().toISOString();
      db.appendChatMessage(meeting.id, {
        role: 'user',
        content: payload.question.trim(),
        timestamp: userTs
      });
      db.appendChatMessage(meeting.id, {
        role: 'assistant',
        content: res.reply,
        timestamp: new Date(Date.parse(userTs) + 1).toISOString(),
        provider: res.provider,
        model: res.model
      });

      return res;
    }
  );

  ipcMain.handle(IPC_CHANNELS.LLM_LIST_CHAT, (_e, meetingId: string) => {
    return workspaceManager.getDb().listChatMessages(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.LLM_CLEAR_CHAT, (_e, meetingId: string) => {
    workspaceManager.getDb().clearChatMessages(meetingId);
    return true;
  });

  // --- Phase 2: Local ONNX Voiceprints & Audio Clip Playback ---
  ipcMain.handle(IPC_CHANNELS.VOICEPRINT_GET_STATUS, () => {
    return voiceprintModelManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.VOICEPRINT_DOWNLOAD_MODEL, async () => {
    const status = await voiceprintModelManager.ensureDownloaded((progress) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_VOICEPRINT_DOWNLOAD, progress);
      }
    });
    if (status.ready) {
      const currentVp = bootstrapStore.getConfig().voiceprint;
      if (!currentVp?.enabled) {
        const updated = bootstrapStore.updateConfig({
          voiceprint: {
            enabled: true,
            matchThreshold: currentVp?.matchThreshold ?? 0.56,
            autoEnrollFromLibrary: currentVp?.autoEnrollFromLibrary ?? true
          }
        });
        sttManager.syncVoiceprintConfig(updated.voiceprint);
      }
      await speakerEmbedder.warmUp().catch(() => undefined);
      const active = sttManager.getState();
      if (active.state !== 'idle' && active.meetingId) {
        await enrollConfirmedParticipantsForActiveMeeting(active.meetingId);
      }
    }
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.VOICEPRINT_LIST_MEETING, (_e, meetingId: string) => {
    return toPublicMeetingVoiceprints(
      workspaceManager.getDb().listMeetingVoiceprints(meetingId)
    );
  });

  ipcMain.handle(
    IPC_CHANNELS.AUDIO_GET_CLIP,
    async (
      _e,
      payload: { meetingId: string; startMs: number; endMs: number }
    ): Promise<AudioClipResult> => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');

      const paths = workspaceManager.getMeetingPaths(meeting);
      const segments = db.listAudioSegments(meeting.id);
      const ringBuffer = sttManager.getRingBuffer(meeting.id);

      const clipStart = Math.max(0, payload.startMs - 250);
      const clipEnd = Math.min(
        Math.max(payload.startMs + 2500, payload.endMs + 250),
        payload.startMs + 8500
      );

      const pcm = await readMeetingAudioPcm({
        segments,
        uploadsDir: paths.uploads,
        startMs: clipStart,
        endMs: clipEnd,
        ringBuffer
      });

      if (!pcm || pcm.length < 800) {
        throw new Error('Audio clip is unavailable for this turn.');
      }

      return {
        wavBase64: pcmInt16ToWavBase64(pcm, 16000),
        durationMs: Math.round((pcm.length / 16000) * 1000)
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.VOICEPRINT_SPLIT_TURN_SPEAKER,
    async (
      _e,
      payload: {
        meetingId: string;
        turnId: string;
        participantId?: string;
        newParticipant?: { name: string; role: ParticipantRole; affiliation?: string };
      }
    ) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');

      const allTurns = db.listTranscriptTurns(payload.meetingId);
      const targetTurn = allTurns.find((t) => t.id === payload.turnId);
      if (!targetTurn) throw new Error('Transcript turn not found.');

      let targetParticipantId: string | null = null;
      let targetLabel = targetTurn.speakerLabel;

      if (payload.participantId) {
        const existing = db
          .listParticipants(payload.meetingId)
          .find((p) => p.id === payload.participantId);
        if (!existing) throw new Error('Participant not found.');
        targetParticipantId = existing.id;
        if (existing.speakerLabel) {
          targetLabel = existing.speakerLabel;
        } else {
          targetLabel = pickNextUnusedSpeakerLabel(db, payload.meetingId);
          db.upsertParticipant({
            id: existing.id,
            meetingId: payload.meetingId,
            name: existing.name,
            role: existing.role,
            affiliation: existing.affiliation,
            speakerLabel: targetLabel
          });
        }
      } else if (payload.newParticipant) {
        targetLabel = pickNextUnusedSpeakerLabel(db, payload.meetingId);
        const created = db.upsertParticipant({
          meetingId: payload.meetingId,
          name: payload.newParticipant.name,
          role: payload.newParticipant.role,
          affiliation: payload.newParticipant.affiliation,
          speakerLabel: targetLabel
        });
        targetParticipantId = created.id;
      }

      db.updateTurnSpeaker(payload.turnId, targetLabel, targetParticipantId);

      // Extract & enroll this turn's voiceprint directly into targetLabel
      if (speakerEmbedder.isReady()) {
        const paths = workspaceManager.getMeetingPaths(meeting);
        const pcm = await readMeetingAudioPcm({
          segments: db.listAudioSegments(payload.meetingId),
          uploadsDir: paths.uploads,
          startMs: Math.max(0, targetTurn.startMs - 150),
          endMs: targetTurn.endMs + 150,
          ringBuffer: sttManager.getRingBuffer(payload.meetingId)
        });
        if (pcm) {
          const emb = await speakerEmbedder.extractEmbedding(pcm);
          if (emb) {
            const registry = new VoiceprintRegistry({
              initialProfiles: db.listMeetingVoiceprints(payload.meetingId)
            });
            const updatedProfile = registry.enrollTurnToSpeaker(
              targetLabel,
              emb.embedding,
              emb.voicedMs,
              targetParticipantId,
              true
            );
            if (updatedProfile) {
              db.upsertMeetingVoiceprint(payload.meetingId, updatedProfile);
            }
            sttManager.enrollProfile(
              payload.meetingId,
              targetLabel,
              emb.embedding,
              emb.voicedMs,
              targetParticipantId,
              true
            );
          }
        }
      }

      workspaceManager.writeMeetingSnapshot(meeting);
      liveAgent.emitTalkTimeUpdate(payload.meetingId);
      return {
        targetLabel,
        participants: db.listParticipants(payload.meetingId),
        turns: db.listTranscriptTurns(payload.meetingId),
        voiceprints: toPublicMeetingVoiceprints(db.listMeetingVoiceprints(payload.meetingId))
      };
    }
  );

  ipcMain.handle(IPC_CHANNELS.VOICEPRINT_REMATCH_MEETING, async (_e, meetingId: string) => {
    if (!speakerEmbedder.isReady()) {
      throw new Error('Download the local voiceprint model first before re-matching.');
    }

    const db = workspaceManager.getDb();
    const meeting = db.getMeeting(meetingId);
    if (!meeting) throw new Error('Meeting not found.');

    const cfg = bootstrapStore.getConfig();
    const threshold = cfg.voiceprint?.matchThreshold ?? 0.56;
    const paths = workspaceManager.getMeetingPaths(meeting);
    const segments = db.listAudioSegments(meetingId);
    const turns = db.listTranscriptTurns(meetingId);
    const existingVps = db.listMeetingVoiceprints(meetingId);
    const confirmedVps = existingVps.filter((v) => v.isConfirmed);

    let updatedCount = 0;

    if (confirmedVps.length > 0) {
      const registry = new VoiceprintRegistry({
        initialProfiles: existingVps,
        matchThreshold: threshold
      });
      const updates: Array<{
        turnId: string;
        speakerLabel: string;
        participantId: string | null;
        voiceConfidence: number;
      }> = [];

      for (const turn of turns) {
        if (turn.endMs - turn.startMs < 1100) continue;
        const pcm = await readMeetingAudioPcm({
          segments,
          uploadsDir: paths.uploads,
          startMs: Math.max(0, turn.startMs - 100),
          endMs: turn.endMs + 100,
          ringBuffer: sttManager.getRingBuffer(meetingId)
        });
        if (!pcm) continue;
        const emb = await speakerEmbedder.extractEmbedding(pcm);
        if (!emb) continue;

        const match = registry.matchAgainstConfirmed(emb.embedding);
        if (
          match &&
          (match.profile.speakerLabel !== turn.speakerLabel ||
            match.profile.participantId !== turn.participantId)
        ) {
          updates.push({
            turnId: turn.id,
            speakerLabel: match.profile.speakerLabel,
            participantId: match.profile.participantId,
            voiceConfidence: match.confidence
          });
        }
      }

      updatedCount = db.bulkReassignTurnSpeakers(meetingId, updates);
    } else {
      // No confirmed labels yet — run full agglomerative voiceprint clustering over all turns
      const batchItems: Array<{ id: string; embedding: number[] | null; voicedMs: number }> =
        [];
      for (const turn of turns) {
        let emb: { embedding: number[]; voicedMs: number } | null = null;
        if (turn.endMs - turn.startMs >= 1000) {
          const pcm = await readMeetingAudioPcm({
            segments,
            uploadsDir: paths.uploads,
            startMs: Math.max(0, turn.startMs - 100),
            endMs: turn.endMs + 100,
            ringBuffer: sttManager.getRingBuffer(meetingId)
          });
          if (pcm) emb = await speakerEmbedder.extractEmbedding(pcm);
        }
        batchItems.push({
          id: turn.id,
          embedding: emb?.embedding ?? null,
          voicedMs: emb?.voicedMs ?? Math.max(0, turn.endMs - turn.startMs)
        });
      }

      const clustered = clusterBatchEmbeddings(batchItems, threshold);
      const participantByLabel = new Map(
        db
          .listParticipants(meetingId)
          .filter((p) => p.speakerLabel)
          .map((p) => [p.speakerLabel!, p.id])
      );

      const updates: Array<{
        turnId: string;
        speakerLabel: string;
        participantId: string | null;
        voiceConfidence: number;
      }> = [];

      for (const turn of turns) {
        const assigned = clustered.assignments.get(turn.id);
        if (!assigned) continue;
        const pid = participantByLabel.get(assigned.speakerLabel) ?? null;
        if (
          assigned.speakerLabel !== turn.speakerLabel ||
          pid !== turn.participantId
        ) {
          updates.push({
            turnId: turn.id,
            speakerLabel: assigned.speakerLabel,
            participantId: pid,
            voiceConfidence: assigned.confidence
          });
        }
      }

      updatedCount = db.bulkReassignTurnSpeakers(meetingId, updates);
      for (const profile of clustered.profiles) {
        const pid = participantByLabel.get(profile.speakerLabel) ?? null;
        db.upsertMeetingVoiceprint(meetingId, {
          ...profile,
          participantId: pid,
          isConfirmed: Boolean(pid)
        });
      }
    }

    workspaceManager.writeMeetingSnapshot(meeting);
    sttManager.reloadActiveRegistry(meetingId);
    liveAgent.emitTalkTimeUpdate(meetingId);
    return {
      updatedCount,
      participants: db.listParticipants(meetingId),
      turns: db.listTranscriptTurns(meetingId),
      voiceprints: toPublicMeetingVoiceprints(db.listMeetingVoiceprints(meetingId))
    };
  });

  ipcMain.handle(IPC_CHANNELS.VOICEPRINT_LIBRARY_LIST, () => {
    if (!workspaceManager.isInitialized()) return [];
    return toPublicLibraryEntries(workspaceManager.getDb());
  });

  ipcMain.handle(
    IPC_CHANNELS.VOICEPRINT_LIBRARY_SAVE,
    async (
      _e,
      payload: {
        meetingId: string;
        speakerLabel: string;
        name: string;
        role: ParticipantRole;
        affiliation?: string;
      }
    ) => {
      const db = workspaceManager.getDb();
      let vp = db
        .listMeetingVoiceprints(payload.meetingId)
        .find((v) => v.speakerLabel === payload.speakerLabel);

      if (!vp && speakerEmbedder.isReady()) {
        await enrollSpeakerFromTurnsIfMissing(
          payload.meetingId,
          payload.speakerLabel,
          null
        );
        vp = db
          .listMeetingVoiceprints(payload.meetingId)
          .find((v) => v.speakerLabel === payload.speakerLabel);
      }

      if (!vp) {
        throw new Error(
          'No voiceprint sample captured yet for this speaker. Ensure voiceprint model is downloaded and speaker has >= 1.5s of speech.'
        );
      }

      db.saveVoiceLibraryEntry({
        name: payload.name,
        role: payload.role,
        affiliation: payload.affiliation,
        centroid: vp.centroid,
        exemplars: vp.exemplars,
        sampleCount: vp.sampleCount
      });

      return toPublicLibraryEntries(db);
    }
  );

  ipcMain.handle(IPC_CHANNELS.VOICEPRINT_LIBRARY_DELETE, (_e, id: string) => {
    const db = workspaceManager.getDb();
    db.deleteVoiceLibraryEntry(id);
    return toPublicLibraryEntries(db);
  });

  // --- Phase 3: AdBoard Deck Ingestion, Live Slide Tracking & 3-Layer Glossary ---
  ipcMain.handle(
    IPC_CHANNELS.DECK_PICK_FILE,
    async (_e, kind: 'deck' | 'reference' = 'deck') => {
      const win = getWindow();
      const opts: Electron.OpenDialogOptions = {
        title:
          kind === 'deck'
            ? 'Select AdBoard Slide Deck (.pptx or .pdf)'
            : 'Select Reference Document (.pdf, .docx, .txt)',
        properties: ['openFile'],
        filters:
          kind === 'deck'
            ? [{ name: 'Slide Decks (PowerPoint / PDF)', extensions: ['pptx', 'pdf'] }]
            : [{ name: 'Documents (PDF / Word / Text)', extensions: ['pdf', 'docx', 'txt', 'md'] }]
      };
      const res = win
        ? await dialog.showOpenDialog(win, opts)
        : await dialog.showOpenDialog(opts);
      if (res.canceled || res.filePaths.length === 0) return null;
      return res.filePaths[0];
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.DECK_INGEST_FILE,
    async (
      _e,
      payload: { meetingId: string; filePath: string; kind: 'deck' | 'reference' }
    ) => {
      const emitDeckProgress = (event: DeckIngestProgressEvent) => {
        const win = getWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send(IPC_CHANNELS.EVENT_DECK_PROGRESS, event);
        }
      };

      const result = await ingestMeetingDocumentFile({
        workspaceManager,
        bootstrapStore,
        secretStore,
        meetingId: payload.meetingId,
        filePath: payload.filePath,
        kind: payload.kind,
        onProgress: emitDeckProgress
      });

      sttManager.refreshMeetingContext(payload.meetingId);
      return result;
    }
  );

  ipcMain.handle(IPC_CHANNELS.DECK_LIST_SLIDES, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listMeetingSlides(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.DECK_LIST_DOCUMENTS, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listMeetingDocuments(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.DECK_DELETE_DOCUMENT, (_e, docId: string) => {
    const db = workspaceManager.getDb();
    const res = db.deleteMeetingDocument(docId);
    if (res.deleted && res.meetingId) {
      const root = workspaceManager.getRootPath();
      if (res.storedPath && root) {
        const rel = path.relative(path.resolve(root), path.resolve(res.storedPath));
        if (
          rel &&
          !rel.startsWith('..') &&
          !path.isAbsolute(rel) &&
          fs.existsSync(res.storedPath)
        ) {
          fs.rmSync(res.storedPath, { force: true });
        }
      }
      rebuildMeetingGlossaryFromLocalData(workspaceManager, res.meetingId);
      sttManager.refreshMeetingContext(res.meetingId);
    }
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.DECK_GET_SLIDE_IMAGE, (_e, filePath: string) => {
    if (!filePath || !workspaceManager.isInitialized()) return null;
    const root = workspaceManager.getRootPath();
    if (!root) return null;
    const resolved = path.resolve(filePath);
    const rel = path.relative(path.resolve(root), resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(resolved)) {
      return null;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/jpeg';
    return `data:${mime};base64,${fs.readFileSync(resolved).toString('base64')}`;
  });

  ipcMain.handle(IPC_CHANNELS.DECK_READ_DOCUMENT_BYTES, (_e, filePath: string) => {
    if (!filePath || !workspaceManager.isInitialized()) return null;
    const root = workspaceManager.getRootPath();
    if (!root) return null;
    const resolved = path.resolve(filePath);
    const rel = path.relative(path.resolve(root), resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(resolved)) {
      return null;
    }
    return new Uint8Array(fs.readFileSync(resolved));
  });

  ipcMain.handle(
    IPC_CHANNELS.DECK_SAVE_SLIDE_IMAGES,
    (
      _e,
      payload: {
        meetingId: string;
        images: Array<{ slideNumber: number; dataUrl: string }>;
      }
    ) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const paths = workspaceManager.ensureMeetingDirectories(meeting);

      for (const item of payload.images) {
        const m = item.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
        if (!m) continue;
        const ext = m[1] === 'png' ? '.png' : m[1] === 'webp' ? '.webp' : '.jpg';
        const outPath = path.join(
          paths.deckCache,
          `slide-${String(item.slideNumber).padStart(3, '0')}${ext}`
        );
        fs.writeFileSync(outPath, Buffer.from(m[2], 'base64'));
        db.updateSlideImagePath(meeting.id, item.slideNumber, outPath);
      }

      workspaceManager.writeDeckIndexSnapshot(meeting);
      return db.listMeetingSlides(meeting.id);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.DECK_SET_ACTIVE_SLIDE,
    (_e, payload: { meetingId: string; slideNumber: number | null }) => {
      sttManager.setActiveSlide(payload.meetingId, payload.slideNumber);
      return workspaceManager.getDb().getMeeting(payload.meetingId);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.DECK_SET_AUTO_FOLLOW,
    (_e, payload: { meetingId: string; enabled: boolean }) => {
      sttManager.setAutoFollowSlides(payload.meetingId, payload.enabled);
      return payload.enabled;
    }
  );

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_LIST_MEETING, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listMeetingGlossary(meetingId);
  });

  ipcMain.handle(
    IPC_CHANNELS.GLOSSARY_UPSERT_MEETING,
    (_e, payload: { meetingId: string; entry: UpsertGlossaryTermInput }) => {
      const db = workspaceManager.getDb();
      const term = db.upsertMeetingGlossaryTerm(payload.meetingId, {
        ...payload.entry,
        source: payload.entry.source ?? 'manual'
      });
      const rebuilt = rebuildMeetingGlossaryFromLocalData(
        workspaceManager,
        payload.meetingId
      );
      sttManager.refreshMeetingContext(payload.meetingId);
      return {
        term,
        glossary: rebuilt.glossary,
        meeting: rebuilt.meeting
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.GLOSSARY_DELETE_MEETING,
    (_e, payload: { meetingId: string; termId: string }) => {
      const db = workspaceManager.getDb();
      db.deleteMeetingGlossaryTerm(payload.termId);
      const rebuilt = rebuildMeetingGlossaryFromLocalData(
        workspaceManager,
        payload.meetingId
      );
      sttManager.refreshMeetingContext(payload.meetingId);
      return rebuilt;
    }
  );

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_REBUILD_MEETING, (_e, meetingId: string) => {
    const rebuilt = rebuildMeetingGlossaryFromLocalData(workspaceManager, meetingId);
    sttManager.refreshMeetingContext(meetingId);
    return rebuilt;
  });

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_LIST_AGENCY, () => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listAgencyGlossary();
  });

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_UPSERT_AGENCY, (_e, entry: UpsertGlossaryTermInput) => {
    const db = workspaceManager.getDb();
    db.upsertAgencyGlossaryTerm(entry);
    workspaceManager.writeAgencyGlossarySnapshot();
    return db.listAgencyGlossary();
  });

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_DELETE_AGENCY, (_e, id: string) => {
    const db = workspaceManager.getDb();
    db.deleteAgencyGlossaryTerm(id);
    workspaceManager.writeAgencyGlossarySnapshot();
    return db.listAgencyGlossary();
  });

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_IMPORT_AGENCY, async () => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Import Agency Glossary (CSV or JSON)',
      properties: ['openFile'],
      filters: [{ name: 'Glossary Files (CSV / JSON)', extensions: ['csv', 'json'] }]
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, importedCount: 0, terms: workspaceManager.getDb().listAgencyGlossary() };
    }

    const parsed = parseImportedGlossaryFile(res.filePaths[0]);
    const db = workspaceManager.getDb();
    for (const item of parsed) {
      db.upsertAgencyGlossaryTerm(item);
    }
    workspaceManager.writeAgencyGlossarySnapshot();
    return {
      canceled: false,
      importedCount: parsed.length,
      terms: db.listAgencyGlossary()
    };
  });

  ipcMain.handle(IPC_CHANNELS.GLOSSARY_ONTOLOGY_STATS, () => {
    return getBuiltInOntologyStats();
  });

  // --- Phase 4: Live AI Agent Sidebar (Copilot) & Talk-Time Balance ---
  ipcMain.handle(IPC_CHANNELS.AGENT_GET_STATE, (_e, meetingId: string) => {
    return liveAgent.getMeetingBundle(meetingId);
  });

  ipcMain.handle(
    IPC_CHANNELS.AGENT_ANALYZE_NOW,
    async (
      _e,
      payload: string | { meetingId: string; providerOverride?: LlmProviderId }
    ) => {
      const meetingId = typeof payload === 'string' ? payload : payload.meetingId;
      const providerOverride =
        typeof payload === 'string' ? undefined : payload.providerOverride;
      return liveAgent.analyzeNow(meetingId, { force: true, providerOverride });
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.AGENT_RESET_AND_REANALYZE,
    async (
      _e,
      payload: string | { meetingId: string; providerOverride?: LlmProviderId }
    ) => {
      const meetingId = typeof payload === 'string' ? payload : payload.meetingId;
      const providerOverride =
        typeof payload === 'string' ? undefined : payload.providerOverride;
      return liveAgent.resetAndReanalyze(meetingId, providerOverride);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.AGENT_DISMISS_INSIGHT,
    (_e, payload: { meetingId: string; insightId: string }) => {
      const db = workspaceManager.getDb();
      db.dismissInsight(payload.insightId);
      const meeting = db.getMeeting(payload.meetingId);
      if (meeting) workspaceManager.writeAgentInsightsSnapshot(meeting);
      return liveAgent.getMeetingBundle(payload.meetingId);
    }
  );

  ipcMain.handle(IPC_CHANNELS.AGENT_RESTORE_INSIGHTS, (_e, meetingId: string) => {
    const db = workspaceManager.getDb();
    db.restoreDismissedInsights(meetingId);
    const meeting = db.getMeeting(meetingId);
    if (meeting) workspaceManager.writeAgentInsightsSnapshot(meeting);
    return liveAgent.getMeetingBundle(meetingId);
  });

  // --- Phase 5: Executive Summary Studio, Branded PPTX Deliverables & Offline Licensing ---
  ipcMain.handle(IPC_CHANNELS.SUMMARY_GET, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized()) return null;
    return workspaceManager.getDb().getMeetingSummary(meetingId);
  });

  ipcMain.handle(
    IPC_CHANNELS.SUMMARY_GENERATE,
    async (
      _e,
      payload: {
        meetingId: string;
        anonymizeKols?: boolean;
        providerOverride?: LlmProviderId;
      }
    ) => {
      const emitSummaryProgress = (event: SummaryProgressEvent) => {
        const win = getWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send(IPC_CHANNELS.EVENT_SUMMARY_PROGRESS, event);
        }
      };

      return generateExecutiveSummary({
        workspaceManager,
        bootstrapStore,
        secretStore,
        meetingId: payload.meetingId,
        anonymizeKols: payload.anonymizeKols,
        providerOverride: payload.providerOverride,
        onProgress: emitSummaryProgress
      });
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SUMMARY_SAVE,
    (
      _e,
      payload: {
        meetingId: string;
        summary: ExecutiveSummaryData;
        anonymizeKols: boolean;
      }
    ) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const stored = db.upsertMeetingSummary(
        payload.meetingId,
        payload.summary,
        payload.anonymizeKols
      );
      workspaceManager.writeMeetingSummarySnapshot(meeting, stored);
      return stored;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SUMMARY_EXPORT_REPORT,
    async (
      _e,
      payload: {
        meetingId: string;
        format: 'docx' | 'md';
        anonymizeKols: boolean;
      }
    ) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const stored = db.getMeetingSummary(payload.meetingId);
      if (!stored) {
        throw new Error('Generate an Executive Summary first before exporting.');
      }
      const participants = db.listParticipants(meeting.id);
      const paths = workspaceManager.ensureMeetingDirectories(meeting);

      const exported =
        payload.format === 'docx'
          ? await exportExecutiveSummaryDocx({
              meeting,
              summary: stored.summary,
              participants,
              anonymizeKols: payload.anonymizeKols,
              outputsDir: paths.outputs
            })
          : exportExecutiveSummaryMarkdown({
              meeting,
              summary: stored.summary,
              participants,
              anonymizeKols: payload.anonymizeKols,
              outputsDir: paths.outputs
            });

      const record = db.insertDeliverableExport({
        meetingId: meeting.id,
        kind: payload.format,
        fileName: exported.fileName,
        filePath: exported.filePath,
        brandKitName: '',
        anonymized: payload.anonymizeKols
      });

      return { ...exported, record };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.DECK_EXPORT_PPTX,
    async (
      _e,
      payload: {
        meetingId: string;
        brandKitId: string;
        anonymizeKols: boolean;
        includeTalkTimeChart?: boolean;
        includeSlideVisuals?: boolean;
        includeQuotesAppendix?: boolean;
      }
    ) => {
      const db = workspaceManager.getDb();
      const meeting = db.getMeeting(payload.meetingId);
      if (!meeting) throw new Error('Meeting not found.');
      const stored = db.getMeetingSummary(meeting.id);
      if (!stored) {
        throw new Error('Generate an Executive Summary first before building a PPTX deck.');
      }

      const kits = db.listBrandKits();
      const kit =
        kits.find((k) => k.id === payload.brandKitId) ??
        kits.find((k) => k.isDefault) ??
        kits[0];
      if (!kit) throw new Error('No Brand Kit available.');

      const participants = db.listParticipants(meeting.id);
      const turns = db.listTranscriptTurns(meeting.id);
      const slides = db.listMeetingSlides(meeting.id);
      const cfg = bootstrapStore.getConfig();
      const talkTime = computeTalkTimeMetrics(turns, participants, {
        dominanceThresholdPct: cfg.agent?.dominanceThresholdPct ?? 60
      });
      const paths = workspaceManager.ensureMeetingDirectories(meeting);

      const built = await buildBrandedPptxDeck({
        meeting,
        participants,
        turns,
        summary: stored.summary,
        brandKit: kit,
        slides,
        talkTime,
        outputsDir: paths.outputs,
        anonymizeKols: payload.anonymizeKols,
        includeTalkTimeChart: payload.includeTalkTimeChart,
        includeSlideVisuals: payload.includeSlideVisuals,
        includeQuotesAppendix: payload.includeQuotesAppendix
      });

      const record = db.insertDeliverableExport({
        meetingId: meeting.id,
        kind: 'pptx',
        fileName: built.fileName,
        filePath: built.filePath,
        brandKitName: kit.name,
        anonymized: payload.anonymizeKols
      });

      return { ...built, record };
    }
  );

  ipcMain.handle(IPC_CHANNELS.DELIVERABLES_LIST, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listDeliverableExports(meetingId);
  });

  ipcMain.handle(IPC_CHANNELS.DELIVERABLES_OPEN_FILE, async (_e, filePath: string) => {
    if (!filePath || !workspaceManager.isInitialized()) return false;
    const root = workspaceManager.getRootPath();
    if (!root) return false;
    const resolved = path.resolve(filePath);
    const rel = path.relative(path.resolve(root), resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(resolved)) {
      throw new Error('Deliverable file was not found in your local workspace.');
    }
    const err = await shell.openPath(resolved);
    if (err) throw new Error(err);
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.BRAND_KITS_LIST, () => {
    if (!workspaceManager.isInitialized()) return [];
    return workspaceManager.getDb().listBrandKits();
  });

  ipcMain.handle(IPC_CHANNELS.BRAND_KITS_UPSERT, (_e, input: UpsertBrandKitInput) => {
    const db = workspaceManager.getDb();
    db.upsertBrandKit(input);
    workspaceManager.writeBrandKitsSnapshot();
    return db.listBrandKits();
  });

  ipcMain.handle(IPC_CHANNELS.BRAND_KITS_DELETE, (_e, id: string) => {
    const db = workspaceManager.getDb();
    db.deleteBrandKit(id);
    workspaceManager.writeBrandKitsSnapshot();
    return db.listBrandKits();
  });

  ipcMain.handle(IPC_CHANNELS.BRAND_KITS_PICK_LOGO, async () => {
    if (!workspaceManager.isInitialized()) {
      throw new Error('Configure your workspace folder first.');
    }
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Agency or Client Logo (.png / .jpg)',
      properties: ['openFile'],
      filters: [{ name: 'Image Files', extensions: ['png', 'jpg', 'jpeg'] }]
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;

    const srcPath = res.filePaths[0];
    const logosDir = workspaceManager.getBrandKitsLogosDir();
    const safeName = `${Date.now()}_${path.basename(srcPath).replace(/[^a-zA-Z0-9._-]+/g, '_')}`;
    const destPath = path.join(logosDir, safeName);
    fs.copyFileSync(srcPath, destPath);
    return destPath;
  });

  ipcMain.handle(
    IPC_CHANNELS.BRAND_KITS_EXTRACT_FROM_PPTX,
    async (_e, payload?: { filePath?: string; meetingId?: string }) => {
      let targetPath = payload?.filePath?.trim() || '';
      let fallbackName: string | undefined;
      let clientName: string | undefined;

      if (!targetPath && payload?.meetingId && workspaceManager.isInitialized()) {
        const db = workspaceManager.getDb();
        const meeting = db.getMeeting(payload.meetingId);
        const docs = db.listMeetingDocuments(payload.meetingId);
        const deckDoc =
          docs.find((d) => d.kind === 'deck' && d.fileType === 'pptx') ??
          docs.find((d) => d.fileType === 'pptx');
        if (deckDoc && fs.existsSync(deckDoc.storedPath)) {
          targetPath = deckDoc.storedPath;
          clientName = meeting?.clientName || undefined;
          fallbackName = meeting?.clientName || meeting?.title || undefined;
        }
      }

      if (!targetPath) {
        const win = getWindow();
        const opts: Electron.OpenDialogOptions = {
          title: 'Select PowerPoint Deck (.pptx) to Extract Brand Theme',
          properties: ['openFile'],
          filters: [{ name: 'PowerPoint Deck', extensions: ['pptx'] }]
        };
        const res = win
          ? await dialog.showOpenDialog(win, opts)
          : await dialog.showOpenDialog(opts);
        if (res.canceled || res.filePaths.length === 0) {
          return { canceled: true };
        }
        targetPath = res.filePaths[0];
      }

      const draft = await extractBrandKitFromPptx(targetPath, {
        fallbackName,
        clientName
      });
      return {
        canceled: false,
        draft,
        sourceFileName: path.basename(targetPath)
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_SYNC_THEME,
    (_e, payload: { theme: AppThemeMode; isDark: boolean }) => {
      nativeTheme.themeSource = payload.theme;
      const win = getWindow();
      if (win && !win.isDestroyed() && process.platform === 'win32') {
        try {
          win.setTitleBarOverlay?.({
            color: payload.isDark ? '#0F172A' : '#F1F5F9',
            symbolColor: payload.isDark ? '#CBD5E1' : '#334155',
            height: 34
          });
        } catch {
          // Safe no-op on platforms/builds without titleBarOverlay
        }
      }
      return true;
    }
  );

  ipcMain.handle(IPC_CHANNELS.LICENSE_GET_STATUS, () => {
    return licenseManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.LICENSE_ACTIVATE, (_e, licenseKey: string) => {
    return licenseManager.activate(licenseKey);
  });

  ipcMain.handle(IPC_CHANNELS.LICENSE_CLEAR, () => {
    return licenseManager.clear();
  });

  // --- Phase 6: Enterprise Security & Privacy Controls ---
  ipcMain.handle(IPC_CHANNELS.PRIVACY_LIST_AUDIT, () => {
    return networkAuditLogger.list(200);
  });

  ipcMain.handle(IPC_CHANNELS.PRIVACY_CLEAR_AUDIT, () => {
    networkAuditLogger.clear();
    return [];
  });

  ipcMain.handle(
    IPC_CHANNELS.PRIVACY_EXPORT_SECURITY_BRIEF,
    (_e, payload?: { meetingId?: string }) => {
      if (!workspaceManager.isInitialized()) {
        throw new Error('Configure your workspace folder first.');
      }
      const rootPath = workspaceManager.getRootPath()!;
      const db = workspaceManager.getDb();
      const meeting = payload?.meetingId ? db.getMeeting(payload.meetingId) : null;
      const outputsDir = meeting
        ? workspaceManager.ensureMeetingDirectories(meeting).outputs
        : rootPath;

      return exportSecurityArchitectureBrief({
        workspaceRootPath: rootPath,
        config: bootstrapStore.getConfig(),
        keyStatuses: secretStore.getKeyStatuses(),
        auditEntries: networkAuditLogger.list(500),
        outputsDir
      });
    }
  );

  ipcMain.handle(IPC_CHANNELS.PRIVACY_GET_MEETING_AUDIO_STATS, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized() || !meetingId) {
      return {
        meetingId: meetingId || '',
        audioBytes: 0,
        audioFileCount: 0,
        oldestAudioAt: null
      };
    }
    const meeting = workspaceManager.getDb().getMeeting(meetingId);
    if (!meeting) {
      return {
        meetingId,
        audioBytes: 0,
        audioFileCount: 0,
        oldestAudioAt: null
      };
    }
    return workspaceManager.getMeetingAudioStats(meeting);
  });

  ipcMain.handle(IPC_CHANNELS.PRIVACY_PURGE_MEETING_AUDIO, (_e, meetingId: string) => {
    if (!workspaceManager.isInitialized()) {
      throw new Error('Workspace folder is not configured.');
    }
    const recState = sttManager.getState();
    if (recState.state !== 'idle' && recState.meetingId === meetingId) {
      throw new Error('Stop the active recording before deleting raw audio for this Advisory Board.');
    }
    const meeting = workspaceManager.getDb().getMeeting(meetingId);
    if (!meeting) throw new Error('Meeting not found.');
    return workspaceManager.purgeMeetingAudio(meeting);
  });

  ipcMain.handle(IPC_CHANNELS.PRIVACY_CLEAR_ALL_VOICEPRINTS, () => {
    if (!workspaceManager.isInitialized()) {
      throw new Error('Workspace folder is not configured.');
    }
    if (sttManager.getState().state !== 'idle') {
      throw new Error('Stop the active recording before clearing saved voiceprints.');
    }
    const db = workspaceManager.getDb();
    const res = db.clearAllVoiceprints();
    for (const m of db.listMeetings()) {
      const mPaths = workspaceManager.getMeetingPaths(m);
      if (fs.existsSync(mPaths.voiceprintsJson)) {
        try {
          fs.rmSync(mPaths.voiceprintsJson, { force: true });
        } catch {
          // Best-effort snapshot cleanup
        }
      }
      workspaceManager.writeMeetingSnapshot(m);
    }
    return res;
  });

  ipcMain.handle(
    IPC_CHANNELS.PRIVACY_TEST_POLICY,
    async (_e, payload?: { customHost?: string }) => {
      const privacy = bootstrapStore.getConfig().privacy;
      const baseHosts = [
        'api.openai.com',
        'api.deepgram.com',
        'api.anthropic.com',
        'generativelanguage.googleapis.com',
        '127.0.0.1'
      ];
      const customRaw = (payload?.customHost ?? '')
        .trim()
        .replace(/^[a-z]+:\/\//i, '')
        .split('/')[0]
        ?.split(':')[0]
        ?.trim();
      if (customRaw && !baseHosts.includes(customRaw.toLowerCase())) {
        baseHosts.unshift(customRaw);
      }

      const evaluated = evaluateOutboundPolicy(baseHosts, privacy);

      if (privacy?.strictDomainAllowlist) {
        const blockedCandidate =
          evaluated.results.find((r) => !r.allowed)?.host ?? 'unapproved-test.invalid';
        await runWithAuditContext(
          {
            provider: 'policy-test',
            purpose: 'policy-self-test',
            redactionApplied: Boolean(privacy.redactPiiBeforeLlm)
          },
          () => getAppFetch()(`https://${blockedCandidate}/`).catch(() => undefined)
        );
      } else {
        const target = customRaw || 'api.openai.com';
        networkAuditLogger.record({
          host: target.toLowerCase(),
          protocol: 'https',
          purpose: 'policy-self-test',
          provider: 'policy-test',
          status: 'allowed',
          bytesSent: 0,
          redactionApplied: Boolean(privacy?.redactPiiBeforeLlm)
        });
      }

      return {
        ...evaluated,
        auditEntries: networkAuditLogger.list(200)
      };
    }
  );

  ipcMain.handle(IPC_CHANNELS.UPDATES_GET_INFO, () => {
    return getLocalUpdateInfo(app.getVersion());
  });

  ipcMain.handle(
    IPC_CHANNELS.UPDATES_CHECK,
    async (_e, payload?: { manifestUrl?: string }) => {
      return checkForAppUpdates({
        currentVersion: app.getVersion(),
        manifestUrl: payload?.manifestUrl
      });
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATES_OPEN_PAGE,
    async (_e, payload?: { url?: string }) => {
      const targetUrl = payload?.url?.trim() || DEFAULT_UPDATES_PAGE_URL;
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'https:') {
        throw new Error('Only HTTPS update links may be opened.');
      }
      assertOutboundUrlAllowed(parsed.toString(), {
        provider: 'updates',
        purpose: 'open-updates-page',
        protocol: 'https',
        recordIfAllowed: true
      });
      await shell.openExternal(parsed.toString());
      return true;
    }
  );
}
