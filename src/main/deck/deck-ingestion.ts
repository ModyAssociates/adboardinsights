import fs from 'node:fs';
import path from 'node:path';
import type {
  DeckIngestProgressEvent,
  GlossaryCategory,
  GlossaryTermEntry,
  Meeting,
  MeetingDocument,
  MeetingSlide,
  Participant,
  ParticipantRole,
  SlideSummaryData,
  UpsertGlossaryTermInput
} from '../../shared/types';
import type { BootstrapStore } from '../config/bootstrap-store';
import type { SecretStore } from '../config/secret-store';
import {
  buildMeetingGlossaryDeterministic,
  extractRosterHeuristicsFromText,
  selectDeepgramBoostTerms
} from '../glossary/glossary-engine';
import type { LlmImageInput } from '../providers/llm/llm-adapter';
import {
  completeWithActiveLlm,
  isLlmConfigured
} from '../providers/llm/llm-router';
import { runWithAuditContext } from '../security/network-guard';
import { createLlmPrivacyContext } from '../security/redaction';
import type { WorkspaceManager } from '../storage/workspace-manager';
import { parseDocumentFile, type ParsedSlidePage } from './document-parser';

interface LlmExtractedDeckPayload {
  inferredTherapeuticArea?: string;
  participants?: Array<{
    name?: string;
    role?: string;
    affiliation?: string;
  }>;
  glossaryTerms?: Array<{
    term?: string;
    expansion?: string;
    category?: string;
    aliases?: string[];
  }>;
  slideSummaries?: Array<{
    slideNumber?: number;
    summary?: string;
    keyPoints?: string[];
    dataMetrics?: string[];
    discussionQuestions?: string[];
    keyTerms?: string[];
    visualNotes?: string;
  }>;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function extractJsonObject(raw: string): LlmExtractedDeckPayload | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as LlmExtractedDeckPayload;
  } catch {
    return null;
  }
}

function toLlmImageInput(filePath: string): LlmImageInput | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (stat.size < 2500 || stat.size > 4_000_000) return null;
  const ext = path.extname(filePath).toLowerCase();
  const mimeType: LlmImageInput['mimeType'] =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
  return {
    mimeType,
    base64: fs.readFileSync(filePath).toString('base64')
  };
}

function extractSimpleKeyTermsFromSlide(
  slide: ParsedSlidePage,
  glossary: GlossaryTermEntry[]
): string[] {
  const combined = `${slide.title}\n${slide.bodyText}\n${slide.notesText}`;
  const found: string[] = [];
  const seen = new Set<string>();

  for (const g of glossary) {
    if (combined.toLowerCase().includes(g.term.toLowerCase())) {
      const k = g.term.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        found.push(g.term);
      }
    }
  }

  // Also capture capitalized acronyms like TLIF, GLP-1, HbA1c, SGLT2 directly from slide
  const acroMatches = combined.match(/\b[A-Z][A-Za-z0-9-]{1,12}\b/g) ?? [];
  for (const tok of acroMatches) {
    if (tok.length >= 2 && /[A-Z]/.test(tok) && !seen.has(tok.toLowerCase())) {
      if (/^(?:THE|AND|FOR|WITH|FROM|THIS|THAT|SLIDE|PAGE|DATA|STUDY)$/i.test(tok)) {
        continue;
      }
      seen.add(tok.toLowerCase());
      found.push(tok);
      if (found.length >= 10) break;
    }
  }

  return found.slice(0, 10);
}

function extractBulletPointsDeterministic(bodyText: string): string[] {
  return bodyText
    .split(/\r?\n/)
    .map((l) => l.replace(/^[•\-*\u2022]+\s*/, '').trim())
    .filter((l) => l.length >= 12 && l.length <= 220)
    .slice(0, 4);
}

