import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';

const nodeRequire = createRequire(import.meta.url);

export interface ParsedSlidePage {
  slideNumber: number;
  title: string;
  bodyText: string;
  notesText: string;
  imagePath: string;
  assetPaths: string[];
}

export interface ParsedDocumentResult {
  fileType: 'pptx' | 'pdf' | 'docx' | 'txt';
  pageCount: number;
  slides: ParsedSlidePage[];
  fullText: string;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractParagraphsFromDrawingXml(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g) ?? [];
  for (const pXml of pMatches) {
    const runs: string[] = [];
    const tMatches = pXml.match(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g) ?? [];
    for (const tXml of tMatches) {
      const inner = tXml.replace(/<a:t(?:\s[^>]*)?>|<\/a:t>/g, '');
      runs.push(decodeXmlEntities(inner));
    }
    const line = runs.join('').replace(/\s+/g, ' ').trim();
    if (line) {
      paragraphs.push(line);
    }
  }
  return paragraphs;
}

function extractTitleFromSlideXml(slideXml: string): string {
  const spMatches = slideXml.match(/<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g) ?? [];
  for (const sp of spMatches) {
    if (/<p:ph[^>]*type="(?:title|ctrTitle)"/i.test(sp)) {
      const paras = extractParagraphsFromDrawingXml(sp);
      if (paras.length > 0) {
        return paras.join(' ').slice(0, 180);
      }
    }
  }
  return '';
}

function resolvePptxRelTarget(baseDir: string, target: string): string {
  const clean = target.replace(/^\/+/, '');
  if (target.startsWith('../')) {
    return path.posix.normalize(path.posix.join(baseDir, target));
  }
  if (clean.startsWith('ppt/')) return clean;
  return path.posix.normalize(path.posix.join(baseDir, clean));
}

function parseRelationshipsXml(relsXml: string): Map<string, { type: string; target: string }> {
  const map = new Map<string, { type: string; target: string }>();
  const relMatches = relsXml.match(/<Relationship\b[^>]*\/?>/g) ?? [];
  for (const tag of relMatches) {
    const id = tag.match(/\bId="([^"]+)"/)?.[1] ?? '';
    const type = tag.match(/\bType="([^"]+)"/)?.[1] ?? '';
    const target = tag.match(/\bTarget="([^"]+)"/)?.[1] ?? '';
    if (id && target) {
      map.set(id, { type, target });
    }
  }
  return map;
}

