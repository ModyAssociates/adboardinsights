import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  PcmRingBuffer,
  pcmInt16ToWavBase64,
  readPcmSliceFromSegments
} from '../src/main/audio/pcm-window-reader';
import { SegmentRecorder } from '../src/main/audio/segment-recorder';
import { extractFbankFeatures } from '../src/main/voiceprint/fbank';
import {
  averageEmbeddings,
  cosineSimilarity,
  normalizeVector
} from '../src/main/voiceprint/onnx-embedder';
import {
  clusterBatchEmbeddings,
  detectSelfIntroduction,
  VoiceprintRegistry
} from '../src/main/voiceprint/voiceprint-registry';
import type { AudioSegment, Participant } from '../src/shared/types';

function makeOrthogonalBasis(dim: number, index: number, jitter = 0): number[] {
  const vec = new Array<number>(dim).fill(0);
  vec[index % dim] = 1;
  if (jitter !== 0) {
    vec[(index + 1) % dim] = jitter;
  }
  return normalizeVector(vec);
}

describe('Phase 2 Local Voiceprint Engine', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-vp-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('extracts Kaldi 80-bin CMN Fbank features and gates silence cleanly', () => {
    const silence = new Int16Array(16000);
    const silentRes = extractFbankFeatures(silence, 16000);
    expect(silentRes.frames).toBe(0);
    expect(silentRes.voicedMs).toBe(0);

    // 1.5s harmonic signal preceded by 0.5s of silence
    const signal = new Int16Array(32000);
    for (let i = 8000; i < 32000; i++) {
      signal[i] = Math.round(
        (Math.sin((2 * Math.PI * 180 * i) / 16000) * 0.5 +
          Math.sin((2 * Math.PI * 540 * i) / 16000) * 0.3) *
          12000
      );
    }

    const res = extractFbankFeatures(signal, 16000);
    expect(res.bins).toBe(80);
    expect(res.frames).toBeGreaterThanOrEqual(120);
    expect(res.frames).toBeLessThanOrEqual(160);
    expect(res.voicedMs).toBe(res.frames * 10);
    expect(res.data.length).toBe(res.frames * 80);

    // Verify utterance-level CMN makes per-bin mean ~0
    let bin0Sum = 0;
    for (let f = 0; f < res.frames; f++) {
      bin0Sum += res.data[f * 80];
    }
    expect(Math.abs(bin0Sum / res.frames)).toBeLessThan(1e-4);
  });

  it('computes L2 normalization, cosine similarity, and average embeddings', () => {
    const v1 = normalizeVector([3, 4]);
    expect(v1[0]).toBeCloseTo(0.6, 5);
    expect(v1[1]).toBeCloseTo(0.8, 5);

    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);

    const avg = averageEmbeddings([
      [1, 0],
      [0, 1]
    ]);
    expect(avg[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(avg[1]).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('tracks live speakers, prevents ghost bubbles on short turns, merges, and auto-matches library', () => {
    const drA = makeOrthogonalBasis(16, 0);
    const drB = makeOrthogonalBasis(16, 4);
    const moderator = makeOrthogonalBasis(16, 9);

    const registry = new VoiceprintRegistry({
      matchThreshold: 0.56,
      autoEnrollFromLibrary: true,
      libraryEntries: [
        {
          id: 'lib-mod',
          name: 'Alex Rivera',
          role: 'agency',
          affiliation: 'MedComms Partner',
          centroid: moderator,
          exemplars: [moderator],
          sampleCount: 5
        }
      ]
    });

    // First speaker -> A
    const out1 = registry.matchOrRegister({
      embedding: drA,
      voicedMs: 2400,
      providerSpeakerHint: 'A'
    });
    expect(out1.speakerLabel).toBe('A');
    expect(out1.isNewSpeaker).toBe(true);

    // Second speaker -> B (even if Deepgram erroneously sent hint 'A'!)
    const out2 = registry.matchOrRegister({
      embedding: drB,
      voicedMs: 2600,
      providerSpeakerHint: 'A'
    });
    expect(out2.speakerLabel).toBe('B');
    expect(out2.isNewSpeaker).toBe(true);

    // Short utterance (<1.4s) should match Dr. A without creating C
    const shortMatch = registry.matchOrRegister({
      embedding: makeOrthogonalBasis(16, 0, 0.25),
      voicedMs: 900,
      providerSpeakerHint: 'A'
    });
    expect(shortMatch.speakerLabel).toBe('A');
    expect(shortMatch.isNewSpeaker).toBe(false);

    // Third speaker matches saved moderator from local voice library!
    const modMatch = registry.matchOrRegister({
      embedding: moderator,
      voicedMs: 3000,
      providerSpeakerHint: 'B'
    });
    expect(modMatch.speakerLabel).toBe('C');
    expect(modMatch.libraryMatch?.name).toBe('Alex Rivera');

    // Merge C into B and verify profile fusion
    const merged = registry.mergeProfiles('C', 'B');
    expect(merged?.speakerLabel).toBe('B');
    expect(registry.getProfile('C')).toBeUndefined();

    // Enroll a split single turn as confirmed KOL D and verify confirmed rematch
    const kolD = makeOrthogonalBasis(16, 12);
    registry.enrollTurnToSpeaker('D', kolD, 2500, 'part-d', true);
    const rematch = registry.matchAgainstConfirmed(makeOrthogonalBasis(16, 12, 0.1));
    expect(rematch?.profile.speakerLabel).toBe('D');
    expect(rematch?.profile.participantId).toBe('part-d');
  });

  it('updates matching threshold live mid-session via updateOptions', () => {
    const base = makeOrthogonalBasis(16, 0);
    const nearMatch = makeOrthogonalBasis(16, 0, 0.2); // cosine sim ~0.98
    const registry = new VoiceprintRegistry({ matchThreshold: 0.56 });

    const first = registry.matchOrRegister({ embedding: base, voicedMs: 2500 });
    expect(first.speakerLabel).toBe('A');

    // Matches A under default 0.56 threshold
    const matched = registry.matchOrRegister({ embedding: nearMatch, voicedMs: 2500 });
    expect(matched.speakerLabel).toBe('A');
    expect(matched.isNewSpeaker).toBe(false);

    // Tightening threshold mid-session immediately treats a non-identical vector as a distinct speaker
    registry.updateOptions({ matchThreshold: 0.999 });
    const stricter = registry.matchOrRegister({
      embedding: makeOrthogonalBasis(16, 0, 0.25),
      voicedMs: 2500
    });
    expect(stricter.speakerLabel).toBe('B');
    expect(stricter.isNewSpeaker).toBe(true);
  });

  it('clusters offline batch embeddings cleanly into A, B, C', () => {
    const eA1 = makeOrthogonalBasis(16, 0, 0.05);
    const eA2 = makeOrthogonalBasis(16, 0, -0.05);
    const eB1 = makeOrthogonalBasis(16, 5, 0.05);
    const eB2 = makeOrthogonalBasis(16, 5, -0.05);
    const eC1 = makeOrthogonalBasis(16, 10, 0.05);

    const clustered = clusterBatchEmbeddings([
      { id: 't1', embedding: eA1, voicedMs: 2200 },
      { id: 't2', embedding: eB1, voicedMs: 2500 },
      { id: 't3', embedding: null, voicedMs: 400 },
      { id: 't4', embedding: eA2, voicedMs: 2100 },
      { id: 't5', embedding: eC1, voicedMs: 2300 },
      { id: 't6', embedding: eB2, voicedMs: 2400 }
    ]);

    expect(clustered.profiles).toHaveLength(3);
    expect(clustered.assignments.get('t1')?.speakerLabel).toBe('A');
    expect(clustered.assignments.get('t4')?.speakerLabel).toBe('A');
    expect(clustered.assignments.get('t2')?.speakerLabel).toBe('B');
    expect(clustered.assignments.get('t6')?.speakerLabel).toBe('B');
    expect(clustered.assignments.get('t5')?.speakerLabel).toBe('C');
    // Short turn t3 inherits adjacent speaker B
    expect(clustered.assignments.get('t3')?.speakerLabel).toBe('B');
  });

  it('detects spoken self-introductions and links pre-loaded roster participants', () => {
    const roster: Participant[] = [
      {
        id: 'p-patel',
        meetingId: 'm1',
        name: 'Dr. Sarah Patel',
        role: 'kol',
        affiliation: 'Dana-Farber',
        speakerLabel: null,
        color: '#4F46E5',
        voiceprintJson: null,
        createdAt: ''
      }
    ];

    const match = detectSelfIntroduction(
      "Hi everyone, I'm Dr. Sarah Patel from Dana-Farber Cancer Institute.",
      roster
    );
    expect(match).toMatchObject({
      suggestedName: 'Dr. Sarah Patel',
      matchedParticipantId: 'p-patel',
      role: 'kol'
    });

    const unrostered = detectSelfIntroduction(
      'Good morning, my name is Dr. Marcus Vance.',
      roster
    );
    expect(unrostered).toMatchObject({
      suggestedName: 'Dr. Marcus Vance',
      matchedParticipantId: null
    });
  });

  it('slices audio accurately from PcmRingBuffer and across rolling WAV segments', () => {
    // 1) Ring buffer test: write 3 seconds of incrementing Int16 values
    const ring = new PcmRingBuffer(10_000);
    for (let sec = 0; sec < 3; sec++) {
      const buf = Buffer.alloc(16000 * 2);
      for (let i = 0; i < 16000; i++) {
        buf.writeInt16LE((sec * 100 + (i % 100)) & 0x7fff, i * 2);
      }
      ring.append(buf, (sec + 1) * 1000);
    }

    const slice = ring.sliceRange(500, 1500);
    expect(slice).not.toBeNull();
    expect(slice!.length).toBe(16000);
    // At 1000ms boundary, value transitions from 0..99 to 100..199
    expect(slice![0]).toBe(8000 % 100);
    expect(slice![8000]).toBe(100);

    const wavB64 = pcmInt16ToWavBase64(slice!, 16000);
    const wavBuf = Buffer.from(wavB64, 'base64');
    expect(wavBuf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wavBuf.length).toBe(44 + 32000);

    // 2) Cross-segment WAV disk reading test
    const recordedSegments: AudioSegment[] = [];
    const recorder = new SegmentRecorder({
      segmentsDir: tempDir,
      sampleRate: 16000,
      channels: 1,
      segmentDurationMs: 500,
      flushIntervalMs: 0,
      onSegmentClosed: (info) => {
        recordedSegments.push({
          id: `seg-${info.segmentIndex}`,
          meetingId: 'm1',
          segmentIndex: info.segmentIndex,
          filePath: info.filePath,
          startMs: info.startMs,
          durationMs: info.durationMs,
          sampleRate: 16000,
          status: 'closed',
          createdAt: ''
        });
      }
    });

    recorder.start();
    const totalSamples = 16000; // 1000ms -> 2 segments of 500ms each
    const bigBuf = Buffer.alloc(totalSamples * 2);
    for (let i = 0; i < totalSamples; i++) {
      bigBuf.writeInt16LE(i % 1000, i * 2);
    }
    recorder.appendPcm(bigBuf);
    recorder.stop();

    expect(recordedSegments).toHaveLength(2);
    const crossSlice = readPcmSliceFromSegments(recordedSegments, 250, 750);
    expect(crossSlice).not.toBeNull();
    expect(crossSlice!.length).toBe(8000);
    expect(crossSlice![0]).toBe(4000 % 1000);
    expect(crossSlice![7999]).toBe(11999 % 1000);
  });
});
