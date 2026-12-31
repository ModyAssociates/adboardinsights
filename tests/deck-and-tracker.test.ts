import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseDocxFile, parsePptxFile } from '../src/main/deck/document-parser';
import { findRelevantSlides, LiveSlideTracker } from '../src/main/deck/slide-tracker';
import { AdboardDatabase } from '../src/main/storage/database';
import type { MeetingSlide } from '../src/shared/types';

async function createSamplePptx(destPath: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'
  );
  zip.file(
    'ppt/presentation.xml',
    `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst>
        <p:sldId id="256" r:id="rId1"/>
        <p:sldId id="257" r:id="rId2"/>
      </p:sldIdLst>
    </p:presentation>`
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
    </Relationships>`
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Efficacy of GLP-1 Agonists on HbA1c</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Mean HbA1c reduction was -1.6% at week 52.</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld>
    </p:sld>`
  );
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart1.png"/>
      <Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
    </Relationships>`
  );
  zip.file(
    'ppt/notesSlides/notesSlide1.xml',
    `<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Probe KOLs on GI tolerability titration.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
    </p:notes>`
  );
  zip.file(
    'ppt/slides/slide2.xml',
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Renal Outcomes with SGLT2 Inhibitors</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Preserved eGFR slope across CKD subgroups.</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld>
    </p:sld>`
  );
  // Create a synthetic 2400-byte image asset (> 1500 byte threshold)
  const fakePng = Buffer.alloc(2400, 0x89);
  zip.file('ppt/media/chart1.png', fakePng);

  const out = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(destPath, out);
}

