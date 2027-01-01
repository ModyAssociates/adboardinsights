import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdboardDatabase } from '../src/main/storage/database';

describe('AdboardDatabase', () => {
  let tempDir: string;
  let db: AdboardDatabase;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-db-test-'));
    db = new AdboardDatabase(path.join(tempDir, 'workspace.sqlite'));
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates meetings, participants, segments, and turns with FTS5 search', () => {
    const meeting = db.createMeeting({
      title: 'US Breast Cancer AdBoard',
      clientName: 'BioPharma Co',
      therapeuticArea: 'Oncology',
      folderName: '2026-12-26_US-Breast-Cancer-AdBoard',
      vocabulary: ['Drug A', 'nausea', 'Drug A'],
      participants: [{ name: 'Dr. Sarah Patel', role: 'kol', affiliation: 'Dana-Farber' }]
    });

    expect(meeting.vocabulary).toEqual(['Drug A', 'nausea']);
    expect(db.listMeetings()).toHaveLength(1);

    const participants = db.listParticipants(meeting.id);
    expect(participants).toHaveLength(1);
    expect(participants[0].speakerLabel).toBeNull();

    const seg = db.createAudioSegment({
      meetingId: meeting.id,
      segmentIndex: 1,
      filePath: '/tmp/seg_0001.wav',
      startMs: 0
    });
    db.closeAudioSegment(seg.id, 300_000, 'closed');
    expect(db.listAudioSegments(meeting.id)[0].durationMs).toBe(300_000);

    const t1 = db.insertTranscriptTurn(meeting.id, {
      speakerLabel: 'A',
      text: 'I had a negative experience with Drug A last quarter.',
      startMs: 12_000,
      endMs: 16_000,
      sourceProvider: 'deepgram'
    });
    const t2 = db.insertTranscriptTurn(meeting.id, {
      speakerLabel: 'B',
      text: 'Our clinic saw mostly mild fatigue.',
      startMs: 20_000,
      endMs: 24_000,
      sourceProvider: 'deepgram'
    });
    const t3 = db.insertTranscriptTurn(meeting.id, {
      speakerLabel: 'A',
      text: 'Patients complain about too much nausea on week two.',
      startMs: 45_000,
      endMs: 50_000,
      sourceProvider: 'deepgram'
    });

    expect(db.listTranscriptTurns(meeting.id)).toHaveLength(3);

    // Search by clinical term + handle special characters safely
    const nauseaHits = db.searchTranscriptTurns(meeting.id, 'nausea (week)');
    expect(nauseaHits).toHaveLength(1);
    expect(nauseaHits[0].id).toBe(t3.id);

    // Retroactively assign bubble A -> Dr. Sarah Patel
    db.assignSpeakerLabelToParticipant(meeting.id, 'A', participants[0].id);

    const afterAssign = db.listTranscriptTurns(meeting.id);
    expect(afterAssign[0].participantName).toBe('Dr. Sarah Patel');
    expect(afterAssign[0].participantRole).toBe('kol');
    expect(afterAssign[1].participantName).toBeNull();
    expect(afterAssign[2].participantName).toBe('Dr. Sarah Patel');

    // FTS5 speaker_name updated retroactively so searching "Patel" matches both A turns!
    const patelHits = db.searchTranscriptTurns(meeting.id, 'Patel');
    expect(patelHits.map((h) => h.id)).toEqual([t1.id, t3.id]);

    // Toggle bookmark
    const bookmarked = db.toggleTurnBookmark(t2.id);
    expect(bookmarked?.isBookmarked).toBe(true);
  });

  it('merges split speaker labels retroactively into target speaker and participant', () => {
    const meeting = db.createMeeting({
      title: 'Merge Test',
      folderName: '2026-12-26_Merge-Test'
    });

    const kol = db.upsertParticipant({
      meetingId: meeting.id,
      name: 'Dr. James Miller',
      role: 'kol',
      speakerLabel: 'A'
    });

    db.insertTranscriptTurnsBatch(meeting.id, [
      { speakerLabel: 'A', text: 'First point.', startMs: 1000, endMs: 2000, sourceProvider: 'deepgram' },
      { speakerLabel: 'D', text: 'Continued point after lunch.', startMs: 5000, endMs: 7000, sourceProvider: 'deepgram' }
    ]);

    const mergedCount = db.mergeSpeakerLabels(meeting.id, 'D', 'A');
    expect(mergedCount).toBe(1);

    const turns = db.listTranscriptTurns(meeting.id);
    expect(turns.every((t) => t.speakerLabel === 'A' && t.participantId === kol.id)).toBe(true);
    expect(db.searchTranscriptTurns(meeting.id, 'Miller')).toHaveLength(2);
  });

  it('coalesces consecutive same-speaker turns, updates FTS5, and enforces distinct participant colors', () => {
    const meeting = db.createMeeting({
      title: 'Coalesce & Color Test',
      folderName: '2026-12-26_Coalesce-Test'
    });

    const p1 = db.upsertParticipant({
      meetingId: meeting.id,
      name: 'Dr. Alpha',
      role: 'kol',
      color: '#4F46E5',
      speakerLabel: 'A'
    });
    // Force an initial colliding color to verify assignSpeakerLabelToParticipant resolves it
    const p2 = db.upsertParticipant({
      meetingId: meeting.id,
      name: 'Dr. Sharp',
      role: 'kol',
      color: '#4F46E5'
    });
    db.assignSpeakerLabelToParticipant(meeting.id, 'B', p2.id);

    const participants = db.listParticipants(meeting.id);
    const colors = participants.map((p) => p.color.toUpperCase());
    expect(new Set(colors).size).toBe(2);
    expect(p1.color).toBe('#4F46E5');

    // Stream fragmented sentences from Speaker B
    const r1 = db.appendOrInsertTranscriptTurns(meeting.id, [
      { speakerLabel: 'B', text: 'exactly the same', startMs: 1000, endMs: 2000, sourceProvider: 'deepgram' }
    ]);
    const r2 = db.appendOrInsertTranscriptTurns(meeting.id, [
      { speakerLabel: 'B', text: 'fits into that block.', startMs: 2500, endMs: 4000, sourceProvider: 'deepgram' },
      { speakerLabel: 'B', text: 'That provides a far more profound effect.', startMs: 4500, endMs: 7000, sourceProvider: 'deepgram' }
    ]);
    // Different speaker -> new paragraph; later Speaker B after >15s gap -> new paragraph
    const r3 = db.appendOrInsertTranscriptTurns(meeting.id, [
      { speakerLabel: 'A', text: 'How about dosing?', startMs: 8000, endMs: 9000, sourceProvider: 'deepgram' },
      { speakerLabel: 'A', text: 'Long pause later.', startMs: 30_000, endMs: 32_000, sourceProvider: 'deepgram' }
    ]);

    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);
    expect(r2[0].id).toBe(r1[0].id);
    expect(r2[0].text).toBe('exactly the same fits into that block. That provides a far more profound effect.');
    expect(r3).toHaveLength(2);

    const all = db.listTranscriptTurns(meeting.id);
    expect(all).toHaveLength(3);

    // FTS5 search matches text appended later into the coalesced paragraph
    const hits = db.searchTranscriptTurns(meeting.id, 'profound');
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe(r1[0].id);
  });

  it('recovers interrupted recording statuses to paused without altering draft or completed meetings', () => {
    const mRec = db.createMeeting({
      title: 'Interrupted Session',
      folderName: '2026-12-26_Interrupted',
      status: 'recording'
    });
    const mDraft = db.createMeeting({
      title: 'Draft Session',
      folderName: '2026-12-26_Draft',
      status: 'draft'
    });
    const mDone = db.createMeeting({
      title: 'Completed Session',
      folderName: '2026-12-26_Completed',
      status: 'completed'
    });

    const recovered = db.recoverInterruptedRecordings();
    expect(recovered).toBe(1);
    expect(db.getMeeting(mRec.id)?.status).toBe('paused');
    expect(db.getMeeting(mDraft.id)?.status).toBe('draft');
    expect(db.getMeeting(mDone.id)?.status).toBe('completed');
  });

  it('persists meeting_voiceprints, voice_library, voice_confidence, and bulkReassignTurnSpeakers', () => {
    const meeting = db.createMeeting({
      title: 'Phase 2 Voiceprint Migration Test',
      folderName: '2026-12-26_VP-Migration'
    });
    const drX = db.upsertParticipant({
      meetingId: meeting.id,
      name: 'Dr. Xavier',
      role: 'kol',
      speakerLabel: 'A'
    });

    const t1 = db.insertTranscriptTurn(meeting.id, {
      speakerLabel: 'B',
      text: 'Early turn misattributed before voiceprint lock.',
      startMs: 2000,
      endMs: 5000,
      voiceConfidence: 0.44,
      sourceProvider: 'deepgram'
    });
    expect(t1.voiceConfidence).toBeCloseTo(0.44, 3);

    db.upsertMeetingVoiceprint(meeting.id, {
      speakerLabel: 'A',
      participantId: drX.id,
      centroid: [0.6, 0.8],
      exemplars: [[0.6, 0.8]],
      sampleCount: 3,
      totalVoicedMs: 7500,
      isConfirmed: true
    });
    const vps = db.listMeetingVoiceprints(meeting.id);
    expect(vps).toHaveLength(1);
    expect(vps[0].isConfirmed).toBe(true);
    expect(vps[0].centroid).toEqual([0.6, 0.8]);

    const savedLib = db.saveVoiceLibraryEntry({
      name: 'Dr. Xavier',
      role: 'kol',
      affiliation: 'Mayo Clinic',
      centroid: [0.6, 0.8],
      exemplars: [[0.6, 0.8]],
      sampleCount: 3
    });
    expect(db.listVoiceLibraryEntries()).toHaveLength(1);

    const updatedCount = db.bulkReassignTurnSpeakers(meeting.id, [
      {
        turnId: t1.id,
        speakerLabel: 'A',
        participantId: drX.id,
        voiceConfidence: 0.89
      }
    ]);
    expect(updatedCount).toBe(1);

    const reloaded = db.listTranscriptTurns(meeting.id);
    expect(reloaded[0].speakerLabel).toBe('A');
    expect(reloaded[0].participantId).toBe(drX.id);
    expect(reloaded[0].voiceConfidence).toBeCloseTo(0.89, 3);
    expect(db.searchTranscriptTurns(meeting.id, 'Xavier')).toHaveLength(1);

    expect(db.deleteVoiceLibraryEntry(savedLib.id)).toBe(true);
    expect(db.listVoiceLibraryEntries()).toHaveLength(0);
  });

  it('persists per-meeting chat messages and clears them cleanly on clear or meeting delete', () => {
    const meeting = db.createMeeting({
      title: 'Chat Persistence Test',
      folderName: '2027-01-01_Chat-Test'
    });

    expect(db.listChatMessages(meeting.id)).toEqual([]);

    db.appendChatMessage(meeting.id, {
      role: 'user',
      content: 'Which KOL mentioned GI tolerability?',
      timestamp: '2027-01-01T12:00:00.000Z'
    });
    db.appendChatMessage(meeting.id, {
      role: 'assistant',
      content: 'Elena Rostova, MD flagged Cycle-1 nausea at 00:04:12.',
      timestamp: '2027-01-01T12:00:02.000Z',
      provider: 'openai',
      model: 'gpt-4.1-mini'
    });

    const loaded = db.listChatMessages(meeting.id);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].role).toBe('user');
    expect(loaded[1].role).toBe('assistant');
    expect(loaded[1].provider).toBe('openai');
    expect(loaded[1].model).toBe('gpt-4.1-mini');

    db.clearChatMessages(meeting.id);
    expect(db.listChatMessages(meeting.id)).toEqual([]);

    db.appendChatMessage(meeting.id, {
      role: 'user',
      content: 'Follow-up after clear',
      timestamp: '2027-01-01T12:05:00.000Z'
    });
    expect(db.listChatMessages(meeting.id)).toHaveLength(1);
    db.deleteMeeting(meeting.id);
    expect(db.listChatMessages(meeting.id)).toEqual([]);
  });
});
