import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../../shared/ipc-channels';
import type {
  ActiveSlideEvent,
  GlossaryTermEntry,
  IntroSuggestionEvent,
  Meeting,
  MeetingSlide,
  RecordingStatsEvent,
  SttStatusEvent,
  TranscriptTurn,
  TranscriptTurnInput
} from '../../../shared/types';
import { PcmRingBuffer, readPcmSliceFromSegments } from '../../audio/pcm-window-reader';
import { SegmentRecorder } from '../../audio/segment-recorder';
import type { BootstrapStore } from '../../config/bootstrap-store';
import type { SecretStore } from '../../config/secret-store';
import { LiveSlideTracker } from '../../deck/slide-tracker';
import {
  normalizeTranscriptWithGlossary,
  selectDeepgramBoostTerms
} from '../../glossary/glossary-engine';
import {
  assertOutboundUrlAllowed,
  isHostAllowed
} from '../../security/network-guard';
import type { WorkspaceManager } from '../../storage/workspace-manager';
import type { OnnxSpeakerEmbedder, SpeakerEmbedder } from '../../voiceprint/onnx-embedder';
import {
  detectSelfIntroduction,
  VoiceprintRegistry,
  type StoredVoiceProfile
} from '../../voiceprint/voiceprint-registry';
import { DeepgramLiveSession } from './deepgram-stt';
import type { LiveSttSession } from './stt-adapter';

export class SttRecordingManager {
  private readonly workspaceManager: WorkspaceManager;
  private readonly bootstrapStore: BootstrapStore;
  private readonly secretStore: SecretStore;
  private readonly speakerEmbedder?: SpeakerEmbedder;
  private readonly getWindow: () => BrowserWindow | null;
  private readonly onTurnsSaved?: (meetingId: string) => void;
  private readonly onRecordingStopped?: (meetingId: string) => void;

  private activeMeetingId: string | null = null;
  private recorder: SegmentRecorder | null = null;
  private liveSession: LiveSttSession | null = null;
  private activeSegmentIds = new Map<number, string>();
  private lastStatsPushAt = 0;

  private readonly ringBuffer = new PcmRingBuffer(90_000);
  private activeRegistry: VoiceprintRegistry | null = null;
  private activeGlossary: GlossaryTermEntry[] = [];
  private activeSlides: MeetingSlide[] = [];
  private slideTracker: LiveSlideTracker | null = null;
  private turnQueue: Promise<void> = Promise.resolve();
  private introSuggestedLabels = new Set<string>();

  constructor(options: {
    workspaceManager: WorkspaceManager;
    bootstrapStore: BootstrapStore;
    secretStore: SecretStore;
    speakerEmbedder?: SpeakerEmbedder;
    getWindow: () => BrowserWindow | null;
    onTurnsSaved?: (meetingId: string) => void;
    onRecordingStopped?: (meetingId: string) => void;
  }) {
    this.workspaceManager = options.workspaceManager;
    this.bootstrapStore = options.bootstrapStore;
    this.secretStore = options.secretStore;
    this.speakerEmbedder = options.speakerEmbedder;
    this.getWindow = options.getWindow;
    this.onTurnsSaved = options.onTurnsSaved;
    this.onRecordingStopped = options.onRecordingStopped;
  }

  getRingBuffer(meetingId: string): PcmRingBuffer | undefined {
    return this.activeMeetingId === meetingId ? this.ringBuffer : undefined;
  }

  syncParticipantLink(
    meetingId: string,
    speakerLabel: string,
    participantId: string | null
  ): void {
    if (this.activeMeetingId !== meetingId || !this.activeRegistry) return;
    this.activeRegistry.linkParticipant(speakerLabel, participantId);
  }

  enrollProfile(
    meetingId: string,
    speakerLabel: string,
    embedding: number[] | null,
    voicedMs: number,
    participantId?: string | null,
    confirmed = true
  ): StoredVoiceProfile | null {
    if (this.activeMeetingId !== meetingId || !this.activeRegistry) return null;
    return this.activeRegistry.enrollTurnToSpeaker(
      speakerLabel,
      embedding,
      voicedMs,
      participantId,
      confirmed
    );
  }

