import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveAgentEngine } from '../src/main/agent/live-agent';
import {
  buildDeterministicBalanceInsight,
  computeTalkTimeMetrics
} from '../src/main/agent/talk-time';
import { BootstrapStore } from '../src/main/config/bootstrap-store';
import { SecretStore, type SafeStorageLike } from '../src/main/config/secret-store';
import { WorkspaceManager } from '../src/main/storage/workspace-manager';
import type { Participant, TranscriptTurn } from '../src/shared/types';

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

describe('Phase 4 Live Copilot Engine & KOL Talk-Time Balance', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-agent-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes role-aware KOL talk-time excluding Agency moderators and surfaces balance alerts', () => {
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
      },
      {
        id: 'p-kol3',
        meetingId: 'm1',
        name: 'Elena Kim, MD',
        role: 'kol',
        affiliation: 'Stanford',
        speakerLabel: null,
        color: '#D97706',
        voiceprintJson: null,
        createdAt: ''
      }
    ];

    const turns: TranscriptTurn[] = [
      // Agency moderator talks 60s -> must NOT count toward KOL dominance
      {
        id: 't0',
        meetingId: 'm1',
        speakerLabel: 'A',
        participantId: 'p-mod',
        participantName: 'Alex Rivera',
        participantRole: 'agency',
        text: 'Welcome everyone to our advisory board.',
        startMs: 0,
        endMs: 60_000,
        confidence: 0.99,
        slideNumber: 1,
        isBookmarked: false,
        sourceProvider: 'deepgram',
        createdAt: ''
      },
      // KOL B talks 85s (multiple turns -> > 80% of KOL talk time)
      {
        id: 't1',
        meetingId: 'm1',
        speakerLabel: 'B',
        participantId: 'p-kol1',
        participantName: 'Sarah Patel, NP',
        participantRole: 'kol',
        text: 'First point on Drug A efficacy and tolerability.',
        startMs: 61_000,
        endMs: 111_000,
        confidence: 0.98,
        slideNumber: 2,
        isBookmarked: false,
        sourceProvider: 'deepgram',
        createdAt: ''
      },
      {
        id: 't2',
        meetingId: 'm1',
        speakerLabel: 'B',
        participantId: 'p-kol1',
        participantName: 'Sarah Patel, NP',
        participantRole: 'kol',
        text: 'And second, in clinic patients dislike frequent titration.',
        startMs: 112_000,
        endMs: 147_000,
        confidence: 0.98,
        slideNumber: 2,
        isBookmarked: false,
        sourceProvider: 'deepgram',
        createdAt: ''
      },
      // KOL C speaks briefly for 15s; KOL 3 is silent (0s)
      {
        id: 't3',
        meetingId: 'm1',
        speakerLabel: 'C',
        participantId: 'p-kol2',
        participantName: 'James Miller, MD',
        participantRole: 'kol',
        text: 'I agree mostly with titration concerns.',
        startMs: 150_000,
        endMs: 165_000,
        confidence: 0.97,
        slideNumber: 2,
        isBookmarked: false,
        sourceProvider: 'deepgram',
        createdAt: ''
      }
    ];

    const summary = computeTalkTimeMetrics(turns, participants, {
      dominanceThresholdPct: 60,
      minKolTalkMs: 45_000
    });

    expect(summary.totalKolTalkMs).toBe(100_000);
    const modMetric = summary.speakers.find((s) => s.participantId === 'p-mod');
    expect(modMetric?.kolSharePct).toBe(0);
    const kol1Metric = summary.speakers.find((s) => s.participantId === 'p-kol1');
    expect(kol1Metric?.kolSharePct).toBe(85);
    expect(summary.dominantSpeakerLabel).toBe('B');
    expect(summary.quietKolNames).toContain('Elena Kim, MD');

    const alert = buildDeterministicBalanceInsight({
      talkTime: summary,
      latestTimestampMs: 165_000,
      existingInsights: [],
      dominanceThresholdPct: 60
    });
    expect(alert).not.toBeNull();
    expect(alert!.category).toBe('balance');
    expect(alert!.title).toContain('85%');
    expect(alert!.suggestedPrompt).toContain('Elena Kim, MD');

    // Cooldown prevents repeating alert immediately for same speaker
    const dupAlert = buildDeterministicBalanceInsight({
      talkTime: summary,
      latestTimestampMs: 170_000,
      existingInsights: [
        {
          id: 'ins1',
          meetingId: 'm1',
          ...alert!,
          isDismissed: false,
          createdAt: new Date().toISOString()
        }
      ],
      dominanceThresholdPct: 60
    });
    expect(dupAlert).toBeNull();
  });

  it('extracts cross-session Memory Ledger & Probe alerts incrementally with BYOK LLM and works offline for balance', async () => {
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
      const { meeting, paths } = ws.createMeetingWithFolder({
        title: 'NSCLC Therapy AdBoard',
        clientName: 'BioPharma',
        therapeuticArea: 'Oncology & Hematology'
      });

      const db = ws.getDb();
      const kol1 = db.upsertParticipant({
        meetingId: meeting.id,
        name: 'James Patel, MD',
        role: 'kol',
        speakerLabel: 'A'
      });
      const kol2 = db.upsertParticipant({
        meetingId: meeting.id,
        name: 'Maria Chen, NP',
        role: 'kol',
        speakerLabel: 'B'
      });

      db.replaceMeetingSlides(meeting.id, [
        {
          slideNumber: 2,
          title: 'Drug A Safety & GI Tolerability Profile',
          imagePath: '',
          summary: {
            summary: 'Phase 3 GI adverse event rates for Drug A',
            keyPoints: ['Nausea occurred in 34% of patients'],
            dataMetrics: ['34% Grade 1-2 Nausea'],
            discussionQuestions: ['How do you manage early nausea on Drug A?'],
            keyTerms: ['Drug A', 'nausea', 'PFS'],
            visualNotes: '',
            bodyText: 'Drug A nausea antiemetic prophylaxis',
            notesText: '',
            assetPaths: []
          }
        }
      ]);

      // Add early turns where KOL A dominates slightly + expresses negative experience with Drug A
      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'A',
        participantId: kol1.id,
        text: 'Historically we had a negative experience with Drug A in our clinic.',
        startMs: 5_000,
        endMs: 55_000,
        slideNumber: 2,
        sourceProvider: 'deepgram'
      });
      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'A',
        participantId: kol1.id,
        text: 'Earlier adopters felt hesitant to switch.',
        startMs: 56_000,
        endMs: 80_000,
        slideNumber: 2,
        sourceProvider: 'deepgram'
      });
      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'B',
        participantId: kol2.id,
        text: 'I saw one patient last week.',
        startMs: 82_000,
        endMs: 88_000,
        slideNumber: 2,
        sourceProvider: 'deepgram'
      });

      // Pass 1 WITHOUT LLM key: offline Talk-Time Balance alert still fires gracefully
      const agentNoKey = new LiveAgentEngine({
        workspaceManager: ws,
        bootstrapStore: boot,
        secretStore: secrets,
        getWindow: () => null
      });
      const offlineBundle = await agentNoKey.analyzeNow(meeting.id, { force: true });
      expect(offlineBundle.status.state).toBe('no-key');
      expect(offlineBundle.insights.some((i) => i.category === 'balance')).toBe(true);

      // Now add a mocked OpenAI API key and record calls
      secrets.setApiKey('openai', 'sk-test-agent-key');
      const capturedPrompts: string[] = [];
      let callCount = 0;

      const mockedFetch: typeof fetch = async (_url, init) => {
        callCount += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          messages?: Array<{ role: string; content: string }>;
        };
        const userContent =
          body.messages?.find((m) => m.role === 'user')?.content ?? '';
        capturedPrompts.push(userContent);

        const payload =
          callCount === 1
            ? {
                memoryAtoms: [
                  {
                    speakerLabel: 'A',
                    timestampMs: 5000,
                    slideNumber: 2,
                    entity: 'Drug A',
                    stance: 'negative',
                    claim: 'Had negative clinical experience with Drug A.',
                    quoteRef: 'negative experience with Drug A'
                  }
                ],
                insights: [
                  {
                    category: 'slide_data',
                    severity: 'info',
                    title: 'Slide 2 covers Drug A GI safety data',
                    body: 'Discussion aligns with Slide 2 showing 34% Grade 1-2 nausea rates.',
                    suggestedPrompt: 'Do the 34% nausea rates on Slide 2 match your clinic?',
                    slideNumber: 2,
                    relatedSpeakers: ['James Patel, MD'],
                    evidence: ['[00:00:05] Slide 2'],
                    timestampMs: 55000
                  }
                ]
              }
            : {
                memoryAtoms: [
                  {
                    speakerLabel: 'A',
                    timestampMs: 120000,
                    slideNumber: 2,
                    entity: 'Nausea / Drug A',
                    stance: 'negative',
                    claim: 'Reports patients complain about excessive nausea.',
                    quoteRef: 'too much nausea'
                  }
                ],
                insights: [
                  {
                    category: 'contradiction',
                    severity: 'high',
                    title: 'Probe nausea link to Drug A negative experience',
                    body: 'James Patel, MD mentioned negative experience with Drug A earlier and now reports patients complain about too much nausea.',
                    suggestedPrompt:
                      'Earlier you noted a negative experience with Drug A — is nausea the main driver behind that?',
                    slideNumber: 2,
                    relatedSpeakers: ['James Patel, MD'],
                    evidence: ['[00:00:05] negative experience', '[00:02:00] too much nausea'],
                    timestampMs: 125000
                  }
                ]
              };

        return new Response(
          JSON.stringify({
            model: 'gpt-4.1-mini',
            choices: [{ message: { content: JSON.stringify(payload) } }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const agent = new LiveAgentEngine({
        workspaceManager: ws,
        bootstrapStore: boot,
        secretStore: secrets,
        getWindow: () => null,
        fetchImpl: mockedFetch
      });

      const pass1 = await agent.analyzeNow(meeting.id, { force: true });
      expect(pass1.memoryAtoms).toHaveLength(1);
      expect(pass1.insights.some((i) => i.category === 'slide_data')).toBe(true);
      expect(db.getAgentCursorEndMs(meeting.id)).toBe(88_000);

      // Append new later turn mentioning nausea
      db.insertTranscriptTurn(meeting.id, {
        speakerLabel: 'A',
        participantId: kol1.id,
        text: 'Also patients consistently complain about too much nausea.',
        startMs: 120_000,
        endMs: 126_000,
        slideNumber: 2,
        sourceProvider: 'deepgram'
      });

      // Single short turn without force defers background API call until enough speech accumulates
      const deferred = await agent.analyzeNow(meeting.id);
      expect(deferred.memoryAtoms).toHaveLength(1);
      expect(callCount).toBe(1);

      // Explicit Analyze Now (force: true) runs immediately on any pending turns
      const pass2 = await agent.analyzeNow(meeting.id, { force: true });
      expect(pass2.memoryAtoms).toHaveLength(2);
      expect(pass2.insights.some((i) => i.category === 'contradiction')).toBe(true);
      expect(db.getAgentCursorEndMs(meeting.id)).toBe(126_000);
      // Confirm pass 2 included earlier Memory Ledger entry in prompt
      expect(capturedPrompts[1]).toContain('Had negative clinical experience with Drug A.');
      expect(capturedPrompts[1]).not.toContain('Historically we had a negative experience');

      // Snapshot saved to local outputs folder
      const snapshotPath = path.join(paths.outputs, 'live-insights.json');
      expect(fs.existsSync(snapshotPath)).toBe(true);

      // Dismiss and restore insight
      const probeInsight = pass2.insights.find((i) => i.category === 'contradiction')!;
      expect(db.dismissInsight(probeInsight.id)).toBe(true);
      expect(db.listInsights(meeting.id, false).some((i) => i.id === probeInsight.id)).toBe(
        false
      );
      expect(db.restoreDismissedInsights(meeting.id)).toBe(1);
      expect(db.listInsights(meeting.id, false).some((i) => i.id === probeInsight.id)).toBe(
        true
      );
    } finally {
      ws.close();
    }
  });
});
