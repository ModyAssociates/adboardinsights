import fs from 'node:fs';
import path from 'node:path';
import { formatDurationMs } from '../../shared/format';
import {
  groupConsecutiveTurns,
  type GroupedTranscriptBlock
} from '../../shared/transcript-utils';
import type {
  ExportFormat,
  Meeting,
  Participant,
  TranscriptTurn
} from '../../shared/types';

function formatSpeakerDisplay(block: Pick<
  GroupedTranscriptBlock,
  'participantName' | 'participantRole' | 'speakerLabel'
>): string {
  if (block.participantName) {
    const roleTag =
      block.participantRole && block.participantRole !== 'unknown'
        ? ` (${block.participantRole.toUpperCase()})`
        : '';
    return `${block.participantName}${roleTag}`;
  }
  return `Speaker ${block.speakerLabel}`;
}

export function exportMeetingTranscript(options: {
  meeting: Meeting;
  participants: Participant[];
  turns: TranscriptTurn[];
  outputsDir: string;
  format: ExportFormat;
}): { filePath: string; format: ExportFormat; turnCount: number } {
  const { meeting, participants, turns, outputsDir, format } = options;
  fs.mkdirSync(outputsDir, { recursive: true });

  const filePath = path.join(outputsDir, `transcript.${format}`);

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      meeting,
      participants,
      turns
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { filePath, format, turnCount: turns.length };
  }

  if (format === 'txt') {
    const header = [
      `ADVISORY BOARD TRANSCRIPT: ${meeting.title}`,
      meeting.clientName ? `Client: ${meeting.clientName}` : null,
      meeting.therapeuticArea ? `Therapeutic Area: ${meeting.therapeuticArea}` : null,
      `Duration: ${formatDurationMs(meeting.durationMs)}`,
      `Exported: ${new Date().toISOString()}`,
      '='.repeat(72),
      ''
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    const blocks = groupConsecutiveTurns(turns);
    const body = blocks
      .map((b) => {
        const star = b.isBookmarked ? ' [★ KEY]' : '';
        return `[${formatDurationMs(b.startMs)}] ${formatSpeakerDisplay(b)}${star}:\n${b.text}\n`;
      })
      .join('\n');

    fs.writeFileSync(filePath, `${header}${body}`, 'utf8');
    return { filePath, format, turnCount: turns.length };
  }

  // Markdown format
  const participantLines =
    participants.length > 0
      ? participants.map(
          (p) =>
            `- **${p.name}** (${p.role.toUpperCase()})${p.affiliation ? ` — ${p.affiliation}` : ''}${
              p.speakerLabel ? ` [Label: ${p.speakerLabel}]` : ''
            }`
        )
      : ['- No participant roster assigned yet.'];

  const mdHeader = [
    `# ${meeting.title}`,
    '',
    `- **Pharma Client:** ${meeting.clientName || 'Not specified'}`,
    `- **Therapeutic Area:** ${meeting.therapeuticArea || 'Not specified'}`,
    `- **Duration:** ${formatDurationMs(meeting.durationMs)}`,
    `- **Source:** ${meeting.sourceType === 'live' ? 'Live Recording' : 'Uploaded Audio'}`,
    `- **Exported:** ${new Date().toISOString()}`,
    '',
    '## Participants',
    ...participantLines,
    '',
    '## Verbatim Transcript',
    ''
  ].join('\n');

  const blocks = groupConsecutiveTurns(turns);
  const mdBody = blocks
    .map((b) => {
      const star = b.isBookmarked ? ' ★' : '';
      return `**[${formatDurationMs(b.startMs)}] ${formatSpeakerDisplay(b)}${star}**  \n${b.text}\n`;
    })
    .join('\n');

  fs.writeFileSync(filePath, `${mdHeader}${mdBody}`, 'utf8');
  return { filePath, format, turnCount: turns.length };
}
