import fs from 'node:fs';
import path from 'node:path';
import PptxGenJS from 'pptxgenjs';
import { formatDurationMs } from '../../shared/format';
import type {
  BrandKit,
  ExecutiveSummaryData,
  Meeting,
  MeetingSlide,
  Participant,
  TalkTimeSummary,
  TranscriptTurn
} from '../../shared/types';
import {
  anonymizeExecutiveSummary,
  buildKolAnonymizationMap
} from './summary-generator';

function stripHashHex(hex: string | undefined, fallback: string): string {
  const clean = (hex ?? '').trim().replace(/^#/, '').toUpperCase();
  return /^[0-9A-F]{6}$/.test(clean) ? clean : fallback;
}

function buildSlugBase(title: string): string {
  return (
    title
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'AdBoard'
  );
}

function truncateText(raw: string, maxChars: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

export async function buildBrandedPptxDeck(options: {
  meeting: Meeting;
  participants: Participant[];
  turns: TranscriptTurn[];
  summary: ExecutiveSummaryData;
  brandKit: BrandKit;
  slides: MeetingSlide[];
  talkTime: TalkTimeSummary;
  outputsDir: string;
  anonymizeKols: boolean;
  includeTalkTimeChart?: boolean;
  includeSlideVisuals?: boolean;
  includeQuotesAppendix?: boolean;
}): Promise<{ filePath: string; fileName: string; slideCount: number }> {
  const {
    meeting,
    participants,
    turns,
    brandKit,
    slides: deckSlides,
    talkTime,
    outputsDir,
    anonymizeKols
  } = options;

  fs.mkdirSync(outputsDir, { recursive: true });

  const data = anonymizeKols
    ? anonymizeExecutiveSummary(options.summary, participants, turns)
    : options.summary;
  const anonMap = anonymizeKols
    ? buildKolAnonymizationMap(participants, turns)
    : null;

  const primary = stripHashHex(brandKit.primaryColor, '0F294A');
  const accent = stripHashHex(brandKit.accentColor, '4F46E5');
  const secondary = stripHashHex(brandKit.secondaryColor, '334155');
  const bg = stripHashHex(brandKit.backgroundColor, 'F8FAFC');
  const ink = stripHashHex(brandKit.textColor, '0F172A');
  const fontFace = brandKit.fontFace || 'Calibri';
  const footerText =
    brandKit.footerText || 'Confidential — Advisory Board Deliverable';

  const PptxCtor =
    (PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS;
  const pptx = new PptxCtor();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333" x 7.5"
  pptx.author = brandKit.agencyName || 'AdBoard Insights';
  pptx.company = brandKit.clientName || meeting.clientName || brandKit.agencyName;
  pptx.title = data.headline || meeting.title;
  pptx.subject = meeting.therapeuticArea || 'Medical Affairs Advisory Board';

  const hasValidLogo =
    Boolean(brandKit.logoPath) &&
    fs.existsSync(brandKit.logoPath) &&
    /\.(png|jpe?g|gif)$/i.test(brandKit.logoPath);

  let slideCount = 0;

  const addContentChrome = (slide: PptxGenJS.Slide, title: string, sectionTag: string) => {
    slideCount += 1;
    slide.background = { color: bg };

    // Top accent bar & header band
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.333,
      h: 0.08,
      fill: { color: accent },
      line: { color: accent, width: 0 }
    });

    slide.addText(sectionTag.toUpperCase(), {
      x: 0.65,
      y: 0.24,
      w: 8.5,
      h: 0.24,
      fontFace,
      fontSize: 9.5,
      bold: true,
      color: accent
    });

    slide.addText(truncateText(title, 90), {
      x: 0.65,
      y: 0.46,
      w: 10.6,
      h: 0.48,
      fontFace,
      fontSize: 21,
      bold: true,
      color: primary
    });

    if (hasValidLogo) {
      slide.addImage({
        path: brandKit.logoPath,
        x: 11.4,
        y: 0.22,
        w: 1.3,
        h: 0.55,
        sizing: { type: 'contain', w: 1.3, h: 0.55 }
      });
    }

    slide.addShape(pptx.ShapeType.line, {
      x: 0.65,
      y: 1.0,
      w: 12.03,
      h: 0,
      line: { color: 'CBD5E1', width: 0.75 }
    });

    // Footer
    slide.addText(footerText, {
      x: 0.65,
      y: 7.08,
      w: 9.8,
      h: 0.28,
      fontFace,
      fontSize: 8.5,
      color: secondary
    });
    slide.addText(`Slide ${slideCount}`, {
      x: 11.4,
      y: 7.08,
      w: 1.28,
      h: 0.28,
      align: 'right',
      fontFace,
      fontSize: 8.5,
      bold: true,
      color: secondary
    });
  };

  // ================= SLIDE 1: Branded Executive Cover =================
  {
    slideCount += 1;
    const cover = pptx.addSlide();
    cover.background = { color: primary };

    cover.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 0.28,
      h: 7.5,
      fill: { color: accent },
      line: { color: accent, width: 0 }
    });

    if (hasValidLogo) {
      cover.addShape(pptx.ShapeType.roundRect, {
        x: 10.6,
        y: 0.55,
        w: 2.1,
        h: 0.9,
        fill: { color: 'FFFFFF' },
        line: { color: 'E2E8F0', width: 0.5 },
        rectRadius: 0.08
      });
      cover.addImage({
        path: brandKit.logoPath,
        x: 10.75,
        y: 0.65,
        w: 1.8,
        h: 0.7,
        sizing: { type: 'contain', w: 1.8, h: 0.7 }
      });
    }

    const subtitleKicker = [
      brandKit.clientName || meeting.clientName || 'ADVISORY BOARD READOUT',
      meeting.therapeuticArea
    ]
      .filter(Boolean)
      .join('  •  ')
      .toUpperCase();

    cover.addText(subtitleKicker, {
      x: 0.85,
      y: 1.45,
      w: 11.0,
      h: 0.35,
      fontFace,
      fontSize: 11.5,
      bold: true,
      color: 'C7D2FE'
    });

    cover.addText(truncateText(meeting.title, 110), {
      x: 0.85,
      y: 1.9,
      w: 11.5,
      h: 1.5,
      fontFace,
      fontSize: 32,
      bold: true,
      color: 'FFFFFF',
      valign: 'top'
    });

    cover.addText(truncateText(data.headline, 160), {
      x: 0.85,
      y: 3.45,
      w: 11.2,
      h: 0.9,
      fontFace,
      fontSize: 16,
      color: 'E2E8F0',
      valign: 'top'
    });

    const dateLabel = new Date(data.generatedAt).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
    const metaBadges = [
      `Duration: ${formatDurationMs(meeting.durationMs)}`,
      `${participants.length || talkTime.speakers.length} Panel Participants`,
      anonymizeKols ? 'KOL Names Anonymized' : 'Identified KOL Panel',
      `Prepared ${dateLabel}`
    ].join('   |   ');

    cover.addShape(pptx.ShapeType.roundRect, {
      x: 0.85,
      y: 5.55,
      w: 11.6,
      h: 0.62,
      fill: { color: secondary },
      line: { color: accent, width: 0.75 },
      rectRadius: 0.08
    });
    cover.addText(metaBadges, {
      x: 1.05,
      y: 5.65,
      w: 11.2,
      h: 0.42,
      fontFace,
      fontSize: 11,
      color: 'F8FAFC',
      valign: 'middle'
    });

    cover.addText(
      [brandKit.agencyName, footerText].filter(Boolean).join('  •  '),
      {
        x: 0.85,
        y: 6.95,
        w: 11.6,
        h: 0.3,
        fontFace,
        fontSize: 9.5,
        color: 'CBD5E1'
      }
    );
  }

  // ================= SLIDE 2: Executive Overview & Key Takeaways =================
  {
    const slide = pptx.addSlide();
    addContentChrome(slide, 'Executive Overview & Strategic Takeaways', 'Executive Summary');

    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65,
      y: 1.22,
      w: 5.65,
      h: 5.55,
      fill: { color: 'FFFFFF' },
      line: { color: 'E2E8F0', width: 1 },
      rectRadius: 0.1
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.65,
      y: 1.22,
      w: 5.65,
      h: 0.44,
      fill: { color: primary },
      line: { color: primary, width: 0 }
    });
    slide.addText('SYNTHESIS FOR LEADERSHIP', {
      x: 0.85,
      y: 1.28,
      w: 5.2,
      h: 0.32,
      fontFace,
      fontSize: 10.5,
      bold: true,
      color: 'FFFFFF',
      valign: 'middle'
    });
    slide.addText(truncateText(data.executiveOverview, 900), {
      x: 0.85,
      y: 1.82,
      w: 5.25,
      h: 4.7,
      fontFace,
      fontSize: 12.5,
      color: ink,
      valign: 'top',
      breakLine: true
    });

    const takeaways = data.keyTakeaways.slice(0, 4);
    takeaways.forEach((tk, idx) => {
      const cardY = 1.22 + idx * 1.42;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 6.55,
        y: cardY,
        w: 6.13,
        h: 1.26,
        fill: { color: 'FFFFFF' },
        line: { color: 'E2E8F0', width: 1 },
        rectRadius: 0.08
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 6.55,
        y: cardY,
        w: 0.12,
        h: 1.26,
        fill: { color: accent },
        line: { color: accent, width: 0 }
      });
      slide.addText(`${idx + 1}. ${truncateText(tk.title, 72)}`, {
        x: 6.82,
        y: cardY + 0.1,
        w: 5.7,
        h: 0.32,
        fontFace,
        fontSize: 12,
        bold: true,
        color: primary
      });
      slide.addText(truncateText(tk.detail, 210), {
        x: 6.82,
        y: cardY + 0.44,
        w: 5.7,
        h: 0.74,
        fontFace,
        fontSize: 10.5,
        color: secondary,
        valign: 'top'
      });
    });
  }

  // ================= SLIDE 3: Panel Engagement & KOL Talk-Time Balance =================
  if (options.includeTalkTimeChart !== false && talkTime.speakers.length > 0) {
    const slide = pptx.addSlide();
    addContentChrome(
      slide,
      'Panel Engagement & KOL Talk-Time Balance',
      'Participation Analytics'
    );

    const kolOrPanelSpeakers = talkTime.speakers
      .filter((s) => s.talkMs > 0)
      .slice(0, 8);

    if (kolOrPanelSpeakers.length > 0) {
      const labels = kolOrPanelSpeakers.map((s) => {
        if (!anonMap) return s.name;
        const alias =
          (s.participantId && anonMap.participantIdToAlias.get(s.participantId)) ||
          anonMap.labelToAlias.get(s.speakerLabel);
        return alias ?? s.name;
      });
      const values = kolOrPanelSpeakers.map((s) =>
        Number((s.talkMs / 60_000).toFixed(2))
      );

      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.65,
        y: 1.22,
        w: 7.75,
        h: 5.55,
        fill: { color: 'FFFFFF' },
        line: { color: 'E2E8F0', width: 1 },
        rectRadius: 0.1
      });

      slide.addChart(
        pptx.ChartType.bar,
        [
          {
            name: 'Speaking Time (minutes)',
            labels,
            values
          }
        ],
        {
          x: 0.85,
          y: 1.4,
          w: 7.35,
          h: 5.2,
          barDir: 'bar',
          showValue: true,
          showLegend: false,
          chartColors: [accent],
          catAxisLabelColor: ink,
          catAxisLabelFontSize: 10,
          valAxisLabelColor: secondary,
          valAxisLabelFontSize: 9,
          showTitle: true,
          title: 'Speaking Time per Participant (Minutes)',
          titleFontFace: fontFace,
          titleFontSize: 12,
          titleColor: primary
        }
      );
    }

    // Right stats column
    const totalQuotesCount = data.keyQuotes.length;
    const statsCards = [
      {
        label: 'TOTAL PANEL DURATION',
        value: formatDurationMs(meeting.durationMs)
      },
      {
        label: 'ACTIVE KOL AIRTIME',
        value: formatDurationMs(talkTime.totalKolTalkMs || talkTime.totalTalkMs)
      },
      {
        label: 'THEMES SYNTHESIZED',
        value: `${data.clinicalThemes.length} Core Clinical Themes`
      },
      {
        label: 'VERIFIED QUOTES INDEXED',
        value: `${data.keyQuotes.filter((q) => q.verified).length} of ${totalQuotesCount} Quotes`
      }
    ];

    statsCards.forEach((sc, idx) => {
      const y = 1.22 + idx * 1.42;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 8.65,
        y,
        w: 4.03,
        h: 1.24,
        fill: { color: 'FFFFFF' },
        line: { color: 'E2E8F0', width: 1 },
        rectRadius: 0.08
      });
      slide.addText(sc.label, {
        x: 8.85,
        y: y + 0.16,
        w: 3.6,
        h: 0.25,
        fontFace,
        fontSize: 9,
        bold: true,
        color: accent
      });
      slide.addText(sc.value, {
        x: 8.85,
        y: y + 0.45,
        w: 3.6,
        h: 0.6,
        fontFace,
        fontSize: 16,
        bold: true,
        color: primary
      });
    });
  }

  // ================= SLIDES 4+: Clinical Theme Deep Dives =================
  const slideByNum = new Map(deckSlides.map((s) => [s.slideNumber, s]));
  for (const theme of data.clinicalThemes.slice(0, 5)) {
    const slide = pptx.addSlide();
    addContentChrome(
      slide,
      theme.theme,
      `Clinical Theme${theme.slideRef ? `  •  Deck Slide ${theme.slideRef}` : ''}`
    );

    const badgeColor =
      theme.consensusLevel === 'strong'
        ? '059669'
        : theme.consensusLevel === 'divergent'
          ? 'DC2626'
          : theme.consensusLevel === 'mixed'
            ? 'D97706'
            : accent;

    // Consensus pill
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65,
      y: 1.18,
      w: 2.55,
      h: 0.34,
      fill: { color: badgeColor },
      line: { color: badgeColor, width: 0 },
      rectRadius: 0.16
    });
    slide.addText(`${theme.consensusLevel.toUpperCase()} CONSENSUS`, {
      x: 0.72,
      y: 1.2,
      w: 2.4,
      h: 0.3,
      align: 'center',
      fontFace,
      fontSize: 9.5,
      bold: true,
      color: 'FFFFFF',
      valign: 'middle'
    });

    // Left panel: synthesis + supporting bullets
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65,
      y: 1.66,
      w: 6.45,
      h: 5.15,
      fill: { color: 'FFFFFF' },
      line: { color: 'E2E8F0', width: 1 },
      rectRadius: 0.1
    });
    slide.addText(truncateText(theme.summary, 420), {
      x: 0.88,
      y: 1.84,
      w: 6.0,
      h: 1.35,
      fontFace,
      fontSize: 12.5,
      bold: true,
      color: primary,
      valign: 'top'
    });

    const bullets = theme.supportingPoints.slice(0, 5);
    if (bullets.length > 0) {
      slide.addText(
        bullets.map((b) => ({
          text: truncateText(b, 160),
          options: { bullet: true, breakLine: true }
        })),
        {
          x: 0.88,
          y: 3.3,
          w: 6.0,
          h: 3.3,
          fontFace,
          fontSize: 11.5,
          color: ink,
          valign: 'top',
          paraSpaceAfter: 8
        }
      );
    }

    // Right panel: referenced deck chart image (if available) + verified verbatim KOL quote
    const linkedDeckSlide =
      options.includeSlideVisuals !== false && theme.slideRef != null
        ? slideByNum.get(theme.slideRef)
        : undefined;
    const hasChartImage =
      Boolean(linkedDeckSlide?.imagePath) &&
      fs.existsSync(linkedDeckSlide!.imagePath) &&
      /\.(png|jpe?g|gif)$/i.test(linkedDeckSlide!.imagePath);

    if (hasChartImage && linkedDeckSlide) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 7.35,
        y: 1.18,
        w: 5.33,
        h: 3.15,
        fill: { color: 'FFFFFF' },
        line: { color: 'CBD5E1', width: 1 },
        rectRadius: 0.08
      });
      slide.addText(
        `REFERENCED DECK VISUAL (SLIDE ${linkedDeckSlide.slideNumber})`,
        {
          x: 7.52,
          y: 1.26,
          w: 5.0,
          h: 0.25,
          fontFace,
          fontSize: 8.5,
          bold: true,
          color: secondary
        }
      );
      slide.addImage({
        path: linkedDeckSlide.imagePath,
        x: 7.48,
        y: 1.54,
        w: 5.07,
        h: 2.65,
        sizing: { type: 'contain', w: 5.07, h: 2.65 }
      });
    }

    const quoteY = hasChartImage ? 4.48 : 1.66;
    const quoteH = hasChartImage ? 2.33 : 5.15;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 7.35,
      y: quoteY,
      w: 5.33,
      h: quoteH,
      fill: { color: 'FFFFFF' },
      line: { color: accent, width: 1.25 },
      rectRadius: 0.1
    });

    const themeQuote = theme.quotes[0] ?? data.keyQuotes[0];
    if (themeQuote) {
      slide.addText(
        themeQuote.verified
          ? `VERIFIED VERBATIM KOL QUOTE  •  ${formatDurationMs(themeQuote.timestampMs)}`
          : 'KOL PERSPECTIVE',
        {
          x: 7.55,
          y: quoteY + 0.14,
          w: 4.95,
          h: 0.26,
          fontFace,
          fontSize: 8.5,
          bold: true,
          color: accent
        }
      );
      slide.addText(`“${truncateText(themeQuote.quote, hasChartImage ? 220 : 420)}”`, {
        x: 7.55,
        y: quoteY + 0.45,
        w: 4.95,
        h: quoteH - 0.95,
        fontFace,
        fontSize: hasChartImage ? 11 : 13,
        italic: true,
        color: ink,
        valign: 'top'
      });
      slide.addText(`— ${themeQuote.speakerName}`, {
        x: 7.55,
        y: quoteY + quoteH - 0.42,
        w: 4.95,
        h: 0.3,
        fontFace,
        fontSize: 10.5,
        bold: true,
        color: primary
      });
    } else {
      slide.addText('Key KOL Discussion Highlight', {
        x: 7.55,
        y: quoteY + 0.2,
        w: 4.95,
        h: 0.35,
        fontFace,
        fontSize: 12,
        bold: true,
        color: primary
      });
    }
  }

  // ================= SLIDE: Consensus vs. Divergence =================
  if (data.consensusPoints.length > 0 || data.divergencePoints.length > 0) {
    const slide = pptx.addSlide();
    addContentChrome(slide, 'Panel Consensus vs. Divergence', 'Alignment Analysis');

    // Left: Consensus
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65,
      y: 1.22,
      w: 5.85,
      h: 5.55,
      fill: { color: 'FFFFFF' },
      line: { color: 'A7F3D0', width: 1.25 },
      rectRadius: 0.1
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.65,
      y: 1.22,
      w: 5.85,
      h: 0.45,
      fill: { color: '059669' },
      line: { color: '059669', width: 0 }
    });
    slide.addText('AREAS OF KOL CONSENSUS', {
      x: 0.85,
      y: 1.29,
      w: 5.4,
      h: 0.3,
      fontFace,
      fontSize: 11,
      bold: true,
      color: 'FFFFFF',
      valign: 'middle'
    });
    slide.addText(
      (data.consensusPoints.length > 0
        ? data.consensusPoints.slice(0, 6)
        : ['Panel consensus areas documented in clinical themes.']
      ).map((pt) => ({
        text: truncateText(pt, 175),
        options: { bullet: true, breakLine: true }
      })),
      {
        x: 0.85,
        y: 1.85,
        w: 5.45,
        h: 4.7,
        fontFace,
        fontSize: 11.5,
        color: ink,
        valign: 'top',
        paraSpaceAfter: 9
      }
    );

    // Right: Divergence
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 6.82,
      y: 1.22,
      w: 5.86,
      h: 5.55,
      fill: { color: 'FFFFFF' },
      line: { color: 'FDE68A', width: 1.25 },
      rectRadius: 0.1
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: 6.82,
      y: 1.22,
      w: 5.86,
      h: 0.45,
      fill: { color: 'D97706' },
      line: { color: 'D97706', width: 0 }
    });
    slide.addText('AREAS OF DIVERGENCE & NUANCE', {
      x: 7.02,
      y: 1.29,
      w: 5.4,
      h: 0.3,
      fontFace,
      fontSize: 11,
      bold: true,
      color: 'FFFFFF',
      valign: 'middle'
    });
    const divLines =
      data.divergencePoints.length > 0
        ? data.divergencePoints
            .slice(0, 5)
            .map((d) => `${d.topic}: ${d.viewA} vs. ${d.viewB}`)
        : ['No major clinical divergence recorded across core panel objectives.'];
    slide.addText(
      divLines.map((pt) => ({
        text: truncateText(pt, 195),
        options: { bullet: true, breakLine: true }
      })),
      {
        x: 7.02,
        y: 1.85,
        w: 5.45,
        h: 4.7,
        fontFace,
        fontSize: 11.5,
        color: ink,
        valign: 'top',
        paraSpaceAfter: 9
      }
    );
  }

  // ================= SLIDE: Safety, Tolerability & Access Barriers =================
  if (data.safetyAndBarriers.length > 0) {
    const slide = pptx.addSlide();
    addContentChrome(
      slide,
      'Safety, Tolerability & Real-World Implementation Barriers',
      'Clinical Risk & Access'
    );
    const items = data.safetyAndBarriers.slice(0, 6);
    items.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 0.65 + col * 6.18;
      const y = 1.28 + row * 1.82;
      slide.addShape(pptx.ShapeType.roundRect, {
        x,
        y,
        w: 5.85,
        h: 1.58,
        fill: { color: 'FFFFFF' },
        line: { color: 'E2E8F0', width: 1 },
        rectRadius: 0.08
      });
      slide.addShape(pptx.ShapeType.rect, {
        x,
        y,
        w: 0.1,
        h: 1.58,
        fill: { color: primary },
        line: { color: primary, width: 0 }
      });
      slide.addText(`CONSIDERATION ${idx + 1}`, {
        x: x + 0.25,
        y: y + 0.14,
        w: 5.4,
        h: 0.24,
        fontFace,
        fontSize: 8.5,
        bold: true,
        color: accent
      });
      slide.addText(truncateText(item, 230), {
        x: x + 0.25,
        y: y + 0.42,
        w: 5.4,
        h: 1.05,
        fontFace,
        fontSize: 11.5,
        color: ink,
        valign: 'top'
      });
    });
  }

  // ================= SLIDE: Strategic Recommendations & Action Plan =================
  if (data.strategicRecommendations.length > 0) {
    const slide = pptx.addSlide();
    addContentChrome(
      slide,
      'Strategic Recommendations & Next Steps',
      'Action Plan'
    );

    const headerRow: PptxGenJS.TableRow = [
      {
        text: 'Recommended Action',
        options: { bold: true, color: 'FFFFFF', fill: { color: primary }, fontFace, fontSize: 11 }
      },
      {
        text: 'Clinical / Strategic Rationale',
        options: { bold: true, color: 'FFFFFF', fill: { color: primary }, fontFace, fontSize: 11 }
      },
      {
        text: 'Owner',
        options: { bold: true, color: 'FFFFFF', fill: { color: primary }, fontFace, fontSize: 11 }
      },
      {
        text: 'Timeframe',
        options: { bold: true, color: 'FFFFFF', fill: { color: primary }, fontFace, fontSize: 11 }
      }
    ];

    const bodyRows: PptxGenJS.TableRow[] = data.strategicRecommendations
      .slice(0, 6)
      .map((r, i) => {
        const rowBg = i % 2 === 0 ? 'FFFFFF' : 'F1F5F9';
        return [
          {
            text: truncateText(r.action, 150),
            options: { bold: true, color: ink, fill: { color: rowBg }, fontFace, fontSize: 10.5 }
          },
          {
            text: truncateText(r.rationale, 200),
            options: { color: secondary, fill: { color: rowBg }, fontFace, fontSize: 10 }
          },
          {
            text: truncateText(r.owner, 45),
            options: { color: accent, bold: true, fill: { color: rowBg }, fontFace, fontSize: 10 }
          },
          {
            text: truncateText(r.timeframe, 45),
            options: { color: ink, fill: { color: rowBg }, fontFace, fontSize: 10 }
          }
        ];
      });

    slide.addTable([headerRow, ...bodyRows], {
      x: 0.65,
      y: 1.28,
      w: 12.03,
      colW: [3.6, 4.93, 1.85, 1.65],
      border: { type: 'solid', pt: 0.75, color: 'CBD5E1' },
      margin: [8, 10, 8, 10],
      valign: 'middle'
    });
  }

  // ================= APPENDIX SLIDE: Verified Verbatim Quotes =================
  if (options.includeQuotesAppendix !== false && data.keyQuotes.length > 0) {
    const slide = pptx.addSlide();
    addContentChrome(
      slide,
      'Appendix: Verified Verbatim KOL Quotes',
      'Audit-Ready Evidence'
    );

    const quotes = data.keyQuotes.slice(0, 6);
    quotes.forEach((q, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 0.65 + col * 6.18;
      const y = 1.26 + row * 1.86;

      slide.addShape(pptx.ShapeType.roundRect, {
        x,
        y,
        w: 5.85,
        h: 1.64,
        fill: { color: 'FFFFFF' },
        line: { color: q.verified ? accent : 'CBD5E1', width: 1 },
        rectRadius: 0.08
      });
      slide.addText(
        `${q.speakerName}  •  [${formatDurationMs(q.timestampMs)}]${q.verified ? '  •  Verified' : ''}`,
        {
          x: x + 0.2,
          y: y + 0.12,
          w: 5.45,
          h: 0.25,
          fontFace,
          fontSize: 9,
          bold: true,
          color: q.verified ? accent : secondary
        }
      );
      slide.addText(`“${truncateText(q.quote, 220)}”`, {
        x: x + 0.2,
        y: y + 0.4,
        w: 5.45,
        h: 1.12,
        fontFace,
        fontSize: 10.5,
        italic: true,
        color: ink,
        valign: 'top'
      });
    });
  }

  const slug = buildSlugBase(meeting.title);
  const suffix = anonymizeKols ? '-Anonymized' : '';
  const fileName = `${slug}-Executive-Deck${suffix}.pptx`;
  const filePath = path.join(outputsDir, fileName);

  const outputBuffer = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
  fs.writeFileSync(filePath, outputBuffer);

  return { filePath, fileName, slideCount };
}
