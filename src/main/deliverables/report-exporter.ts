import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { formatDurationMs } from '../../shared/format';
import type {
  ExecutiveSummaryData,
  Meeting,
  Participant
} from '../../shared/types';
import { anonymizeExecutiveSummary } from './summary-generator';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSlugBase(title: string): string {
  return (
    title
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'AdBoard'
  );
}

export function exportExecutiveSummaryMarkdown(options: {
  meeting: Meeting;
  summary: ExecutiveSummaryData;
  participants: Participant[];
  anonymizeKols: boolean;
  outputsDir: string;
}): { filePath: string; fileName: string } {
  fs.mkdirSync(options.outputsDir, { recursive: true });
  const data = options.anonymizeKols
    ? anonymizeExecutiveSummary(options.summary, options.participants)
    : options.summary;

  const slug = buildSlugBase(options.meeting.title);
  const suffix = options.anonymizeKols ? '-Anonymized' : '';
  const fileName = `${slug}-Executive-Summary${suffix}.md`;
  const filePath = path.join(options.outputsDir, fileName);

  const lines: string[] = [
    `# ${data.headline}`,
    '',
    `- **Advisory Board:** ${options.meeting.title}`,
    options.meeting.clientName ? `- **Pharma Client:** ${options.meeting.clientName}` : '',
    options.meeting.therapeuticArea
      ? `- **Therapeutic Area:** ${options.meeting.therapeuticArea}`
      : '',
    `- **Duration:** ${formatDurationMs(options.meeting.durationMs)}`,
    `- **KOL Identification:** ${options.anonymizeKols ? 'Anonymized (KOL 1, KOL 2...)' : 'Named Roster'}`,
    `- **Generated:** ${data.generatedAt}`,
    '',
    '## Executive Overview',
    data.executiveOverview,
    ''
  ].filter((l) => l !== '');

  if (data.keyTakeaways.length > 0) {
    lines.push('## Key Takeaways', '');
    for (const k of data.keyTakeaways) {
      lines.push(`- **[${k.priority.toUpperCase()}] ${k.title}:** ${k.detail}`);
    }
    lines.push('');
  }

  if (data.clinicalThemes.length > 0) {
    lines.push('## Clinical Themes & KOL Insights', '');
    for (const th of data.clinicalThemes) {
      lines.push(
        `### ${th.theme} (${th.consensusLevel.toUpperCase()} CONSENSUS${th.slideRef ? ` • Slide ${th.slideRef}` : ''})`
      );
      lines.push(th.summary, '');
      for (const pt of th.supportingPoints) {
        lines.push(`- ${pt}`);
      }
      for (const q of th.quotes) {
        lines.push(
          `> "${q.quote}" — **${q.speakerName}** [${formatDurationMs(q.timestampMs)}${q.verified ? ' • Verified' : ' • Unverified'}]`
        );
      }
      lines.push('');
    }
  }

  if (data.consensusPoints.length > 0) {
    lines.push('## Areas of Consensus', '');
    for (const c of data.consensusPoints) {
      lines.push(`- ${c}`);
    }
    lines.push('');
  }

  if (data.divergencePoints.length > 0) {
    lines.push('## Areas of Divergence', '');
    for (const d of data.divergencePoints) {
      lines.push(`- **${d.topic}:** ${d.viewA} vs. ${d.viewB}${d.implication ? ` *(Implication: ${d.implication})*` : ''}`);
    }
    lines.push('');
  }

  if (data.safetyAndBarriers.length > 0) {
    lines.push('## Safety, Tolerability & Real-World Barriers', '');
    for (const s of data.safetyAndBarriers) {
      lines.push(`- ${s}`);
    }
    lines.push('');
  }

  if (data.strategicRecommendations.length > 0) {
    lines.push('## Strategic Recommendations & Next Steps', '');
    lines.push('| Action | Rationale | Owner | Timeframe |');
    lines.push('| --- | --- | --- | --- |');
    for (const r of data.strategicRecommendations) {
      lines.push(`| ${r.action} | ${r.rationale} | ${r.owner} | ${r.timeframe} |`);
    }
    lines.push('');
  }

  if (data.keyQuotes.length > 0) {
    lines.push('## Verbatim KOL Quote Appendix', '');
    for (const q of data.keyQuotes) {
      lines.push(
        `- **"${q.quote}"** — ${q.speakerName} ([${formatDurationMs(q.timestampMs)}]${q.verified ? ', Verified' : ', Unverified'})`
      );
    }
  }

  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
  return { filePath, fileName };
}

