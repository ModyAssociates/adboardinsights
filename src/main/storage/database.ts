import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pickDistinctSpeakerColor } from '../../shared/format';
import { smartJoinTranscriptText } from '../../shared/transcript-utils';
import type {
  AudioSegment,
  BrandKit,
  CreateMeetingInput,
  DeliverableExportRecord,
  ExecutiveSummaryData,
  GlossaryCategory,
  GlossarySource,
  GlossaryTermEntry,
  InsightCategory,
  InsightSeverity,
  LiveInsight,
  LlmChatMessage,
  LlmProviderId,
  Meeting,
  MeetingDocument,
  MeetingSlide,
  MeetingSourceType,
  MeetingStatus,
  MeetingVoiceprint,
  MemoryAtom,
  MemoryAtomStance,
  Participant,
  ParticipantRole,
  SavedVoiceLibraryEntry,
  SlideSummaryData,
  StoredMeetingSummary,
  TranscriptTurn,
  TranscriptTurnInput,
  UpsertBrandKitInput,
  UpsertGlossaryTermInput,
  UpsertParticipantInput
} from '../../shared/types';

export interface StoredMeetingVoiceprint extends MeetingVoiceprint {
  id: string;
  meetingId: string;
  centroid: number[];
  exemplars: number[][];
  updatedAt: string;
}

export interface StoredVoiceLibraryEntry extends SavedVoiceLibraryEntry {
  centroid: number[];
  exemplars: number[][];
}

function nowIso(): string {
  return new Date().toISOString();
}

function buildSafeFtsQuery(rawQuery: string): string {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["'*():^]/g, '').trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

interface RawMeetingRow {
  id: string;
  title: string;
  client_name: string;
  therapeutic_area: string;
  folder_name: string;
  status: string;
  source_type: string;
  vocabulary_json: string;
  duration_ms: number;
  active_slide_number?: number | null;
  created_at: string;
  updated_at: string;
}

interface RawParticipantRow {
  id: string;
  meeting_id: string;
  name: string;
  role: string;
  affiliation: string;
  speaker_label: string | null;
  color: string;
  voiceprint_json: string | null;
  created_at: string;
}

interface RawSegmentRow {
  id: string;
  meeting_id: string;
  segment_index: number;
  file_path: string;
  start_ms: number;
  duration_ms: number;
  sample_rate: number;
  status: string;
  created_at: string;
}

interface RawTurnRow {
  id: string;
  meeting_id: string;
  speaker_label: string;
  participant_id: string | null;
  participant_name: string | null;
  participant_role: string | null;
  text: string;
  start_ms: number;
  end_ms: number;
  confidence: number | null;
  voice_confidence: number | null;
  slide_number: number | null;
  is_bookmarked: number;
  source_provider: string;
  created_at: string;
}

function mapMeeting(row: RawMeetingRow): Meeting {
  let vocabulary: string[] = [];
  try {
    const parsed = JSON.parse(row.vocabulary_json);
    if (Array.isArray(parsed)) {
      vocabulary = parsed.map(String);
    }
  } catch {
    vocabulary = [];
  }
  return {
    id: row.id,
    title: row.title,
    clientName: row.client_name,
    therapeuticArea: row.therapeutic_area,
    folderName: row.folder_name,
    status: row.status as MeetingStatus,
    sourceType: row.source_type as MeetingSourceType,
    vocabulary,
    durationMs: row.duration_ms,
    activeSlideNumber: row.active_slide_number ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function safeParseStringArray(raw: string | undefined | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function safeParseSlideSummary(raw: string | undefined | null): SlideSummaryData {
  const empty: SlideSummaryData = {
    summary: '',
    keyPoints: [],
    dataMetrics: [],
    discussionQuestions: [],
    keyTerms: [],
    visualNotes: '',
    bodyText: '',
    notesText: '',
    assetPaths: []
  };
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<SlideSummaryData>;
    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.map(String) : [],
      dataMetrics: Array.isArray(parsed.dataMetrics) ? parsed.dataMetrics.map(String) : [],
      discussionQuestions: Array.isArray(parsed.discussionQuestions)
        ? parsed.discussionQuestions.map(String)
        : [],
      keyTerms: Array.isArray(parsed.keyTerms) ? parsed.keyTerms.map(String) : [],
      visualNotes: typeof parsed.visualNotes === 'string' ? parsed.visualNotes : '',
      bodyText: typeof parsed.bodyText === 'string' ? parsed.bodyText : '',
      notesText: typeof parsed.notesText === 'string' ? parsed.notesText : '',
      assetPaths: Array.isArray(parsed.assetPaths) ? parsed.assetPaths.map(String) : []
    };
  } catch {
    return empty;
  }
}

function mapParticipant(row: RawParticipantRow): Participant {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    name: row.name,
    role: row.role as ParticipantRole,
    affiliation: row.affiliation,
    speakerLabel: row.speaker_label,
    color: row.color,
    voiceprintJson: row.voiceprint_json,
    createdAt: row.created_at
  };
}

function mapSegment(row: RawSegmentRow): AudioSegment {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    segmentIndex: row.segment_index,
    filePath: row.file_path,
    startMs: row.start_ms,
    durationMs: row.duration_ms,
    sampleRate: row.sample_rate,
    status: row.status as AudioSegment['status'],
    createdAt: row.created_at
  };
}

function mapTurn(row: RawTurnRow): TranscriptTurn {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    speakerLabel: row.speaker_label,
    participantId: row.participant_id,
    participantName: row.participant_name ?? null,
    participantRole: (row.participant_role as ParticipantRole | null) ?? null,
    text: row.text,
    startMs: row.start_ms,
    endMs: row.end_ms,
    confidence: row.confidence,
    voiceConfidence: row.voice_confidence ?? null,
    slideNumber: row.slide_number,
    isBookmarked: Boolean(row.is_bookmarked),
    sourceProvider: row.source_provider,
    createdAt: row.created_at
  };
}

