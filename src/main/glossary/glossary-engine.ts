import fs from 'node:fs';
import path from 'node:path';
import type {
  GlossaryCategory,
  GlossaryTermEntry,
  Meeting,
  UpsertGlossaryTermInput
} from '../../shared/types';
import {
  BIOMEDICAL_SEED_TERMS,
  THERAPEUTIC_AREA_KEYWORDS,
  type BiomedicalSeedSense
} from './biomedical-seed';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildBoundaryRegex(patternBody: string, flags = 'gi'): RegExp {
  return new RegExp(`(?<![A-Za-z0-9])(${patternBody})(?![A-Za-z0-9])`, flags);
}

function buildFlexibleTermRegex(
  term: string
): { regex: RegExp; hasPluralGroup: boolean } | null {
  const clean = term.trim();
  if (!clean) return null;

  // Preserve plural suffix 's' on short uppercase/alphanumeric biomedical acronyms like GLP-1 -> GLP-1s
  const hasPluralGroup =
    /^[A-Za-z]{2,8}(?:-\d+[A-Za-z]*)?$/.test(clean) && !clean.endsWith('s');

  // Split alphanumeric boundaries so "HbA1c" also matches "HBA 1C", "SGLT2" matches "SGLT-2", "GLP-1" matches "GLP1"
  const parts = clean.split(/[\s-]+/).filter(Boolean).map(escapeRegex);
  if (parts.length === 0) return null;

  let body = parts.join('[\\s-]*');
  // Allow optional whitespace/hyphen between letters and numbers inside tokens like SGLT2 or HbA1c
  body = body.replace(/([A-Za-z]+)(\d+)/g, '$1[\\s-]*$2');

  if (hasPluralGroup) {
    return {
      regex: new RegExp(`(?<![A-Za-z0-9])(${body})(s?)(?![A-Za-z0-9])`, 'gi'),
      hasPluralGroup: true
    };
  }
  return {
    regex: buildBoundaryRegex(body, 'gi'),
    hasPluralGroup: false
  };
}

function matchExactWholeTerm(haystack: string, needle: string): boolean {
  const flex = buildFlexibleTermRegex(needle);
  if (!flex) return false;
  return flex.regex.test(haystack);
}

/**
 * Scores and ranks the most likely therapeutic areas for an advisory board
 * based on title, explicitly chosen TA, client, vocabulary, and document text.
 */
export function inferTherapeuticAreas(context: {
  title?: string;
  therapeuticArea?: string;
  clientName?: string;
  documentsText?: string;
  vocabulary?: string[];
}): string[] {
  const scores = new Map<string, number>();
  const taRaw = (context.therapeuticArea ?? '').trim().toLowerCase();
  const titleAndVocab = [
    context.title ?? '',
    context.therapeuticArea ?? '',
    context.clientName ?? '',
    ...(context.vocabulary ?? [])
  ]
    .join(' ')
    .toLowerCase();
  const docSample = (context.documentsText ?? '').slice(0, 60_000).toLowerCase();

  for (const [area, keywords] of Object.entries(THERAPEUTIC_AREA_KEYWORDS)) {
    let score = 0;
    const areaLower = area.toLowerCase();
    if (
      taRaw &&
      (areaLower.includes(taRaw) ||
        taRaw.split(/[&,/]/).some((part) => part.trim().length > 2 && areaLower.includes(part.trim())))
    ) {
      score += 120;
    }

    for (const kw of keywords) {
      if (titleAndVocab.includes(kw)) {
        score += 30;
      }
      if (docSample && docSample.includes(kw)) {
        score += 8;
      }
    }

    if (score > 0) {
      scores.set(area, score);
    }
  }

  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([area]) => area);
}

/**
 * Given multiple senses for an acronym (e.g. AD = Atopic Dermatitis vs Alzheimer's Disease vs Aortic Dissection),
 * selects the single best sense for the meeting's therapeutic area and surrounding document context.
 */