async function analyzeDeckWithByokLlm(options: {
  meeting: Meeting;
  slides: ParsedSlidePage[];
  fullText: string;
  bootstrapStore: BootstrapStore;
  secretStore: SecretStore;
}): Promise<LlmExtractedDeckPayload | null> {
  const cfg = options.bootstrapStore.getConfig();
  const provider = cfg.activeLlm;
  if (!isLlmConfigured(provider, cfg, options.secretStore)) {
    return null;
  }

  const privacyCtx = createLlmPrivacyContext({
    privacy: cfg.privacy
  });

  const textContext =
    options.slides.length > 0
      ? options.slides
          .slice(0, 50)
          .map(
            (s) =>
              `Slide ${s.slideNumber} | Title: ${s.title}\nBody: ${s.bodyText.slice(0, 650)}${s.notesText ? `\nNotes: ${s.notesText.slice(0, 350)}` : ''}`
          )
          .join('\n\n')
          .slice(0, 34_000)
      : options.fullText.slice(0, 34_000);

  // Attach up to 5 largest slide chart/figure images for multimodal Vision extraction
  const visualCandidates = options.slides
    .filter((s) => Boolean(s.imagePath && fs.existsSync(s.imagePath)))
    .map((s) => ({
      slideNumber: s.slideNumber,
      title: s.title,
      img: toLlmImageInput(s.imagePath),
      size: fs.statSync(s.imagePath).size
    }))
    .filter((x): x is { slideNumber: number; title: string; img: LlmImageInput; size: number } => Boolean(x.img))
    .sort((a, b) => b.size - a.size)
    .slice(0, 5);

  const systemPrompt = [
    'You are a medical communications clinical analyst preparing an Advisory Board workspace.',
    'Extract structured intelligence strictly from the provided AdBoard slides/document text and slide images.',
    'Return ONLY valid JSON matching this schema:',
    '{',
    '  "inferredTherapeuticArea": "string (e.g. Oncology & Hematology, Endocrinology & Cardiometabolic, Spine & Orthopedics)",',
    '  "participants": [{ "name": "string", "role": "kol|client|agency", "affiliation": "string" }],',
    '  "glossaryTerms": [{ "term": "canonical acronym/drug", "expansion": "precise TA-specific expansion", "category": "acronym|drug|class|biomarker|endpoint|procedure|disease|organization", "aliases": ["spoken mishearing or variant"] }],',
    '  "slideSummaries": [{ "slideNumber": 1, "summary": "1-2 sentence synthesis", "keyPoints": ["..."], "dataMetrics": ["e.g. HR 0.62, mPFS 25.5 mo"], "discussionQuestions": ["..."], "keyTerms": ["..."], "visualNotes": "chart/graph summary if visual present" }]',
    '}',
    'Rules: Keep role as "kol" for clinicians/NPs/PAs/researchers, "client" for pharma sponsor team, "agency" for moderators/medcomms staff. Resolve ambiguous acronyms using the therapeutic area of this deck.'
  ].join('\n');

  const rawUserPrompt = [
    `Meeting Title: ${options.meeting.title}`,
    options.meeting.clientName ? `Pharma Client: ${options.meeting.clientName}` : '',
    options.meeting.therapeuticArea
      ? `Therapeutic Area Hint: ${options.meeting.therapeuticArea}`
      : '',
    visualCandidates.length > 0
      ? `Attached images correspond to slides: ${visualCandidates.map((v) => `Slide ${v.slideNumber} (${v.title})`).join(', ')}. Include key chart numbers/findings in dataMetrics and visualNotes.`
      : '',
    '---',
    textContext
  ]
    .filter(Boolean)
    .join('\n\n');

  const redactedSystem = privacyCtx.redactText(systemPrompt).text;
  const redactedUser = privacyCtx.redactText(rawUserPrompt).text;

  try {
    const res = await runWithAuditContext(
      {
        purpose: 'deck-analysis',
        provider,
        redactionApplied: privacyCtx.wasRedacted()
      },
      () =>
        completeWithActiveLlm(cfg, options.secretStore, {
          systemPrompt: redactedSystem,
          messages: [
            {
              role: 'user',
              content: redactedUser,
              images: visualCandidates.map((v) => v.img)
            }
          ],
          maxTokens: 2800,
          temperature: 0.1
        })
    );
    return extractJsonObject(res.reply);
  } catch {
    return null;
  }
}

