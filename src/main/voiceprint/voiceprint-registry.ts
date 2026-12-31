import { speakerIndexToLabel } from '../../shared/format';
import type { Participant, ParticipantRole } from '../../shared/types';
import {
  averageEmbeddings,
  cosineSimilarity,
  normalizeVector
} from './onnx-embedder';

export interface StoredVoiceProfile {
  speakerLabel: string;
  participantId: string | null;
  centroid: number[];
  exemplars: number[][];
  sampleCount: number;
  totalVoicedMs: number;
  isConfirmed: boolean;
}

export interface LibraryVoiceCandidate {
  id: string;
  name: string;
  role: ParticipantRole;
  affiliation: string;
  centroid: number[];
  exemplars: number[][];
  sampleCount: number;
}

export interface MatchOutcome {
  speakerLabel: string;
  participantId: string | null;
  confidence: number;
  isNewSpeaker: boolean;
  profileUpdated: boolean;
  libraryMatch?: LibraryVoiceCandidate;
}

export interface IntroMatch {
  suggestedName: string;
  matchedParticipantId: string | null;
  role?: ParticipantRole;
}

const MAX_EXEMPLARS = 8;

function scoreAgainstProfile(
  embedding: number[],
  centroid: number[],
  exemplars: number[][]
): number {
  const centroidSim = cosineSimilarity(embedding, centroid);
  if (exemplars.length === 0) return centroidSim;

  let maxEx = -1;
  for (const ex of exemplars) {
    const sim = cosineSimilarity(embedding, ex);
    if (sim > maxEx) maxEx = sim;
  }
  return 0.6 * centroidSim + 0.4 * maxEx;
}

function addDiverseExemplar(exemplars: number[][], candidate: number[]): number[][] {
  const copy = exemplars.slice();
  if (copy.length === 0) {
    return [candidate];
  }
  // Prefer adding exemplars that add acoustic variety while bounding memory
  let highestSim = -1;
  for (const ex of copy) {
    const sim = cosineSimilarity(candidate, ex);
    if (sim > highestSim) highestSim = sim;
  }
  if (copy.length < MAX_EXEMPLARS) {
    if (highestSim < 0.94 || copy.length < 3) {
      copy.push(candidate);
    }
    return copy;
  }
  if (highestSim < 0.88) {
    copy.shift();
    copy.push(candidate);
  }
  return copy;
}

export class VoiceprintRegistry {
  private readonly profiles = new Map<string, StoredVoiceProfile>();
  private readonly providerHintMap = new Map<string, string>();
  private matchThreshold: number;
  private autoEnrollFromLibrary: boolean;
  private libraryEntries: LibraryVoiceCandidate[];

  constructor(options?: {
    initialProfiles?: StoredVoiceProfile[];
    libraryEntries?: LibraryVoiceCandidate[];
    matchThreshold?: number;
    autoEnrollFromLibrary?: boolean;
  }) {
    this.matchThreshold = options?.matchThreshold ?? 0.56;
    this.autoEnrollFromLibrary = options?.autoEnrollFromLibrary ?? true;
    this.libraryEntries = options?.libraryEntries ?? [];

    for (const p of options?.initialProfiles ?? []) {
      this.profiles.set(p.speakerLabel, {
        ...p,
        centroid: normalizeVector(p.centroid),
        exemplars: p.exemplars.map(normalizeVector)
      });
    }
  }

  getProfile(speakerLabel: string): StoredVoiceProfile | undefined {
    return this.profiles.get(speakerLabel);
  }

  listProfiles(): StoredVoiceProfile[] {
    return Array.from(this.profiles.values()).sort((a, b) =>
      a.speakerLabel.localeCompare(b.speakerLabel)
    );
  }

  setLibraryEntries(entries: LibraryVoiceCandidate[]): void {
    this.libraryEntries = entries;
  }

  updateOptions(options: {
    matchThreshold?: number;
    autoEnrollFromLibrary?: boolean;
  }): void {
    if (typeof options.matchThreshold === 'number') {
      this.matchThreshold = options.matchThreshold;
    }
    if (typeof options.autoEnrollFromLibrary === 'boolean') {
      this.autoEnrollFromLibrary = options.autoEnrollFromLibrary;
    }
  }