export class AdboardDatabase {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA synchronous = NORMAL;
    `);
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);

    const applied = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 1')
      .get() as { version: number } | undefined;

    if (!applied) {
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS meetings (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            client_name TEXT NOT NULL DEFAULT '',
            therapeutic_area TEXT NOT NULL DEFAULT '',
            folder_name TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'draft',
            source_type TEXT NOT NULL DEFAULT 'live',
            vocabulary_json TEXT NOT NULL DEFAULT '[]',
            duration_ms INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS participants (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'unknown',
            affiliation TEXT NOT NULL DEFAULT '',
            speaker_label TEXT,
            color TEXT NOT NULL,
            voiceprint_json TEXT,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_participants_meeting ON participants(meeting_id);

          CREATE TABLE IF NOT EXISTS audio_segments (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            segment_index INTEGER NOT NULL,
            file_path TEXT NOT NULL,
            start_ms INTEGER NOT NULL,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            sample_rate INTEGER NOT NULL DEFAULT 16000,
            status TEXT NOT NULL DEFAULT 'recording',
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_audio_segments_meeting ON audio_segments(meeting_id, segment_index);

          CREATE TABLE IF NOT EXISTS transcript_turns (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            speaker_label TEXT NOT NULL,
            participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
            text TEXT NOT NULL,
            start_ms INTEGER NOT NULL,
            end_ms INTEGER NOT NULL,
            confidence REAL,
            slide_number INTEGER,
            is_bookmarked INTEGER NOT NULL DEFAULT 0,
            source_provider TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_turns_meeting_time ON transcript_turns(meeting_id, start_ms);
          CREATE INDEX IF NOT EXISTS idx_turns_meeting_label ON transcript_turns(meeting_id, speaker_label);

          CREATE VIRTUAL TABLE IF NOT EXISTS transcript_fts USING fts5(
            turn_id UNINDEXED,
            meeting_id UNINDEXED,
            speaker_name,
            text
          );

          -- Forward-compatible Phase 3 & Phase 4 schema tables
          CREATE TABLE IF NOT EXISTS slides (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            slide_number INTEGER NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            image_path TEXT NOT NULL DEFAULT '',
            summary_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS memory_atoms (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
            speaker_label TEXT NOT NULL,
            timestamp_ms INTEGER NOT NULL,
            slide_number INTEGER,
            entity TEXT NOT NULL DEFAULT '',
            stance TEXT NOT NULL DEFAULT 'neutral',
            claim TEXT NOT NULL,
            quote_ref TEXT,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS insights (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            suggested_prompt TEXT,
            slide_number INTEGER,
            timestamp_ms INTEGER NOT NULL,
            is_dismissed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
        `);

        this.db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)')
          .run(nowIso());
      });
    }

    const appliedV2 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 2')
      .get() as { version: number } | undefined;

    if (!appliedV2) {
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS meeting_voiceprints (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            speaker_label TEXT NOT NULL,
            participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
            centroid_json TEXT NOT NULL,
            exemplars_json TEXT NOT NULL,
            sample_count INTEGER NOT NULL DEFAULT 1,
            total_voiced_ms INTEGER NOT NULL DEFAULT 0,
            is_confirmed INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            UNIQUE(meeting_id, speaker_label)
          );
          CREATE INDEX IF NOT EXISTS idx_meeting_vp_meeting ON meeting_voiceprints(meeting_id);

          CREATE TABLE IF NOT EXISTS voice_library (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'unknown',
            affiliation TEXT NOT NULL DEFAULT '',
            centroid_json TEXT NOT NULL,
            exemplars_json TEXT NOT NULL,
            sample_count INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `);

        const cols = this.db
          .prepare('PRAGMA table_info(transcript_turns)')
          .all() as Array<{ name: string }>;
        if (!cols.some((c) => c.name === 'voice_confidence')) {
          this.db.exec('ALTER TABLE transcript_turns ADD COLUMN voice_confidence REAL;');
        }

        this.db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?)')
          .run(nowIso());
      });
    }

    const appliedV3 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 3')
      .get() as { version: number } | undefined;

    if (!appliedV3) {
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS meeting_documents (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            kind TEXT NOT NULL DEFAULT 'deck',
            file_name TEXT NOT NULL,
            stored_path TEXT NOT NULL,
            file_type TEXT NOT NULL,
            page_count INTEGER NOT NULL DEFAULT 0,
            extracted_text TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_meeting_docs_meeting ON meeting_documents(meeting_id);

          CREATE TABLE IF NOT EXISTS meeting_glossary (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            term TEXT NOT NULL,
            expansion TEXT NOT NULL DEFAULT '',
            therapeutic_area TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'acronym',
            aliases_json TEXT NOT NULL DEFAULT '[]',
            source TEXT NOT NULL DEFAULT 'manual',
            boost_stt INTEGER NOT NULL DEFAULT 1,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE(meeting_id, term)
          );
          CREATE INDEX IF NOT EXISTS idx_meeting_glossary_meeting ON meeting_glossary(meeting_id);

          CREATE TABLE IF NOT EXISTS agency_glossary (
            id TEXT PRIMARY KEY,
            term TEXT NOT NULL UNIQUE,
            expansion TEXT NOT NULL DEFAULT '',
            therapeutic_area TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'custom',
            aliases_json TEXT NOT NULL DEFAULT '[]',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_slides_meeting_num ON slides(meeting_id, slide_number);
        `);

        const meetingCols = this.db
          .prepare('PRAGMA table_info(meetings)')
          .all() as Array<{ name: string }>;
        if (!meetingCols.some((c) => c.name === 'active_slide_number')) {
          this.db.exec('ALTER TABLE meetings ADD COLUMN active_slide_number INTEGER;');
        }

        this.db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (3, ?)')
          .run(nowIso());
      });
    }

    const appliedV4 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 4')
      .get() as { version: number } | undefined;

    if (!appliedV4) {
      this.inTransaction(() => {
        const insightCols = this.db
          .prepare('PRAGMA table_info(insights)')
          .all() as Array<{ name: string }>;
        if (!insightCols.some((c) => c.name === 'severity')) {
          this.db.exec("ALTER TABLE insights ADD COLUMN severity TEXT NOT NULL DEFAULT 'info';");
        }
        if (!insightCols.some((c) => c.name === 'related_speakers_json')) {
          this.db.exec(
            "ALTER TABLE insights ADD COLUMN related_speakers_json TEXT NOT NULL DEFAULT '[]';"
          );
        }
        if (!insightCols.some((c) => c.name === 'evidence_json')) {
          this.db.exec(
            "ALTER TABLE insights ADD COLUMN evidence_json TEXT NOT NULL DEFAULT '[]';"
          );
        }

        const meetingCols = this.db
          .prepare('PRAGMA table_info(meetings)')
          .all() as Array<{ name: string }>;
        if (!meetingCols.some((c) => c.name === 'agent_cursor_end_ms')) {
          this.db.exec(
            'ALTER TABLE meetings ADD COLUMN agent_cursor_end_ms INTEGER NOT NULL DEFAULT 0;'
          );
        }

        this.db.exec(`
          CREATE INDEX IF NOT EXISTS idx_memory_atoms_meeting ON memory_atoms(meeting_id, timestamp_ms);
          CREATE INDEX IF NOT EXISTS idx_insights_meeting ON insights(meeting_id, created_at);
        `);

        this.db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (4, ?)')
          .run(nowIso());
      });
    }

    const appliedV5 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 5')
      .get() as { version: number } | undefined;

    if (!appliedV5) {
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS brand_kits (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            agency_name TEXT NOT NULL DEFAULT '',
            client_name TEXT NOT NULL DEFAULT '',
            primary_color TEXT NOT NULL DEFAULT '#0F294A',
            accent_color TEXT NOT NULL DEFAULT '#4F46E5',
            secondary_color TEXT NOT NULL DEFAULT '#334155',
            background_color TEXT NOT NULL DEFAULT '#F8FAFC',
            text_color TEXT NOT NULL DEFAULT '#0F172A',
            font_face TEXT NOT NULL DEFAULT 'Calibri',
            footer_text TEXT NOT NULL DEFAULT 'Confidential — Advisory Board Deliverable',
            logo_path TEXT NOT NULL DEFAULT '',
            is_default INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS meeting_summaries (
            meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
            summary_json TEXT NOT NULL,
            anonymize_kols INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS deliverable_exports (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            kind TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_path TEXT NOT NULL,
            brand_kit_name TEXT NOT NULL DEFAULT '',
            anonymized INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_deliverables_meeting ON deliverable_exports(meeting_id, created_at);
        `);

        const kitCount = (
          this.db.prepare('SELECT COUNT(*) AS cnt FROM brand_kits').get() as { cnt: number }
        ).cnt;

        if (kitCount === 0) {
          const now = nowIso();
          const insertKit = this.db.prepare(
            `INSERT INTO brand_kits (
              id, name, agency_name, client_name, primary_color, accent_color,
              secondary_color, background_color, text_color, font_face, footer_text,
              logo_path, is_default, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`
          );
          insertKit.run(
            'brand-exec-navy',
            'MedComms Executive Navy',
            'Medical Affairs Agency',
            '',
            '#0F294A',
            '#4F46E5',
            '#334155',
            '#F8FAFC',
            '#0F172A',
            'Calibri',
            'Confidential — Advisory Board Executive Summary',
            1,
            now,
            now
          );
          insertKit.run(
            'brand-clinical-indigo',
            'Clinical Indigo & Slate',
            'Medical Communications',
            '',
            '#312E81',
            '#0891B2',
            '#475569',
            '#FFFFFF',
            '#1E293B',
            'Arial',
            'Confidential — Client Advisory Board Deliverable',
            0,
            now,
            now
          );
          insertKit.run(
            'brand-biopharma-emerald',
            'BioPharma Emerald & Charcoal',
            'Scientific Advisory Team',
            '',
            '#064E3B',
            '#10B981',
            '#374151',
            '#F9FAFB',
            '#111827',
            'Calibri',
            'Confidential — Prepared for Sponsor Leadership',
            0,
            now,
            now
          );
        }

        this.db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (5, ?)')
          .run(nowIso());
      });
    }

    const appliedV6 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 6')
      .get() as { version: number } | undefined;

    if (!appliedV6) {
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS meeting_chat_messages (
            id TEXT PRIMARY KEY,
            meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            provider TEXT,
            model TEXT,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_chat_meeting ON meeting_chat_messages(meeting_id, created_at);
        `);

        this.db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (6, ?)')
          .run(nowIso());
      });
    }
  }

  private inTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  checkpointWal(): void {
    if (!this.closed) {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    }
  }

  close(): void {
    if (!this.closed) {
      this.checkpointWal();
      this.db.close();
      this.closed = true;
    }
  }

  createMeeting(
    input: CreateMeetingInput & { folderName: string; status?: MeetingStatus }
  ): Meeting {
    const id = randomUUID();
    const now = nowIso();
    const vocab = Array.from(
      new Set((input.vocabulary ?? []).map((v) => v.trim()).filter(Boolean))
    );

    this.inTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO meetings (
            id, title, client_name, therapeutic_area, folder_name,
            status, source_type, vocabulary_json, duration_ms, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          id,
          input.title.trim(),
          (input.clientName ?? '').trim(),
          (input.therapeuticArea ?? '').trim(),
          input.folderName,
          input.status ?? 'draft',
          input.sourceType ?? 'live',
          JSON.stringify(vocab),
          now,
          now
        );

      const usedColors = new Set<string>();
      for (const p of input.participants ?? []) {
        const name = p.name.trim();
        if (!name) continue;
        const color = pickDistinctSpeakerColor(usedColors, name);
        usedColors.add(color.toUpperCase());
        this.db
          .prepare(
            `INSERT INTO participants (
              id, meeting_id, name, role, affiliation, speaker_label, color, voiceprint_json, created_at
            ) VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, ?)`
          )
          .run(
            randomUUID(),
            id,
            name,
            p.role,
            (p.affiliation ?? '').trim(),
            color,
            now
          );
      }
    });

    const created = this.getMeeting(id);
    if (!created) throw new Error('Failed to load created meeting');
    return created;
  }

  listMeetings(): Meeting[] {
    const rows = this.db
      .prepare('SELECT * FROM meetings ORDER BY created_at DESC')
      .all() as unknown as RawMeetingRow[];
    return rows.map(mapMeeting);
  }

  getMeeting(meetingId: string): Meeting | null {
    const row = this.db
      .prepare('SELECT * FROM meetings WHERE id = ?')
      .get(meetingId) as unknown as RawMeetingRow | undefined;
    return row ? mapMeeting(row) : null;
  }

  updateMeeting(
    meetingId: string,
    patch: Partial<{
      title: string;
      clientName: string;
      therapeuticArea: string;
      status: MeetingStatus;
      vocabulary: string[];
      durationMs: number;
    }>
  ): Meeting | null {
    const existing = this.getMeeting(meetingId);
    if (!existing) return null;

    const nextVocab = patch.vocabulary
      ? Array.from(new Set(patch.vocabulary.map((v) => v.trim()).filter(Boolean)))
      : existing.vocabulary;

    this.db
      .prepare(
        `UPDATE meetings SET
          title = ?,
          client_name = ?,
          therapeutic_area = ?,
          status = ?,
          vocabulary_json = ?,
          duration_ms = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(
        patch.title !== undefined ? patch.title.trim() : existing.title,
        patch.clientName !== undefined ? patch.clientName.trim() : existing.clientName,
        patch.therapeuticArea !== undefined ? patch.therapeuticArea.trim() : existing.therapeuticArea,
        patch.status ?? existing.status,
        JSON.stringify(nextVocab),
        patch.durationMs ?? existing.durationMs,
        nowIso(),
        meetingId
      );

    return this.getMeeting(meetingId);
  }

  deleteMeeting(meetingId: string): boolean {
    const result = this.inTransaction(() => {
      this.db.prepare('DELETE FROM transcript_fts WHERE meeting_id = ?').run(meetingId);
      return this.db.prepare('DELETE FROM meetings WHERE id = ?').run(meetingId);
    });
    return Number(result.changes) > 0;
  }

  listParticipants(meetingId: string): Participant[] {
    const rows = this.db
      .prepare('SELECT * FROM participants WHERE meeting_id = ? ORDER BY created_at ASC')
      .all(meetingId) as unknown as RawParticipantRow[];
    return rows.map(mapParticipant);
  }

  private getUsedParticipantColors(
    meetingId: string,
    excludeParticipantId?: string
  ): Set<string> {
    const rows = excludeParticipantId
      ? (this.db
          .prepare('SELECT color FROM participants WHERE meeting_id = ? AND id != ?')
          .all(meetingId, excludeParticipantId) as Array<{ color: string }>)
      : (this.db
          .prepare('SELECT color FROM participants WHERE meeting_id = ?')
          .all(meetingId) as Array<{ color: string }>);
    return new Set(rows.map((r) => r.color.toUpperCase()));
  }

  upsertParticipant(input: UpsertParticipantInput): Participant {
    const now = nowIso();
    const id = input.id ?? randomUUID();
    const name = input.name.trim();

    const existing = input.id
      ? (this.db
          .prepare('SELECT * FROM participants WHERE id = ? AND meeting_id = ?')
          .get(input.id, input.meetingId) as unknown as RawParticipantRow | undefined)
      : undefined;

    const usedColors = this.getUsedParticipantColors(input.meetingId, existing?.id);
    const color =
      input.color ??
      (existing && !usedColors.has(existing.color.toUpperCase())
        ? existing.color
        : pickDistinctSpeakerColor(usedColors, input.speakerLabel ?? name));

    if (existing) {
      this.db
        .prepare(
          `UPDATE participants SET
            name = ?, role = ?, affiliation = ?, speaker_label = ?, color = ?
          WHERE id = ?`
        )
        .run(
          name,
          input.role,
          (input.affiliation ?? '').trim(),
          input.speakerLabel !== undefined ? input.speakerLabel : existing.speaker_label,
          color,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO participants (
            id, meeting_id, name, role, affiliation, speaker_label, color, voiceprint_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
        )
        .run(
          id,
          input.meetingId,
          name,
          input.role,
          (input.affiliation ?? '').trim(),
          input.speakerLabel ?? null,
          color,
          now
        );
    }

    if (input.speakerLabel) {
      this.assignSpeakerLabelToParticipant(input.meetingId, input.speakerLabel, id);
    }

    const row = this.db
      .prepare('SELECT * FROM participants WHERE id = ?')
      .get(id) as unknown as RawParticipantRow;
    return mapParticipant(row);
  }

  assignSpeakerLabelToParticipant(
    meetingId: string,
    speakerLabel: string,
    participantId: string
  ): void {
    this.inTransaction(() => {
      const participant = this.db
        .prepare('SELECT * FROM participants WHERE id = ? AND meeting_id = ?')
        .get(participantId, meetingId) as unknown as RawParticipantRow | undefined;
      if (!participant) {
        throw new Error(`Participant ${participantId} not found in meeting ${meetingId}`);
      }

      // Clear label from any previous holder in the same meeting
      this.db
        .prepare(
          'UPDATE participants SET speaker_label = NULL WHERE meeting_id = ? AND speaker_label = ? AND id != ?'
        )
        .run(meetingId, speakerLabel, participantId);

      // Ensure participant has a visually distinct color within this meeting
      const usedColors = this.getUsedParticipantColors(meetingId, participantId);
      const nextColor = usedColors.has(participant.color.toUpperCase())
        ? pickDistinctSpeakerColor(usedColors, speakerLabel)
        : participant.color;

      // Assign label and non-colliding color to chosen participant
      this.db
        .prepare('UPDATE participants SET speaker_label = ?, color = ? WHERE id = ?')
        .run(speakerLabel, nextColor, participantId);

      // Retroactively bind all historical turns with this speakerLabel
      this.db
        .prepare(
          'UPDATE transcript_turns SET participant_id = ? WHERE meeting_id = ? AND speaker_label = ?'
        )
        .run(participantId, meetingId, speakerLabel);

      // Keep FTS speaker_name synchronized for full-text search by KOL name
      const matchingTurnIds = this.db
        .prepare('SELECT id FROM transcript_turns WHERE meeting_id = ? AND speaker_label = ?')
        .all(meetingId, speakerLabel) as Array<{ id: string }>;

      const updateFts = this.db.prepare(
        'UPDATE transcript_fts SET speaker_name = ? WHERE turn_id = ?'
      );
      for (const row of matchingTurnIds) {
        updateFts.run(participant.name, row.id);
      }
    });
  }

  mergeSpeakerLabels(meetingId: string, fromLabel: string, toLabel: string): number {
    if (!fromLabel || !toLabel || fromLabel === toLabel) return 0;

    return this.inTransaction(() => {
      const targetParticipant = this.db
        .prepare('SELECT * FROM participants WHERE meeting_id = ? AND speaker_label = ?')
        .get(meetingId, toLabel) as unknown as RawParticipantRow | undefined;

      const targetParticipantId = targetParticipant?.id ?? null;
      const targetSpeakerName = targetParticipant?.name ?? toLabel;

      const affectedTurns = this.db
        .prepare('SELECT id FROM transcript_turns WHERE meeting_id = ? AND speaker_label = ?')
        .all(meetingId, fromLabel) as Array<{ id: string }>;

      const result = this.db
        .prepare(
          `UPDATE transcript_turns
           SET speaker_label = ?, participant_id = ?
           WHERE meeting_id = ? AND speaker_label = ?`
        )
        .run(toLabel, targetParticipantId, meetingId, fromLabel);

      const updateFts = this.db.prepare(
        'UPDATE transcript_fts SET speaker_name = ? WHERE turn_id = ?'
      );
      for (const row of affectedTurns) {
        updateFts.run(targetSpeakerName, row.id);
      }

      // Release fromLabel from any participant record
      this.db
        .prepare(
          'UPDATE participants SET speaker_label = NULL WHERE meeting_id = ? AND speaker_label = ?'
        )
        .run(meetingId, fromLabel);

      return Number(result.changes);
    });
  }

  createAudioSegment(input: {
    meetingId: string;
    segmentIndex: number;
    filePath: string;
    startMs: number;
    sampleRate?: number;
  }): AudioSegment {
    const id = randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO audio_segments (
          id, meeting_id, segment_index, file_path, start_ms, duration_ms, sample_rate, status, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, 'recording', ?)`
      )
      .run(
        id,
        input.meetingId,
        input.segmentIndex,
        input.filePath,
        input.startMs,
        input.sampleRate ?? 16000,
        now
      );

    const row = this.db
      .prepare('SELECT * FROM audio_segments WHERE id = ?')
      .get(id) as unknown as RawSegmentRow;
    return mapSegment(row);
  }

  closeAudioSegment(
    segmentId: string,
    durationMs: number,
    status: AudioSegment['status'] = 'closed'
  ): void {
    this.db
      .prepare('UPDATE audio_segments SET duration_ms = ?, status = ? WHERE id = ?')
      .run(Math.max(0, Math.round(durationMs)), status, segmentId);
  }

  listAudioSegments(meetingId: string): AudioSegment[] {
    const rows = this.db
      .prepare('SELECT * FROM audio_segments WHERE meeting_id = ? ORDER BY segment_index ASC')
      .all(meetingId) as unknown as RawSegmentRow[];
    return rows.map(mapSegment);
  }

  clearMeetingAudioSegments(meetingId: string): number {
    const res = this.db
      .prepare('DELETE FROM audio_segments WHERE meeting_id = ?')
      .run(meetingId);
    return Number(res.changes);
  }

  insertTranscriptTurn(meetingId: string, input: TranscriptTurnInput): TranscriptTurn {
    const id = randomUUID();
    const now = nowIso();

    this.inTransaction(() => {
      let resolvedParticipantId = input.participantId ?? null;
      let resolvedSpeakerName = input.speakerLabel;

      if (resolvedParticipantId) {
        const p = this.db
          .prepare('SELECT id, name FROM participants WHERE id = ? AND meeting_id = ?')
          .get(resolvedParticipantId, meetingId) as { id: string; name: string } | undefined;
        if (p) {
          resolvedSpeakerName = p.name;
        } else {
          resolvedParticipantId = null;
        }
      } else {
        const p = this.db
          .prepare('SELECT id, name FROM participants WHERE meeting_id = ? AND speaker_label = ?')
          .get(meetingId, input.speakerLabel) as { id: string; name: string } | undefined;
        if (p) {
          resolvedParticipantId = p.id;
          resolvedSpeakerName = p.name;
        }
      }

      this.db
        .prepare(
          `INSERT INTO transcript_turns (
            id, meeting_id, speaker_label, participant_id, text,
            start_ms, end_ms, confidence, voice_confidence, slide_number, is_bookmarked, source_provider, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          id,
          meetingId,
          input.speakerLabel,
          resolvedParticipantId,
          input.text,
          Math.max(0, Math.round(input.startMs)),
          Math.max(0, Math.round(input.endMs)),
          input.confidence ?? null,
          input.voiceConfidence ?? null,
          input.slideNumber ?? null,
          input.sourceProvider,
          now
        );

      this.db
        .prepare(
          'INSERT INTO transcript_fts (turn_id, meeting_id, speaker_name, text) VALUES (?, ?, ?, ?)'
        )
        .run(id, meetingId, resolvedSpeakerName, input.text);
    });

    const row = this.db
      .prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_turns t
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE t.id = ?`
      )
      .get(id) as unknown as RawTurnRow;

    return mapTurn(row);
  }

  insertTranscriptTurnsBatch(
    meetingId: string,
    turns: TranscriptTurnInput[]
  ): TranscriptTurn[] {
    return this.inTransaction(() => {
      return turns.map((turn) => this.insertTranscriptTurnInline(meetingId, turn));
    });
  }

  appendOrInsertTranscriptTurns(
    meetingId: string,
    inputs: TranscriptTurnInput[],
    options?: { maxGapMs?: number; maxChars?: number }
  ): TranscriptTurn[] {
    const maxGapMs = options?.maxGapMs ?? 15_000;
    const maxChars = options?.maxChars ?? 1_200;

    return this.inTransaction(() => {
      const affectedIds: string[] = [];
      const seenIds = new Set<string>();

      let prev = this.db
        .prepare(
          `SELECT id, speaker_label, participant_id, text, start_ms, end_ms, slide_number
           FROM transcript_turns
           WHERE meeting_id = ?
           ORDER BY start_ms DESC, created_at DESC
           LIMIT 1`
        )
        .get(meetingId) as
        | {
            id: string;
            speaker_label: string;
            participant_id: string | null;
            text: string;
            start_ms: number;
            end_ms: number;
            slide_number: number | null;
          }
        | undefined;

      for (const input of inputs) {
        const cleanText = input.text.trim();
        if (!cleanText) continue;

        let resolvedParticipantId = input.participantId ?? null;
        let resolvedSpeakerName = input.speakerLabel;

        if (resolvedParticipantId) {
          const p = this.db
            .prepare('SELECT id, name FROM participants WHERE id = ? AND meeting_id = ?')
            .get(resolvedParticipantId, meetingId) as { id: string; name: string } | undefined;
          if (p) {
            resolvedSpeakerName = p.name;
          } else {
            resolvedParticipantId = null;
          }
        } else {
          const p = this.db
            .prepare('SELECT id, name FROM participants WHERE meeting_id = ? AND speaker_label = ?')
            .get(meetingId, input.speakerLabel) as { id: string; name: string } | undefined;
          if (p) {
            resolvedParticipantId = p.id;
            resolvedSpeakerName = p.name;
          }
        }

        const canCoalesce =
          prev &&
          prev.speaker_label === input.speakerLabel &&
          prev.participant_id === resolvedParticipantId &&
          prev.slide_number === (input.slideNumber ?? null) &&
          input.startMs - prev.end_ms <= maxGapMs &&
          prev.text.length + 1 + cleanText.length <= maxChars;

        if (canCoalesce && prev) {
          const mergedText = smartJoinTranscriptText(prev.text, cleanText);
          const nextEndMs = Math.max(prev.end_ms, Math.round(input.endMs));

          this.db
            .prepare('UPDATE transcript_turns SET text = ?, end_ms = ? WHERE id = ?')
            .run(mergedText, nextEndMs, prev.id);

          this.db
            .prepare('UPDATE transcript_fts SET text = ?, speaker_name = ? WHERE turn_id = ?')
            .run(mergedText, resolvedSpeakerName, prev.id);

          prev.text = mergedText;
          prev.end_ms = nextEndMs;

          if (!seenIds.has(prev.id)) {
            seenIds.add(prev.id);
            affectedIds.push(prev.id);
          }
        } else {
          const created = this.insertTranscriptTurnInline(meetingId, {
            ...input,
            participantId: resolvedParticipantId,
            text: cleanText
          });
          prev = {
            id: created.id,
            speaker_label: created.speakerLabel,
            participant_id: created.participantId,
            text: created.text,
            start_ms: created.startMs,
            end_ms: created.endMs,
            slide_number: created.slideNumber
          };
          if (!seenIds.has(created.id)) {
            seenIds.add(created.id);
            affectedIds.push(created.id);
          }
        }
      }

      const fetchTurn = this.db.prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_turns t
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE t.id = ?`
      );
      return affectedIds
        .map((id) => fetchTurn.get(id) as unknown as RawTurnRow | undefined)
        .filter((row): row is RawTurnRow => Boolean(row))
        .map(mapTurn);
    });
  }

  private insertTranscriptTurnInline(
    meetingId: string,
    input: TranscriptTurnInput
  ): TranscriptTurn {
    const id = randomUUID();
    const now = nowIso();
    let resolvedParticipantId = input.participantId ?? null;
    let resolvedSpeakerName = input.speakerLabel;

    if (!resolvedParticipantId) {
      const p = this.db
        .prepare('SELECT id, name FROM participants WHERE meeting_id = ? AND speaker_label = ?')
        .get(meetingId, input.speakerLabel) as { id: string; name: string } | undefined;
      if (p) {
        resolvedParticipantId = p.id;
        resolvedSpeakerName = p.name;
      }
    }

    this.db
      .prepare(
        `INSERT INTO transcript_turns (
          id, meeting_id, speaker_label, participant_id, text,
          start_ms, end_ms, confidence, voice_confidence, slide_number, is_bookmarked, source_provider, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(
        id,
        meetingId,
        input.speakerLabel,
        resolvedParticipantId,
        input.text,
        Math.max(0, Math.round(input.startMs)),
        Math.max(0, Math.round(input.endMs)),
        input.confidence ?? null,
        input.voiceConfidence ?? null,
        input.slideNumber ?? null,
        input.sourceProvider,
        now
      );

    this.db
      .prepare(
        'INSERT INTO transcript_fts (turn_id, meeting_id, speaker_name, text) VALUES (?, ?, ?, ?)'
      )
      .run(id, meetingId, resolvedSpeakerName, input.text);

    const row = this.db
      .prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_turns t
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE t.id = ?`
      )
      .get(id) as unknown as RawTurnRow;

    return mapTurn(row);
  }

  listTranscriptTurns(meetingId: string): TranscriptTurn[] {
    const rows = this.db
      .prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_turns t
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE t.meeting_id = ?
         ORDER BY t.start_ms ASC, t.created_at ASC`
      )
      .all(meetingId) as unknown as RawTurnRow[];
    return rows.map(mapTurn);
  }

  searchTranscriptTurns(meetingId: string, rawQuery: string): TranscriptTurn[] {
    const ftsQuery = buildSafeFtsQuery(rawQuery);
    if (!ftsQuery) {
      return this.listTranscriptTurns(meetingId);
    }

    const rows = this.db
      .prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_fts f
         JOIN transcript_turns t ON t.id = f.turn_id
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE f.meeting_id = ? AND transcript_fts MATCH ?
         ORDER BY t.start_ms ASC`
      )
      .all(meetingId, ftsQuery) as unknown as RawTurnRow[];

    return rows.map(mapTurn);
  }

  toggleTurnBookmark(turnId: string): TranscriptTurn | null {
    this.db
      .prepare(
        `UPDATE transcript_turns
         SET is_bookmarked = CASE WHEN is_bookmarked = 1 THEN 0 ELSE 1 END
         WHERE id = ?`
      )
      .run(turnId);

    const row = this.db
      .prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_turns t
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE t.id = ?`
      )
      .get(turnId) as unknown as RawTurnRow | undefined;

    return row ? mapTurn(row) : null;
  }

  updateTurnSpeaker(
    turnId: string,
    speakerLabel: string,
    participantId: string | null
  ): TranscriptTurn | null {
    this.inTransaction(() => {
      let speakerName = speakerLabel;
      if (participantId) {
        const p = this.db
          .prepare('SELECT name FROM participants WHERE id = ?')
          .get(participantId) as { name: string } | undefined;
        if (p) speakerName = p.name;
      }

      this.db
        .prepare(
          'UPDATE transcript_turns SET speaker_label = ?, participant_id = ? WHERE id = ?'
        )
        .run(speakerLabel, participantId, turnId);

      this.db
        .prepare('UPDATE transcript_fts SET speaker_name = ? WHERE turn_id = ?')
        .run(speakerName, turnId);
    });

    const row = this.db
      .prepare(
        `SELECT t.*, p.name AS participant_name, p.role AS participant_role
         FROM transcript_turns t
         LEFT JOIN participants p ON p.id = t.participant_id
         WHERE t.id = ?`
      )
      .get(turnId) as unknown as RawTurnRow | undefined;

    return row ? mapTurn(row) : null;
  }

  recoverInterruptedRecordings(): number {
    const result = this.db
      .prepare(
        `UPDATE meetings SET status = 'paused', updated_at = ? WHERE status = 'recording'`
      )
      .run(nowIso());
    return Number(result.changes);
  }

  upsertMeetingVoiceprint(
    meetingId: string,
    profile: {
      speakerLabel: string;
      participantId: string | null;
      centroid: number[];
      exemplars: number[][];
      sampleCount: number;
      totalVoicedMs: number;
      isConfirmed: boolean;
    }
  ): StoredMeetingVoiceprint {
    const now = nowIso();
    const existing = this.db
      .prepare(
        'SELECT id FROM meeting_voiceprints WHERE meeting_id = ? AND speaker_label = ?'
      )
      .get(meetingId, profile.speakerLabel) as { id: string } | undefined;

    const id = existing?.id ?? randomUUID();
    if (existing) {
      this.db
        .prepare(
          `UPDATE meeting_voiceprints SET
            participant_id = ?,
            centroid_json = ?,
            exemplars_json = ?,
            sample_count = ?,
            total_voiced_ms = ?,
            is_confirmed = ?,
            updated_at = ?
           WHERE id = ?`
        )
        .run(
          profile.participantId,
          JSON.stringify(profile.centroid),
          JSON.stringify(profile.exemplars),
          profile.sampleCount,
          Math.max(0, Math.round(profile.totalVoicedMs)),
          profile.isConfirmed ? 1 : 0,
          now,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO meeting_voiceprints (
            id, meeting_id, speaker_label, participant_id, centroid_json, exemplars_json,
            sample_count, total_voiced_ms, is_confirmed, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          meetingId,
          profile.speakerLabel,
          profile.participantId,
          JSON.stringify(profile.centroid),
          JSON.stringify(profile.exemplars),
          profile.sampleCount,
          Math.max(0, Math.round(profile.totalVoicedMs)),
          profile.isConfirmed ? 1 : 0,
          now
        );
    }

    return {
      id,
      meetingId,
      speakerLabel: profile.speakerLabel,
      participantId: profile.participantId,
      centroid: profile.centroid,
      exemplars: profile.exemplars,
      sampleCount: profile.sampleCount,
      totalVoicedMs: Math.max(0, Math.round(profile.totalVoicedMs)),
      isConfirmed: profile.isConfirmed,
      updatedAt: now
    };
  }

  listMeetingVoiceprints(meetingId: string): StoredMeetingVoiceprint[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM meeting_voiceprints WHERE meeting_id = ? ORDER BY speaker_label ASC'
      )
      .all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      speaker_label: string;
      participant_id: string | null;
      centroid_json: string;
      exemplars_json: string;
      sample_count: number;
      total_voiced_ms: number;
      is_confirmed: number;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      speakerLabel: r.speaker_label,
      participantId: r.participant_id,
      centroid: JSON.parse(r.centroid_json) as number[],
      exemplars: JSON.parse(r.exemplars_json) as number[][],
      sampleCount: r.sample_count,
      totalVoicedMs: r.total_voiced_ms,
      isConfirmed: Boolean(r.is_confirmed),
      updatedAt: r.updated_at
    }));
  }

  deleteMeetingVoiceprint(meetingId: string, speakerLabel: string): void {
    this.db
      .prepare('DELETE FROM meeting_voiceprints WHERE meeting_id = ? AND speaker_label = ?')
      .run(meetingId, speakerLabel);
  }

  saveVoiceLibraryEntry(input: {
    id?: string;
    name: string;
    role: ParticipantRole;
    affiliation?: string;
    centroid: number[];
    exemplars: number[][];
    sampleCount: number;
  }): StoredVoiceLibraryEntry {
    const now = nowIso();
    const cleanName = input.name.trim();
    const existing = input.id
      ? (this.db
          .prepare('SELECT id, created_at FROM voice_library WHERE id = ?')
          .get(input.id) as { id: string; created_at: string } | undefined)
      : (this.db
          .prepare('SELECT id, created_at FROM voice_library WHERE lower(name) = lower(?)')
          .get(cleanName) as { id: string; created_at: string } | undefined);

    const id = existing?.id ?? input.id ?? randomUUID();
    const createdAt = existing?.created_at ?? now;

    if (existing) {
      this.db
        .prepare(
          `UPDATE voice_library SET
            name = ?, role = ?, affiliation = ?, centroid_json = ?, exemplars_json = ?,
            sample_count = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          cleanName,
          input.role,
          (input.affiliation ?? '').trim(),
          JSON.stringify(input.centroid),
          JSON.stringify(input.exemplars),
          input.sampleCount,
          now,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO voice_library (
            id, name, role, affiliation, centroid_json, exemplars_json, sample_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          cleanName,
          input.role,
          (input.affiliation ?? '').trim(),
          JSON.stringify(input.centroid),
          JSON.stringify(input.exemplars),
          input.sampleCount,
          createdAt,
          now
        );
    }

    return {
      id,
      name: cleanName,
      role: input.role,
      affiliation: (input.affiliation ?? '').trim(),
      centroid: input.centroid,
      exemplars: input.exemplars,
      sampleCount: input.sampleCount,
      createdAt,
      updatedAt: now
    };
  }

  listVoiceLibraryEntries(): StoredVoiceLibraryEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM voice_library ORDER BY updated_at DESC')
      .all() as Array<{
      id: string;
      name: string;
      role: string;
      affiliation: string;
      centroid_json: string;
      exemplars_json: string;
      sample_count: number;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      role: r.role as ParticipantRole,
      affiliation: r.affiliation,
      centroid: JSON.parse(r.centroid_json) as number[],
      exemplars: JSON.parse(r.exemplars_json) as number[][],
      sampleCount: r.sample_count,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  deleteVoiceLibraryEntry(id: string): boolean {
    const res = this.db.prepare('DELETE FROM voice_library WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  bulkReassignTurnSpeakers(
    meetingId: string,
    updates: Array<{
      turnId: string;
      speakerLabel: string;
      participantId: string | null;
      voiceConfidence?: number | null;
    }>
  ): number {
    if (updates.length === 0) return 0;

    return this.inTransaction(() => {
      const participants = this.listParticipants(meetingId);
      const nameById = new Map(participants.map((p) => [p.id, p.name]));
      const updateTurn = this.db.prepare(
        `UPDATE transcript_turns
         SET speaker_label = ?, participant_id = ?, voice_confidence = COALESCE(?, voice_confidence)
         WHERE id = ? AND meeting_id = ?`
      );
      const updateFts = this.db.prepare(
        'UPDATE transcript_fts SET speaker_name = ? WHERE turn_id = ? AND meeting_id = ?'
      );

      let count = 0;
      for (const u of updates) {
        const res = updateTurn.run(
          u.speakerLabel,
          u.participantId,
          u.voiceConfidence ?? null,
          u.turnId,
          meetingId
        );
        if (Number(res.changes) > 0) {
          const speakerName =
            (u.participantId ? nameById.get(u.participantId) : undefined) ??
            u.speakerLabel;
          updateFts.run(speakerName, u.turnId, meetingId);
          count += 1;
        }
      }
      return count;
    });
  }

  // --- Phase 3: Slides, Documents & 3-Layer Glossary ---

  updateMeetingActiveSlide(meetingId: string, slideNumber: number | null): void {
    this.db
      .prepare('UPDATE meetings SET active_slide_number = ?, updated_at = ? WHERE id = ?')
      .run(slideNumber, nowIso(), meetingId);
  }

  replaceMeetingSlides(
    meetingId: string,
    slides: Array<{
      slideNumber: number;
      title: string;
      imagePath?: string;
      summary: SlideSummaryData;
    }>
  ): MeetingSlide[] {
    const now = nowIso();
    this.inTransaction(() => {
      this.db.prepare('DELETE FROM slides WHERE meeting_id = ?').run(meetingId);
      const insert = this.db.prepare(
        `INSERT INTO slides (
          id, meeting_id, slide_number, title, image_path, summary_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const slide of slides) {
        insert.run(
          randomUUID(),
          meetingId,
          slide.slideNumber,
          slide.title.trim(),
          slide.imagePath ?? '',
          JSON.stringify(slide.summary),
          now
        );
      }
      const nextActive = slides.length > 0 ? slides[0].slideNumber : null;
      this.db
        .prepare('UPDATE meetings SET active_slide_number = ?, updated_at = ? WHERE id = ?')
        .run(nextActive, now, meetingId);
    });
    return this.listMeetingSlides(meetingId);
  }

  listMeetingSlides(meetingId: string): MeetingSlide[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM slides WHERE meeting_id = ? ORDER BY slide_number ASC, created_at ASC'
      )
      .all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      slide_number: number;
      title: string;
      image_path: string;
      summary_json: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      slideNumber: r.slide_number,
      title: r.title,
      imagePath: r.image_path,
      summary: safeParseSlideSummary(r.summary_json),
      createdAt: r.created_at
    }));
  }

  updateSlideImagePath(
    meetingId: string,
    slideNumber: number,
    imagePath: string
  ): void {
    this.db
      .prepare('UPDATE slides SET image_path = ? WHERE meeting_id = ? AND slide_number = ?')
      .run(imagePath, meetingId, slideNumber);
  }

  insertMeetingDocument(input: {
    meetingId: string;
    kind: 'deck' | 'reference';
    fileName: string;
    storedPath: string;
    fileType: 'pptx' | 'pdf' | 'docx' | 'txt';
    pageCount: number;
    extractedText: string;
  }): MeetingDocument {
    const id = randomUUID();
    const now = nowIso();
    this.inTransaction(() => {
      if (input.kind === 'deck') {
        this.db
          .prepare("DELETE FROM meeting_documents WHERE meeting_id = ? AND kind = 'deck'")
          .run(input.meetingId);
      }
      this.db
        .prepare(
          `INSERT INTO meeting_documents (
            id, meeting_id, kind, file_name, stored_path, file_type, page_count, extracted_text, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.meetingId,
          input.kind,
          input.fileName,
          input.storedPath,
          input.fileType,
          input.pageCount,
          input.extractedText,
          now
        );
    });

    return {
      id,
      meetingId: input.meetingId,
      kind: input.kind,
      fileName: input.fileName,
      storedPath: input.storedPath,
      fileType: input.fileType,
      pageCount: input.pageCount,
      createdAt: now
    };
  }

  listMeetingDocuments(meetingId: string): MeetingDocument[] {
    const rows = this.db
      .prepare(
        'SELECT id, meeting_id, kind, file_name, stored_path, file_type, page_count, created_at FROM meeting_documents WHERE meeting_id = ? ORDER BY created_at DESC'
      )
      .all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      kind: 'deck' | 'reference';
      file_name: string;
      stored_path: string;
      file_type: 'pptx' | 'pdf' | 'docx' | 'txt';
      page_count: number;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      kind: r.kind,
      fileName: r.file_name,
      storedPath: r.stored_path,
      fileType: r.file_type,
      pageCount: r.page_count,
      createdAt: r.created_at
    }));
  }

  getMeetingDocumentTexts(meetingId: string): Array<{
    id: string;
    kind: 'deck' | 'reference';
    fileName: string;
    extractedText: string;
  }> {
    const rows = this.db
      .prepare(
        'SELECT id, kind, file_name, extracted_text FROM meeting_documents WHERE meeting_id = ? ORDER BY created_at ASC'
      )
      .all(meetingId) as Array<{
      id: string;
      kind: 'deck' | 'reference';
      file_name: string;
      extracted_text: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      fileName: r.file_name,
      extractedText: r.extracted_text
    }));
  }

  deleteMeetingDocument(docId: string): { deleted: boolean; meetingId?: string; kind?: 'deck' | 'reference'; storedPath?: string } {
    const row = this.db
      .prepare('SELECT meeting_id, kind, stored_path FROM meeting_documents WHERE id = ?')
      .get(docId) as
      | { meeting_id: string; kind: 'deck' | 'reference'; stored_path: string }
      | undefined;
    if (!row) return { deleted: false };

    this.inTransaction(() => {
      this.db.prepare('DELETE FROM meeting_documents WHERE id = ?').run(docId);
      if (row.kind === 'deck') {
        this.db.prepare('DELETE FROM slides WHERE meeting_id = ?').run(row.meeting_id);
        this.db
          .prepare('UPDATE meetings SET active_slide_number = NULL, updated_at = ? WHERE id = ?')
          .run(nowIso(), row.meeting_id);
      }
    });

    return {
      deleted: true,
      meetingId: row.meeting_id,
      kind: row.kind,
      storedPath: row.stored_path
    };
  }

  listMeetingGlossary(meetingId: string): GlossaryTermEntry[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM meeting_glossary WHERE meeting_id = ? ORDER BY boost_stt DESC, lower(term) ASC'
      )
      .all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      term: string;
      expansion: string;
      therapeutic_area: string;
      category: string;
      aliases_json: string;
      source: string;
      boost_stt: number;
      notes: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      term: r.term,
      expansion: r.expansion,
      therapeuticArea: r.therapeutic_area,
      category: r.category as GlossaryCategory,
      aliases: safeParseStringArray(r.aliases_json),
      source: r.source as GlossarySource,
      boostStt: Boolean(r.boost_stt),
      notes: r.notes,
      createdAt: r.created_at
    }));
  }

  upsertMeetingGlossaryTerm(
    meetingId: string,
    input: UpsertGlossaryTermInput
  ): GlossaryTermEntry {
    const now = nowIso();
    const cleanTerm = input.term.trim();
    if (!cleanTerm) throw new Error('Term is required.');

    const aliases = Array.from(
      new Set((input.aliases ?? []).map((a) => a.trim()).filter(Boolean))
    );
    const existing = input.id
      ? (this.db
          .prepare('SELECT id, created_at FROM meeting_glossary WHERE id = ? AND meeting_id = ?')
          .get(input.id, meetingId) as { id: string; created_at: string } | undefined)
      : (this.db
          .prepare('SELECT id, created_at FROM meeting_glossary WHERE meeting_id = ? AND lower(term) = lower(?)')
          .get(meetingId, cleanTerm) as { id: string; created_at: string } | undefined);

    const id = existing?.id ?? input.id ?? randomUUID();
    const createdAt = existing?.created_at ?? now;

    if (existing) {
      this.db
        .prepare(
          `UPDATE meeting_glossary SET
            term = ?, expansion = ?, therapeutic_area = ?, category = ?,
            aliases_json = ?, source = ?, boost_stt = ?, notes = ?
           WHERE id = ?`
        )
        .run(
          cleanTerm,
          (input.expansion ?? '').trim(),
          (input.therapeuticArea ?? '').trim(),
          input.category ?? 'acronym',
          JSON.stringify(aliases),
          input.source ?? 'manual',
          input.boostStt !== false ? 1 : 0,
          (input.notes ?? '').trim(),
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO meeting_glossary (
            id, meeting_id, term, expansion, therapeutic_area, category,
            aliases_json, source, boost_stt, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          meetingId,
          cleanTerm,
          (input.expansion ?? '').trim(),
          (input.therapeuticArea ?? '').trim(),
          input.category ?? 'acronym',
          JSON.stringify(aliases),
          input.source ?? 'manual',
          input.boostStt !== false ? 1 : 0,
          (input.notes ?? '').trim(),
          createdAt
        );
    }

    return {
      id,
      meetingId,
      term: cleanTerm,
      expansion: (input.expansion ?? '').trim(),
      therapeuticArea: (input.therapeuticArea ?? '').trim(),
      category: input.category ?? 'acronym',
      aliases,
      source: input.source ?? 'manual',
      boostStt: input.boostStt !== false,
      notes: (input.notes ?? '').trim(),
      createdAt
    };
  }

  bulkUpsertMeetingGlossary(
    meetingId: string,
    entries: UpsertGlossaryTermInput[],
    replaceSources?: GlossarySource[]
  ): GlossaryTermEntry[] {
    this.inTransaction(() => {
      if (replaceSources && replaceSources.length > 0) {
        const placeholders = replaceSources.map(() => '?').join(', ');
        this.db
          .prepare(
            `DELETE FROM meeting_glossary WHERE meeting_id = ? AND source IN (${placeholders})`
          )
          .run(meetingId, ...replaceSources);
      }

      const existingRows = this.listMeetingGlossary(meetingId);
      const byLowerTerm = new Map(existingRows.map((r) => [r.term.toLowerCase(), r]));

      for (const entry of entries) {
        const cleanTerm = entry.term.trim();
        if (!cleanTerm) continue;
        const existing = byLowerTerm.get(cleanTerm.toLowerCase());
        // Preserve user manual edits unless incoming is manual
        if (existing && existing.source === 'manual' && entry.source !== 'manual') {
          continue;
        }
        const mergedAliases = Array.from(
          new Set([...(existing?.aliases ?? []), ...(entry.aliases ?? [])])
        );
        const saved = this.upsertMeetingGlossaryTerm(meetingId, {
          ...entry,
          id: existing?.id,
          aliases: mergedAliases
        });
        byLowerTerm.set(cleanTerm.toLowerCase(), saved);
      }
    });

    return this.listMeetingGlossary(meetingId);
  }

  deleteMeetingGlossaryTerm(id: string): boolean {
    const res = this.db.prepare('DELETE FROM meeting_glossary WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  listAgencyGlossary(): GlossaryTermEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM agency_glossary ORDER BY lower(term) ASC')
      .all() as Array<{
      id: string;
      term: string;
      expansion: string;
      therapeutic_area: string;
      category: string;
      aliases_json: string;
      notes: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      term: r.term,
      expansion: r.expansion,
      therapeuticArea: r.therapeutic_area,
      category: r.category as GlossaryCategory,
      aliases: safeParseStringArray(r.aliases_json),
      source: 'agency',
      boostStt: true,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  upsertAgencyGlossaryTerm(input: UpsertGlossaryTermInput): GlossaryTermEntry {
    const now = nowIso();
    const cleanTerm = input.term.trim();
    if (!cleanTerm) throw new Error('Term is required.');
    const aliases = Array.from(
      new Set((input.aliases ?? []).map((a) => a.trim()).filter(Boolean))
    );

    const existing = input.id
      ? (this.db
          .prepare('SELECT id, created_at FROM agency_glossary WHERE id = ?')
          .get(input.id) as { id: string; created_at: string } | undefined)
      : (this.db
          .prepare('SELECT id, created_at FROM agency_glossary WHERE lower(term) = lower(?)')
          .get(cleanTerm) as { id: string; created_at: string } | undefined);

    const id = existing?.id ?? input.id ?? randomUUID();
    const createdAt = existing?.created_at ?? now;

    if (existing) {
      this.db
        .prepare(
          `UPDATE agency_glossary SET
            term = ?, expansion = ?, therapeutic_area = ?, category = ?,
            aliases_json = ?, notes = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          cleanTerm,
          (input.expansion ?? '').trim(),
          (input.therapeuticArea ?? '').trim(),
          input.category ?? 'custom',
          JSON.stringify(aliases),
          (input.notes ?? '').trim(),
          now,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO agency_glossary (
            id, term, expansion, therapeutic_area, category, aliases_json, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          cleanTerm,
          (input.expansion ?? '').trim(),
          (input.therapeuticArea ?? '').trim(),
          input.category ?? 'custom',
          JSON.stringify(aliases),
          (input.notes ?? '').trim(),
          createdAt,
          now
        );
    }

    return {
      id,
      term: cleanTerm,
      expansion: (input.expansion ?? '').trim(),
      therapeuticArea: (input.therapeuticArea ?? '').trim(),
      category: input.category ?? 'custom',
      aliases,
      source: 'agency',
      boostStt: true,
      notes: (input.notes ?? '').trim(),
      createdAt,
      updatedAt: now
    };
  }

  deleteAgencyGlossaryTerm(id: string): boolean {
    const res = this.db.prepare('DELETE FROM agency_glossary WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  // --- Phase 4: Live Copilot Memory Ledger & Insights ---

  listMemoryAtoms(meetingId: string): MemoryAtom[] {
    const rows = this.db
      .prepare(
        `SELECT m.*, p.name AS speaker_name
         FROM memory_atoms m
         LEFT JOIN participants p ON p.id = m.participant_id
         WHERE m.meeting_id = ?
         ORDER BY m.timestamp_ms ASC, m.created_at ASC`
      )
      .all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      participant_id: string | null;
      speaker_label: string;
      speaker_name: string | null;
      timestamp_ms: number;
      slide_number: number | null;
      entity: string;
      stance: string;
      claim: string;
      quote_ref: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      participantId: r.participant_id,
      speakerLabel: r.speaker_label,
      speakerName: r.speaker_name ?? null,
      timestampMs: r.timestamp_ms,
      slideNumber: r.slide_number,
      entity: r.entity,
      stance: r.stance as MemoryAtomStance,
      claim: r.claim,
      quoteRef: r.quote_ref ?? '',
      createdAt: r.created_at
    }));
  }

  insertMemoryAtoms(
    meetingId: string,
    atoms: Array<Omit<MemoryAtom, 'id' | 'meetingId' | 'createdAt' | 'speakerName'>>
  ): MemoryAtom[] {
    if (atoms.length === 0) return [];
    const insertedIds: string[] = [];
    const now = nowIso();

    this.inTransaction(() => {
      const insert = this.db.prepare(
        `INSERT INTO memory_atoms (
          id, meeting_id, participant_id, speaker_label, timestamp_ms,
          slide_number, entity, stance, claim, quote_ref, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const a of atoms) {
        const id = randomUUID();
        insertedIds.push(id);
        insert.run(
          id,
          meetingId,
          a.participantId,
          a.speakerLabel,
          Math.max(0, Math.round(a.timestampMs)),
          a.slideNumber,
          a.entity.trim(),
          a.stance,
          a.claim.trim(),
          a.quoteRef.trim(),
          now
        );
      }
    });

    const idSet = new Set(insertedIds);
    return this.listMemoryAtoms(meetingId).filter((m) => idSet.has(m.id));
  }

  listInsights(meetingId: string, includeDismissed = false): LiveInsight[] {
    const sql = includeDismissed
      ? 'SELECT * FROM insights WHERE meeting_id = ? ORDER BY created_at DESC, timestamp_ms DESC'
      : 'SELECT * FROM insights WHERE meeting_id = ? AND is_dismissed = 0 ORDER BY created_at DESC, timestamp_ms DESC';
    const rows = this.db.prepare(sql).all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      category: string;
      severity: string | null;
      title: string;
      body: string;
      suggested_prompt: string | null;
      slide_number: number | null;
      related_speakers_json: string | null;
      evidence_json: string | null;
      timestamp_ms: number;
      is_dismissed: number;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      category: r.category as InsightCategory,
      severity: (r.severity as InsightSeverity | null) ?? 'info',
      title: r.title,
      body: r.body,
      suggestedPrompt: r.suggested_prompt ?? '',
      slideNumber: r.slide_number,
      relatedSpeakers: safeParseStringArray(r.related_speakers_json),
      evidence: safeParseStringArray(r.evidence_json),
      timestampMs: r.timestamp_ms,
      isDismissed: Boolean(r.is_dismissed),
      createdAt: r.created_at
    }));
  }

  insertInsights(
    meetingId: string,
    insights: Array<Omit<LiveInsight, 'id' | 'meetingId' | 'isDismissed' | 'createdAt'>>
  ): LiveInsight[] {
    if (insights.length === 0) return [];
    const insertedIds: string[] = [];
    const now = nowIso();

    this.inTransaction(() => {
      const insert = this.db.prepare(
        `INSERT INTO insights (
          id, meeting_id, category, severity, title, body, suggested_prompt,
          slide_number, related_speakers_json, evidence_json, timestamp_ms, is_dismissed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      );
      for (const ins of insights) {
        const id = randomUUID();
        insertedIds.push(id);
        insert.run(
          id,
          meetingId,
          ins.category,
          ins.severity,
          ins.title.trim(),
          ins.body.trim(),
          ins.suggestedPrompt.trim(),
          ins.slideNumber,
          JSON.stringify(ins.relatedSpeakers ?? []),
          JSON.stringify(ins.evidence ?? []),
          Math.max(0, Math.round(ins.timestampMs)),
          now
        );
      }
    });

    const idSet = new Set(insertedIds);
    return this.listInsights(meetingId, true).filter((i) => idSet.has(i.id));
  }

  dismissInsight(insightId: string): boolean {
    const res = this.db
      .prepare('UPDATE insights SET is_dismissed = 1 WHERE id = ?')
      .run(insightId);
    return Number(res.changes) > 0;
  }

  restoreDismissedInsights(meetingId: string): number {
    const res = this.db
      .prepare('UPDATE insights SET is_dismissed = 0 WHERE meeting_id = ? AND is_dismissed = 1')
      .run(meetingId);
    return Number(res.changes);
  }

  clearMeetingAgentData(meetingId: string): void {
    this.inTransaction(() => {
      this.db.prepare('DELETE FROM memory_atoms WHERE meeting_id = ?').run(meetingId);
      this.db.prepare('DELETE FROM insights WHERE meeting_id = ?').run(meetingId);
      this.db
        .prepare('UPDATE meetings SET agent_cursor_end_ms = 0, updated_at = ? WHERE id = ?')
        .run(nowIso(), meetingId);
    });
  }

  getAgentCursorEndMs(meetingId: string): number {
    const row = this.db
      .prepare('SELECT agent_cursor_end_ms FROM meetings WHERE id = ?')
      .get(meetingId) as { agent_cursor_end_ms?: number } | undefined;
    return row?.agent_cursor_end_ms ?? 0;
  }

  updateAgentCursorEndMs(meetingId: string, cursorMs: number): void {
    this.db
      .prepare('UPDATE meetings SET agent_cursor_end_ms = ?, updated_at = ? WHERE id = ?')
      .run(Math.max(0, Math.round(cursorMs)), nowIso(), meetingId);
  }

  // --- Phase 5: Executive Summaries, Brand Kits & Exported Deliverables ---

  getMeetingSummary(meetingId: string): StoredMeetingSummary | null {
    const row = this.db
      .prepare('SELECT * FROM meeting_summaries WHERE meeting_id = ?')
      .get(meetingId) as
      | {
          meeting_id: string;
          summary_json: string;
          anonymize_kols: number;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      meetingId: row.meeting_id,
      summary: JSON.parse(row.summary_json) as ExecutiveSummaryData,
      anonymizeKols: Boolean(row.anonymize_kols),
      updatedAt: row.updated_at
    };
  }

  upsertMeetingSummary(
    meetingId: string,
    summary: ExecutiveSummaryData,
    anonymizeKols: boolean
  ): StoredMeetingSummary {
    const now = nowIso();
    const existing = this.db
      .prepare('SELECT meeting_id FROM meeting_summaries WHERE meeting_id = ?')
      .get(meetingId);
    const json = JSON.stringify(summary);
    if (existing) {
      this.db
        .prepare(
          'UPDATE meeting_summaries SET summary_json = ?, anonymize_kols = ?, updated_at = ? WHERE meeting_id = ?'
        )
        .run(json, anonymizeKols ? 1 : 0, now, meetingId);
    } else {
      this.db
        .prepare(
          'INSERT INTO meeting_summaries (meeting_id, summary_json, anonymize_kols, updated_at) VALUES (?, ?, ?, ?)'
        )
        .run(meetingId, json, anonymizeKols ? 1 : 0, now);
    }
    return {
      meetingId,
      summary,
      anonymizeKols,
      updatedAt: now
    };
  }

  insertDeliverableExport(input: {
    meetingId: string;
    kind: 'pptx' | 'docx' | 'md';
    fileName: string;
    filePath: string;
    brandKitName: string;
    anonymized: boolean;
  }): DeliverableExportRecord {
    const id = randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO deliverable_exports (
          id, meeting_id, kind, file_name, file_path, brand_kit_name, anonymized, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.meetingId,
        input.kind,
        input.fileName,
        input.filePath,
        input.brandKitName,
        input.anonymized ? 1 : 0,
        now
      );

    return {
      id,
      meetingId: input.meetingId,
      kind: input.kind,
      fileName: input.fileName,
      filePath: input.filePath,
      brandKitName: input.brandKitName,
      anonymized: input.anonymized,
      createdAt: now
    };
  }

  listDeliverableExports(meetingId: string): DeliverableExportRecord[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM deliverable_exports WHERE meeting_id = ? ORDER BY created_at DESC'
      )
      .all(meetingId) as Array<{
      id: string;
      meeting_id: string;
      kind: 'pptx' | 'docx' | 'md';
      file_name: string;
      file_path: string;
      brand_kit_name: string;
      anonymized: number;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      kind: r.kind,
      fileName: r.file_name,
      filePath: r.file_path,
      brandKitName: r.brand_kit_name,
      anonymized: Boolean(r.anonymized),
      createdAt: r.created_at
    }));
  }

  listBrandKits(): BrandKit[] {
    const rows = this.db
      .prepare('SELECT * FROM brand_kits ORDER BY is_default DESC, created_at ASC')
      .all() as Array<{
      id: string;
      name: string;
      agency_name: string;
      client_name: string;
      primary_color: string;
      accent_color: string;
      secondary_color: string;
      background_color: string;
      text_color: string;
      font_face: string;
      footer_text: string;
      logo_path: string;
      is_default: number;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      agencyName: r.agency_name,
      clientName: r.client_name,
      primaryColor: r.primary_color,
      accentColor: r.accent_color,
      secondaryColor: r.secondary_color,
      backgroundColor: r.background_color,
      textColor: r.text_color,
      fontFace: r.font_face,
      footerText: r.footer_text,
      logoPath: r.logo_path,
      isDefault: Boolean(r.is_default),
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  getBrandKit(id: string): BrandKit | null {
    return this.listBrandKits().find((k) => k.id === id) ?? null;
  }

  upsertBrandKit(input: UpsertBrandKitInput): BrandKit {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Brand kit name is required.');
    const now = nowIso();
    const existing = input.id ? this.getBrandKit(input.id) : null;
    const id = existing?.id ?? input.id ?? randomUUID();

    return this.inTransaction(() => {
      if (input.isDefault) {
        this.db.prepare('UPDATE brand_kits SET is_default = 0').run();
      }

      const primaryColor = input.primaryColor ?? existing?.primaryColor ?? '#0F294A';
      const accentColor = input.accentColor ?? existing?.accentColor ?? '#4F46E5';
      const secondaryColor = input.secondaryColor ?? existing?.secondaryColor ?? '#334155';
      const backgroundColor = input.backgroundColor ?? existing?.backgroundColor ?? '#F8FAFC';
      const textColor = input.textColor ?? existing?.textColor ?? '#0F172A';
      const fontFace = input.fontFace ?? existing?.fontFace ?? 'Calibri';
      const footerText =
        input.footerText ??
        existing?.footerText ??
        'Confidential — Advisory Board Deliverable';
      const agencyName = input.agencyName ?? existing?.agencyName ?? '';
      const clientName = input.clientName ?? existing?.clientName ?? '';
      const logoPath = input.logoPath ?? existing?.logoPath ?? '';
      const isDefault = input.isDefault ?? existing?.isDefault ?? false;

      if (existing) {
        this.db
          .prepare(
            `UPDATE brand_kits SET
              name = ?, agency_name = ?, client_name = ?, primary_color = ?, accent_color = ?,
              secondary_color = ?, background_color = ?, text_color = ?, font_face = ?,
              footer_text = ?, logo_path = ?, is_default = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            cleanName,
            agencyName.trim(),
            clientName.trim(),
            primaryColor.trim(),
            accentColor.trim(),
            secondaryColor.trim(),
            backgroundColor.trim(),
            textColor.trim(),
            fontFace.trim(),
            footerText.trim(),
            logoPath.trim(),
            isDefault ? 1 : 0,
            now,
            id
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO brand_kits (
              id, name, agency_name, client_name, primary_color, accent_color,
              secondary_color, background_color, text_color, font_face, footer_text,
              logo_path, is_default, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            cleanName,
            agencyName.trim(),
            clientName.trim(),
            primaryColor.trim(),
            accentColor.trim(),
            secondaryColor.trim(),
            backgroundColor.trim(),
            textColor.trim(),
            fontFace.trim(),
            footerText.trim(),
            logoPath.trim(),
            isDefault ? 1 : 0,
            now,
            now
          );
      }

      return this.getBrandKit(id)!;
    });
  }

  deleteBrandKit(id: string): boolean {
    const kits = this.listBrandKits();
    if (kits.length <= 1) {
      throw new Error('Keep at least one Brand Kit available.');
    }
    const res = this.db.prepare('DELETE FROM brand_kits WHERE id = ?').run(id);
    const remaining = this.listBrandKits();
    if (remaining.length > 0 && !remaining.some((k) => k.isDefault)) {
      this.db
        .prepare('UPDATE brand_kits SET is_default = 1 WHERE id = ?')
        .run(remaining[0].id);
    }
    return Number(res.changes) > 0;
  }

  clearAllVoiceprints(): {
    libraryDeleted: number;
    meetingVoiceprintsDeleted: number;
  } {
    return this.inTransaction(() => {
      const libRes = this.db.prepare('DELETE FROM voice_library').run();
      const vpRes = this.db.prepare('DELETE FROM meeting_voiceprints').run();
      this.db.prepare('UPDATE participants SET voiceprint_json = NULL').run();
      return {
        libraryDeleted: Number(libRes.changes),
        meetingVoiceprintsDeleted: Number(vpRes.changes)
      };
    });
  }

  listChatMessages(meetingId: string): LlmChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT role, content, provider, model, created_at
         FROM meeting_chat_messages
         WHERE meeting_id = ?
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(meetingId) as Array<{
      role: string;
      content: string;
      provider: string | null;
      model: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      role: r.role === 'assistant' ? 'assistant' : 'user',
      content: r.content,
      timestamp: r.created_at,
      provider: r.provider ? (r.provider as LlmProviderId) : undefined,
      model: r.model ?? undefined
    }));
  }

  appendChatMessage(meetingId: string, msg: LlmChatMessage): LlmChatMessage {
    const ts = msg.timestamp || nowIso();
    this.db
      .prepare(
        `INSERT INTO meeting_chat_messages (
          id, meeting_id, role, content, provider, model, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        randomUUID(),
        meetingId,
        msg.role,
        msg.content,
        msg.provider ?? null,
        msg.model ?? null,
        ts
      );
    return {
      role: msg.role,
      content: msg.content,
      timestamp: ts,
      provider: msg.provider,
      model: msg.model
    };
  }

  clearChatMessages(meetingId: string): void {
    this.db
      .prepare('DELETE FROM meeting_chat_messages WHERE meeting_id = ?')
      .run(meetingId);
  }
}
