import { SILENT_DB, STEMS, type Analysis, type Stem } from "./types";

/** Loudness for each number of lit lights, spaced to sound even. */
const LEVEL_GAIN = [0, 0.12, 0.32, 0.62, 1];
export const MAX_LEVEL = LEVEL_GAIN.length - 1;
export type Levels = Record<Stem, number>;
export type Loop = { start: number; end: number };

export const OCTAVES = 7;
/** Halfway between B of one octave and C of the next. */
const octaveEdge = (i: number) => 32.703 * 2 ** (i - 1 / 24);
/** Q values that make four biquads an eighth-order Butterworth filter (48 dB per octave). */
const STEEP = [0.5098, 0.6013, 0.9, 2.5629];

/**
 * Passes only the chosen octaves. Neighbours are merged into one band, so nothing is
 * filtered inside a range you kept. The outer octaves include everything beyond them.
 */
function connectOctaves(ctx: BaseAudioContext, input: AudioNode, output: AudioNode, on: boolean[]) {
  for (let a = 0; a < OCTAVES; a++) {
    if (!on[a]) continue;
    let b = a;
    while (b + 1 < OCTAVES && on[b + 1]) b++;
    let node = input;
    const add = (type: BiquadFilterType, frequency: number) => {
      for (const q of STEEP) {
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = frequency;
        f.Q.value = 20 * Math.log10(q); // Web Audio reads low/highpass Q in decibels.
        node.connect(f);
        node = f;
      }
    };
    if (a > 0) add("highpass", octaveEdge(a));
    if (b < OCTAVES - 1) add("lowpass", octaveEdge(b + 1));
    node.connect(output);
    a = b;
  }
}

export class StemEngine {
  private ctx = new AudioContext();
  private master = this.ctx.createGain();
  private bus: GainNode;
  private buffers = new Map<Stem, AudioBuffer>();
  private gains = new Map<Stem, GainNode>();
  private meters = new Map<Stem, AnalyserNode>();
  private sources: AudioBufferSourceNode[] = [];
  private scratch = new Float32Array(1024);
  private levels: Levels | null = null;
  private octaves: boolean[] = Array(OCTAVES).fill(true);
  private offset = 0;
  private startedAt = 0;
  loop: Loop | null = null;
  playing = false;
  private onStateChange: (playing: boolean) => void = () => {};

  constructor(readonly duration: number) {
    this.master.connect(this.ctx.destination);
    this.bus = this.ctx.createGain();
    connectOctaves(this.ctx, this.bus, this.master, this.octaves);
    for (const stem of STEMS) {
      const gain = this.ctx.createGain();
      const meter = this.ctx.createAnalyser();
      meter.fftSize = 1024;
      gain.connect(this.bus);
      gain.connect(meter);
      this.gains.set(stem, gain);
      this.meters.set(stem, meter);
    }
  }

  async load(id: string, analysis: Analysis, signal: AbortSignal, onProgress: (f: number) => void) {
    const wanted = STEMS.filter((s) => analysis.stems[s].db > SILENT_DB);
    let done = 0;
    await Promise.all(
      wanted.map(async (stem) => {
        const res = await fetch(`/api/tracks/${id}/files/${stem}`, { signal });
        if (!res.ok) throw new Error(`Could not load ${stem}`);
        this.buffers.set(stem, await this.ctx.decodeAudioData(await res.arrayBuffer()));
        onProgress(++done / wanted.length);
      }),
    );
  }

  get position() {
    if (!this.playing) return this.offset;
    let t = this.offset + Math.max(0, this.ctx.currentTime - this.startedAt);
    if (this.loop && t >= this.loop.end) {
      t = this.loop.start + ((t - this.loop.start) % (this.loop.end - this.loop.start));
    }
    return Math.min(t, this.duration);
  }

  listen(fn: (playing: boolean) => void) {
    this.onStateChange = fn;
  }

