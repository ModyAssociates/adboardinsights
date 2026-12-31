import type { MeetingSlide } from '../../shared/types';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'what', 'when', 'where', 'which', 'who',
  'how', 'can', 'will', 'would', 'could', 'should', 'about', 'into', 'than',
  'then', 'them', 'they', 'their', 'there', 'here', 'been', 'being', 'some',
  'more', 'most', 'very', 'just', 'like', 'know', 'think', 'yeah', 'okay',
  'slide', 'next', 'page', 'also', 'our', 'you', 'your', 'are', 'yes', 'well'
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

interface IndexedSlide {
  slideNumber: number;
  title: string;
  keyTerms: string[];
  tokenWeights: Map<string, number>;
}

function buildIndexedSlide(slide: MeetingSlide): IndexedSlide {
  const tokenWeights = new Map<string, number>();

  const addTokens = (text: string, weight: number) => {
    for (const tok of tokenize(text)) {
      tokenWeights.set(tok, (tokenWeights.get(tok) ?? 0) + weight);
    }
  };

  addTokens(slide.title, 3.2);
  addTokens(slide.summary.keyTerms.join(' '), 3.5);
  addTokens(slide.summary.dataMetrics.join(' '), 2.4);
  addTokens(slide.summary.keyPoints.join(' '), 2.0);
  addTokens(slide.summary.summary, 1.8);
  addTokens(slide.summary.discussionQuestions.join(' '), 1.6);
  addTokens(slide.summary.visualNotes, 1.8);
  addTokens(slide.summary.bodyText, 1.0);
  addTokens(slide.summary.notesText, 1.2);

  return {
    slideNumber: slide.slideNumber,
    title: slide.title,
    keyTerms: slide.summary.keyTerms,
    tokenWeights
  };
}

export interface SlideEvaluationResult {
  slideNumber: number | null;
  changed: boolean;
  confidence: number;
  reason: string;
}

/**
 * Forward-biased live slide tracker that aligns spoken discussion turns to the
 * pre-loaded AdBoard slide deck using explicit verbal cues plus rolling semantic overlap.
 */
export class LiveSlideTracker {
  private readonly slidesByNumber = new Map<number, IndexedSlide>();
  private readonly orderedNumbers: number[] = [];
  private currentSlideNumber: number | null = null;
  private autoFollow = true;
  private readonly recentWindow: string[] = [];

  constructor(slides: MeetingSlide[], initialSlideNumber?: number | null) {
    const sorted = [...slides].sort((a, b) => a.slideNumber - b.slideNumber);
    for (const slide of sorted) {
      this.slidesByNumber.set(slide.slideNumber, buildIndexedSlide(slide));
      this.orderedNumbers.push(slide.slideNumber);
    }

    if (initialSlideNumber && this.slidesByNumber.has(initialSlideNumber)) {
      this.currentSlideNumber = initialSlideNumber;
    } else if (this.orderedNumbers.length > 0) {
      this.currentSlideNumber = this.orderedNumbers[0];
    }
  }

  hasSlides(): boolean {
    return this.orderedNumbers.length > 0;
  }

  getCurrentSlideNumber(): number | null {
    return this.currentSlideNumber;
  }

  isAutoFollow(): boolean {
    return this.autoFollow;
  }

  setAutoFollow(enabled: boolean): void {
    this.autoFollow = enabled;
  }

  setManualSlide(slideNumber: number | null): SlideEvaluationResult {
    if (slideNumber !== null && !this.slidesByNumber.has(slideNumber)) {
      return {
        slideNumber: this.currentSlideNumber,
        changed: false,
        confidence: 0,
        reason: `Slide ${slideNumber} does not exist in this deck.`
      };
    }
    const changed = slideNumber !== this.currentSlideNumber;
    this.currentSlideNumber = slideNumber;
    this.recentWindow.length = 0;
    return {
      slideNumber: this.currentSlideNumber,
      changed,
      confidence: 1,
      reason: slideNumber === null ? 'Slide selection cleared' : `Manually moved to Slide ${slideNumber}`
    };
  }

