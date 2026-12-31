export interface FbankResult {
  data: Float32Array;
  frames: number;
  bins: number;
  voicedMs: number;
}

const SAMPLE_RATE = 16000;
const FRAME_LENGTH = 400; // 25ms at 16kHz
const FRAME_SHIFT = 160;  // 10ms hop at 16kHz
const FFT_SIZE = 512;
const NUM_FFT_BINS = FFT_SIZE / 2 + 1; // 257
const NUM_MEL_BINS = 80;
const LOW_FREQ = 20;
const HIGH_FREQ = 7600;
const PRE_EMPHASIS = 0.97;
const LOG_FLOOR = 1.1920929e-7;

function hzToMel(hz: number): number {
  return 1127 * Math.log(1 + hz / 700);
}

// Precompute Hamming window (Kaldi povey/hamming style)
const HAMMING_WINDOW = (() => {
  const win = new Float32Array(FRAME_LENGTH);
  for (let i = 0; i < FRAME_LENGTH; i++) {
    win[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1));
  }
  return win;
})();

// Precompute 80-bin Kaldi triangular Mel filterbank weights over 257 FFT power bins
const MEL_FILTERBANK = (() => {
  const melLow = hzToMel(LOW_FREQ);
  const melHigh = hzToMel(HIGH_FREQ);
  const melDelta = (melHigh - melLow) / (NUM_MEL_BINS + 1);
  const fftBinWidth = SAMPLE_RATE / FFT_SIZE;

  const filters: Float32Array[] = [];
  for (let m = 0; m < NUM_MEL_BINS; m++) {
    const leftMel = melLow + m * melDelta;
    const centerMel = melLow + (m + 1) * melDelta;
    const rightMel = melLow + (m + 2) * melDelta;

    const weights = new Float32Array(NUM_FFT_BINS);
    for (let k = 0; k < NUM_FFT_BINS; k++) {
      const freq = k * fftBinWidth;
      const mel = hzToMel(freq);
      if (mel > leftMel && mel < rightMel) {
        if (mel <= centerMel) {
          weights[k] = (mel - leftMel) / (centerMel - leftMel);
        } else {
          weights[k] = (rightMel - mel) / (rightMel - centerMel);
        }
      }
    }
    filters.push(weights);
  }
  return filters;
})();

// Precompute bit-reversal indices and twiddle factors for radix-2 512-pt FFT
const BIT_REV = (() => {
  const rev = new Uint16Array(FFT_SIZE);
  const logN = 9; // 2^9 = 512
  for (let i = 0; i < FFT_SIZE; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < logN; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    rev[i] = r;
  }
  return rev;
})();

const TWIDDLE_COS = (() => {
  const cos = new Float32Array(FFT_SIZE / 2);
  for (let k = 0; k < FFT_SIZE / 2; k++) {
    cos[k] = Math.cos((-2 * Math.PI * k) / FFT_SIZE);
  }
  return cos;
})();

const TWIDDLE_SIN = (() => {
  const sin = new Float32Array(FFT_SIZE / 2);
  for (let k = 0; k < FFT_SIZE / 2; k++) {
    sin[k] = Math.sin((-2 * Math.PI * k) / FFT_SIZE);
  }
  return sin;
})();

function fftPowerSpectrum512(
  timeSignal: Float32Array,
  reOut: Float32Array,
  imOut: Float32Array,
  powerOut: Float32Array
): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = BIT_REV[i];
    reOut[i] = j < FRAME_LENGTH ? timeSignal[j] : 0;
    imOut[i] = 0;
  }

  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k++) {
        const twIdx = k * step;
        const wr = TWIDDLE_COS[twIdx];
        const wi = TWIDDLE_SIN[twIdx];
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;

        const tr = wr * reOut[oddIdx] - wi * imOut[oddIdx];
        const ti = wr * imOut[oddIdx] + wi * reOut[oddIdx];

        reOut[oddIdx] = reOut[evenIdx] - tr;
        imOut[oddIdx] = imOut[evenIdx] - ti;
        reOut[evenIdx] += tr;
        imOut[evenIdx] += ti;
      }
    }
  }

  for (let k = 0; k < NUM_FFT_BINS; k++) {
    powerOut[k] = reOut[k] * reOut[k] + imOut[k] * imOut[k];
  }
}

/**
 * Extracts Kaldi-compatible 80-dimensional log-Mel filterbank features with
 * active-speech frame gating and utterance-level Cepstral Mean Normalization (CMN).
 */
