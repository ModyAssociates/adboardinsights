import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildMeetingGlossaryDeterministic,
  disambiguateSeedTerm,
  extractInlineDefinitionsFromText,
  inferTherapeuticAreas,
  normalizeTranscriptWithGlossary,
  selectDeepgramBoostTerms
} from '../src/main/glossary/glossary-engine';
import { AdboardDatabase } from '../src/main/storage/database';

describe('Phase 3 Scientific Glossary & Acronym Disambiguation Engine', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-glossary-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('disambiguates colliding acronyms accurately by therapeutic area and document context', () => {
    const adDerm = disambiguateSeedTerm(
      'AD',
      ['Immunology & Dermatology'],
      'Eczema severity EASI-75 and dupilumab pruritus response'
    );
    expect(adDerm?.expansion).toBe('Atopic Dermatitis');

    const adNeuro = disambiguateSeedTerm(
      'AD',
      ['Neurology & Psychiatry'],
      'Early amyloid ARIA-E cognitive decline lecanemab MMSE'
    );
    expect(adNeuro?.expansion).toBe("Alzheimer's Disease");

    const pfsOnc = disambiguateSeedTerm(
      'PFS',
      ['Oncology & Hematology'],
      'Median Kaplan-Meier hazard ratio NSCLC osimertinib'
    );
    expect(pfsOnc?.expansion).toBe('Progression-Free Survival');

    const pfsImm = disambiguateSeedTerm(
      'PFS',
      ['Immunology & Dermatology'],
      'Subcutaneous autoinjector needle vs prefilled syringe usability'
    );
    expect(pfsImm?.expansion).toBe('Prefilled Syringe');

    const osOnc = disambiguateSeedTerm(
      'OS',
      ['Oncology & Hematology'],
      'Overall tumor mortality hazard ratio'
    );
    expect(osOnc?.expansion).toBe('Overall Survival');

    const osOph = disambiguateSeedTerm(
      'OS',
      ['Ophthalmology'],
      'Intravitreal retina OCT fellow eye left eye OD OU'
    );
    expect(osOph?.expansion).toContain('Left Eye');

    const msNeuro = disambiguateSeedTerm(
      'MS',
      ['Neurology & Psychiatry'],
      'Relapsing MRI lesions EDSS ocrelizumab'
    );
    expect(msNeuro?.expansion).toBe('Multiple Sclerosis');

    const msCardio = disambiguateSeedTerm(
      'MS',
      ['Cardiology & Vascular'],
      'Rheumatic mitral valve stenosis commissurotomy gradient'
    );
    expect(msCardio?.expansion).toBe('Mitral Stenosis');
  });

  it('normalizes GLP-1s, SGLT2 inhibitors, HbA1c, and context-scoped TLIF safely', () => {
    const cardioMetabolicBuilt = buildMeetingGlossaryDeterministic({
      meeting: {
        title: 'Cardiometabolic T2DM & Obesity Advisory Board',
        therapeuticArea: 'Endocrinology & Cardiometabolic',
        clientName: 'BioPharma',
        vocabulary: ['GLP-1', 'SGLT2 inhibitors', 'HbA1c']
      },
      documentsText:
        'Patients with T2DM on glp-1 receptor agonists and SGLT2-inhibitors had HBA1c measured at week 24.',
      agencyTerms: []
    });

    const normalizedMetabolic = normalizeTranscriptWithGlossary(
      'With glp 1s and SGLT2-inhibitors we saw hba 1c drop from 8.4% to 6.9%.',
      cardioMetabolicBuilt.entries.map((e) => ({
        term: e.term,
        aliases: e.aliases ?? []
      }))
    );
    expect(normalizedMetabolic).toContain('GLP-1s');
    expect(normalizedMetabolic).toContain('SGLT2 inhibitors');
    expect(normalizedMetabolic).toContain('HbA1c');

    // TLIF alias ("T-lift" / "tea lift") applies in Spine meeting
    const spineBuilt = buildMeetingGlossaryDeterministic({
      meeting: {
        title: 'Lumbar Interbody Fusion Surgeon AdBoard',
        therapeuticArea: 'Spine & Orthopedics',
        clientName: 'MedDevice',
        vocabulary: ['TLIF']
      },
      documentsText: 'Transforaminal Lumbar Interbody Fusion (TLIF) at L4-L5.',
      agencyTerms: []
    });
    const normalizedSpine = normalizeTranscriptWithGlossary(
      'For spondylolisthesis we choose a T-lift or tea lift approach.',
      spineBuilt.entries.map((e) => ({
        term: e.term,
        aliases: e.aliases ?? []
      }))
    );
    expect(normalizedSpine).toBe('For spondylolisthesis we choose a TLIF or TLIF approach.');

    // Meanwhile in Oncology (no TLIF in active glossary), unrelated words are never touched
    const oncBuilt = buildMeetingGlossaryDeterministic({
      meeting: {
        title: 'NSCLC Second-Line Advisory Board',
        therapeuticArea: 'Oncology & Hematology',
        clientName: 'OncoCo',
        vocabulary: ['NSCLC', 'EGFR']
      },
      documentsText: 'Third-generation EGFR TKI osimertinib PFS benefit.',
      agencyTerms: []
    });
    const untouchedText = normalizeTranscriptWithGlossary(
      'Take the tea lift over there.',
      oncBuilt.entries.map((e) => ({
        term: e.term,
        aliases: e.aliases ?? []
      }))
    );
    expect(untouchedText).toBe('Take the tea lift over there.');
  });

  it('extracts inline deck definitions and prioritizes Deepgram keyterms under token limits', () => {
    const defs = extractInlineDefinitionsFromText(
      'Transforaminal Lumbar Interbody Fusion (TLIF) and Minimal Residual Disease (MRD) alongside XYZ-991 (oral selective STAT6 degrader).',
      'Spine & Orthopedics'
    );
    expect(defs.some((d) => d.term === 'TLIF' && d.expansion.includes('Lumbar'))).toBe(true);
    expect(defs.some((d) => d.term === 'MRD')).toBe(true);
    expect(defs.some((d) => d.term === 'XYZ-991')).toBe(true);

    const tas = inferTherapeuticAreas({
      title: 'Atopic Dermatitis Phase 3 Panel',
      therapeuticArea: '',
      documentsText: 'EASI-75 and IGA 0/1 endpoints in moderate-to-severe eczema'
    });
    expect(tas[0]).toBe('Immunology & Dermatology');

    const db = new AdboardDatabase(path.join(tempDir, 'workspace.sqlite'));
    try {
      db.upsertAgencyGlossaryTerm({
        term: 'DRUG-404',
        expansion: 'Novel oral GIP co-agonist',
        therapeuticArea: 'Endocrinology & Cardiometabolic',
        category: 'drug',
        aliases: ['drug four oh four']
      });
      const agencyList = db.listAgencyGlossary();
      expect(agencyList).toHaveLength(1);

      const m = db.createMeeting({
        title: 'Obesity Advisory Board',
        therapeuticArea: 'Endocrinology & Cardiometabolic',
        folderName: 'obesity-adboard'
      });
      const built = buildMeetingGlossaryDeterministic({
        meeting: m,
        documentsText: 'Evaluating DRUG-404 and GLP-1 efficacy.',
        agencyTerms: agencyList
      });
      const saved = db.bulkUpsertMeetingGlossary(m.id, built.entries);
      expect(saved.some((t) => t.term === 'DRUG-404' && t.source === 'agency')).toBe(true);

      const boostTerms = selectDeepgramBoostTerms({
        glossary: saved,
        manualVocab: ['semaglutide'],
        activeSlideTerms: ['HbA1c', 'tirzepatide'],
        participantNames: ['Sarah Patel, NP'],
        maxTerms: 35,
        maxApproxTokens: 350
      });
      expect(boostTerms[0]).toBe('HbA1c');
      expect(boostTerms).toContain('semaglutide');
      expect(boostTerms).toContain('Patel');
      expect(boostTerms.length).toBeLessThanOrEqual(35);
    } finally {
      db.close();
    }
  });
});