  evaluateTurn(turnText: string): SlideEvaluationResult {
    if (this.orderedNumbers.length === 0) {
      return {
        slideNumber: null,
        changed: false,
        confidence: 0,
        reason: 'No slide deck loaded'
      };
    }

    if (!this.autoFollow) {
      return {
        slideNumber: this.currentSlideNumber,
        changed: false,
        confidence: 1,
        reason: 'Pinned to current slide'
      };
    }

    const clean = turnText.trim();
    if (!clean) {
      return {
        slideNumber: this.currentSlideNumber,
        changed: false,
        confidence: 0,
        reason: 'Empty turn'
      };
    }

    // 1. Explicit slide number reference (e.g. "Slide 8", "on slide number 12", "back to slide 3")
    const explicitMatch = clean.match(
      /\b(?:slide|page)\s*(?:number|#)?\s*(\d{1,3})\b/i
    );
    if (explicitMatch) {
      const targetNum = Number(explicitMatch[1]);
      if (this.slidesByNumber.has(targetNum)) {
        const changed = targetNum !== this.currentSlideNumber;
        this.currentSlideNumber = targetNum;
        this.recentWindow.length = 0;
        this.recentWindow.push(clean);
        return {
          slideNumber: targetNum,
          changed,
          confidence: 0.99,
          reason: `Detected spoken reference to Slide ${targetNum}`
        };
      }
    }

    // 2. Relative transitions ("next slide", "let's move to the next slide", "previous slide")
    if (/\b(?:next slide|advance to the next slide|move(?:ing)? to the next slide)\b/i.test(clean)) {
      const curIdx =
        this.currentSlideNumber !== null
          ? this.orderedNumbers.indexOf(this.currentSlideNumber)
          : -1;
      const nextNum =
        curIdx >= 0 && curIdx + 1 < this.orderedNumbers.length
          ? this.orderedNumbers[curIdx + 1]
          : null;
      if (nextNum !== null) {
        this.currentSlideNumber = nextNum;
        this.recentWindow.length = 0;
        this.recentWindow.push(clean);
        return {
          slideNumber: nextNum,
          changed: true,
          confidence: 0.94,
          reason: `Detected transition phrase to Slide ${nextNum}`
        };
      }
    }

    if (/\b(?:previous slide|last slide we looked at|go back a slide)\b/i.test(clean)) {
      const curIdx =
        this.currentSlideNumber !== null
          ? this.orderedNumbers.indexOf(this.currentSlideNumber)
          : -1;
      const prevNum = curIdx > 0 ? this.orderedNumbers[curIdx - 1] : null;
      if (prevNum !== null) {
        this.currentSlideNumber = prevNum;
        this.recentWindow.length = 0;
        this.recentWindow.push(clean);
        return {
          slideNumber: prevNum,
          changed: true,
          confidence: 0.9,
          reason: `Detected transition back to Slide ${prevNum}`
        };
      }
    }

    // 3. Rolling 5-turn semantic overlap with forward progression bias
    this.recentWindow.push(clean);
    if (this.recentWindow.length > 5) {
      this.recentWindow.shift();
    }

    const windowTokens = tokenize(this.recentWindow.join(' '));
    const uniqueTokens = Array.from(new Set(windowTokens));
    if (uniqueTokens.length < 3) {
      return {
        slideNumber: this.currentSlideNumber,
        changed: false,
        confidence: 0.4,
        reason: 'Waiting for more clinical context'
      };
    }

    const curIdx =
      this.currentSlideNumber !== null
        ? this.orderedNumbers.indexOf(this.currentSlideNumber)
        : 0;

    let currentScore = 0;
    let bestNum = this.currentSlideNumber ?? this.orderedNumbers[0];
    let bestAdjustedScore = -1;
    let bestMatchedCount = 0;

    for (let idx = 0; idx < this.orderedNumbers.length; idx++) {
      const slideNum = this.orderedNumbers[idx];
      const slide = this.slidesByNumber.get(slideNum)!;

      let rawScore = 0;
      let matchedCount = 0;
      for (const tok of uniqueTokens) {
        const w = slide.tokenWeights.get(tok);
        if (w) {
          rawScore += w;
          matchedCount += 1;
        }
      }

      // Normalize slightly against giant text-heavy slides
      const normFactor = Math.sqrt(Math.max(8, slide.tokenWeights.size));
      const baseScore = rawScore / normFactor;

      if (slideNum === this.currentSlideNumber) {
        currentScore = baseScore * 1.15;
      }

      const delta = idx - curIdx;
      let bias = 1.0;
      if (delta === 0) bias = 1.15;
      else if (delta === 1) bias = 1.24; // slight forward preference for next slide
      else if (delta === 2) bias = 1.1;
      else if (delta < 0) bias = 0.78; // dampen backward flips unless strong signal

      const adjusted = baseScore * bias;
      if (adjusted > bestAdjustedScore) {
        bestAdjustedScore = adjusted;
        bestNum = slideNum;
        bestMatchedCount = matchedCount;
      }
    }

    if (
      bestNum !== this.currentSlideNumber &&
      bestMatchedCount >= 2 &&
      bestAdjustedScore > 0.65 &&
      bestAdjustedScore > currentScore * 1.2
    ) {
      const targetSlide = this.slidesByNumber.get(bestNum);
      this.currentSlideNumber = bestNum;
      const confidence = Number(Math.min(0.95, 0.55 + bestAdjustedScore * 0.1).toFixed(2));
      return {
        slideNumber: bestNum,
        changed: true,
        confidence,
        reason: `Topic aligned with Slide ${bestNum}${targetSlide?.title ? ` (${targetSlide.title})` : ''}`
      };
    }

    return {
      slideNumber: this.currentSlideNumber,
      changed: false,
      confidence: 0.7,
      reason: 'Staying on current slide'
    };
  }
}

/**
 * Returns the top relevant slides for an Ask AI query or live discussion context.
 */
export function findRelevantSlides(
  slides: MeetingSlide[],
  queryText: string,
  activeSlideNumber?: number | null,
  limit = 3
): MeetingSlide[] {
  if (slides.length === 0) return [];
  const queryTokens = Array.from(new Set(tokenize(queryText)));

  const scored = slides.map((slide) => {
    const indexed = buildIndexedSlide(slide);
    let score = slide.slideNumber === activeSlideNumber ? 2.5 : 0;
    for (const tok of queryTokens) {
      const w = indexed.tokenWeights.get(tok);
      if (w) score += w;
    }
    return { slide, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.slide);
}
