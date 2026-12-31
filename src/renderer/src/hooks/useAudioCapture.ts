import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioCaptureMode } from '../../../shared/types';

// Inline AudioWorklet processor so it works identically in dev server & packaged ASAR
const PCM_WORKLET_CODE = `
class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSamples = 4000; // 250ms at 16kHz
    this.buffer = new Int16Array(this.chunkSamples);
    this.writeIndex = 0;
    this.sourcePhase = 0;
    this.prevSample = 0;
    this.energySum = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    // Average all channels down to mono
    const chCount = input.length;
    const frameLen = input[0].length;
    if (frameLen === 0) return true;

    const mono = new Float32Array(frameLen);
    for (let c = 0; c < chCount; c++) {
      const ch = input[c];
      for (let i = 0; i < frameLen; i++) {
        mono[i] += ch[i] / chCount;
      }
    }

    const ratio = sampleRate / this.targetRate;
    if (ratio <= 1.05 && ratio >= 0.95) {
      for (let i = 0; i < frameLen; i++) {
        const clamped = Math.max(-1, Math.min(1, mono[i]));
        this.energySum += clamped * clamped;
        this.buffer[this.writeIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

        if (this.writeIndex >= this.chunkSamples) {
          const rms = Math.sqrt(this.energySum / this.chunkSamples);
          const out = this.buffer.slice();
          this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
          this.writeIndex = 0;
          this.energySum = 0;
        }
      }
      this.prevSample = mono[frameLen - 1];
      return true;
    }

    while (this.sourcePhase + ratio <= frameLen) {
      const startIdx = Math.max(0, Math.floor(this.sourcePhase));
      const endIdx = Math.min(frameLen, Math.ceil(this.sourcePhase + ratio));
      let acc = 0;
      let count = 0;
      for (let j = startIdx; j < endIdx; j++) {
        acc += mono[j];
        count += 1;
      }
      const avg = count > 0 ? acc / count : this.prevSample;
      const clamped = Math.max(-1, Math.min(1, avg));
      this.energySum += clamped * clamped;
      this.buffer[this.writeIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this.writeIndex >= this.chunkSamples) {
        const rms = Math.sqrt(this.energySum / this.chunkSamples);
        const out = this.buffer.slice();
        this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
        this.writeIndex = 0;
        this.energySum = 0;
      }

      this.sourcePhase += ratio;
    }

    this.prevSample = mono[frameLen - 1];
    this.sourcePhase -= frameLen;
    if (this.sourcePhase < 0) this.sourcePhase = 0;
    return true;
  }
}
registerProcessor('pcm-16k-processor', Pcm16kProcessor);
`;

export interface MicDeviceOption {
  deviceId: string;
  label: string;
}

export function useAudioCapture(onLevel: (level: number) => void) {
  const [devices, setDevices] = useState<MicDeviceOption[]>([]);
  const [captureActive, setCaptureActive] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const pausedRef = useRef(false);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`
        }));
      setDevices(mics);
    } catch {
      setDevices([]);
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  const stopCapture = useCallback(async () => {
    pausedRef.current = false;
    setCaptureActive(false);
    onLevel(0);

    if (workletRef.current) {
      try {
        workletRef.current.port.onmessage = null;
        workletRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      workletRef.current = null;
    }

    for (const stream of streamsRef.current) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
    streamsRef.current = [];

    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {
        // Ignore close error
      }
      audioCtxRef.current = null;
    }
  }, [onLevel]);

  const setPaused = useCallback(
    (paused: boolean) => {
      pausedRef.current = paused;
      if (paused) onLevel(0);
    },
    [onLevel]
  );

  const startCapture = useCallback(
    async (mode: AudioCaptureMode, deviceId?: string) => {
      await stopCapture();
      pausedRef.current = false;

      const streams: MediaStream[] = [];

      if (mode === 'mic' || mode === 'system-and-mic') {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: deviceId ? { exact: deviceId } : undefined,
            echoCancellation: mode === 'system-and-mic',
            noiseSuppression: false,
            autoGainControl: true
          },
          video: false
        });
        streams.push(micStream);
      }

      if (mode === 'system-only' || mode === 'system-and-mic') {
        let displayStream: MediaStream;
        try {
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            audio: true,
            video: true
          });
        } catch (err) {
          for (const s of streams) {
            for (const t of s.getTracks()) t.stop();
          }
          throw err;
        }
        // Drop video tracks immediately — we only need loopback system audio
        for (const vTrack of displayStream.getVideoTracks()) {
          vTrack.stop();
          displayStream.removeTrack(vTrack);
        }
        if (displayStream.getAudioTracks().length === 0) {
          for (const s of streams) {
            for (const t of s.getTracks()) t.stop();
          }
          throw new Error(
            'System audio loopback track was unavailable. On macOS, ensure Screen & System Audio Recording permission is granted.'
          );
        }
        streams.push(displayStream);
      }

      streamsRef.current = streams;

      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ sampleRate: 16000 });
      } catch {
        ctx = new AudioContext();
      }
      audioCtxRef.current = ctx;

      const blob = new Blob([PCM_WORKLET_CODE], { type: 'application/javascript' });
      const workletUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }

      const workletNode = new AudioWorkletNode(ctx, 'pcm-16k-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1
      });
      workletRef.current = workletNode;

      const mixerGain = ctx.createGain();
      mixerGain.gain.value = 1.0;

      for (const stream of streams) {
        const source = ctx.createMediaStreamSource(stream);
        source.connect(mixerGain);
      }

      mixerGain.connect(workletNode);

      workletNode.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
        if (pausedRef.current) return;
        const { pcm, rms } = event.data;
        const visualLevel = Math.min(1, rms * 6.5);
        onLevel(visualLevel);
        window.adboardApi.sendPcmChunk(pcm);
      };

      setCaptureActive(true);
      void refreshDevices();
    },
    [onLevel, refreshDevices, stopCapture]
  );

  useEffect(() => {
    return () => {
      void stopCapture();
    };
  }, [stopCapture]);

  return {
    devices,
    captureActive,
    refreshDevices,
    startCapture,
    stopCapture,
    setPaused
  };
}