export function disambiguateSeedTerm(
  term: string,
  rankedTherapeuticAreas: string[],
  contextText: string
): BiomedicalSeedSense | null {
  const candidates = BIOMEDICAL_SEED_TERMS.filter(
    (s) => s.term.toLowerCase() === term.trim().toLowerCase()
  );
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  const lowerCtx = contextText.toLowerCase();
  let best = candidates[0];
  let bestScore = -1;

  for (const sense of candidates) {
    let score = (sense.priority ?? 50) * 0.1;

    const taRank = rankedTherapeuticAreas.indexOf(sense.therapeuticArea);
    if (taRank === 0) score += 80;
    else if (taRank === 1) score += 45;
    else if (taRank === 2) score += 20;

    for (const kw of sense.contextKeywords) {
      if (lowerCtx.includes(kw.toLowerCase())) {
        score += 18;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = sense;
    }
  }

  return best;
}

/**
 * Extracts explicit acronym/term definitions stated in slide decks or reference papers,
 * such as "Transforaminal Lumbar Interbody Fusion (TLIF)" or "GLP-1 (Glucagon-like peptide-1)".
 */
export function extractInlineDefinitionsFromText(
  text: string,
  defaultTherapeuticArea: string
): UpsertGlossaryTermInput[] {
  const found = new Map<string, UpsertGlossaryTermInput>();
  if (!text.trim()) return [];

  // Pattern 1: Expansion (ACRONYM) — e.g. "Transforaminal Lumbar Interbody Fusion (TLIF)"
  const pattern1 =
    /\b([A-Z][A-Za-z0-9,-]{1,}(?:\s+(?:of|and|for|in|to|with|the|[A-Za-z0-9,-]{2,})){1,6})\s*\(([A-Z][A-Za-z0-9-]{1,10})\)/g;
  let m: RegExpExecArray | null;
  while ((m = pattern1.exec(text)) !== null) {
    const expansion = m[1].trim();
    const acronym = m[2].trim();
    if (
      acronym.length >= 2 &&
      acronym.length <= 10 &&
      expansion.length >= 6 &&
      expansion.length <= 90 &&
      !/^(?:FIG|TABLE|SLIDE|PAGE|SECTION|USA|FDA)$/i.test(acronym) &&
      !found.has(acronym.toLowerCase())
    ) {
      found.set(acronym.toLowerCase(), {
        term: acronym,
        expansion,
        therapeuticArea: defaultTherapeuticArea,
        category: 'acronym',
        aliases: [],
        source: 'deck',
        boostStt: true,
        notes: 'Extracted from uploaded slide deck / reference document'
      });
    }
  }

  // Pattern 2: ACRONYM (Expansion) — e.g. "TLIF (Transforaminal Lumbar Interbody Fusion)"
  const pattern2 =
    /\b([A-Z][A-Za-z0-9-]{1,10})\s*\(([A-Za-z][A-Za-z0-9,\s-]{5,80})\)/g;
  while ((m = pattern2.exec(text)) !== null) {
    const acronym = m[1].trim();
    const expansion = m[2].trim();
    if (
      acronym.length >= 2 &&
      expansion.split(/\s+/).length >= 2 &&
      !found.has(acronym.toLowerCase()) &&
      !/^(?:e\.g\.|i\.e\.|see\b|note\b|or\b|vs\b)/i.test(expansion)
    ) {
      found.set(acronym.toLowerCase(), {
        term: acronym,
        expansion,
        therapeuticArea: defaultTherapeuticArea,
        category: 'acronym',
        aliases: [],
        source: 'deck',
        boostStt: true,
        notes: 'Extracted from uploaded slide deck / reference document'
      });
    }
  }

  return Array.from(found.values()).slice(0, 60);
}

/**
 * Deterministically constructs and disambiguates a Meeting Glossary using all 3 layers:
 * 1) Bundled offline biomedical seed pack (filtered & disambiguated by TA + text hits)
 * 2) Extracted definitions from uploaded decks/docs
 * 3) Saved Agency Glossary + meeting custom vocabulary
 */
export function buildMeetingGlossaryDeterministic(options: {
  meeting: Pick<Meeting, 'title' | 'therapeuticArea' | 'clientName' | 'vocabulary'>;
  documentsText: string;
  agencyTerms: GlossaryTermEntry[];
}): {
  inferredTherapeuticAreas: string[];
  entries: UpsertGlossaryTermInput[];
} {
  const { meeting, documentsText, agencyTerms } = options;
  const fullContext = [
    meeting.title,
    meeting.therapeuticArea,
    meeting.clientName,
    meeting.vocabulary.join(' '),
    documentsText.slice(0, 120_000)
  ]
    .filter(Boolean)
    .join('\n');

  const rankedTas = inferTherapeuticAreas({
    title: meeting.title,
    therapeuticArea: meeting.therapeuticArea,
    clientName: meeting.clientName,
    documentsText,
    vocabulary: meeting.vocabulary
  });

  const primaryTa =
    meeting.therapeuticArea.trim() ||
    rankedTas[0] ||
    'Medical Affairs & HEOR';

  const entriesByLower = new Map<string, UpsertGlossaryTermInput>();

  const put = (item: UpsertGlossaryTermInput) => {
    const key = item.term.trim().toLowerCase();
    if (!key) return;
    const existing = entriesByLower.get(key);
    if (!existing) {
      entriesByLower.set(key, item);
      return;
    }
    const mergedAliases = Array.from(
      new Set([...(existing.aliases ?? []), ...(item.aliases ?? [])])
    );
    // Prefer manual > agency > deck > ontology for expansion while retaining aliases
    const rank = { manual: 4, llm: 3, deck: 2, agency: 2, ontology: 1 };
    const keepNew = rank[item.source ?? 'ontology'] > rank[existing.source ?? 'ontology'];
    entriesByLower.set(key, {
      ...(keepNew ? item : existing),
      expansion: (keepNew ? item.expansion : existing.expansion) || item.expansion || existing.expansion,
      aliases: mergedAliases,
      boostStt: Boolean(existing.boostStt || item.boostStt)
    });
  };

  // 1. Inline deck/doc definitions
  for (const def of extractInlineDefinitionsFromText(documentsText, primaryTa)) {
    put(def);
  }

  // 2. Layer 1 Offline Seed Pack: direct hits across context + top core TA terms
  const uniqueTermKeys = Array.from(new Set(BIOMEDICAL_SEED_TERMS.map((t) => t.term)));
  const taTermHits: Array<{ sense: BiomedicalSeedSense; score: number }> = [];

  for (const key of uniqueTermKeys) {
    const sense = disambiguateSeedTerm(key, rankedTas, fullContext);
    if (!sense) continue;

    const appearsInContext =
      matchExactWholeTerm(fullContext, sense.term) ||
      sense.spokenAliases.some((al) => matchExactWholeTerm(fullContext, al));

    const taRank = rankedTas.indexOf(sense.therapeuticArea);
    if (appearsInContext || taRank === 0 || (taRank === 1 && (sense.priority ?? 0) >= 88)) {
      let score = sense.priority ?? 50;
      if (appearsInContext) score += 60;
      if (taRank === 0) score += 30;
      taTermHits.push({ sense, score });
    }
  }

  taTermHits
    .sort((a, b) => b.score - a.score)
    .slice(0, 48)
    .forEach(({ sense }) => {
      put({
        term: sense.term,
        expansion: sense.expansion,
        therapeuticArea: sense.therapeuticArea,
        category: sense.category,
        aliases: sense.spokenAliases,
        source: 'ontology',
        boostStt: true,
        notes: 'Bundled biomedical terminology pack (disambiguated for therapeutic area)'
      });
    });

  // 3. Agency Glossary terms matching this TA or explicitly mentioned in text/general
  for (const ag of agencyTerms) {
    const agTa = ag.therapeuticArea.trim().toLowerCase();
    const taMatch =
      !agTa ||
      agTa === 'general' ||
      rankedTas.some((t) => t.toLowerCase().includes(agTa) || agTa.includes(t.toLowerCase())) ||
      (meeting.therapeuticArea &&
        meeting.therapeuticArea.toLowerCase().includes(agTa));
    const textMatch =
      matchExactWholeTerm(fullContext, ag.term) ||
      ag.aliases.some((al) => matchExactWholeTerm(fullContext, al));

    if (taMatch || textMatch) {
      put({
        term: ag.term,
        expansion: ag.expansion,
        therapeuticArea: ag.therapeuticArea || primaryTa,
        category: ag.category,
        aliases: ag.aliases,
        source: 'agency',
        boostStt: ag.boostStt,
        notes: ag.notes || 'From Agency Custom Glossary'
      });
    }
  }

  // 4. Meeting user-entered vocabulary hints
  for (const vocabTerm of meeting.vocabulary) {
    const clean = vocabTerm.trim();
    if (!clean) continue;
    const matchedSeed = disambiguateSeedTerm(clean, rankedTas, fullContext);
    put({
      term: clean,
      expansion: matchedSeed?.expansion ?? '',
      therapeuticArea: matchedSeed?.therapeuticArea ?? primaryTa,
      category: matchedSeed?.category ?? 'custom',
      aliases: matchedSeed?.spokenAliases ?? [],
      source: 'manual',
      boostStt: true,
      notes: 'Specified in meeting vocabulary'
    });
  }

  return {
    inferredTherapeuticAreas: rankedTas.length > 0 ? rankedTas : [primaryTa],
    entries: Array.from(entriesByLower.values())
  };
}

/**
 * Selects up to `maxTerms` high-value vocabulary terms while staying safely under
 * Deepgram Nova-3's 500-token keyterm prompting ceiling.
 */
export function selectDeepgramBoostTerms(options: {
  glossary: GlossaryTermEntry[];
  manualVocab?: string[];
  activeSlideTerms?: string[];
  participantNames?: string[];
  maxTerms?: number;
  maxApproxTokens?: number;
}): string[] {
  const maxTerms = options.maxTerms ?? 40;
  const maxApproxTokens = options.maxApproxTokens ?? 400;

  const candidates: Array<{ term: string; score: number }> = [];
  const seen = new Set<string>();

  const pushCandidate = (raw: string, score: number) => {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2 || clean.length > 48) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ term: clean, score });
  };

  for (const t of options.activeSlideTerms ?? []) {
    pushCandidate(t, 120);
  }
  for (const t of options.manualVocab ?? []) {
    pushCandidate(t, 105);
  }
  for (const entry of options.glossary) {
    if (!entry.boostStt) continue;
    if (entry.source === 'manual') pushCandidate(entry.term, 100);
    else if (entry.source === 'llm' || entry.source === 'deck') pushCandidate(entry.term, 95);
    else if (entry.source === 'agency') pushCandidate(entry.term, 90);
    else pushCandidate(entry.term, 65);
  }
  for (const pName of options.participantNames ?? []) {
    const stripped = pName
      .replace(/\b(Dr|Prof|MD|PhD|NP|PA-C|PA|RN|DNP|PharmD)\.?\b/gi, '')
      .replace(/[,;()]/g, ' ')
      .trim();
    const tokens = stripped.split(/\s+/).filter((w) => w.length >= 3);
    const surname = tokens[tokens.length - 1];
    if (surname) pushCandidate(surname, 80);
  }

  candidates.sort((a, b) => b.score - a.score);

  const selected: string[] = [];
  let approxTokens = 0;

  for (const c of candidates) {
    const words = c.term.split(/[\s/-]+/).filter(Boolean).length;
    const estTokens = Math.max(2, Math.ceil(words * 1.6));
    if (selected.length >= maxTerms || approxTokens + estTokens > maxApproxTokens) {
      break;
    }
    selected.push(c.term);
    approxTokens += estTokens;
  }

  return selected;
}

