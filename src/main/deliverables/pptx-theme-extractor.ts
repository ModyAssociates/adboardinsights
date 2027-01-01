import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { UpsertBrandKitInput } from '../../shared/types';

function normalizeHex(raw: string | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^#/, '').toUpperCase();
  return /^[0-9A-F]{6}$/.test(clean) ? `#${clean}` : null;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace(/^#/, '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function extractColorTag(clrSchemeXml: string, tagName: string): string | null {
  const blockMatch = clrSchemeXml.match(
    new RegExp(`<a:${tagName}\\b[^>]*>([\\s\\S]*?)<\\/a:${tagName}>`, 'i')
  );
  if (!blockMatch) return null;
  const inner = blockMatch[1];
  const srgb = inner.match(/<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"/i)?.[1];
  if (srgb) return normalizeHex(srgb);
  const sysLast = inner.match(/<a:sysClr\b[^>]*lastClr="([0-9A-Fa-f]{6})"/i)?.[1];
  if (sysLast) return normalizeHex(sysLast);
  return null;
}

function extractFontFromSection(fontSchemeXml: string, sectionTag: string): string | null {
  const blockMatch = fontSchemeXml.match(
    new RegExp(`<a:${sectionTag}\\b[^>]*>([\\s\\S]*?)<\\/a:${sectionTag}>`, 'i')
  );
  if (!blockMatch) return null;
  const typeface = blockMatch[1].match(/<a:latin\b[^>]*typeface="([^"]+)"/i)?.[1]?.trim();
  if (!typeface || typeface.startsWith('+')) return null;
  return typeface;
}

function cleanDeckName(filePath: string, fallbackName?: string): string {
  const base =
    fallbackName?.trim() ||
    path
      .basename(filePath, path.extname(filePath))
      .replace(/[_-]+/g, ' ')
      .trim();
  if (!base) return 'Imported Deck Theme';
  return base.length > 48 ? `${base.slice(0, 48).trim()} Theme` : `${base} Theme`;
}

export async function extractBrandKitFromPptx(
  filePath: string,
  options?: { fallbackName?: string; clientName?: string }
): Promise<UpsertBrandKitInput> {
  if (!fs.existsSync(filePath)) {
    throw new Error('Selected PowerPoint file was not found.');
  }

  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);

  const themePaths = Object.keys(zip.files)
    .filter((k) => /^ppt\/theme\/theme\d*\.xml$/i.test(k))
    .sort((a, b) => a.localeCompare(b));

  const themeXml =
    themePaths.length > 0 ? await zip.file(themePaths[0])?.async('string') : null;

  if (!themeXml) {
    throw new Error('No Office theme definition (ppt/theme/theme1.xml) was found in this .pptx file.');
  }

  const clrSchemeXml =
    themeXml.match(/<a:clrScheme\b[^>]*>([\s\S]*?)<\/a:clrScheme>/i)?.[1] ?? themeXml;

  const dk1 = extractColorTag(clrSchemeXml, 'dk1');
  const dk2 = extractColorTag(clrSchemeXml, 'dk2');
  const lt1 = extractColorTag(clrSchemeXml, 'lt1');
  const lt2 = extractColorTag(clrSchemeXml, 'lt2');
  const accent1 = extractColorTag(clrSchemeXml, 'accent1');
  const accent2 = extractColorTag(clrSchemeXml, 'accent2');
  const accent3 = extractColorTag(clrSchemeXml, 'accent3');

  const primaryColor =
    (dk2 && relativeLuminance(dk2) <= 0.42 ? dk2 : null) ??
    (dk1 && relativeLuminance(dk1) <= 0.42 ? dk1 : null) ??
    (accent1 && relativeLuminance(accent1) <= 0.35 ? accent1 : null) ??
    '#0F172A';

  const backgroundColor =
    (lt1 && relativeLuminance(lt1) >= 0.72 ? lt1 : null) ??
    (lt2 && relativeLuminance(lt2) >= 0.72 ? lt2 : null) ??
    '#FFFFFF';

  const textColor =
    (dk1 && relativeLuminance(dk1) <= 0.32 ? dk1 : null) ??
    (dk2 && relativeLuminance(dk2) <= 0.32 ? dk2 : null) ??
    '#0F172A';

  const accentColor =
    (accent1 && accent1 !== '#FFFFFF' && accent1 !== '#000000' ? accent1 : null) ??
    (accent2 && accent2 !== '#FFFFFF' && accent2 !== '#000000' ? accent2 : null) ??
    '#0D9488';

  const secondaryColor =
    (accent2 && accent2 !== accentColor ? accent2 : null) ??
    (accent3 && accent3 !== accentColor ? accent3 : null) ??
    '#1E293B';

  const fontSchemeXml =
    themeXml.match(/<a:fontScheme\b[^>]*>([\s\S]*?)<\/a:fontScheme>/i)?.[1] ?? themeXml;
  const fontFace =
    extractFontFromSection(fontSchemeXml, 'majorFont') ??
    extractFontFromSection(fontSchemeXml, 'minorFont') ??
    'Aptos';

  return {
    name: cleanDeckName(filePath, options?.fallbackName),
    agencyName: '',
    clientName: (options?.clientName ?? '').trim(),
    primaryColor,
    accentColor,
    secondaryColor,
    backgroundColor,
    textColor,
    fontFace,
    footerText: 'Confidential — Client Advisory Board Deliverable',
    logoPath: '',
    isDefault: false
  };
}