  private start(at: number) {
    this.stopSources();
    this.offset = at;
    this.startedAt = this.ctx.currentTime + 0.03;
    for (const [stem, buffer] of this.buffers) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      if (this.loop) {
        src.loop = true;
        src.loopStart = this.loop.start;
        src.loopEnd = this.loop.end;
      }
      src.connect(this.gains.get(stem)!);
      src.start(this.startedAt, at);
      this.sources.push(src);
    }
    if (this.sources[0]) {
      this.sources[0].onended = () => {
        this.playing = false;
        this.offset = 0;
        this.stopSources();
        this.onStateChange(false);
      };
    }
  }

  private stopSources() {
    for (const s of this.sources) {
      s.onended = null;
      s.stop();
      s.disconnect();
    }
    this.sources = [];
  }

  async play() {
    if (this.playing) return;
    await this.ctx.resume();
    this.start(this.offset >= this.duration - 0.05 ? 0 : this.offset);
    this.playing = true;
    this.onStateChange(true);
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position;
    this.playing = false;
    this.stopSources();
    this.onStateChange(false);
  }

  seek(t: number) {
    let at = Math.min(Math.max(t, 0), this.duration - 0.02);
    if (this.loop && at >= this.loop.end) at = this.loop.start;
    if (this.playing) this.start(at);
    else this.offset = at;
  }

  setLoop(loop: Loop | null) {
    const at = this.position;
    this.loop = loop;
    this.seek(loop && (at < loop.start || at >= loop.end) ? loop.start : at);
  }

  setLevels(levels: Levels) {
    this.levels = levels;
    for (const [stem, gain] of this.gains) {
      gain.gain.setTargetAtTime(LEVEL_GAIN[levels[stem]], this.ctx.currentTime, 0.015);
    }
  }

  setOctaves(on: boolean[]) {
    if (on.every((v, i) => v === this.octaves[i])) return;
    this.octaves = on;
    const old = this.bus;
    const next = this.ctx.createGain();
    // Old and new filters overlap for a moment to avoid a click.
    const now = this.ctx.currentTime;
    const fadeIn = this.ctx.createGain();
    fadeIn.gain.setValueAtTime(0, now);
    fadeIn.gain.linearRampToValueAtTime(1, now + 0.03);
    next.connect(fadeIn);
    connectOctaves(this.ctx, fadeIn, this.master, on);
    old.gain.setValueAtTime(1, now);
    old.gain.linearRampToValueAtTime(0, now + 0.03);
    for (const g of this.gains.values()) g.connect(next);
    setTimeout(() => {
      for (const g of this.gains.values()) {
        try {
          g.disconnect(old);
        } catch {} // Already gone if the player was closed.
      }
      old.disconnect();
    }, 120);
    this.bus = next;
  }

  /** Current loudness of a stem after its slider, from 0 to 1. */
  meter(stem: Stem) {
    if (!this.playing) return 0;
    this.meters.get(stem)!.getFloatTimeDomainData(this.scratch);
    let sum = 0;
    for (const v of this.scratch) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.scratch.length) * 5);
  }

  /** Renders exactly what the sliders, octaves and loop are set to. */
  async render(): Promise<Blob> {
    const from = this.loop?.start ?? 0;
    const length = (this.loop?.end ?? this.duration) - from;
    const rate = this.ctx.sampleRate;
    const off = new OfflineAudioContext(2, Math.ceil(length * rate), rate);
    const bus = off.createGain();
    connectOctaves(off, bus, off.destination, this.octaves);
    for (const [stem, buffer] of this.buffers) {
      const level = LEVEL_GAIN[this.levels?.[stem] ?? MAX_LEVEL];
      if (!level) continue;
      const src = off.createBufferSource();
      const gain = off.createGain();
      src.buffer = buffer;
      gain.gain.value = level;
      src.connect(gain).connect(bus);
      src.start(0, from, length);
    }
    return encodeWav(await off.startRendering());
  }

  dispose() {
    this.stopSources();
    this.playing = false;
    this.buffers.clear();
    if (this.ctx.state !== "closed") void this.ctx.close();
  }
}

function encodeWav(buffer: AudioBuffer) {
  const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  let peak = 1;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  const pcm = new Int16Array(l.length * 2);
  for (let i = 0; i < l.length; i++) {
    pcm[i * 2] = (l[i] / peak) * 32767;
    pcm[i * 2 + 1] = (r[i] / peak) * 32767;
  }
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  head.setUint32(4, 36 + pcm.byteLength, true);
  text(8, "WAVEfmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 2, true);
  head.setUint32(24, buffer.sampleRate, true);
  head.setUint32(28, buffer.sampleRate * 4, true);
  head.setUint16(32, 4, true);
  head.setUint16(34, 16, true);
  text(36, "data");
  head.setUint32(40, pcm.byteLength, true);
  return new Blob([head, pcm], { type: "audio/wav" });
}