  private getNextUnusedLabel(): string {
    let idx = 0;
    while (true) {
      const candidate = speakerIndexToLabel(idx);
      if (!this.profiles.has(candidate)) {
        return candidate;
      }
      idx += 1;
    }
  }

  matchOrRegister(input: {
    embedding: number[] | null;
    voicedMs: number;
    providerSpeakerHint?: string;
  }): MatchOutcome {
    const { embedding, voicedMs, providerSpeakerHint } = input;
    const hintLabel = providerSpeakerHint
      ? this.providerHintMap.get(providerSpeakerHint)
      : undefined;

    if (!embedding || embedding.length === 0) {
      const fallbackLabel =
        (hintLabel && this.profiles.has(hintLabel) ? hintLabel : undefined) ??
        this.profiles.keys().next().value ??
        'A';
      const existing = this.profiles.get(fallbackLabel);
      return {
        speakerLabel: fallbackLabel,
        participantId: existing?.participantId ?? null,
        confidence: 0,
        isNewSpeaker: false,
        profileUpdated: false
      };
    }

    const norm = normalizeVector(embedding);

    // No profiles yet -> check library first or mint A
    if (this.profiles.size === 0) {
      const label = 'A';
      const libMatch = this.findLibraryMatch(norm);
      this.profiles.set(label, {
        speakerLabel: label,
        participantId: null,
        centroid: norm,
        exemplars: [norm],
        sampleCount: 1,
        totalVoicedMs: Math.max(0, voicedMs),
        isConfirmed: Boolean(libMatch)
      });
      if (providerSpeakerHint) {
        this.providerHintMap.set(providerSpeakerHint, label);
      }
      return {
        speakerLabel: label,
        participantId: null,
        confidence: libMatch ? 0.95 : 1,
        isNewSpeaker: true,
        profileUpdated: true,
        libraryMatch: libMatch
      };
    }

    let bestProfile: StoredVoiceProfile | null = null;
    let bestScore = -1;

    for (const profile of this.profiles.values()) {
      const score = scoreAgainstProfile(norm, profile.centroid, profile.exemplars);
      if (score > bestScore) {
        bestScore = score;
        bestProfile = profile;
      }
    }

    // Short utterances (< 1.4s): never mint a new speaker profile to avoid ghost bubbles
    if (voicedMs < 1400) {
      if (bestProfile && bestScore >= 0.42) {
        if (providerSpeakerHint) {
          this.providerHintMap.set(providerSpeakerHint, bestProfile.speakerLabel);
        }
        return {
          speakerLabel: bestProfile.speakerLabel,
          participantId: bestProfile.participantId,
          confidence: Number(Math.max(0, bestScore).toFixed(3)),
          isNewSpeaker: false,
          profileUpdated: false
        };
      }
      const chosenLabel =
        (hintLabel && this.profiles.has(hintLabel) ? hintLabel : undefined) ??
        bestProfile?.speakerLabel ??
        'A';
      const chosen = this.profiles.get(chosenLabel);
      return {
        speakerLabel: chosenLabel,
        participantId: chosen?.participantId ?? null,
        confidence: Number(Math.max(0, bestScore).toFixed(3)),
        isNewSpeaker: false,
        profileUpdated: false
      };
    }

    // Confident match against existing voiceprint
    if (bestProfile && bestScore >= this.matchThreshold) {
      let updated = false;
      if (voicedMs >= 1800 && bestScore >= this.matchThreshold + 0.05) {
        this.reinforceProfile(bestProfile, norm, voicedMs);
        updated = true;
      }
      if (providerSpeakerHint) {
        this.providerHintMap.set(providerSpeakerHint, bestProfile.speakerLabel);
      }
      return {
        speakerLabel: bestProfile.speakerLabel,
        participantId: bestProfile.participantId,
        confidence: Number(bestScore.toFixed(3)),
        isNewSpeaker: false,
        profileUpdated: updated
      };
    }

    // Borderline zone: use Deepgram's raw speaker hint only as soft tie-breaker
    if (
      bestProfile &&
      bestScore >= this.matchThreshold - 0.08 &&
      hintLabel &&
      hintLabel === bestProfile.speakerLabel
    ) {
      return {
        speakerLabel: bestProfile.speakerLabel,
        participantId: bestProfile.participantId,
        confidence: Number(bestScore.toFixed(3)),
        isNewSpeaker: false,
        profileUpdated: false
      };
    }

    // Distinct new voice -> mint next label and optionally auto-match workspace library
    const newLabel = this.getNextUnusedLabel();
    const libMatch = this.findLibraryMatch(norm);
    this.profiles.set(newLabel, {
      speakerLabel: newLabel,
      participantId: null,
      centroid: norm,
      exemplars: [norm],
      sampleCount: 1,
      totalVoicedMs: Math.max(0, voicedMs),
      isConfirmed: Boolean(libMatch)
    });
    if (providerSpeakerHint) {
      this.providerHintMap.set(providerSpeakerHint, newLabel);
    }

    return {
      speakerLabel: newLabel,
      participantId: null,
      confidence: libMatch ? 0.9 : 1,
      isNewSpeaker: true,
      profileUpdated: true,
      libraryMatch: libMatch
    };
  }