  mergeRegistryProfiles(
    meetingId: string,
    fromLabel: string,
    toLabel: string
  ): StoredVoiceProfile | null {
    if (this.activeMeetingId !== meetingId || !this.activeRegistry) return null;
    return this.activeRegistry.mergeProfiles(fromLabel, toLabel);
  }

  syncVoiceprintConfig(vp?: {
    matchThreshold?: number;
    autoEnrollFromLibrary?: boolean;
  }): void {
    if (!this.activeRegistry || !vp) return;
    this.activeRegistry.updateOptions({
      matchThreshold: vp.matchThreshold,
      autoEnrollFromLibrary: vp.autoEnrollFromLibrary
    });
  }

  reloadActiveRegistry(meetingId: string): void {
    if (this.activeMeetingId !== meetingId || !this.workspaceManager.isInitialized()) {
      return;
    }
    const db = this.workspaceManager.getDb();
    const cfg = this.bootstrapStore.getConfig();
    this.activeRegistry = new VoiceprintRegistry({
      initialProfiles: db.listMeetingVoiceprints(meetingId),
      libraryEntries: db.listVoiceLibraryEntries(),
      matchThreshold: cfg.voiceprint?.matchThreshold ?? 0.56,
      autoEnrollFromLibrary: cfg.voiceprint?.autoEnrollFromLibrary ?? true
    });
  }

  enforcePrivacyPolicy(): boolean {
    if (!this.liveSession || !this.activeMeetingId) return false;
    const privacy = this.bootstrapStore.getConfig().privacy;
    const check = isHostAllowed('api.deepgram.com', privacy);
    if (check.allowed) return false;

    const meetingId = this.activeMeetingId;
    try {
      assertOutboundUrlAllowed('wss://api.deepgram.com/v1/listen', {
        provider: 'deepgram',
        purpose: 'live-stt',
        protocol: 'wss'
      });
    } catch {
      // Expected: writes blocked event to network audit log
    }

    try {
      this.liveSession.close();
    } catch {
      // Ignore close error
    }
    this.liveSession = null;

    this.sendToRenderer(IPC_CHANNELS.EVENT_STT_STATUS, {
      meetingId,
      provider: 'local-only',
      state: 'local-only',
      message:
        check.reason ??
        'Live Deepgram stream disconnected by Privacy Policy (audio is still being saved locally).'
    } satisfies SttStatusEvent);
    return true;
  }

  private buildBoostTermsForMeeting(meetingId: string): string[] {
    if (!this.workspaceManager.isInitialized()) return [];
    const db = this.workspaceManager.getDb();
    const meeting = db.getMeeting(meetingId);
    if (!meeting) return [];
    const activeNum =
      this.slideTracker?.getCurrentSlideNumber() ?? meeting.activeSlideNumber ?? null;
    const activeSlide = activeNum
      ? this.activeSlides.find((s) => s.slideNumber === activeNum)
      : this.activeSlides[0];
    const participants = db.listParticipants(meetingId);

    return selectDeepgramBoostTerms({
      glossary: this.activeGlossary,
      manualVocab: meeting.vocabulary,
      activeSlideTerms: activeSlide?.summary.keyTerms ?? [],
      participantNames: participants.map((p) => p.name)
    });
  }

  refreshMeetingContext(meetingId: string): void {
    if (this.activeMeetingId !== meetingId || !this.workspaceManager.isInitialized()) {
      return;
    }
    const db = this.workspaceManager.getDb();
    const meeting = db.getMeeting(meetingId);
    if (!meeting) return;

    const prevAutoFollow = this.slideTracker ? this.slideTracker.isAutoFollow() : true;
    const prevSlideNum =
      meeting.activeSlideNumber ?? this.slideTracker?.getCurrentSlideNumber() ?? null;

    this.activeGlossary = db.listMeetingGlossary(meetingId);
    this.activeSlides = db.listMeetingSlides(meetingId);
    this.slideTracker =
      this.activeSlides.length > 0
        ? new LiveSlideTracker(this.activeSlides, prevSlideNum)
        : null;
    if (this.slideTracker) {
      this.slideTracker.setAutoFollow(prevAutoFollow);
    }

    this.liveSession?.updateKeyterms?.(this.buildBoostTermsForMeeting(meetingId));
  }