/**
 * Safely normalizes casing, hyphenation, and STT-misheard aliases (e.g. "T-lift" -> "TLIF",
 * "HBA 1C" -> "HbA1c", "glp 1s" -> "GLP-1s") strictly scoped to the meeting's active glossary.
 */
export function normalizeTranscriptWithGlossary(
  text: string,
  glossary: Pick<GlossaryTermEntry, 'term' | 'aliases'>[]
): string {
  if (!text || glossary.length === 0) return text;
  let result = text;

  const sortedGlossary = [...glossary].sort(
    (a, b) => b.term.trim().length - a.term.trim().length
  );

  for (const entry of sortedGlossary) {
    const canonical = entry.term.trim();
    if (!canonical || canonical.length < 2) continue;

    // 1. Apply explicit spoken aliases first (longest aliases first)
    const sortedAliases = [...entry.aliases]
      .map((a) => a.trim())
      .filter((a) => a.length >= 3 && a.toLowerCase() !== canonical.toLowerCase())
      .sort((a, b) => b.length - a.length);

    for (const alias of sortedAliases) {
      const aliasRegex = buildBoundaryRegex(escapeRegex(alias), 'gi');
      const aliasIncludesPlural =
        canonical.length >= 2 &&
        !canonical.endsWith('s') &&
        alias.toLowerCase() === `${canonical.toLowerCase()}s`;
      result = result.replace(aliasRegex, () =>
        aliasIncludesPlural ? `${canonical}s` : canonical
      );
    }

    // 2. Canonicalize spacing / hyphenation / casing of the term itself
    const flex = buildFlexibleTermRegex(canonical);
    if (flex) {
      result = result.replace(flex.regex, (_full, _base, pluralArg?: unknown) => {
        const pluralSuffix =
          flex.hasPluralGroup && typeof pluralArg === 'string' ? pluralArg : '';
        return pluralSuffix ? `${canonical}${pluralSuffix}` : canonical;
      });
    }
  }

  return result;
}