  private reinforceProfile(
    profile: StoredVoiceProfile,
    normEmbedding: number[],
    voicedMs: number
  ): void {
    const prevWeight = Math.min(profile.sampleCount, 20);
    const combined = new Array<number>(normEmbedding.length);
    for (let i = 0; i < normEmbedding.length; i++) {
      combined[i] =
        (profile.centroid[i] * prevWeight + normEmbedding[i]) / (prevWeight + 1);
    }
    profile.centroid = normalizeVector(combined);
    profile.exemplars = addDiverseExemplar(profile.exemplars, normEmbedding);
    profile.sampleCount += 1;
    profile.totalVoicedMs += Math.max(0, Math.round(voicedMs));
  }

  private findLibraryMatch(normEmbedding: number[]): LibraryVoiceCandidate | undefined {
    if (!this.autoEnrollFromLibrary || this.libraryEntries.length === 0) {
      return undefined;
    }
    let best: LibraryVoiceCandidate | undefined;
    let bestScore = -1;
    for (const entry of this.libraryEntries) {
      const score = scoreAgainstProfile(normEmbedding, entry.centroid, entry.exemplars);
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    return best && bestScore >= 0.65 ? best : undefined;
  }

  enrollTurnToSpeaker(
    speakerLabel: string,
    embedding: number[] | null,
    voicedMs: number,
    participantId?: string | null,
    confirmed = true
  ): StoredVoiceProfile | null {
    const existing = this.profiles.get(speakerLabel);
    if (!embedding || embedding.length === 0) {
      if (existing) {
        if (participantId !== undefined) existing.participantId = participantId;
        if (confirmed) existing.isConfirmed = true;
        return existing;
      }
      return null;
    }

    const norm = normalizeVector(embedding);
    if (existing) {
      this.reinforceProfile(existing, norm, voicedMs);
      if (participantId !== undefined) existing.participantId = participantId;
      if (confirmed) existing.isConfirmed = true;
      return existing;
    }

    const created: StoredVoiceProfile = {
      speakerLabel,
      participantId: participantId ?? null,
      centroid: norm,
      exemplars: [norm],
      sampleCount: 1,
      totalVoicedMs: Math.max(0, Math.round(voicedMs)),
      isConfirmed: confirmed
    };
    this.profiles.set(speakerLabel, created);
    return created;
  }

  linkParticipant(speakerLabel: string, participantId: string | null): StoredVoiceProfile | null {
    // Release participantId from any other label
    if (participantId) {
      for (const profile of this.profiles.values()) {
        if (profile.speakerLabel !== speakerLabel && profile.participantId === participantId) {
          profile.participantId = null;
        }
      }
    }
    const target = this.profiles.get(speakerLabel);
    if (!target) return null;
    target.participantId = participantId;
    target.isConfirmed = Boolean(participantId);
    return target;
  }

  mergeProfiles(fromLabel: string, toLabel: string): StoredVoiceProfile | null {
    if (!fromLabel || !toLabel || fromLabel === toLabel) return null;
    const fromProfile = this.profiles.get(fromLabel);
    const toProfile = this.profiles.get(toLabel);

    for (const [hint, mapped] of this.providerHintMap.entries()) {
      if (mapped === fromLabel) {
        this.providerHintMap.set(hint, toLabel);
      }
    }

    if (!fromProfile) {
      return toProfile ?? null;
    }

    if (!toProfile) {
      const moved: StoredVoiceProfile = {
        ...fromProfile,
        speakerLabel: toLabel
      };
      this.profiles.delete(fromLabel);
      this.profiles.set(toLabel, moved);
      return moved;
    }

    const totalSamples = fromProfile.sampleCount + toProfile.sampleCount;
    const fused = new Array<number>(toProfile.centroid.length);
    for (let i = 0; i < fused.length; i++) {
      fused[i] =
        (toProfile.centroid[i] * toProfile.sampleCount +
          fromProfile.centroid[i] * fromProfile.sampleCount) /
        Math.max(1, totalSamples);
    }

    let exemplars = toProfile.exemplars.slice();
    for (const ex of fromProfile.exemplars) {
      exemplars = addDiverseExemplar(exemplars, ex);
    }

    toProfile.centroid = normalizeVector(fused);
    toProfile.exemplars = exemplars;
    toProfile.sampleCount = totalSamples;
    toProfile.totalVoicedMs += fromProfile.totalVoicedMs;
    toProfile.isConfirmed = toProfile.isConfirmed || fromProfile.isConfirmed;

    this.profiles.delete(fromLabel);
    return toProfile;
  }

  matchAgainstConfirmed(
    embedding: number[]
  ): { profile: StoredVoiceProfile; confidence: number } | null {
    const confirmed = this.listProfiles().filter((p) => p.isConfirmed);
    if (confirmed.length === 0) return null;

    const norm = normalizeVector(embedding);
    let best: StoredVoiceProfile | null = null;
    let bestScore = -1;

    for (const p of confirmed) {
      const score = scoreAgainstProfile(norm, p.centroid, p.exemplars);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }

    if (!best || bestScore < Math.max(0.45, this.matchThreshold - 0.06)) {
      return null;
    }
    return { profile: best, confidence: Number(bestScore.toFixed(3)) };
  }
}

export interface BatchClusterItem {
  id: string;
  embedding: number[] | null;
  voicedMs: number;
}

export interface BatchClusterResult {
  assignments: Map<string, { speakerLabel: string; confidence: number }>;
  profiles: StoredVoiceProfile[];
}

/**
 * Offline average-linkage agglomerative clustering across all voiced segments of a recording.
 */
export function clusterBatchEmbeddings(
  items: BatchClusterItem[],
  threshold = 0.56
): BatchClusterResult {
  const assignments = new Map<string, { speakerLabel: string; confidence: number }>();
  if (items.length === 0) {
    return { assignments, profiles: [] };
  }

  const valid = items
    .map((item, idx) => ({ item, idx }))
    .filter((x) => x.item.embedding && x.item.embedding.length > 0 && x.item.voicedMs >= 1000);

  if (valid.length === 0) {
    for (const item of items) {
      assignments.set(item.id, { speakerLabel: 'A', confidence: 0 });
    }
    return { assignments, profiles: [] };
  }

  interface Cluster {
    indices: number[];
    embeddings: number[][];
    centroid: number[];
    totalVoicedMs: number;
    firstOrder: number;
  }

  const clusters: Cluster[] = valid.map((v) => {
    const norm = normalizeVector(v.item.embedding!);
    return {
      indices: [v.idx],
      embeddings: [norm],
      centroid: norm,
      totalVoicedMs: v.item.voicedMs,
      firstOrder: v.idx
    };
  });

  // Agglomeratively merge most similar clusters while average-linkage >= threshold
  while (clusters.length > 1) {
    let bestI = -1;
    let bestJ = -1;
    let bestSim = -1;

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        // Average pairwise cosine similarity
        let sum = 0;
        let count = 0;
        for (const ea of clusters[i].embeddings) {
          for (const eb of clusters[j].embeddings) {
            sum += cosineSimilarity(ea, eb);
            count += 1;
          }
        }
        const avgSim = count > 0 ? sum / count : -1;
        if (avgSim > bestSim) {
          bestSim = avgSim;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestSim < threshold || bestI < 0 || bestJ < 0) {
      break;
    }

    const a = clusters[bestI];
    const b = clusters[bestJ];
    const mergedEmbeddings = [...a.embeddings, ...b.embeddings];
    clusters[bestI] = {
      indices: [...a.indices, ...b.indices],
      embeddings: mergedEmbeddings,
      centroid: averageEmbeddings(mergedEmbeddings),
      totalVoicedMs: a.totalVoicedMs + b.totalVoicedMs,
      firstOrder: Math.min(a.firstOrder, b.firstOrder)
    };
    clusters.splice(bestJ, 1);
  }

  // Label clusters in chronological appearance order: A, B, C...
  clusters.sort((a, b) => a.firstOrder - b.firstOrder);

  const profiles: StoredVoiceProfile[] = clusters.map((c, idx) => {
    const label = speakerIndexToLabel(idx);
    for (const itemIdx of c.indices) {
      const item = items[itemIdx];
      const score = item.embedding
        ? cosineSimilarity(normalizeVector(item.embedding), c.centroid)
        : 1;
      assignments.set(item.id, {
        speakerLabel: label,
        confidence: Number(Math.max(0, score).toFixed(3))
      });
    }

    let exemplars: number[][] = [];
    for (const emb of c.embeddings) {
      exemplars = addDiverseExemplar(exemplars, emb);
    }

    return {
      speakerLabel: label,
      participantId: null,
      centroid: c.centroid,
      exemplars,
      sampleCount: c.embeddings.length,
      totalVoicedMs: Math.round(c.totalVoicedMs),
      isConfirmed: false
    };
  });

  // Assign remaining short/unembedded items to nearest cluster or adjacent turn
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (assignments.has(item.id)) continue;

    if (item.embedding && item.embedding.length > 0) {
      const norm = normalizeVector(item.embedding);
      let bestLabel = 'A';
      let bestScore = -1;
      for (const p of profiles) {
        const score = scoreAgainstProfile(norm, p.centroid, p.exemplars);
        if (score > bestScore) {
          bestScore = score;
          bestLabel = p.speakerLabel;
        }
      }
      if (bestScore >= 0.4) {
        assignments.set(item.id, {
          speakerLabel: bestLabel,
          confidence: Number(bestScore.toFixed(3))
        });
        continue;
      }
    }

    // Inherit from nearest already-assigned neighbor
    let neighborLabel = 'A';
    for (let d = 1; d < items.length; d++) {
      if (i - d >= 0 && assignments.has(items[i - d].id)) {
        neighborLabel = assignments.get(items[i - d].id)!.speakerLabel;
        break;
      }
      if (i + d < items.length && assignments.has(items[i + d].id)) {
        neighborLabel = assignments.get(items[i + d].id)!.speakerLabel;
        break;
      }
    }
    assignments.set(item.id, { speakerLabel: neighborLabel, confidence: 0 });
  }