  setActiveSlide(meetingId: string, slideNumber: number | null): void {
    if (!this.workspaceManager.isInitialized()) return;
    const db = this.workspaceManager.getDb();
    db.updateMeetingActiveSlide(meetingId, slideNumber);
    const updated = db.getMeeting(meetingId);
    if (updated) {
      this.workspaceManager.writeDeckIndexSnapshot(updated);
    }

    if (this.activeMeetingId === meetingId) {
      if (this.slideTracker) {
        const res = this.slideTracker.setManualSlide(slideNumber);
        this.sendToRenderer(IPC_CHANNELS.EVENT_ACTIVE_SLIDE, {
          meetingId,
          slideNumber: res.slideNumber,
          confidence: 1,
          reason: res.reason,
          manual: true
        } satisfies ActiveSlideEvent);
      } else {
        this.sendToRenderer(IPC_CHANNELS.EVENT_ACTIVE_SLIDE, {
          meetingId,
          slideNumber,
          confidence: 1,
          reason: slideNumber ? `Moved to Slide ${slideNumber}` : 'Slide cleared',
          manual: true
        } satisfies ActiveSlideEvent);
      }
      this.liveSession?.updateKeyterms?.(this.buildBoostTermsForMeeting(meetingId));
    }
  }

  setAutoFollowSlides(meetingId: string, enabled: boolean): void {
    if (this.activeMeetingId !== meetingId || !this.slideTracker) return;
    this.slideTracker.setAutoFollow(enabled);
  }

  getState(): RecordingStatsEvent {
    if (!this.activeMeetingId || !this.recorder) {
      return {
        meetingId: '',
        state: 'idle',
        elapsedMs: 0,
        segmentCount: 0
      };
    }
    const recState = this.recorder.getState();
    return {
      meetingId: this.activeMeetingId,
      state: recState === 'recording' ? 'recording' : recState === 'paused' ? 'paused' : 'idle',
      elapsedMs: this.recorder.getElapsedMs(),
      segmentCount: this.recorder.getSegmentCount(),
      activeSegmentPath: this.recorder.getActiveSegmentPath()
    };
  }

