import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeTalkTimeMetrics } from '../src/main/agent/talk-time';
import { BootstrapStore } from '../src/main/config/bootstrap-store';
import { SecretStore, type SafeStorageLike } from '../src/main/config/secret-store';
import { buildBrandedPptxDeck } from '../src/main/deliverables/pptx-builder';
import { extractBrandKitFromPptx } from '../src/main/deliverables/pptx-theme-extractor';
import {
  exportExecutiveSummaryDocx,
  exportExecutiveSummaryMarkdown
} from '../src/main/deliverables/report-exporter';
import {
  anonymizeExecutiveSummary,
  generateExecutiveSummary,
  verifyVerbatimQuotes
} from '../src/main/deliverables/summary-generator';
import {
  LicenseManager,
  signLicensePayload,
  verifyLicenseKey
} from '../src/main/licensing/license-manager';
import { WorkspaceManager } from '../src/main/storage/workspace-manager';
import type {
  ExecutiveSummaryData,
  Participant,
  TranscriptTurn
} from '../src/shared/types';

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

describe('Phase 5 Deliverables Studio, Brand Kits & Ed25519 Licensing', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-phase5-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('verifies verbatim quotes against transcript turns and flags unverified hallucinations', () => {
    const participants: Participant[] = [
      {
        id: 'p1',
        meetingId: 'm1',
        name: 'Sarah Patel, NP',
        role: 'kol',
        affiliation: 'Dana-Farber',
        speakerLabel: 'A',
        color: '#4F46E5',
        voiceprintJson: null,
        createdAt: ''
      },
      {
        id: 'p2',
        meetingId: 'm1',
        name: 'James Miller, MD',
        role: 'kol',
        affiliation: 'Mayo',
        speakerLabel: 'B',
        color: '#059669',
        voiceprintJson: null,
        createdAt: ''
      }
    ];

    const turns: TranscriptTurn[] = [
      {
        id: 't1',
        meetingId: 'm1',
        speakerLabel: 'A',
        participantId: 'p1',
        text: 'Early nausea during weeks one to four is the top reason patients pause Drug A therapy.',
        startMs: 42_000,
        endMs: 58_000,
        confidence: 0.96,
        isBookmarked: true,
        slideNumber: 2,
        sourceProvider: 'deepgram',
        createdAt: ''
      },
      {
        id: 't2',
        meetingId: 'm1',
        speakerLabel: 'B',
        participantId: 'p2',
        text: 'HbA1c reductions remain durable at week 24 once prior authorization clears.',
        startMs: 95_000,
        endMs: 112_000,
        confidence: 0.94,
        isBookmarked: false,
        slideNumber: 3,
        sourceProvider: 'deepgram',
        createdAt: ''
      }
    ];

    const verified = verifyVerbatimQuotes(
      [
        {
          quote: 'Early nausea during weeks one to four is the top reason patients pause Drug A',
          speakerLabel: 'B', // Wrong attribution from LLM — verifier must lock to real turn speaker A
          speakerName: 'Wrong Name',
          timestampMs: 999_000
        },
        {
          quote: 'Everyone in our center switched 100 percent of patients last Tuesday morning.',
          speakerLabel: 'B',
          speakerName: 'James Miller, MD',
          timestampMs: 120_000
        }
      ],
      turns,
      participants
    );

    expect(verified).toHaveLength(2);
    expect(verified[0].verified).toBe(true);
    expect(verified[0].speakerLabel).toBe('A');
    expect(verified[0].speakerName).toBe('Sarah Patel, NP');
    expect(verified[0].timestampMs).toBe(42_000);
    expect(verified[0].slideNumber).toBe(2);

    expect(verified[1].verified).toBe(false);
  });

  it('anonymizes KOL names into KOL 1 / KOL 2 while keeping Agency moderators untouched', () => {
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
        id: 'p-kol1',
        meetingId: 'm1',
        name: 'Sarah Patel, NP',
        role: 'kol',
        affiliation: 'Dana-Farber',
        speakerLabel: 'B',
        color: '#4F46E5',
        voiceprintJson: null,
        createdAt: ''
      },
      {
        id: 'p-kol2',
        meetingId: 'm1',
        name: 'James Miller, MD',
        role: 'kol',
        affiliation: 'Mayo',
        speakerLabel: 'C',
        color: '#059669',
        voiceprintJson: null,
        createdAt: ''
      }
    ];

    const summary: ExecutiveSummaryData = {
      headline: 'Sarah Patel, NP and James Miller, MD align on SGLT2 initiation',
      executiveOverview:
        'Moderated by Alex Rivera. Sarah Patel, NP emphasized antiemetics; James Miller, MD noted PA hurdles.',
      keyTakeaways: [
        {
          title: 'Prophylaxis timing',
          detail: 'Sarah Patel, NP recommends baseline counseling.',
          priority: 'high'
        }
      ],
      clinicalThemes: [
        {
          theme: 'GI Tolerability',
          summary: 'Panel reviewed slide data with Alex Rivera and James Miller, MD.',
          consensusLevel: 'strong',
          supportingPoints: ['Sarah Patel, NP reported adherence gains.'],
          slideRef: 2,
          quotes: [
            {
              quote: 'Baseline antiemetics keep patients on therapy.',
              speakerName: 'Sarah Patel, NP',
              speakerLabel: 'B',
              role: 'kol',
              timestampMs: 42_000,
              slideNumber: 2,
              turnId: 't1',
              verified: true
            }
          ]
        }
      ],
      consensusPoints: ['Both KOLs agreed with Sarah Patel, NP on week-4 follow-up.'],
      divergencePoints: [
        {
          topic: 'Starting dose',
          viewA: 'Sarah Patel, NP starts full dose.',
          viewB: 'James Miller, MD titrates slowly.',
          implication: 'Provide flexible titration card.'
        }
      ],
      safetyAndBarriers: ['James Miller, MD flagged prior authorization delays.'],
      strategicRecommendations: [
        {
          action: 'Follow up with Sarah Patel, NP',
          rationale: 'Validate titration checklist.',
          owner: 'Medical Affairs',
          timeframe: '30 Days'
        }
      ],
      keyQuotes: [
        {
          quote: 'Baseline antiemetics keep patients on therapy.',
          speakerName: 'Sarah Patel, NP',
          speakerLabel: 'B',
          role: 'kol',
          timestampMs: 42_000,
          slideNumber: 2,
          turnId: 't1',
          verified: true
        }
      ],
      generatedAt: new Date().toISOString(),
      provider: 'openai',
      model: 'gpt-4.1-mini',
      llmUsed: true
    };

    const anon = anonymizeExecutiveSummary(summary, participants);
    const serialized = JSON.stringify(anon);

    expect(serialized).not.toContain('Sarah Patel');
    expect(serialized).not.toContain('James Miller');
    expect(serialized).toContain('KOL 1');
    expect(serialized).toContain('KOL 2');
    expect(anon.executiveOverview).toContain('Alex Rivera');
    expect(anon.keyQuotes[0].speakerName).toBe('KOL 1');
  });

  it('generates offline and BYOK summaries, manages Brand Kits, and builds valid PPTX/DOCX/MD deliverables', async () => {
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
      const kits = db.listBrandKits();
      expect(kits.length).toBeGreaterThanOrEqual(3);

      const { meeting, paths } = ws.createMeetingWithFolder({
        title: 'Metabolic Cardiorenal AdBoard',
        clientName: 'BioPharma Sponsor',
        therapeuticArea: 'Endocrinology & Metabolism'
      });

      const kol1 = db.upsertParticipant({
        meetingId: meeting.id,
        name: 'Sarah Patel, NP',
        role: 'kol',
        affiliation: 'Dana-Farber',
        speakerLabel: 'A'
      });
      const kol2 = db.upsertParticipant({
        meetingId: meeting.id,
        name: 'James Miller, MD',
        role: 'kol',
        affiliation: 'Mayo Clinic',
        speakerLabel: 'B'
      });

      // Minimal 1x1 PNG asset for Slide 1 visual embedding test
      const slideImgPath = path.join(paths.deckCache, 'slide-1.png');
      fs.writeFileSync(
        slideImgPath,
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6XcAAAAASUVORK5CYII=',
          'base64'
        )
      );

      db.replaceMeetingSlides(meeting.id, [
        {
          slideNumber: 1,
          title: 'GLP-1 & SGLT2 Glycemic Durability',
          imagePath: slideImgPath,
          summary: {
            summary: '24-week HbA1c change from baseline across subpopulations',
            keyPoints: ['Mean -1.4% HbA1c reduction at week 24'],
            dataMetrics: ['-1.4% HbA1c', '31% Cardiorenal risk reduction'],
            discussionQuestions: ['Where do you initiate GLP-1 vs SGLT2?'],
            keyTerms: ['GLP-1', 'SGLT2', 'HbA1c'],
            visualNotes: 'Bar chart of HbA1c change',
            bodyText: 'GLP-1 and SGLT2 durability outcomes',
            notesText: '',
            assetPaths: []
          }
        }
      ]);

      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'A',
        participantId: kol1.id,
        text: 'For type 2 diabetes with albuminuria we combine SGLT2 inhibitors early alongside GLP-1 agonists.',
        startMs: 10_000,
        endMs: 65_000,
        slideNumber: 1,
        sourceProvider: 'deepgram'
      });
      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'B',
        participantId: kol2.id,
        text: 'Step-therapy prior authorization delays GLP-1 initiation by three weeks in community clinics.',
        startMs: 70_000,
        endMs: 105_000,
        slideNumber: 1,
        sourceProvider: 'deepgram'
      });

      // 1. Offline deterministic fallback when no LLM key is present
      const offlineStored = await generateExecutiveSummary({
        workspaceManager: ws,
        bootstrapStore: boot,
        secretStore: secrets,
        meetingId: meeting.id
      });
      expect(offlineStored.summary.llmUsed).toBe(false);
      expect(offlineStored.summary.keyQuotes.length).toBeGreaterThan(0);

      // 2. BYOK synthesis via mocked OpenAI fetch
      secrets.setApiKey('openai', 'sk-test-phase5');
      const mockedFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            model: 'gpt-4.1-mini',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    headline: 'Early SGLT2 + GLP-1 Sequencing Gains Strong KOL Backing',
                    executiveOverview:
                      'Sarah Patel, NP and James Miller, MD reviewed 24-week glycemic data and highlighted access friction.',
                    keyTakeaways: [
                      {
                        title: 'Early Combination Preference',
                        detail: 'Sarah Patel, NP prioritizes early SGLT2 + GLP-1 pairing for albuminuria.',
                        priority: 'high'
                      }
                    ],
                    clinicalThemes: [
                      {
                        theme: 'Cardiorenal Sequencing & Adherence',
                        summary: 'Consensus around early combination therapy with streamlined PA support.',
                        consensusLevel: 'strong',
                        supportingPoints: ['HbA1c benefit aligns with Slide 1 outcomes'],
                        slideRef: 1,
                        quotes: [
                          {
                            quote: 'we combine SGLT2 inhibitors early alongside GLP-1 agonists',
                            speakerLabel: 'A',
                            timestampMs: 10_000,
                            slideNumber: 1
                          }
                        ]
                      }
                    ],
                    consensusPoints: ['Early cardiorenal risk reduction warrants streamlined PA templates.'],
                    divergencePoints: [],
                    safetyAndBarriers: ['Three-week step-therapy prior authorization delay.'],
                    strategicRecommendations: [
                      {
                        action: 'Deploy Field PA Resource Kit',
                        rationale: 'Reduce 3-week initiation lag flagged by James Miller, MD.',
                        owner: 'Field Medical',
                        timeframe: 'Q1'
                      }
                    ],
                    keyQuotes: [
                      {
                        quote: 'prior authorization delays GLP-1 initiation by three weeks',
                        speakerLabel: 'B',
                        timestampMs: 70_000,
                        slideNumber: 1
                      }
                    ]
                  })
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );

      const progressStages: string[] = [];
      const llmStored = await generateExecutiveSummary({
        workspaceManager: ws,
        bootstrapStore: boot,
        secretStore: secrets,
        meetingId: meeting.id,
        providerOverride: 'openai',
        fetchImpl: mockedFetch,
        onProgress: (ev) => progressStages.push(ev.stage)
      });

      expect(llmStored.summary.llmUsed).toBe(true);
      expect(llmStored.summary.keyQuotes[0].verified).toBe(true);
      expect(llmStored.summary.keyQuotes[0].speakerName).toBe('James Miller, MD');
      expect(progressStages).toContain('completed');
      expect(fs.existsSync(path.join(paths.outputs, 'executive-summary.json'))).toBe(true);

      // 3. Brand Kit upsert & delete
      const customKit = db.upsertBrandKit({
        name: 'Endo Client Deck',
        agencyName: 'MedComms Partners',
        clientName: 'BioPharma Sponsor',
        primaryColor: '#0F294A',
        accentColor: '#0284C7',
        fontFace: 'Calibri',
        footerText: 'Confidential — Medical Affairs Deliverable',
        isDefault: true
      });
      expect(customKit.isDefault).toBe(true);

      // 4. Branded PPTX export with anonymization ON + native chart + slide image
      const participants = db.listParticipants(meeting.id);
      const turns = db.listTranscriptTurns(meeting.id);
      const slides = db.listMeetingSlides(meeting.id);
      const talkTime = computeTalkTimeMetrics(turns, participants);

      const pptxOut = await buildBrandedPptxDeck({
        meeting,
        participants,
        turns,
        summary: llmStored.summary,
        brandKit: customKit,
        slides,
        talkTime,
        outputsDir: paths.outputs,
        anonymizeKols: true,
        includeTalkTimeChart: true,
        includeSlideVisuals: true,
        includeQuotesAppendix: true
      });

      expect(fs.existsSync(pptxOut.filePath)).toBe(true);
      expect(pptxOut.slideCount).toBeGreaterThanOrEqual(7);

      const pptxZip = await JSZip.loadAsync(fs.readFileSync(pptxOut.filePath));
      expect(pptxZip.file('ppt/presentation.xml')).toBeTruthy();
      expect(pptxZip.file('ppt/charts/chart1.xml')).toBeTruthy();
      const slideXmlEntries = Object.keys(pptxZip.files).filter((k) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(k)
      );
      expect(slideXmlEntries.length).toBe(pptxOut.slideCount);
      const combinedSlideXml = (
        await Promise.all(slideXmlEntries.map((k) => pptxZip.file(k)!.async('string')))
      ).join('\n');
      expect(combinedSlideXml).toContain('KOL 1');
      expect(combinedSlideXml).not.toContain('Sarah Patel');
      expect(combinedSlideXml).not.toContain('James Miller');

      // 5. Editable DOCX & Markdown export with anonymization ON
      const docxOut = await exportExecutiveSummaryDocx({
        meeting,
        summary: llmStored.summary,
        participants,
        anonymizeKols: true,
        outputsDir: paths.outputs
      });
      expect(fs.existsSync(docxOut.filePath)).toBe(true);
      const docxZip = await JSZip.loadAsync(fs.readFileSync(docxOut.filePath));
      const docXml = await docxZip.file('word/document.xml')!.async('string');
      expect(docxZip.file('[Content_Types].xml')).toBeTruthy();
      expect(docXml).toContain('KOL 1');
      expect(docXml).not.toContain('Sarah Patel');

      const mdOut = exportExecutiveSummaryMarkdown({
        meeting,
        summary: llmStored.summary,
        participants,
        anonymizeKols: true,
        outputsDir: paths.outputs
      });
      const mdText = fs.readFileSync(mdOut.filePath, 'utf8');
      expect(mdText).toContain('KOL 1');
      expect(mdText).not.toContain('Sarah Patel');

      expect(db.deleteBrandKit(customKit.id)).toBe(true);
    } finally {
      ws.close();
    }
  });

  it('signs, activates, rejects tampered/expired keys, and clears Ed25519 offline licenses', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const licensePath = path.join(tempDir, 'userdata', 'license.json');
    const mgr = new LicenseManager(licensePath, publicPem);

    expect(mgr.getStatus().status).toBe('evaluation');

    const key = signLicensePayload(
      {
        licenseId: 'ADB-LIC-001',
        licenseeName: 'Jordan Vance',
        company: 'Apex MedComms LLC',
        email: 'jordan@apexmedcomms.example',
        tier: 'agency',
        seats: 10,
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: null
      },
      privatePem
    );

    const activated = mgr.activate(key);
    expect(activated.status).toBe('licensed');
    expect(activated.payload?.company).toBe('Apex MedComms LLC');
    expect(activated.payload?.tier).toBe('agency');
    expect(fs.existsSync(licensePath)).toBe(true);

    // Tampered payload rejected
    const parts = key.split('.');
    const tampered = `${parts[0]}.${parts[1].slice(0, -2)}AA.${parts[2]}`;
    expect(verifyLicenseKey(tampered, publicPem).valid).toBe(false);
    expect(mgr.activate(tampered).status).toBe('invalid');

    // Expired license rejected
    const expiredKey = signLicensePayload(
      {
        licenseId: 'ADB-LIC-EXP',
        licenseeName: 'Expired User',
        company: 'Old Agency',
        email: 'old@agency.example',
        tier: 'solo',
        seats: 1,
        issuedAt: '2020-01-01T00:00:00.000Z',
        expiresAt: '2021-01-01T00:00:00.000Z'
      },
      privatePem
    );
    const expCheck = verifyLicenseKey(expiredKey, publicPem);
    expect(expCheck.valid).toBe(false);
    expect(expCheck.error).toContain('expired');

    // Clear resets back to evaluation mode
    expect(mgr.clear().status).toBe('evaluation');
    expect(fs.existsSync(licensePath)).toBe(false);
  });

  it('extracts colors, font family, and luminance fallbacks from a PPTX Office theme XML', async () => {
    const customZip = new JSZip();
    customZip.file(
      'ppt/theme/theme1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Sponsor Theme">
        <a:themeElements>
          <a:clrScheme name="SponsorPalette">
            <a:dk1><a:srgbClr val="0B1220"/></a:dk1>
            <a:lt1><a:srgbClr val="FAFBFD"/></a:lt1>
            <a:dk2><a:srgbClr val="123456"/></a:dk2>
            <a:lt2><a:srgbClr val="EEF2F6"/></a:lt2>
            <a:accent1><a:srgbClr val="0E7490"/></a:accent1>
            <a:accent2><a:srgbClr val="F59E0B"/></a:accent2>
            <a:accent3><a:srgbClr val="64748B"/></a:accent3>
          </a:clrScheme>
          <a:fontScheme name="SponsorFonts">
            <a:majorFont><a:latin typeface="Georgia"/></a:majorFont>
            <a:minorFont><a:latin typeface="Calibri"/></a:minorFont>
          </a:fontScheme>
        </a:themeElements>
      </a:theme>`
    );

    const customPptxPath = path.join(tempDir, 'Novartis_GLP1_PreRead.pptx');
    fs.writeFileSync(customPptxPath, await customZip.generateAsync({ type: 'nodebuffer' }));

    const extracted = await extractBrandKitFromPptx(customPptxPath, {
      clientName: 'Novartis'
    });
    expect(extracted.name).toBe('Novartis GLP1 PreRead Theme');
    expect(extracted.clientName).toBe('Novartis');
    expect(extracted.primaryColor).toBe('#123456');
    expect(extracted.backgroundColor).toBe('#FAFBFD');
    expect(extracted.textColor).toBe('#0B1220');
    expect(extracted.accentColor).toBe('#0E7490');
    expect(extracted.secondaryColor).toBe('#F59E0B');
    expect(extracted.fontFace).toBe('Georgia');

    // Overly bright dk2/dk1/accent1/dark lt1 should fall back to safe contrast defaults
    const brightZip = new JSZip();
    brightZip.file(
      'ppt/theme/theme1.xml',
      `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:themeElements>
          <a:clrScheme name="BrightPalette">
            <a:dk1><a:srgbClr val="F1F5F9"/></a:dk1>
            <a:lt1><a:srgbClr val="1E293B"/></a:lt1>
            <a:dk2><a:srgbClr val="F8FAFC"/></a:dk2>
            <a:lt2><a:srgbClr val="334155"/></a:lt2>
            <a:accent1><a:srgbClr val="E2E8F0"/></a:accent1>
            <a:accent2><a:srgbClr val="0D9488"/></a:accent2>
          </a:clrScheme>
          <a:fontScheme name="BodyFallback">
            <a:majorFont><a:latin typeface="+mj-lt"/></a:majorFont>
            <a:minorFont><a:latin typeface="Segoe UI"/></a:minorFont>
          </a:fontScheme>
        </a:themeElements>
      </a:theme>`
    );

    const brightPptxPath = path.join(tempDir, 'bright-theme.pptx');
    fs.writeFileSync(brightPptxPath, await brightZip.generateAsync({ type: 'nodebuffer' }));

    const fallbackKit = await extractBrandKitFromPptx(brightPptxPath);
    expect(fallbackKit.primaryColor).toBe('#0F172A');
    expect(fallbackKit.textColor).toBe('#0F172A');
    expect(fallbackKit.backgroundColor).toBe('#FFFFFF');
    expect(fallbackKit.fontFace).toBe('Segoe UI');
  });
});