function xmlParagraph(text: string, opts?: {
  bold?: boolean;
  italic?: boolean;
  sizeHalfPt?: number;
  colorHex?: string;
  spaceBefore?: number;
  spaceAfter?: number;
  indentLeft?: number;
}): string {
  const sz = opts?.sizeHalfPt ?? 22; // 11pt default
  const color = opts?.colorHex ?? '1E293B';
  const rPr = [
    `<w:sz w:val="${sz}"/>`,
    `<w:szCs w:val="${sz}"/>`,
    `<w:color w:val="${color}"/>`,
    opts?.bold ? '<w:b/>' : '',
    opts?.italic ? '<w:i/>' : ''
  ]
    .filter(Boolean)
    .join('');

  const spacing = `<w:spacing w:before="${opts?.spaceBefore ?? 40}" w:after="${opts?.spaceAfter ?? 100}"/>`;
  const indent = opts?.indentLeft ? `<w:ind w:left="${opts.indentLeft}"/>` : '';

  return `<w:p><w:pPr>${spacing}${indent}</w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

export async function exportExecutiveSummaryDocx(options: {
  meeting: Meeting;
  summary: ExecutiveSummaryData;
  participants: Participant[];
  anonymizeKols: boolean;
  outputsDir: string;
}): Promise<{ filePath: string; fileName: string }> {
  fs.mkdirSync(options.outputsDir, { recursive: true });
  const data = options.anonymizeKols
    ? anonymizeExecutiveSummary(options.summary, options.participants)
    : options.summary;

  const slug = buildSlugBase(options.meeting.title);
  const suffix = options.anonymizeKols ? '-Anonymized' : '';
  const fileName = `${slug}-Executive-Summary${suffix}.docx`;
  const filePath = path.join(options.outputsDir, fileName);

  const paragraphs: string[] = [
    xmlParagraph(data.headline, {
      bold: true,
      sizeHalfPt: 36,
      colorHex: '0F294A',
      spaceBefore: 0,
      spaceAfter: 120
    }),
    xmlParagraph(
      [
        `Advisory Board: ${options.meeting.title}`,
        options.meeting.clientName ? `Client: ${options.meeting.clientName}` : '',
        options.meeting.therapeuticArea ? `TA: ${options.meeting.therapeuticArea}` : '',
        `Duration: ${formatDurationMs(options.meeting.durationMs)}`,
        options.anonymizeKols ? 'KOLs Anonymized' : ''
      ]
        .filter(Boolean)
        .join('  |  '),
      { sizeHalfPt: 18, colorHex: '64748B', spaceAfter: 200 }
    ),
    xmlParagraph('Executive Overview', {
      bold: true,
      sizeHalfPt: 26,
      colorHex: '312E81',
      spaceBefore: 160,
      spaceAfter: 80
    }),
    xmlParagraph(data.executiveOverview)
  ];

  if (data.keyTakeaways.length > 0) {
    paragraphs.push(
      xmlParagraph('Key Takeaways', {
        bold: true,
        sizeHalfPt: 26,
        colorHex: '312E81',
        spaceBefore: 180,
        spaceAfter: 80
      })
    );
    for (const k of data.keyTakeaways) {
      paragraphs.push(
        xmlParagraph(`• [${k.priority.toUpperCase()}] ${k.title}: ${k.detail}`, {
          indentLeft: 240
        })
      );
    }
  }

  if (data.clinicalThemes.length > 0) {
    paragraphs.push(
      xmlParagraph('Clinical Themes & KOL Insights', {
        bold: true,
        sizeHalfPt: 26,
        colorHex: '312E81',
        spaceBefore: 200,
        spaceAfter: 80
      })
    );
    for (const th of data.clinicalThemes) {
      paragraphs.push(
        xmlParagraph(
          `${th.theme} (${th.consensusLevel.toUpperCase()} CONSENSUS${th.slideRef ? ` • Slide ${th.slideRef}` : ''})`,
          { bold: true, sizeHalfPt: 24, colorHex: '0F172A', spaceBefore: 140, spaceAfter: 60 }
        ),
        xmlParagraph(th.summary)
      );
      for (const pt of th.supportingPoints) {
        paragraphs.push(xmlParagraph(`• ${pt}`, { indentLeft: 240 }));
      }
      for (const q of th.quotes) {
        paragraphs.push(
          xmlParagraph(
            `"${q.quote}" — ${q.speakerName} [${formatDurationMs(q.timestampMs)}${q.verified ? ' • Verified' : ' • Unverified'}]`,
            { italic: true, sizeHalfPt: 20, colorHex: '475569', indentLeft: 420 }
          )
        );
      }
    }
  }

  if (data.consensusPoints.length > 0 || data.divergencePoints.length > 0) {
    paragraphs.push(
      xmlParagraph('Consensus vs. Divergence', {
        bold: true,
        sizeHalfPt: 26,
        colorHex: '312E81',
        spaceBefore: 180,
        spaceAfter: 80
      })
    );
    for (const c of data.consensusPoints) {
      paragraphs.push(xmlParagraph(`• Consensus: ${c}`, { indentLeft: 240 }));
    }
    for (const d of data.divergencePoints) {
      paragraphs.push(
        xmlParagraph(
          `• Divergence (${d.topic}): ${d.viewA} vs. ${d.viewB}${d.implication ? ` — ${d.implication}` : ''}`,
          { indentLeft: 240 }
        )
      );
    }
  }

  if (data.safetyAndBarriers.length > 0) {
    paragraphs.push(
      xmlParagraph('Safety, Tolerability & Access Barriers', {
        bold: true,
        sizeHalfPt: 26,
        colorHex: '312E81',
        spaceBefore: 180,
        spaceAfter: 80
      })
    );
    for (const s of data.safetyAndBarriers) {
      paragraphs.push(xmlParagraph(`• ${s}`, { indentLeft: 240 }));
    }
  }

  if (data.strategicRecommendations.length > 0) {
    paragraphs.push(
      xmlParagraph('Strategic Recommendations & Next Steps', {
        bold: true,
        sizeHalfPt: 26,
        colorHex: '312E81',
        spaceBefore: 180,
        spaceAfter: 80
      })
    );
    for (const r of data.strategicRecommendations) {
      paragraphs.push(
        xmlParagraph(
          `• ${r.action} [${r.owner} • ${r.timeframe}] — ${r.rationale}`,
          { indentLeft: 240 }
        )
      );
    }
  }

  if (data.keyQuotes.length > 0) {
    paragraphs.push(
      xmlParagraph('Verified Verbatim KOL Quotes', {
        bold: true,
        sizeHalfPt: 26,
        colorHex: '312E81',
        spaceBefore: 180,
        spaceAfter: 80
      })
    );
    for (const q of data.keyQuotes) {
      paragraphs.push(
        xmlParagraph(
          `"${q.quote}" — ${q.speakerName} [${formatDurationMs(q.timestampMs)}${q.verified ? ' • Verified' : ' • Unverified'}]`,
          { italic: true, sizeHalfPt: 20, colorHex: '334155', indentLeft: 320 }
        )
      );
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file('word/document.xml', documentXml);

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(filePath, buffer);

  return { filePath, fileName };
}
