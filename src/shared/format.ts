export const SPEAKER_PALETTE = [
  '#0D9488', // Bio-Teal
  '#2563EB', // Cobalt
  '#D97706', // Amber
  '#DC2626', // Crimson
  '#0284C7', // Sky Blue
  '#059669', // Emerald
  '#DB2777', // Magenta
  '#0F766E', // Deep Teal
  '#EA580C', // Burnt Orange
  '#475569', // Slate
  '#65A30D', // Olive Green
  '#BE123C'  // Ruby
] as const;

export function getSpeakerBadgeStyle(
  hexColor: string,
  isDark = false
): {
  bg: string;
  border: string;
  text: string;
  dot: string;
} {
  const clean = /^#[0-9A-Fa-f]{6}$/.test(hexColor.trim())
    ? hexColor.trim().toUpperCase()
    : SPEAKER_PALETTE[0];
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);

  if (isDark) {
    return {
      bg: `rgba(${r}, ${g}, ${b}, 0.2)`,
      border: `rgba(${r}, ${g}, ${b}, 0.42)`,
      text: '#F1F5F9',
      dot: clean
    };
  }

  return {
    bg: `rgba(${r}, ${g}, ${b}, 0.1)`,
    border: `rgba(${r}, ${g}, ${b}, 0.28)`,
    text: '#0F172A',
    dot: clean
  };
}

/**
 * Converts a 0-based speaker index into an alphabetic label:
 * 0 -> "A", 25 -> "Z", 26 -> "AA", 27 -> "AB", 51 -> "AZ", 52 -> "BA", etc.
 */
export function speakerIndexToLabel(index: number): string {
  if (!Number.isFinite(index) || index < 0) {
    return 'A';
  }
  let n = Math.floor(index);
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * Inverse of speakerIndexToLabel for alphabetic labels ("A" -> 0, "B" -> 1, "AA" -> 26).
 * Returns null for non-alphabetic strings.
 */
export function speakerLabelToIndex(label: string): number | null {
  const clean = label.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(clean)) {
    return null;
  }
  let result = 0;
  for (let i = 0; i < clean.length; i++) {
    result = result * 26 + (clean.charCodeAt(i) - 64);
  }
  return result - 1;
}

/**
 * Formats milliseconds as HH:MM:SS (supports >= 8 hours cleanly, e.g. 08:15:42).
 */
export function formatDurationMs(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0')
  ].join(':');
}

/**
 * Deterministic accessible color for any speaker label or participant name.
 * Alphabetic labels A..L map directly to distinct palette slots with zero collisions.
 */
export function getSpeakerColor(label: string): string {
  if (!label) return SPEAKER_PALETTE[0];
  const labelIdx = speakerLabelToIndex(label);
  if (labelIdx !== null) {
    return SPEAKER_PALETTE[labelIdx % SPEAKER_PALETTE.length];
  }

  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return SPEAKER_PALETTE[hash % SPEAKER_PALETTE.length];
}

/**
 * Picks a high-contrast color not already in use within the same meeting when possible.
 */
export function pickDistinctSpeakerColor(
  usedColors: Iterable<string>,
  preferredLabel?: string | null
): string {
  const used = new Set(Array.from(usedColors, (c) => c.toUpperCase()));
  if (preferredLabel) {
    const preferred = getSpeakerColor(preferredLabel);
    if (!used.has(preferred.toUpperCase())) {
      return preferred;
    }
  }
  for (const color of SPEAKER_PALETTE) {
    if (!used.has(color.toUpperCase())) {
      return color;
    }
  }
  return preferredLabel ? getSpeakerColor(preferredLabel) : SPEAKER_PALETTE[0];
}

/**
 * Creates a safe cross-platform (Windows + macOS) meeting directory name.
 */
export function slugifyMeetingFolder(dateIso: string, title: string): string {
  const datePrefix = /^\d{4}-\d{2}-\d{2}/.test(dateIso)
    ? dateIso.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const cleaned = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/[^a-zA-Z0-9\s_-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

  const safeSlug = cleaned || 'advisory-board';
  return `${datePrefix}_${safeSlug}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