  startRecording(meetingId: string): RecordingStatsEvent {
    if (this.recorder && this.activeMeetingId) {
      throw new Error('Another recording session is already active.');
    }

    const db = this.workspaceManager.getDb();
    const meeting = db.getMeeting(meetingId);
    if (!meeting) {
      throw new Error(`Meeting ${meetingId} not found.`);
    }

    const paths = this.workspaceManager.ensureMeetingDirectories(meeting);
    const existingSegments = db.listAudioSegments(meetingId);

    // Repair any unexpectedly interrupted previous segments before continuing
    let recoveredOffsetMs = 0;
    for (const seg of existingSegments) {
      if (seg.status === 'recording') {
        const res = SegmentRecorder.repairWavHeaderIfNeeded(seg.filePath);
        const estimatedMs = Math.round((res.dataBytes / (16000 * 2)) * 1000);
        db.closeAudioSegment(seg.id, estimatedMs, res.repaired ? 'repaired' : 'closed');
        recoveredOffsetMs = Math.max(recoveredOffsetMs, seg.startMs + estimatedMs);
      } else {
        recoveredOffsetMs = Math.max(recoveredOffsetMs, seg.startMs + seg.durationMs);
      }
    }

    const initialSegmentIndex =
      existingSegments.length > 0
        ? Math.max(...existingSegments.map((s) => s.segmentIndex)) + 1
        : 1;
    const initialOffsetMs = Math.max(meeting.durationMs, recoveredOffsetMs);

    const cfg = this.bootstrapStore.getConfig();
    this.ringBuffer.clear();
    this.introSuggestedLabels.clear();
    this.turnQueue = Promise.resolve();

    this.activeRegistry = new VoiceprintRegistry({
      initialProfiles: db.listMeetingVoiceprints(meetingId),
      libraryEntries: db.listVoiceLibraryEntries(),
      matchThreshold: cfg.voiceprint?.matchThreshold ?? 0.56,
      autoEnrollFromLibrary: cfg.voiceprint?.autoEnrollFromLibrary ?? true
    });

    this.activeGlossary = db.listMeetingGlossary(meetingId);
    this.activeSlides = db.listMeetingSlides(meetingId);
    this.slideTracker =
      this.activeSlides.length > 0
        ? new LiveSlideTracker(this.activeSlides, meeting.activeSlideNumber ?? null)
        : null;
    const boostVocab = this.buildBoostTermsForMeeting(meetingId);

    if (cfg.voiceprint?.enabled !== false && this.speakerEmbedder?.isReady()) {
      const maybeWarm = this.speakerEmbedder as Partial<OnnxSpeakerEmbedder>;
      void maybeWarm.warmUp?.().catch(() => undefined);
    }

    this.activeMeetingId = meetingId;
    this.activeSegmentIds.clear();

    this.recorder = new SegmentRecorder({
      segmentsDir: paths.audioSegments,
      sampleRate: 16000,
      channels: 1,
      segmentDurationMs: 300_000, // 5 minutes per immutable segment
      flushIntervalMs: 2000,
      initialSegmentIndex,
      initialOffsetMs,
      onSegmentStarted: ({ segmentIndex, filePath, startMs }) => {
        const seg = db.createAudioSegment({
          meetingId,
          segmentIndex,
          filePath,
          startMs,
          sampleRate: 16000
        });
        this.activeSegmentIds.set(segmentIndex, seg.id);
      },
      onSegmentClosed: ({ segmentIndex, durationMs }) => {
        const segId = this.activeSegmentIds.get(segmentIndex);
        if (segId) {
          db.closeAudioSegment(segId, durationMs, 'closed');
          this.activeSegmentIds.delete(segmentIndex);
        }
        const totalMs = this.recorder?.getElapsedMs() ?? initialOffsetMs + durationMs;
        db.updateMeeting(meetingId, { durationMs: totalMs });
      }
    });

    this.recorder.start();
    db.updateMeeting(meetingId, { status: 'recording' });

    const deepgramKey = this.secretStore.getApiKey('deepgram');

    if (cfg.activeLiveStt === 'deepgram' && deepgramKey) {
      this.liveSession = new DeepgramLiveSession({
        meetingId,
        apiKey: deepgramKey,
        model: cfg.providerSettings.deepgram.model,
        vocabulary: boostVocab.length > 0 ? boostVocab : meeting.vocabulary,
        initialOffsetMs,
        callbacks: {
          onInterim: (event) => {
            this.sendToRenderer(IPC_CHANNELS.EVENT_INTERIM_TRANSCRIPT, event);
          },
          onFinal: (turns) => {
            this.turnQueue = this.turnQueue
              .then(() => this.processFinalTurns(meetingId, turns))
              .catch(() => undefined);
          },
          onStatus: (status) => {
            this.sendToRenderer(IPC_CHANNELS.EVENT_STT_STATUS, status);
          },
          onError: (message) => {
            this.sendToRenderer(IPC_CHANNELS.EVENT_STT_STATUS, {
              meetingId,
              provider: 'deepgram',
              state: 'error',
              message
            } satisfies SttStatusEvent);
          }
        }
      });
      this.liveSession.connect();
    } else {
      const reason =
        cfg.activeLiveStt === 'local-only'
          ? 'Local Recording Only mode active (audio saved crash-safely to disk).'
          : 'No Deepgram key configured — recording locally to disk (transcribe later or add key in Settings).';
      this.sendToRenderer(IPC_CHANNELS.EVENT_STT_STATUS, {
        meetingId,
        provider: 'local-only',
        state: 'local-only',
        message: reason
      } satisfies SttStatusEvent);
    }

    const stats = this.getState();
    this.sendToRenderer(IPC_CHANNELS.EVENT_RECORDING_STATS, stats);
    return stats;
  }