export async function ingestMeetingDocumentFile(options: {
  workspaceManager: WorkspaceManager;
  bootstrapStore: BootstrapStore;
  secretStore: SecretStore;
  meetingId: string;
  filePath: string;
  kind: 'deck' | 'reference';
  onProgress?: (event: DeckIngestProgressEvent) => void;
}): Promise<{
  meeting: Meeting;
  document: MeetingDocument;
  slides: MeetingSlide[];
  participants: Participant[];
  glossary: GlossaryTermEntry[];
  llmUsed: boolean;
}> {
  const { workspaceManager, bootstrapStore, secretStore, meetingId, filePath, kind } = options;
  const emit = (stage: DeckIngestProgressEvent['stage'], percent: number, message: string) => {
    options.onProgress?.({ meetingId, stage, percent, message });
  };

  if (!fs.existsSync(filePath)) {
    throw new Error('Selected file does not exist.');
  }

  const db = workspaceManager.getDb();
  const meeting = db.getMeeting(meetingId);
  if (!meeting) {
    throw new Error(`Meeting ${meetingId} not found.`);
  }

  try {
    const paths = workspaceManager.ensureMeetingDirectories(meeting);
    const originalName = path.basename(filePath);
    const destName = `${Date.now()}_${sanitizeFileName(originalName)}`;
    const storedPath = path.join(paths.uploads, destName);

    emit('copying', 12, `Copying ${originalName} into local AdBoard folder...`);
    fs.copyFileSync(filePath, storedPath);

    emit('parsing', 30, `Extracting text, notes, and visuals from ${originalName}...`);
    const parsed = await parseDocumentFile({
      filePath: storedPath,
      kind,
      assetsOutDir: paths.deckCache
    });

    const document = db.insertMeetingDocument({
      meetingId,
      kind,
      fileName: originalName,
      storedPath,
      fileType: parsed.fileType,
      pageCount: parsed.pageCount,
      extractedText: parsed.fullText
    });

    const allDocTexts = db
      .getMeetingDocumentTexts(meetingId)
      .map((d) => d.extractedText)
      .join('\n\n');

    emit('glossary', 50, 'Building therapeutic-area scientific glossary...');
    const agencyTerms = db.listAgencyGlossary();
    const deterministic = buildMeetingGlossaryDeterministic({
      meeting,
      documentsText: allDocTexts,
      agencyTerms
    });

    let effectiveTa =
      meeting.therapeuticArea.trim() || deterministic.inferredTherapeuticAreas[0] || '';

    emit('analyzing', 65, 'Extracting slide intelligence, key metrics, and attendee roster...');
    const llmData = await analyzeDeckWithByokLlm({
      meeting,
      slides: parsed.slides,
      fullText: allDocTexts,
      bootstrapStore,
      secretStore
    });

    if (llmData?.inferredTherapeuticArea && !meeting.therapeuticArea.trim()) {
      effectiveTa = llmData.inferredTherapeuticArea.trim();
    }

    const validCategories = new Set<GlossaryCategory>([
      'acronym',
      'drug',
      'class',
      'biomarker',
      'endpoint',
      'procedure',
      'disease',
      'organization',
      'custom'
    ]);

    const combinedEntries: UpsertGlossaryTermInput[] = [...deterministic.entries];
    if (llmData?.glossaryTerms) {
      for (const gt of llmData.glossaryTerms) {
        const term = (gt.term ?? '').trim();
        if (!term) continue;
        const cat = (gt.category ?? 'acronym').toLowerCase() as GlossaryCategory;
        combinedEntries.push({
          term,
          expansion: (gt.expansion ?? '').trim(),
          therapeuticArea: effectiveTa,
          category: validCategories.has(cat) ? cat : 'acronym',
          aliases: Array.isArray(gt.aliases) ? gt.aliases.map(String) : [],
          source: 'llm',
          boostStt: true,
          notes: `Extracted from ${originalName} with AI context`
        });
      }
    }

    const savedGlossary = db.bulkUpsertMeetingGlossary(
      meetingId,
      combinedEntries,
      ['ontology', 'deck', 'agency', 'llm']
    );

    // Upsert extracted participants without overwriting existing assignments
    const existingParticipants = db.listParticipants(meetingId);
    const existingNames = new Set(existingParticipants.map((p) => p.name.toLowerCase()));

    const candidateRoster: Array<{ name: string; role: ParticipantRole; affiliation: string }> =
      [];

    if (
      llmData?.participants &&
      llmData.participants.length > 0 &&
      !bootstrapStore.getConfig().privacy?.redactKolNamesBeforeLlm
    ) {
      for (const p of llmData.participants) {
        const name = (p.name ?? '').trim();
        if (!name) continue;
        const roleRaw = (p.role ?? 'kol').toLowerCase();
        const role: ParticipantRole =
          roleRaw === 'client' || roleRaw === 'agency' || roleRaw === 'kol' ? roleRaw : 'kol';
        candidateRoster.push({
          name,
          role,
          affiliation: (p.affiliation ?? '').trim()
        });
      }
    } else {
      candidateRoster.push(...extractRosterHeuristicsFromText(parsed.fullText));
    }

    for (const p of candidateRoster) {
      const stripped = p.name.replace(/^Dr\.?\s+/i, '').toLowerCase();
      const duplicate = existingParticipants.some(
        (ex) =>
          ex.name.toLowerCase() === p.name.toLowerCase() ||
          ex.name.replace(/^Dr\.?\s+/i, '').toLowerCase() === stripped
      );
      if (!duplicate && !existingNames.has(p.name.toLowerCase())) {
        existingNames.add(p.name.toLowerCase());
        db.upsertParticipant({
          meetingId,
          name: p.name,
          role: p.role,
          affiliation: p.affiliation
        });
      }
    }

    emit('saving', 88, 'Saving slides and compiled vocabulary locally...');
    let savedSlides: MeetingSlide[] = db.listMeetingSlides(meetingId);
    if (kind === 'deck' && parsed.slides.length > 0) {
      const llmSlideMap = new Map(
        (llmData?.slideSummaries ?? [])
          .filter((s) => typeof s.slideNumber === 'number')
          .map((s) => [s.slideNumber!, s])
      );

      const preparedSlides = parsed.slides.map((ps) => {
        const llmSlide = llmSlideMap.get(ps.slideNumber);
        const detBullets = extractBulletPointsDeterministic(ps.bodyText);
        const detTerms = extractSimpleKeyTermsFromSlide(ps, savedGlossary);
        const summary: SlideSummaryData = {
          summary: llmSlide?.summary?.trim() || detBullets.slice(0, 2).join(' ') || ps.title,
          keyPoints:
            llmSlide?.keyPoints && llmSlide.keyPoints.length > 0
              ? llmSlide.keyPoints.map(String)
              : detBullets,
          dataMetrics:
            llmSlide?.dataMetrics?.map(String) ?? [],
          discussionQuestions:
            llmSlide?.discussionQuestions?.map(String) ?? [],
          keyTerms:
            llmSlide?.keyTerms && llmSlide.keyTerms.length > 0
              ? llmSlide.keyTerms.map(String)
              : detTerms,
          visualNotes: llmSlide?.visualNotes?.trim() || '',
          bodyText: ps.bodyText,
          notesText: ps.notesText,
          assetPaths: ps.assetPaths
        };
        return {
          slideNumber: ps.slideNumber,
          title: ps.title,
          imagePath: ps.imagePath,
          summary
        };
      });

      savedSlides = db.replaceMeetingSlides(meetingId, preparedSlides);
    }

    const updatedParticipants = db.listParticipants(meetingId);
    const compiledVocab = selectDeepgramBoostTerms({
      glossary: savedGlossary,
      manualVocab: meeting.vocabulary,
      activeSlideTerms: savedSlides[0]?.summary.keyTerms ?? [],
      participantNames: updatedParticipants.map((p) => p.name)
    });

    const updatedMeeting = db.updateMeeting(meetingId, {
      therapeuticArea: effectiveTa || undefined,
      vocabulary: compiledVocab
    })!;

    workspaceManager.writeMeetingSnapshot(updatedMeeting);
    workspaceManager.writeDeckIndexSnapshot(updatedMeeting);

    emit(
      'completed',
      100,
      kind === 'deck'
        ? `Ready! Indexed ${savedSlides.length} slides and ${savedGlossary.length} clinical terms.`
        : `Ready! Extracted ${savedGlossary.length} clinical terms from ${originalName}.`
    );

    return {
      meeting: updatedMeeting,
      document,
      slides: savedSlides,
      participants: updatedParticipants,
      glossary: savedGlossary,
      llmUsed: Boolean(llmData)
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emit('error', 0, msg);
    throw err;
  }
}

export function rebuildMeetingGlossaryFromLocalData(
  workspaceManager: WorkspaceManager,
  meetingId: string
): {
  meeting: Meeting;
  glossary: GlossaryTermEntry[];
} {
  const db = workspaceManager.getDb();
  const meeting = db.getMeeting(meetingId);
  if (!meeting) throw new Error(`Meeting ${meetingId} not found.`);

  const allDocTexts = db
    .getMeetingDocumentTexts(meetingId)
    .map((d) => d.extractedText)
    .join('\n\n');
  const agencyTerms = db.listAgencyGlossary();
  const det = buildMeetingGlossaryDeterministic({
    meeting,
    documentsText: allDocTexts,
    agencyTerms
  });

  const savedGlossary = db.bulkUpsertMeetingGlossary(
    meetingId,
    det.entries,
    ['ontology', 'deck', 'agency']
  );

  const participants = db.listParticipants(meetingId);
  const slides = db.listMeetingSlides(meetingId);
  const activeSlide =
    slides.find((s) => s.slideNumber === meeting.activeSlideNumber) ?? slides[0];

  const compiledVocab = selectDeepgramBoostTerms({
    glossary: savedGlossary,
    manualVocab: meeting.vocabulary,
    activeSlideTerms: activeSlide?.summary.keyTerms ?? [],
    participantNames: participants.map((p) => p.name)
  });

  const effectiveTa =
    meeting.therapeuticArea.trim() || det.inferredTherapeuticAreas[0] || '';
  const updatedMeeting = db.updateMeeting(meetingId, {
    therapeuticArea: effectiveTa || undefined,
    vocabulary: compiledVocab
  })!;

  workspaceManager.writeMeetingSnapshot(updatedMeeting);
  workspaceManager.writeDeckIndexSnapshot(updatedMeeting);

  return {
    meeting: updatedMeeting,
    glossary: savedGlossary
  };
}
