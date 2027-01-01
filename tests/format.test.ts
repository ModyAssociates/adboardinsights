import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDurationMs,
  getSpeakerBadgeStyle,
  getSpeakerColor,
  pickDistinctSpeakerColor,
  slugifyMeetingFolder,
  speakerIndexToLabel,
  speakerLabelToIndex
} from '../src/shared/format';
import {
  groupConsecutiveTurns,
  smartJoinTranscriptText
} from '../src/shared/transcript-utils';
import type { TranscriptTurn } from '../src/shared/types';

describe('format utilities', () => {
  it('converts 0-based speaker indices into A..Z..AA..BA labels', () => {
    expect(speakerIndexToLabel(0)).toBe('A');
    expect(speakerIndexToLabel(1)).toBe('B');
    expect(speakerIndexToLabel(25)).toBe('Z');
    expect(speakerIndexToLabel(26)).toBe('AA');
    expect(speakerIndexToLabel(27)).toBe('AB');
    expect(speakerIndexToLabel(51)).toBe('AZ');
    expect(speakerIndexToLabel(52)).toBe('BA');
    expect(speakerIndexToLabel(-3)).toBe('A');
  });

  it('formats durations up to and past 8 hours cleanly', () => {
    expect(formatDurationMs(0)).toBe('00:00:00');
    expect(formatDurationMs(-500)).toBe('00:00:00');
    expect(formatDurationMs(65_000)).toBe('00:01:05');
    // 8h 15m 42s = 29,742,000 ms
    expect(formatDurationMs(29_742_000)).toBe('08:15:42');
  });

  it('creates Windows/macOS-safe meeting folder slugs', () => {
    expect(slugifyMeetingFolder('2026-06-18T10:00:00Z', 'Phase 3: NSCLC / Drug A?')).toBe(
      '2026-06-18_Phase-3-NSCLC-Drug-A'
    );
    expect(slugifyMeetingFolder('2026-06-18', '***///')).toBe('2026-06-18_advisory-board');
  });

  it('returns distinct zero-collision colors for A..L and respects used colors', () => {
    const colorsAtoL = Array.from({ length: 12 }, (_, i) =>
      getSpeakerColor(speakerIndexToLabel(i))
    );
    expect(new Set(colorsAtoL).size).toBe(12);
    expect(speakerLabelToIndex('A')).toBe(0);
    expect(speakerLabelToIndex('AA')).toBe(26);
    expect(speakerLabelToIndex('not-a-label')).toBeNull();

    const picked = pickDistinctSpeakerColor([colorsAtoL[0], colorsAtoL[1]], 'A');
    expect(picked).not.toBe(colorsAtoL[0]);
    expect(picked).not.toBe(colorsAtoL[1]);

    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024 * 1024 * 3.5)).toBe('3.5 MB');
  });

  it('joins transcript fragments cleanly and condenses consecutive same-speaker turns', () => {
    expect(smartJoinTranscriptText('exactly the same', 'fits into that block.')).toBe(
      'exactly the same fits into that block.'
    );
    expect(smartJoinTranscriptText('Wait', ', let me finish.')).toBe('Wait, let me finish.');

    const base = {
      meetingId: 'm1',
      participantId: null,
      participantName: null,
      participantRole: null,
      confidence: 0.95,
      slideNumber: null,
      isBookmarked: false,
      sourceProvider: 'deepgram',
      createdAt: '2026-12-26T00:00:00Z'
    };
    const turns: TranscriptTurn[] = [
      { ...base, id: '1', speakerLabel: 'B', text: 'exactly the same', startMs: 1000, endMs: 2000 },
      { ...base, id: '2', speakerLabel: 'B', text: 'fits into that block.', startMs: 2200, endMs: 3500 },
      { ...base, id: '3', speakerLabel: 'A', text: 'Good point.', startMs: 4000, endMs: 5000 },
      { ...base, id: '4', speakerLabel: 'A', text: 'After a long pause.', startMs: 25_000, endMs: 27_000 }
    ];

    const grouped = groupConsecutiveTurns(turns);
    expect(grouped).toHaveLength(3);
    expect(grouped[0].text).toBe('exactly the same fits into that block.');
    expect(grouped[0].turnIds).toEqual(['1', '2']);
    expect(grouped[1].text).toBe('Good point.');
    expect(grouped[2].text).toBe('After a long pause.');
  });

  it('builds accessible light/dark speaker pill styles and falls back on malformed hex', () => {
    const light = getSpeakerBadgeStyle('#2563eb', false);
    expect(light).toEqual({
      bg: 'rgba(37, 99, 235, 0.1)',
      border: 'rgba(37, 99, 235, 0.28)',
      text: '#0F172A',
      dot: '#2563EB'
    });

    const dark = getSpeakerBadgeStyle('#2563EB', true);
    expect(dark).toEqual({
      bg: 'rgba(37, 99, 235, 0.2)',
      border: 'rgba(37, 99, 235, 0.42)',
      text: '#F1F5F9',
      dot: '#2563EB'
    });

    const fallback = getSpeakerBadgeStyle('not-a-hex');
    expect(fallback.dot).toBe('#0D9488');
    expect(fallback.bg).toBe('rgba(13, 148, 136, 0.1)');
  });
});
