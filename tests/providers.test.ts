import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BOOTSTRAP_CONFIG } from '../src/shared/providers';
import { SecretStore, type SafeStorageLike } from '../src/main/config/secret-store';
import { askAboutTranscript, testLlmProvider } from '../src/main/providers/llm/llm-router';
import {
  buildDeepgramLiveUrl,
  parseDeepgramWordTurns,
  testDeepgramConnection,
  transcribeDeepgramBatch
} from '../src/main/providers/stt/deepgram-stt';
import { transcribeOpenAiBatch } from '../src/main/providers/stt/openai-stt';

const mockSafeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s, 'utf8'),
  decryptString: (b) => b.toString('utf8')
};

describe('BYOK STT and LLM Providers', () => {
  let tempDir: string;
  let secretStore: SecretStore;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adboard-prov-test-'));
    secretStore = new SecretStore(path.join(tempDir, 'secrets.json'), mockSafeStorage);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('builds Deepgram live URLs with keyterms for nova-3 and keywords for nova-2', () => {
    const url3 = buildDeepgramLiveUrl({
      model: 'nova-3-medical',
      vocabulary: ['osimertinib', 'FLAURA2']
    });
    expect(url3).toContain('model=nova-3-medical');
    expect(url3).toContain('keyterm=osimertinib');
    expect(url3).toContain('keyterm=FLAURA2');
    expect(url3).toContain('diarize=true');
    expect(url3).toContain('endpointing=500');
    expect(url3).toContain('vad_events=true');

    const url2 = buildDeepgramLiveUrl({
      model: 'nova-2-medical',
      vocabulary: ['osimertinib']
    });
    expect(url2).toContain('keywords=osimertinib%3A2');
  });

  it('parses Deepgram word-level speaker switches and interim events accurately', () => {
    const interim = parseDeepgramWordTurns(
      {
        is_final: false,
        channel: {
          alternatives: [
            { transcript: 'patients report nausea', words: [{ speaker: 2, start: 1.5 }] }
          ]
        }
      },
      10_000
    );
    expect(interim.interimSpeakerLabel).toBe('C');
    expect(interim.interimStartMs).toBe(11_500);
    expect(interim.finalTurns).toEqual([]);

    const finalParsed = parseDeepgramWordTurns(
      {
        is_final: true,
        channel: {
          alternatives: [
            {
              words: [
                { punctuated_word: 'Drug', start: 0.2, end: 0.5, speaker: 0, confidence: 0.99 },
                { punctuated_word: 'A.', start: 0.6, end: 0.9, speaker: 0, confidence: 0.95 },
                { punctuated_word: 'Agreed.', start: 1.1, end: 1.4, speaker: 1, confidence: 0.92 }
              ]
            }
          ]
        }
      },
      60_000
    );

    expect(finalParsed.finalTurns).toHaveLength(2);
    expect(finalParsed.finalTurns[0]).toMatchObject({
      speakerLabel: 'A',
      text: 'Drug A.',
      startMs: 60_200,
      endMs: 60_900
    });
    expect(finalParsed.finalTurns[1]).toMatchObject({
      speakerLabel: 'B',
      text: 'Agreed.',
      startMs: 61_100,
      endMs: 61_400
    });
  });

  it('tests Deepgram connection and stitches Deepgram + OpenAI batch chunks', async () => {
    const chunk1 = path.join(tempDir, 'chunk_0000.mp3');
    const chunk2 = path.join(tempDir, 'chunk_0001.mp3');
    fs.writeFileSync(chunk1, Buffer.from('fake-mp3-1'));
    fs.writeFileSync(chunk2, Buffer.from('fake-mp3-2'));

    const okTest = await testDeepgramConnection('dg_test', async () =>
      new Response(JSON.stringify({ projects: [] }), { status: 200 })
    );
    expect(okTest.ok).toBe(true);

    const badTest = await testDeepgramConnection('dg_bad', async () =>
      new Response('Unauthorized', { status: 401 })
    );
    expect(badTest.ok).toBe(false);

    let callIdx = 0;
    const dgTurns = await transcribeDeepgramBatch(
      {
        apiKey: 'dg_test',
        model: 'nova-3-medical',
        chunks: [
          { filePath: chunk1, index: 0, startMs: 0, durationMs: 600_000 },
          { filePath: chunk2, index: 1, startMs: 600_000, durationMs: 600_000 }
        ],
        vocabulary: ['osimertinib']
      },
      async () => {
        const idx = callIdx++;
        return new Response(
          JSON.stringify({
            results: {
              utterances: [
                { start: 2.0, end: 5.0, speaker: idx, transcript: `Chunk ${idx + 1} utterance.` }
              ]
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    );

    expect(dgTurns).toHaveLength(2);
    expect(dgTurns[0]).toMatchObject({ speakerLabel: 'A', startMs: 2000, endMs: 5000 });
    expect(dgTurns[1]).toMatchObject({ speakerLabel: 'B', startMs: 602_000, endMs: 605_000 });

    const oaiTurns = await transcribeOpenAiBatch(
      {
        apiKey: 'sk_test',
        model: 'whisper-1',
        chunks: [{ filePath: chunk1, index: 0, startMs: 120_000, durationMs: 60_000 }],
        vocabulary: ['Drug A']
      },
      async (_url, init) => {
        expect(init?.body).toBeInstanceOf(FormData);
        return new Response(
          JSON.stringify({
            segments: [{ start: 1.5, end: 4.5, text: 'OpenAI segment text.' }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    );
    expect(oaiTurns[0]).toMatchObject({
      startMs: 121_500,
      endMs: 124_500,
      text: 'OpenAI segment text.',
      sourceProvider: 'openai'
    });
  });

  it('routes tests and transcript Q&A across OpenAI, Azure OpenAI, Anthropic, and Gemini', async () => {
    secretStore.setApiKey('openai', 'sk-openai');
    secretStore.setApiKey('anthropic', 'sk-ant');
    secretStore.setApiKey('gemini', 'AIza-gemini');
    secretStore.setApiKey('azure-openai', 'az-secret');

    const cfg = {
      ...DEFAULT_BOOTSTRAP_CONFIG,
      providerSettings: {
        ...DEFAULT_BOOTSTRAP_CONFIG.providerSettings,
        azureOpenai: {
          endpoint: 'https://pharma-east.openai.azure.com',
          deployment: 'gpt-4o-adboard',
          apiVersion: '2024-10-21'
        }
      }
    };

    const requests: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requests.push(url);

      if (url.includes('anthropic.com')) {
        expect((init?.headers as Record<string, string>)['x-api-key'] || JSON.stringify(init?.headers)).toBeTruthy();
        return new Response(
          JSON.stringify({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-4-5',
            content: [{ type: 'text', text: 'Anthropic insight reply.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 5 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'Gemini insight reply.' }]
                },
                finishReason: 'STOP'
              }
            ],
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // OpenAI or Azure OpenAI chat completion shape
      return new Response(
        JSON.stringify({
          id: 'chatcmpl_1',
          object: 'chat.completion',
          created: 1700000000,
          model: url.includes('azure.com') ? 'gpt-4o-adboard' : 'gpt-4.1-mini',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'OpenAI/Azure insight reply.' },
              finish_reason: 'stop'
            }
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    expect((await testLlmProvider('openai', cfg, secretStore, mockFetch)).ok).toBe(true);
    expect((await testLlmProvider('azure-openai', cfg, secretStore, mockFetch)).ok).toBe(true);
    expect((await testLlmProvider('anthropic', cfg, secretStore, mockFetch)).ok).toBe(true);
    expect((await testLlmProvider('gemini', cfg, secretStore, mockFetch)).ok).toBe(true);

    expect(requests.some((u) => u.includes('api.openai.com'))).toBe(true);
    expect(requests.some((u) => u.includes('pharma-east.openai.azure.com'))).toBe(true);
    expect(requests.some((u) => u.includes('api.anthropic.com'))).toBe(true);
    expect(requests.some((u) => u.includes('generativelanguage.googleapis.com'))).toBe(true);

    const askRes = await askAboutTranscript({
      meeting: {
        id: 'm1',
        title: 'NSCLC AdBoard',
        clientName: 'BioPharma',
        therapeuticArea: 'Oncology',
        folderName: '2026-12-26_NSCLC',
        status: 'completed',
        sourceType: 'live',
        vocabulary: [],
        durationMs: 60_000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      turns: [
        {
          id: 't1',
          meetingId: 'm1',
          speakerLabel: 'A',
          participantId: null,
          participantName: 'Dr. Patel',
          participantRole: 'kol',
          text: 'Nausea is driving early discontinuations.',
          startMs: 30_000,
          endMs: 34_000,
          confidence: 0.95,
          slideNumber: null,
          isBookmarked: false,
          sourceProvider: 'deepgram',
          createdAt: new Date().toISOString()
        }
      ],
      question: 'What did Dr. Patel say?',
      history: [],
      config: cfg,
      secretStore,
      providerOverride: 'anthropic',
      fetchImpl: mockFetch
    });

    expect(askRes.provider).toBe('anthropic');
    expect(askRes.reply).toBe('Anthropic insight reply.');
  });
});