async function createSampleDocx(destPath: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Pre-read Background Briefing</w:t></w:r></w:p>
        <w:p><w:r><w:t>Transforaminal Lumbar Interbody Fusion (TLIF) clinical outcomes summary.</w:t></w:r></w:p>
      </w:body>
    </w:document>`
  );
  const out = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(destPath, out);
}

describe('Phase 3 Document Parser, Migration v3 & Live Slide Tracker', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-deck-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('parses PPTX slide order, notes, images, and DOCX paragraphs cleanly', async () => {
    const pptxPath = path.join(tempDir, 'sample-deck.pptx');
    const assetsDir = path.join(tempDir, 'assets');
    await createSamplePptx(pptxPath);

    const parsed = await parsePptxFile(pptxPath, assetsDir);
    expect(parsed.fileType).toBe('pptx');
    expect(parsed.pageCount).toBe(2);
    expect(parsed.slides[0].title).toBe('Efficacy of GLP-1 Agonists on HbA1c');
    expect(parsed.slides[0].notesText).toContain('GI tolerability titration');
    expect(parsed.slides[0].imagePath).toBeTruthy();
    expect(fs.existsSync(parsed.slides[0].imagePath)).toBe(true);
    expect(parsed.slides[1].title).toBe('Renal Outcomes with SGLT2 Inhibitors');

    const docxPath = path.join(tempDir, 'briefing.docx');
    await createSampleDocx(docxPath);
    const parsedDocx = await parseDocxFile(docxPath);
    expect(parsedDocx.fileType).toBe('docx');
    expect(parsedDocx.fullText).toContain('Transforaminal Lumbar Interbody Fusion (TLIF)');
  });

  it('tracks live slide discussion with explicit cues, forward bias, and manual pin', () => {
    const slides: MeetingSlide[] = [
      {
        id: 's1',
        meetingId: 'm1',
        slideNumber: 1,
        title: 'Faculty Introductions & Objectives',
        imagePath: '',
        summary: {
          summary: 'Welcome and advisory board agenda',
          keyPoints: ['Review goals'],
          dataMetrics: [],
          discussionQuestions: [],
          keyTerms: ['agenda', 'objectives'],
          visualNotes: '',
          bodyText: 'Moderators and KOL faculty overview',
          notesText: '',
          assetPaths: []
        },
        createdAt: ''
      },
      {
        id: 's2',
        meetingId: 'm1',
        slideNumber: 2,
        title: 'SGLT2 Inhibitors Renal Protection Data',
        imagePath: '',
        summary: {
          summary: 'SGLT2 eGFR slope and UACR albuminuria reduction',
          keyPoints: ['SGLT2 improves eGFR slope in CKD'],
          dataMetrics: ['28% risk reduction'],
          discussionQuestions: ['When do you initiate SGLT2 therapy?'],
          keyTerms: ['SGLT2', 'eGFR', 'UACR', 'CKD'],
          visualNotes: '',
          bodyText: 'Renal protection DKA monitoring eGFR decline',
          notesText: '',
          assetPaths: []
        },
        createdAt: ''
      },
      {
        id: 's3',
        meetingId: 'm1',
        slideNumber: 3,
        title: 'GLP-1 Titration & Nausea Management',
        imagePath: '',
        summary: {
          summary: 'Step-up dosing reduces GI discontinuation',
          keyPoints: ['Educate patients on satiety'],
          dataMetrics: ['12% discontinuation'],
          discussionQuestions: [],
          keyTerms: ['GLP-1', 'nausea', 'titration'],
          visualNotes: '',
          bodyText: 'Vomiting dehydration counseling',
          notesText: '',
          assetPaths: []
        },
        createdAt: ''
      }
    ];

    const tracker = new LiveSlideTracker(slides, 1);
    expect(tracker.getCurrentSlideNumber()).toBe(1);

    // Semantic turn matching Slide 2 advances cleanly
    const ev2 = tracker.evaluateTurn(
      'Looking at the renal protection curve, SGLT2 initiation clearly slows eGFR decline and improves UACR in CKD.'
    );
    expect(ev2.slideNumber).toBe(2);
    expect(ev2.changed).toBe(true);

    // Explicit verbal cue moves directly to Slide 3
    const ev3 = tracker.evaluateTurn("Let's jump to Slide 3 to talk through nausea.");
    expect(ev3.slideNumber).toBe(3);
    expect(ev3.confidence).toBeGreaterThan(0.95);

    // Pinning freezes automatic tracking
    tracker.setAutoFollow(false);
    const pinnedEv = tracker.evaluateTurn('Go back to Slide 1 agenda.');
    expect(pinnedEv.slideNumber).toBe(3);
    expect(pinnedEv.changed).toBe(false);

    const relevant = findRelevantSlides(slides, 'eGFR slope and UACR albuminuria', 3, 2);
    expect(relevant[0].slideNumber).toBe(2);
  });

  it('persists Phase 3 tables (slides, documents, active_slide_number, glossaries) in SQLite', () => {
    const db = new AdboardDatabase(path.join(tempDir, 'workspace.sqlite'));
    const m = db.createMeeting({
      title: 'Cardio AdBoard',
      therapeuticArea: 'Cardiology & Vascular',
      folderName: 'cardio-adboard'
    });

    const slides = db.replaceMeetingSlides(m.id, [
      {
        slideNumber: 1,
        title: 'HFpEF Primary Endpoint',
        imagePath: '',
        summary: {
          summary: 'NT-proBNP and LVEF preservation',
          keyPoints: ['Reduced hospitalization'],
          dataMetrics: ['HR 0.78'],
          discussionQuestions: [],
          keyTerms: ['HFpEF', 'NT-proBNP', 'LVEF'],
          visualNotes: '',
          bodyText: 'Kaplan-Meier plot',
          notesText: '',
          assetPaths: []
        }
      }
    ]);
    expect(slides).toHaveLength(1);

    db.insertMeetingDocument({
      meetingId: m.id,
      kind: 'deck',
      fileName: 'deck.pptx',
      storedPath: path.join(tempDir, 'deck.pptx'),
      fileType: 'pptx',
      pageCount: 1,
      extractedText: 'HFpEF Primary Endpoint'
    });
    expect(db.listMeetingDocuments(m.id)).toHaveLength(1);

    db.updateMeetingActiveSlide(m.id, 1);
    expect(db.getMeeting(m.id)?.activeSlideNumber).toBe(1);

    db.close();
  });
});