  private async processFinalTurns(
    meetingId: string,
    incomingTurns: TranscriptTurnInput[]
  ): Promise<void> {
    if (!this.workspaceManager.isInitialized()) return;
    const db = this.workspaceManager.getDb();
    const cfg = this.bootstrapStore.getConfig();
    const useVoiceprints = Boolean(
      cfg.voiceprint?.enabled !== false &&
        this.speakerEmbedder?.isReady() &&
        this.activeRegistry
    );

    const resolvedTurns: TranscriptTurnInput[] = [];

    for (const rawTurn of incomingTurns) {
      if (!rawTurn.text.trim()) continue;

      const normalizedText = normalizeTranscriptWithGlossary(
        rawTurn.text,
        this.activeGlossary
      );

      let trackedSlideNumber =
        rawTurn.slideNumber ?? this.slideTracker?.getCurrentSlideNumber() ?? null;
      if (this.slideTracker) {
        const evalRes = this.slideTracker.evaluateTurn(normalizedText);
        trackedSlideNumber = evalRes.slideNumber;
        if (evalRes.changed && evalRes.slideNumber !== null) {
          db.updateMeetingActiveSlide(meetingId, evalRes.slideNumber);
          const refreshed = db.getMeeting(meetingId);
          if (refreshed) {
            this.workspaceManager.writeDeckIndexSnapshot(refreshed);
          }
          this.sendToRenderer(IPC_CHANNELS.EVENT_ACTIVE_SLIDE, {
            meetingId,
            slideNumber: evalRes.slideNumber,
            confidence: evalRes.confidence,
            reason: evalRes.reason,
            manual: false
          } satisfies ActiveSlideEvent);
          this.liveSession?.updateKeyterms?.(this.buildBoostTermsForMeeting(meetingId));
        }
      }

      const turn: TranscriptTurnInput = {
        ...rawTurn,
        text: normalizedText,
        slideNumber: trackedSlideNumber
      };

      if (!useVoiceprints || !this.speakerEmbedder || !this.activeRegistry) {
        resolvedTurns.push(turn);
        continue;
      }

      const sliceStart = Math.max(0, turn.startMs - 150);
      const sliceEnd = Math.max(sliceStart + 400, turn.endMs + 150);
      let pcm = this.ringBuffer.sliceRange(sliceStart, sliceEnd);
      if (!pcm || pcm.length < 3200) {
        pcm = readPcmSliceFromSegments(db.listAudioSegments(meetingId), sliceStart, sliceEnd);
      }

      let embResult: { embedding: number[]; voicedMs: number } | null = null;
      if (pcm && pcm.length > 0) {
        try {
          embResult = await this.speakerEmbedder.extractEmbedding(pcm);
        } catch {
          embResult = null;
        }
      }

      const outcome = this.activeRegistry.matchOrRegister({
        embedding: embResult?.embedding ?? null,
        voicedMs: embResult?.voicedMs ?? Math.max(0, turn.endMs - turn.startMs),
        providerSpeakerHint: turn.speakerLabel
      });

      let linkedParticipantId = outcome.participantId;
      if (outcome.libraryMatch && !linkedParticipantId) {
        const existingParticipants = db.listParticipants(meetingId);
        const existingByName = existingParticipants.find(
          (p) => p.name.toLowerCase() === outcome.libraryMatch!.name.toLowerCase()
        );
        if (existingByName) {
          db.assignSpeakerLabelToParticipant(meetingId, outcome.speakerLabel, existingByName.id);
          linkedParticipantId = existingByName.id;
        } else {
          const created = db.upsertParticipant({
            meetingId,
            name: outcome.libraryMatch.name,
            role: outcome.libraryMatch.role,
            affiliation: outcome.libraryMatch.affiliation,
            speakerLabel: outcome.speakerLabel
          });
          linkedParticipantId = created.id;
        }
        this.activeRegistry.linkParticipant(outcome.speakerLabel, linkedParticipantId);
      }

      if (outcome.profileUpdated || outcome.libraryMatch) {
        const profile = this.activeRegistry.getProfile(outcome.speakerLabel);
        if (profile) {
          db.upsertMeetingVoiceprint(meetingId, profile);
        }
      }

      resolvedTurns.push({
        ...turn,
        speakerLabel: outcome.speakerLabel,
        participantId: linkedParticipantId,
        voiceConfidence: outcome.confidence
      });
    }

    if (resolvedTurns.length === 0) return;

    const savedTurns: TranscriptTurn[] = db.appendOrInsertTranscriptTurns(
      meetingId,
      resolvedTurns
    );
    const maxEnd = resolvedTurns.reduce((acc, t) => Math.max(acc, t.endMs), 0);
    if (maxEnd > 0) {
      const currentDur = this.recorder?.getElapsedMs() ?? maxEnd;
      db.updateMeeting(meetingId, { durationMs: Math.max(currentDur, maxEnd) });
    }
    this.sendToRenderer(IPC_CHANNELS.EVENT_FINAL_TRANSCRIPT, savedTurns);
    this.onTurnsSaved?.(meetingId);

    // Check for self-introductions on unnamed speaker labels
    const participants = db.listParticipants(meetingId);
    for (const saved of savedTurns) {
      if (saved.participantId || this.introSuggestedLabels.has(saved.speakerLabel)) {
        continue;
      }
      const intro = detectSelfIntroduction(saved.text, participants);
      if (intro) {
        this.introSuggestedLabels.add(saved.speakerLabel);
        this.sendToRenderer(IPC_CHANNELS.EVENT_INTRO_SUGGESTION, {
          meetingId,
          turnId: saved.id,
          speakerLabel: saved.speakerLabel,
          suggestedName: intro.suggestedName,
          matchedParticipantId: intro.matchedParticipantId,
          role: intro.role
        } satisfies IntroSuggestionEvent);
      }
    }
  }