/**
 * Builds a concise context block of disambiguated terms for BYOK LLM prompts.
 */
export function buildGlossaryPromptBlock(
  glossary: GlossaryTermEntry[],
  maxEntries = 45
): string {
  if (glossary.length === 0) return '';
  const top = glossary.slice(0, maxEntries);
  const lines = top.map((g) => {
    const meaning = g.expansion ? `${g.expansion}` : '(domain term)';
    const ta = g.therapeuticArea ? ` [${g.therapeuticArea}]` : '';
    return `- **${g.term}**: ${meaning}${ta}`;
  });
  return [
    '### Active Scientific Glossary (Disambiguated for This Advisory Board)',
    ...lines
  ].join('\n');
}

/**
 * Extracts probable panelist / KOL / client names from slide deck text (e.g. "Faculty" slides)
 * when no LLM key is configured.
 */
export function extractRosterHeuristicsFromText(
  text: string
): Array<{ name: string; role: 'kol' | 'client' | 'agency'; affiliation: string }> {
  const results = new Map<
    string,
    { name: string; role: 'kol' | 'client' | 'agency'; affiliation: string }
  >();

  // Match "Name, MD" / "Name, NP" / "Name, PharmD" / "Name, PhD" / "Dr. First Last"
  const credRegex =
    /\b([A-Z][a-z]+(?:\s+[A-Z]\.?)?\s+[A-Z][a-zA-Z'-]+),?\s+(MD|DO|NP|PA-C|PA|RN|DNP|PharmD|PhD)\b/g;
  let match: RegExpExecArray | null;
  while ((match = credRegex.exec(text)) !== null) {
    const baseName = match[1].trim();
    const cred = match[2].trim();
    const fullName = `${baseName}, ${cred}`;
    const key = baseName.toLowerCase();
    if (!results.has(key) && baseName.split(/\s+/).length >= 2) {
      results.set(key, { name: fullName, role: 'kol', affiliation: '' });
    }
  }

  return Array.from(results.values()).slice(0, 24);
}

/**
 * Parses an Agency Custom Glossary JSON or CSV file.
 */
export function parseImportedGlossaryFile(filePath: string): UpsertGlossaryTermInput[] {
  const ext = path.extname(filePath).toLowerCase();
  const raw = fs.readFileSync(filePath, 'utf8');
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

  if (ext === '.json') {
    const parsed = JSON.parse(raw) as unknown;
    const rows = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { terms?: unknown }).terms)
        ? (parsed as { terms: unknown[] }).terms
        : [];
    return rows
      .map((item): UpsertGlossaryTermInput | null => {
        if (typeof item !== 'object' || item === null) return null;
        const r = item as Record<string, unknown>;
        const term = String(r.term ?? '').trim();
        if (!term) return null;
        const cat = String(r.category ?? 'custom').toLowerCase() as GlossaryCategory;
        const aliases = Array.isArray(r.aliases)
          ? r.aliases.map(String)
          : typeof r.aliases === 'string'
            ? r.aliases.split(/[;|,]/).map((s) => s.trim()).filter(Boolean)
            : [];
        return {
          term,
          expansion: String(r.expansion ?? '').trim(),
          therapeuticArea: String(r.therapeuticArea ?? r.therapeutic_area ?? '').trim(),
          category: validCategories.has(cat) ? cat : 'custom',
          aliases,
          source: 'agency',
          boostStt: true,
          notes: String(r.notes ?? '').trim()
        };
      })
      .filter((x): x is UpsertGlossaryTermInput => x !== null);
  }

  // CSV parser supporting quoted fields: term,expansion,therapeutic_area,category,aliases,notes
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const splitCsvLine = (line: string): string[] => {
    const cols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  };

  const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCols[0] === 'term' || firstCols[0] === 'acronym' || firstCols.includes('expansion');
  const startIdx = hasHeader ? 1 : 0;

  const out: UpsertGlossaryTermInput[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const term = cols[0]?.trim() ?? '';
    if (!term) continue;
    const catRaw = (cols[3] ?? 'custom').trim().toLowerCase() as GlossaryCategory;
    const aliases = (cols[4] ?? '')
      .split(/[;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    out.push({
      term,
      expansion: cols[1] ?? '',
      therapeuticArea: cols[2] ?? '',
      category: validCategories.has(catRaw) ? catRaw : 'custom',
      aliases,
      source: 'agency',
      boostStt: true,
      notes: cols[5] ?? ''
    });
  }
  return out;
}