export async function parsePptxFile(
  filePath: string,
  assetsOutDir: string
): Promise<ParsedDocumentResult> {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  fs.mkdirSync(assetsOutDir, { recursive: true });

  // Determine canonical slide order from ppt/presentation.xml + _rels
  let orderedSlidePaths: string[] = [];
  const presFile = zip.file('ppt/presentation.xml');
  const presRelsFile = zip.file('ppt/_rels/presentation.xml.rels');

  if (presFile && presRelsFile) {
    const presXml = await presFile.async('string');
    const relsXml = await presRelsFile.async('string');
    const relMap = parseRelationshipsXml(relsXml);

    const sldIds = presXml.match(/<p:sldId\b[^>]*r:id="([^"]+)"[^>]*\/?>/g) ?? [];
    for (const tag of sldIds) {
      const rId = tag.match(/r:id="([^"]+)"/)?.[1];
      if (!rId) continue;
      const rel = relMap.get(rId);
      if (!rel) continue;
      const resolved = resolvePptxRelTarget('ppt', rel.target);
      if (zip.file(resolved)) {
        orderedSlidePaths.push(resolved);
      }
    }
  }

  if (orderedSlidePaths.length === 0) {
    orderedSlidePaths = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        return na - nb;
      });
  }

  const slides: ParsedSlidePage[] = [];
  const fullTextParts: string[] = [];

  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slideNumber = i + 1;
    const slideZipPath = orderedSlidePaths[i];
    const slideXml = (await zip.file(slideZipPath)?.async('string')) ?? '';

    const explicitTitle = extractTitleFromSlideXml(slideXml);
    const allParagraphs = extractParagraphsFromDrawingXml(slideXml);

    const title =
      explicitTitle ||
      allParagraphs.find((p) => p.length >= 2 && p.length <= 120) ||
      `Slide ${slideNumber}`;

    const bodyParagraphs = explicitTitle
      ? allParagraphs.filter((p) => p !== explicitTitle)
      : allParagraphs.slice(allParagraphs[0] === title ? 1 : 0);
    const bodyText = bodyParagraphs.join('\n');

    // Inspect slide relationships for notes & embedded raster images
    const slideFileName = path.posix.basename(slideZipPath);
    const relsZipPath = `ppt/slides/_rels/${slideFileName}.rels`;
    const relsXml = (await zip.file(relsZipPath)?.async('string')) ?? '';
    const rels = relsXml ? parseRelationshipsXml(relsXml) : new Map();

    let notesText = '';
    const assetPaths: string[] = [];
    let primaryImagePath = '';
    let largestImageBytes = 0;

    let imgIdx = 0;
    for (const rel of rels.values()) {
      const targetZipPath = resolvePptxRelTarget('ppt/slides', rel.target);
      if (rel.type.includes('notesSlide') && zip.file(targetZipPath)) {
        const notesXml = await zip.file(targetZipPath)!.async('string');
        const notesParas = extractParagraphsFromDrawingXml(notesXml).filter(
          (l) => !/^\d+$/.test(l)
        );
        notesText = [notesText, notesParas.join('\n')].filter(Boolean).join('\n');
      } else if (
        /\.(png|jpe?g|webp)$/i.test(targetZipPath) &&
        zip.file(targetZipPath)
      ) {
        const imgBuf = await zip.file(targetZipPath)!.async('nodebuffer');
        // Ignore tiny 1x1 spacer icons (< 2 KB) for primary slide preview, still keep real figures
        if (imgBuf.length >= 1500) {
          imgIdx += 1;
          const ext = path.extname(targetZipPath).toLowerCase() || '.png';
          const outName = `slide-${String(slideNumber).padStart(3, '0')}-img-${imgIdx}${ext}`;
          const outPath = path.join(assetsOutDir, outName);
          fs.writeFileSync(outPath, imgBuf);
          assetPaths.push(outPath);
          if (imgBuf.length > largestImageBytes) {
            largestImageBytes = imgBuf.length;
            primaryImagePath = outPath;
          }
        }
      }
    }

    slides.push({
      slideNumber,
      title,
      bodyText,
      notesText,
      imagePath: primaryImagePath,
      assetPaths
    });

    fullTextParts.push(
      [
        `[Slide ${slideNumber}: ${title}]`,
        bodyText,
        notesText ? `Speaker Notes: ${notesText}` : ''
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  return {
    fileType: 'pptx',
    pageCount: slides.length,
    slides,
    fullText: fullTextParts.join('\n\n')
  };
}

export async function parsePdfFile(
  filePath: string,
  options?: { treatAsDeck?: boolean }
): Promise<ParsedDocumentResult> {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const workerPath = nodeRequire.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
  pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;

  let cMapUrl: string | undefined;
  try {
    const pkgJson = nodeRequire.resolve('pdfjs-dist/package.json');
    const cmapsDir = path.join(path.dirname(pkgJson), 'cmaps');
    if (fs.existsSync(cmapsDir)) {
      cMapUrl = `${pathToFileURL(cmapsDir).href}/`;
    }
  } catch {
    cMapUrl = undefined;
  }

  const data = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjsLib.getDocument({
    data,
    ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    verbosity: 0
  });

  const pdfDoc = await loadingTask.promise;
  const numPages = pdfDoc.numPages;
  const slides: ParsedSlidePage[] = [];
  const fullTextParts: string[] = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();

    const lines: string[] = [];
    let currentLine: string[] = [];
    let lastY: number | null = null;

    for (const rawItem of textContent.items) {
      if (typeof rawItem !== 'object' || rawItem === null || !('str' in rawItem)) {
        continue;
      }
      const str = String(rawItem.str ?? '').trim();
      const transform = (rawItem as { transform?: number[] }).transform;
      const y = Array.isArray(transform) && transform.length >= 6 ? transform[5] : null;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.length > 0) {
          lines.push(currentLine.join(' '));
          currentLine = [];
        }
      }
      if (str) {
        currentLine.push(str);
      }
      if (y !== null) {
        lastY = y;
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine.join(' '));
    }

    const cleanLines = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const title =
      cleanLines.find((l) => l.length >= 3 && l.length <= 120) ?? `Slide ${pageNum}`;
    const bodyText = cleanLines.join('\n');

    if (options?.treatAsDeck) {
      slides.push({
        slideNumber: pageNum,
        title,
        bodyText,
        notesText: '',
        imagePath: '',
        assetPaths: []
      });
    }

    fullTextParts.push(`[Page ${pageNum}: ${title}]\n${bodyText}`);
  }

  await (pdfDoc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> }).destroy?.();

  return {
    fileType: 'pdf',
    pageCount: numPages,
    slides,
    fullText: fullTextParts.join('\n\n')
  };
}

export async function parseDocxFile(filePath: string): Promise<ParsedDocumentResult> {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const docXml = (await zip.file('word/document.xml')?.async('string')) ?? '';

  const paragraphs: string[] = [];
  const pMatches = docXml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? [];
  for (const pXml of pMatches) {
    const runs: string[] = [];
    const tMatches = pXml.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g) ?? [];
    for (const tXml of tMatches) {
      const inner = tXml.replace(/<w:t(?:\s[^>]*)?>|<\/w:t>/g, '');
      runs.push(decodeXmlEntities(inner));
    }
    const line = runs.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }

  const fullText = paragraphs.join('\n');
  const pageCount = Math.max(1, Math.ceil(fullText.length / 2200));

  return {
    fileType: 'docx',
    pageCount,
    slides: [],
    fullText
  };
}

export function parsePlainTextFile(filePath: string): ParsedDocumentResult {
  const fullText = fs.readFileSync(filePath, 'utf8');
  return {
    fileType: 'txt',
    pageCount: Math.max(1, Math.ceil(fullText.length / 2200)),
    slides: [],
    fullText
  };
}

export async function parseDocumentFile(options: {
  filePath: string;
  kind: 'deck' | 'reference';
  assetsOutDir: string;
}): Promise<ParsedDocumentResult> {
  const ext = path.extname(options.filePath).toLowerCase();
  if (ext === '.pptx') {
    return parsePptxFile(options.filePath, options.assetsOutDir);
  }
  if (ext === '.pdf') {
    return parsePdfFile(options.filePath, {
      treatAsDeck: options.kind === 'deck'
    });
  }
  if (ext === '.docx') {
    return parseDocxFile(options.filePath);
  }
  if (ext === '.txt' || ext === '.md') {
    return parsePlainTextFile(options.filePath);
  }
  throw new Error(`Unsupported file format "${ext}". Supported: .pptx, .pdf, .docx, .txt, .md`);
}