  return { assignments, profiles };
}

/**
 * Detects spoken self-introductions (e.g., "I'm Dr. Sarah Patel from Dana-Farber")
 * and links them against the pre-loaded participant roster when available.
 */
export function detectSelfIntroduction(
  text: string,
  participants: Participant[]
): IntroMatch | null {
  const clean = text.trim();
  if (!clean) return null;

  const patterns = [
    /\b(?:hi|hello|good\s+(?:morning|afternoon|evening))[,!\s]+(?:i\s*'?m|i\s+am|this\s+is|my\s+name\s+is)\s+((?:dr\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/i,
    /\b(?:i\s*'?m|my\s+name\s+is|this\s+is)\s+(dr\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/i
  ];

  let candidateName: string | null = null;
  for (const re of patterns) {
    const match = re.exec(clean);
    if (match?.[1]) {
      candidateName = match[1]
        .replace(/\s+(?:from|at|with|and|here|in|on|of)$/i, '')
        .trim();
      break;
    }
  }

  if (!candidateName) return null;

  const stripped = candidateName.replace(/^dr\.?\s+/i, '').toLowerCase();
  const tokens = stripped.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;

  for (const p of participants) {
    const pClean = p.name.replace(/^dr\.?\s+/i, '').toLowerCase();
    const pTokens = pClean.split(/\s+/);
    const matchesFull = pClean.includes(stripped) || stripped.includes(pClean);
    const matchesLast =
      tokens.length >= 1 && pTokens[pTokens.length - 1] === tokens[tokens.length - 1];
    if (matchesFull || matchesLast) {
      return {
        suggestedName: p.name,
        matchedParticipantId: p.id,
        role: p.role
      };
    }
  }

  return {
    suggestedName: candidateName,
    matchedParticipantId: null
  };
}
