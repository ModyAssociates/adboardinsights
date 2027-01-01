import fs from 'node:fs';
import path from 'node:path';
import { slugifyMeetingFolder } from '../../shared/format';
import type {
  AudioPurgeResult,
  CreateMeetingInput,
  Meeting,
  MeetingAudioStats,
  MeetingPaths,
  MeetingStatus,
  WorkspaceStats
} from '../../shared/types';

const AUDIO_UPLOAD_EXTENSIONS = new Set([
  '.wav',
  '.mp3',
  '.m4a',
  '.mp4',
  '.aac',
  '.ogg',
  '.flac',
  '.webm'
]);
import type { BootstrapStore } from '../config/bootstrap-store';
import { AdboardDatabase } from './database';

function getDirectorySizeBytes(targetPath: string): number {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) {
    return stat.size;
  }
  let total = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const child = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirectorySizeBytes(child);
    } else if (entry.isFile()) {
      total += fs.statSync(child).size;
    }
  }
  return total;
}

function isNestedPath(parentCandidate: string, childCandidate: string): boolean {
  const rel = path.relative(path.resolve(parentCandidate), path.resolve(childCandidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export class WorkspaceManager {
  private readonly bootstrapStore: BootstrapStore;
  private activeRootPath: string | null = null;
  private db: AdboardDatabase | null = null;

  constructor(bootstrapStore: BootstrapStore) {
    this.bootstrapStore = bootstrapStore;
    const savedRoot = bootstrapStore.getConfig().workspaceRootPath;
    if (savedRoot) {
      this.initializeWorkspace(savedRoot);
    }
  }

  getRootPath(): string | null {
    return this.activeRootPath;
  }

  getDb(): AdboardDatabase {
    if (!this.db) {
      throw new Error('Workspace folder is not configured yet.');
    }
    return this.db;
  }

  isInitialized(): boolean {
    return Boolean(this.activeRootPath && this.db);
  }

  initializeWorkspace(rootPath: string): WorkspaceStats {
    const resolved = path.resolve(rootPath);
    fs.mkdirSync(resolved, { recursive: true });
    fs.mkdirSync(path.join(resolved, 'brand-kits'), { recursive: true });
    fs.mkdirSync(path.join(resolved, 'adboards'), { recursive: true });

    if (this.db) {
      this.db.close();
      this.db = null;
    }

    const dbPath = path.join(resolved, 'workspace.sqlite');
    this.db = new AdboardDatabase(dbPath);
    this.db.recoverInterruptedRecordings();
    this.activeRootPath = resolved;
    this.bootstrapStore.setWorkspaceRoot(resolved);

    return this.getWorkspaceStats();
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  getMeetingPaths(meeting: Pick<Meeting, 'folderName'>): MeetingPaths {
    if (!this.activeRootPath) {
      throw new Error('Workspace folder is not configured.');
    }
    const root = path.join(this.activeRootPath, 'adboards', meeting.folderName);
    const voiceprintsDir = path.join(root, 'voiceprints');
    return {
      root,
      audioSegments: path.join(root, 'audio', 'segments'),
      uploads: path.join(root, 'uploads'),
      deckCache: path.join(root, 'deck_cache', 'slides'),
      outputs: path.join(root, 'outputs'),
      voiceprintsDir,
      meetingJson: path.join(root, 'meeting.json'),
      voiceprintsJson: path.join(voiceprintsDir, 'speakers.json')
    };
  }

  createMeetingWithFolder(
    input: CreateMeetingInput & { status?: MeetingStatus }
  ): { meeting: Meeting; paths: MeetingPaths } {
    if (!this.activeRootPath) {
      throw new Error('Workspace folder is not configured.');
    }
    const db = this.getDb();
    const baseFolder = slugifyMeetingFolder(new Date().toISOString(), input.title);
    const adboardsDir = path.join(this.activeRootPath, 'adboards');

    let candidateFolder = baseFolder;
    let suffix = 2;
    while (fs.existsSync(path.join(adboardsDir, candidateFolder))) {
      candidateFolder = `${baseFolder}-${suffix}`;
      suffix++;
    }

    const meeting = db.createMeeting({
      ...input,
      folderName: candidateFolder
    });

    const paths = this.ensureMeetingDirectories(meeting);
    this.writeMeetingSnapshot(meeting);
    return { meeting, paths };
  }

  ensureMeetingDirectories(meeting: Pick<Meeting, 'folderName'>): MeetingPaths {
    const paths = this.getMeetingPaths(meeting);
    fs.mkdirSync(paths.audioSegments, { recursive: true });
    fs.mkdirSync(paths.uploads, { recursive: true });
    fs.mkdirSync(paths.deckCache, { recursive: true });
    fs.mkdirSync(paths.outputs, { recursive: true });
    fs.mkdirSync(paths.voiceprintsDir, { recursive: true });
    return paths;
  }

  writeVoiceprintsSnapshot(meeting: Meeting): void {
    const db = this.getDb();
    const paths = this.ensureMeetingDirectories(meeting);
    const participants = db.listParticipants(meeting.id);
    const participantById = new Map(participants.map((p) => [p.id, p]));
    const voiceprints = db.listMeetingVoiceprints(meeting.id);

    const summary = {
      meetingId: meeting.id,
      title: meeting.title,
      updatedAt: new Date().toISOString(),
      speakers: voiceprints.map((vp) => {
        const linked = vp.participantId ? participantById.get(vp.participantId) : undefined;
        return {
          speakerLabel: vp.speakerLabel,
          name: linked?.name ?? `Speaker ${vp.speakerLabel}`,
          role: linked?.role ?? 'unknown',
          affiliation: linked?.affiliation ?? '',
          confirmed: vp.isConfirmed,
          clipSamples: vp.sampleCount,
          voicedDurationMs: vp.totalVoicedMs,
          embeddingDimensions: vp.centroid.length
        };
      })
    };

    fs.writeFileSync(paths.voiceprintsJson, JSON.stringify(summary, null, 2), 'utf8');
  }

  writeMeetingSnapshot(meeting: Meeting): void {
    const db = this.getDb();
    const paths = this.ensureMeetingDirectories(meeting);
    const participants = db.listParticipants(meeting.id);
    const snapshot = {
      ...meeting,
      participants
    };
    fs.writeFileSync(paths.meetingJson, JSON.stringify(snapshot, null, 2), 'utf8');
    this.writeVoiceprintsSnapshot(meeting);
  }

  writeDeckIndexSnapshot(meeting: Meeting): void {
    if (!this.db) return;
    const paths = this.ensureMeetingDirectories(meeting);
    const slides = this.db.listMeetingSlides(meeting.id);
    const documents = this.db.listMeetingDocuments(meeting.id);
    const glossary = this.db.listMeetingGlossary(meeting.id);

    const payload = {
      meetingId: meeting.id,
      title: meeting.title,
      therapeuticArea: meeting.therapeuticArea,
      activeSlideNumber: meeting.activeSlideNumber ?? null,
      updatedAt: new Date().toISOString(),
      documents,
      glossaryCount: glossary.length,
      glossary: glossary.map((g) => ({
        term: g.term,
        expansion: g.expansion,
        therapeuticArea: g.therapeuticArea,
        category: g.category,
        aliases: g.aliases,
        source: g.source,
        boostStt: g.boostStt
      })),
      slides: slides.map((s) => ({
        slideNumber: s.slideNumber,
        title: s.title,
        imagePath: s.imagePath,
        summary: s.summary.summary,
        keyPoints: s.summary.keyPoints,
        dataMetrics: s.summary.dataMetrics,
        discussionQuestions: s.summary.discussionQuestions,
        keyTerms: s.summary.keyTerms,
        visualNotes: s.summary.visualNotes
      }))
    };

    const indexPath = path.join(paths.deckCache, '..', 'deck-index.json');
    fs.writeFileSync(indexPath, JSON.stringify(payload, null, 2), 'utf8');
  }

  writeAgencyGlossarySnapshot(): void {
    if (!this.activeRootPath || !this.db) return;
    const entries = this.db.listAgencyGlossary();
    const outPath = path.join(this.activeRootPath, 'agency-glossary.json');
    fs.writeFileSync(
      outPath,
      JSON.stringify({ updatedAt: new Date().toISOString(), terms: entries }, null, 2),
      'utf8'
    );
  }

  writeAgentInsightsSnapshot(meeting: Meeting): void {
    if (!this.db) return;
    const paths = this.ensureMeetingDirectories(meeting);
    const insights = this.db.listInsights(meeting.id, true);
    const memoryAtoms = this.db.listMemoryAtoms(meeting.id);
    const outPath = path.join(paths.outputs, 'live-insights.json');
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          meetingId: meeting.id,
          title: meeting.title,
          updatedAt: new Date().toISOString(),
          insights,
          memoryAtoms
        },
        null,
        2
      ),
      'utf8'
    );
  }

  writeMeetingSummarySnapshot(meeting: Meeting, stored: unknown): void {
    const paths = this.ensureMeetingDirectories(meeting);
    const outPath = path.join(paths.outputs, 'executive-summary.json');
    fs.writeFileSync(outPath, JSON.stringify(stored, null, 2), 'utf8');
  }

  getBrandKitsLogosDir(): string {
    if (!this.activeRootPath) {
      throw new Error('Workspace folder is not configured.');
    }
    const dir = path.join(this.activeRootPath, 'brand-kits', 'logos');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  writeBrandKitsSnapshot(): void {
    if (!this.activeRootPath || !this.db) return;
    const kits = this.db.listBrandKits();
    const outPath = path.join(this.activeRootPath, 'brand-kits', 'brand-kits.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify({ updatedAt: new Date().toISOString(), brandKits: kits }, null, 2),
      'utf8'
    );
  }

  relocateWorkspace(newRootPath: string): {
    stats: WorkspaceStats;
    previousRootPath: string;
  } {
    if (!this.activeRootPath) {
      throw new Error('No active workspace to relocate.');
    }
    const sourceRoot = path.resolve(this.activeRootPath);
    const destRoot = path.resolve(newRootPath);

    if (sourceRoot === destRoot) {
      throw new Error('Destination folder is the same as the current workspace folder.');
    }
    if (isNestedPath(sourceRoot, destRoot) || isNestedPath(destRoot, sourceRoot)) {
      throw new Error('Destination folder cannot be inside or contain the current workspace folder.');
    }

    fs.mkdirSync(destRoot, { recursive: true });

    // Checkpoint and close SQLite before copying so Windows releases file locks cleanly
    this.close();

    try {
      const dbSrc = path.join(sourceRoot, 'workspace.sqlite');
      const dbDest = path.join(destRoot, 'workspace.sqlite');
      if (fs.existsSync(dbSrc)) {
        fs.copyFileSync(dbSrc, dbDest);
      }

      for (const subdir of ['brand-kits', 'adboards']) {
        const srcSub = path.join(sourceRoot, subdir);
        const destSub = path.join(destRoot, subdir);
        if (fs.existsSync(srcSub)) {
          fs.cpSync(srcSub, destSub, { recursive: true, force: true });
        } else {
          fs.mkdirSync(destSub, { recursive: true });
        }
      }

      for (const rootFile of ['network-audit.jsonl', 'agency-glossary.json']) {
        const srcFile = path.join(sourceRoot, rootFile);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, path.join(destRoot, rootFile));
        }
      }

      if (fs.existsSync(dbSrc)) {
        const destStat = fs.statSync(dbDest);
        if (!destStat.isFile() || destStat.size === 0) {
          throw new Error('Relocation verification failed: destination database file is empty.');
        }
      }
    } catch (error) {
      // Re-open original workspace on failure so user isn't stranded
      this.db = new AdboardDatabase(path.join(sourceRoot, 'workspace.sqlite'));
      this.activeRootPath = sourceRoot;
      throw error;
    }

    const stats = this.initializeWorkspace(destRoot);
    return { stats, previousRootPath: sourceRoot };
  }

  switchWorkspace(targetRootPath: string): WorkspaceStats {
    return this.initializeWorkspace(targetRootPath);
  }

  getWorkspaceStats(): WorkspaceStats {
    if (!this.activeRootPath) {
      return {
        rootPath: '',
        meetingCount: 0,
        totalBytes: 0,
        exists: false
      };
    }

    const exists = fs.existsSync(this.activeRootPath);
    const meetingCount = this.db ? this.db.listMeetings().length : 0;
    const totalBytes = exists
      ? getDirectorySizeBytes(path.join(this.activeRootPath, 'workspace.sqlite')) +
        getDirectorySizeBytes(path.join(this.activeRootPath, 'brand-kits')) +
        getDirectorySizeBytes(path.join(this.activeRootPath, 'adboards'))
      : 0;

    return {
      rootPath: this.activeRootPath,
      meetingCount,
      totalBytes,
      exists
    };
  }

  private listAudioFilesForMeeting(
    meeting: Pick<Meeting, 'folderName'>
  ): Array<{ filePath: string; size: number; mtimeMs: number }> {
    const paths = this.getMeetingPaths(meeting);
    const files: Array<{ filePath: string; size: number; mtimeMs: number }> = [];

    if (fs.existsSync(paths.audioSegments)) {
      for (const entry of fs.readdirSync(paths.audioSegments, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const fp = path.join(paths.audioSegments, entry.name);
        const st = fs.statSync(fp);
        files.push({ filePath: fp, size: st.size, mtimeMs: st.mtimeMs });
      }
    }

    if (fs.existsSync(paths.uploads)) {
      for (const entry of fs.readdirSync(paths.uploads, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!AUDIO_UPLOAD_EXTENSIONS.has(ext)) continue;
        const fp = path.join(paths.uploads, entry.name);
        const st = fs.statSync(fp);
        files.push({ filePath: fp, size: st.size, mtimeMs: st.mtimeMs });
      }
    }

    return files;
  }

  getMeetingAudioStats(meeting: Meeting): MeetingAudioStats {
    const files = this.listAudioFilesForMeeting(meeting);
    let audioBytes = 0;
    let earliestMs = Number.POSITIVE_INFINITY;
    for (const f of files) {
      audioBytes += f.size;
      if (f.mtimeMs < earliestMs) earliestMs = f.mtimeMs;
    }
    return {
      meetingId: meeting.id,
      audioBytes,
      audioFileCount: files.length,
      oldestAudioAt:
        files.length > 0 && Number.isFinite(earliestMs)
          ? new Date(earliestMs).toISOString()
          : null
    };
  }

  purgeMeetingAudio(meeting: Meeting): AudioPurgeResult {
    const files = this.listAudioFilesForMeeting(meeting);
    let deletedFiles = 0;
    let freedBytes = 0;

    for (const f of files) {
      try {
        fs.rmSync(f.filePath, { force: true });
        deletedFiles += 1;
        freedBytes += f.size;
      } catch {
        // Best-effort cleanup if one file is temporarily locked
      }
    }

    const clearedSegments = this.getDb().clearMeetingAudioSegments(meeting.id);
    const refreshed = this.getDb().getMeeting(meeting.id) ?? meeting;
    this.writeMeetingSnapshot(refreshed);

    return {
      meetingId: meeting.id,
      deletedFiles,
      freedBytes,
      clearedSegments
    };
  }
}