export function extractFbankFeatures(
  pcmInt16: Int16Array,
  sampleRate = SAMPLE_RATE
): FbankResult {
  if (sampleRate !== SAMPLE_RATE || pcmInt16.length < FRAME_LENGTH) {
    return {
      data: new Float32Array(0),
      frames: 0,
      bins: NUM_MEL_BINS,
      voicedMs: 0
    };
  }

  const totalFrames = Math.floor((pcmInt16.length - FRAME_LENGTH) / FRAME_SHIFT) + 1;
  if (totalFrames <= 0) {
    return { data: new Float32Array(0), frames: 0, bins: NUM_MEL_BINS, voicedMs: 0 };
  }

  // Compute per-frame RMS energy in normalized float [-1, 1]
  const frameRms = new Float32Array(totalFrames);
  let maxRms = 0;
  for (let f = 0; f < totalFrames; f++) {
    const start = f * FRAME_SHIFT;
    let sumSq = 0;
    for (let i = 0; i < FRAME_LENGTH; i++) {
      const s = pcmInt16[start + i] / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / FRAME_LENGTH);
    frameRms[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 0.002) {
    return { data: new Float32Array(0), frames: 0, bins: NUM_MEL_BINS, voicedMs: 0 };
  }

  const sortedRms = Float32Array.from(frameRms).sort();
  const p85 = sortedRms[Math.min(totalFrames - 1, Math.floor(totalFrames * 0.85))];
  const speechThreshold = Math.max(0.0025, 0.12 * p85);

  const activeIndices: number[] = [];
  for (let f = 0; f < totalFrames; f++) {
    if (frameRms[f] >= speechThreshold) {
      activeIndices.push(f);
    }
  }

  // Fallback for quiet speakers so usable frames aren't dropped unnecessarily
  if (activeIndices.length < Math.min(20, totalFrames)) {
    activeIndices.length = 0;
    const softFloor = Math.max(0.0012, 0.06 * p85);
    for (let f = 0; f < totalFrames; f++) {
      if (frameRms[f] >= softFloor) {
        activeIndices.push(f);
      }
    }
  }

  const numActive = activeIndices.length;
  if (numActive === 0) {
    return { data: new Float32Array(0), frames: 0, bins: NUM_MEL_BINS, voicedMs: 0 };
  }

  const features = new Float32Array(numActive * NUM_MEL_BINS);
  const binSums = new Float64Array(NUM_MEL_BINS);

  const frameBuf = new Float32Array(FRAME_LENGTH);
  const reOut = new Float32Array(FFT_SIZE);
  const imOut = new Float32Array(FFT_SIZE);
  const powerOut = new Float32Array(NUM_FFT_BINS);

  for (let idx = 0; idx < numActive; idx++) {
    const start = activeIndices[idx] * FRAME_SHIFT;

    // 1. DC offset removal (Kaldi style)
    let mean = 0;
    for (let i = 0; i < FRAME_LENGTH; i++) {
      mean += pcmInt16[start + i];
    }
    mean /= FRAME_LENGTH;

    // 2. Pre-emphasis + Hamming window
    let prev = pcmInt16[start] - mean;
    frameBuf[0] = (prev - PRE_EMPHASIS * prev) * HAMMING_WINDOW[0];
    for (let i = 1; i < FRAME_LENGTH; i++) {
      const cur = pcmInt16[start + i] - mean;
      frameBuf[i] = (cur - PRE_EMPHASIS * prev) * HAMMING_WINDOW[i];
      prev = cur;
    }

    // 3. 512-point FFT power spectrum
    fftPowerSpectrum512(frameBuf, reOut, imOut, powerOut);

    // 4. 80-bin Log-Mel energy
    const rowOffset = idx * NUM_MEL_BINS;
    for (let m = 0; m < NUM_MEL_BINS; m++) {
      const filter = MEL_FILTERBANK[m];
      let energy = 0;
      for (let k = 0; k < NUM_FFT_BINS; k++) {
        if (filter[k] > 0) {
          energy += powerOut[k] * filter[k];
        }
      }
      const logEnergy = Math.log(Math.max(energy, LOG_FLOOR));
      features[rowOffset + m] = logEnergy;
      binSums[m] += logEnergy;
    }
  }

  // 5. Utterance-level Cepstral Mean Normalization (CMN)
  for (let m = 0; m < NUM_MEL_BINS; m++) {
    const binMean = binSums[m] / numActive;
    for (let idx = 0; idx < numActive; idx++) {
      features[idx * NUM_MEL_BINS + m] -= binMean;
    }
  }

  return {
    data: features,
    frames: numActive,
    bins: NUM_MEL_BINS,
    voicedMs: numActive * 10
  };
}