  pushPcmChunk(pcmBuffer: Buffer): void {
    if (!this.recorder || this.recorder.getState() !== 'recording') return;
    this.recorder.appendPcm(pcmBuffer);
    const elapsedMs = this.recorder.getElapsedMs();
    this.ringBuffer.append(pcmBuffer, elapsedMs);
    this.liveSession?.sendPcm(pcmBuffer, elapsedMs);

    const now = Date.now();
    if (now - this.lastStatsPushAt >= 500) {
      this.lastStatsPushAt = now;
      this.sendToRenderer(IPC_CHANNELS.EVENT_RECORDING_STATS, this.getState());
    }
  }

  pauseRecording(): RecordingStatsEvent {
    if (!this.recorder || !this.activeMeetingId) {
      throw new Error('No active recording to pause.');
    }
    this.recorder.pause();
    this.workspaceManager.getDb().updateMeeting(this.activeMeetingId, {
      status: 'paused',
      durationMs: this.recorder.getElapsedMs()
    });
    const stats = this.getState();
    this.sendToRenderer(IPC_CHANNELS.EVENT_RECORDING_STATS, stats);
    return stats;
  }

  resumeRecording(): RecordingStatsEvent {
    if (!this.recorder || !this.activeMeetingId) {
      throw new Error('No paused recording to resume.');
    }
    this.recorder.resume();
    this.workspaceManager.getDb().updateMeeting(this.activeMeetingId, {
      status: 'recording'
    });
    const stats = this.getState();
    this.sendToRenderer(IPC_CHANNELS.EVENT_RECORDING_STATS, stats);
    return stats;
  }

  async stopRecording(): Promise<{ meeting: Meeting | null; stats: RecordingStatsEvent }> {
    const meetingId = this.activeMeetingId;
    if (!this.recorder || !meetingId) {
      return { meeting: null, stats: this.getState() };
    }

    if (this.liveSession) {
      await this.liveSession.finish();
      this.liveSession = null;
    }
    await this.turnQueue;

    const summary = this.recorder.stop();
    const db = this.workspaceManager.getDb();
    const updated = db.updateMeeting(meetingId, {
      status: 'completed',
      durationMs: summary.totalMs
    });
    if (updated) {
      this.workspaceManager.writeMeetingSnapshot(updated);
    }

    this.recorder = null;
    this.activeMeetingId = null;
    this.activeRegistry = null;
    this.activeGlossary = [];
    this.activeSlides = [];
    this.slideTracker = null;
    this.ringBuffer.clear();
    this.onRecordingStopped?.(meetingId);

    const idleStats: RecordingStatsEvent = {
      meetingId,
      state: 'idle',
      elapsedMs: summary.totalMs,
      segmentCount: summary.segmentCount
    };
    this.sendToRenderer(IPC_CHANNELS.EVENT_RECORDING_STATS, idleStats);
    this.sendToRenderer(IPC_CHANNELS.EVENT_STT_STATUS, {
      meetingId,
      provider: 'local-only',
      state: 'idle'
    } satisfies SttStatusEvent);

    return { meeting: updated, stats: idleStats };
  }

  async shutdown(): Promise<void> {
    if (this.recorder && this.activeMeetingId) {
      await this.stopRecording();
    }
  }

  private sendToRenderer(channel: string, payload: unknown): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}
