// Web Audio によるハウリング音の生成と聴覚保護（マスター音量の上限 + リミッター）
import { pinkNoise } from './noise';
import type { Source } from './storage';

const MAX_MASTER = 0.5; // 音量スライダー最大でもこの倍率まで
const HOWL_BASE = 0.5;
const FADE_IN = 1.5; // ハウリングはいきなり大音量にしない

/** 背景音（ハウリングの下で流す音）の音量。ハウリングが埋もれすぎない程度にする */
// 実測 RMS（ノイズ約0.18、音楽0.075、声0.045）から、3 種がほぼ同じ聞こえの大きさ（RMS 約0.054）になるようにそろえる
const BED_GAIN: Record<Exclude<Source, 'howl'>, number> = { noise: 0.3, music: 0.7, voice: 1.2 };
const BED_FILES: Record<'music' | 'voice', string> = { music: 'audio/music.mp3', voice: 'audio/voice.mp3' };

interface Howl {
  sources: OscillatorNode[];
  level: GainNode;
  rampEnd: number;
  base: number;
}

interface Tone {
  oscs: OscillatorNode[];
  gain: GainNode;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.4;
  private howls: Howl[] = [];
  private tones = new Set<Tone>();
  private bed: { src: AudioBufferSourceNode; gain: GainNode; eq: BiquadFilterNode[] } | null = null;
  private bedEq: { freq: number; gain: number; q: number }[] = [];
  private bedToken = 0;
  private buffers = new Map<string, Promise<AudioBuffer>>();

  /** ユーザー操作のハンドラ内で呼ぶこと（iOS Safari の自動再生制限） */
  ensure(): AudioContext {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const master = ctx.createGain();
      master.gain.value = this.volume * MAX_MASTER;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;
      master.connect(limiter).connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.volume * MAX_MASTER, this.ctx.currentTime, 0.02);
  }

  /** サイン波を作って dest につなぐ。vib を渡すと、わずかなピッチのゆらぎをかける */
  private voice(ctx: AudioContext, freq: number, dest: AudioNode, vib?: OscillatorNode, vibRatio = 0.002): OscillatorNode[] {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    if (vib) {
      const depth = ctx.createGain();
      depth.gain.value = freq * vibRatio;
      vib.connect(depth).connect(osc.frequency);
    }
    osc.connect(dest);
    return [osc];
  }

  startHowl(freq: number): void {
    this.startHowls([freq]);
  }

  /** 複数のハウリングを同時に鳴らす（2 か所同時オプション）。合計の音量が増えすぎないよう 1/√n にする */
  startHowls(freqs: number[]): void {
    this.stopHowl(0.05);
    const ctx = this.ensure();
    const now = ctx.currentTime;
    const base = HOWL_BASE / Math.sqrt(freqs.length);
    this.howls = freqs.map((freq, n) => {
      const level = ctx.createGain();
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(base, now + FADE_IN);

      // 音量のゆらぎ（ハウリングごとに少し違う速さ）
      const trem = ctx.createGain();
      trem.gain.value = 1;
      const tremLfo = ctx.createOscillator();
      tremLfo.frequency.value = 0.9 + n * 0.37;
      const tremDepth = ctx.createGain();
      tremDepth.gain.value = 0.12;
      tremLfo.connect(tremDepth).connect(trem.gain);

      // 基音 + わずかなピッチのゆらぎ
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.3 + n * 0.8;
      const oscs = this.voice(ctx, freq, level, vib);

      // 小さな 2 倍音（スピーカーの歪み感）
      const osc2 = ctx.createOscillator();
      osc2.frequency.value = freq * 2;
      const vibDepth2 = ctx.createGain();
      vibDepth2.gain.value = freq * 0.004;
      vib.connect(vibDepth2).connect(osc2.frequency);
      const g2 = ctx.createGain();
      g2.gain.value = 0.05;
      osc2.connect(g2).connect(level);

      level.connect(trem).connect(this.master!);

      const sources = [...oscs, osc2, vib, tremLfo];
      sources.forEach((src) => src.start(now));
      return { sources, level, rampEnd: now + FADE_IN, base };
    });
  }

  /** 1 = 通常、0 = 停止、>1 = ブーストで強まる。index は何番目のハウリングか */
  setHowlLevel(x: number, index = 0): void {
    const howl = this.howls[index];
    if (!howl || !this.ctx) return;
    const now = this.ctx.currentTime;
    const g = howl.level.gain;
    const target = x * howl.base;
    g.cancelScheduledValues(now);
    if (now < howl.rampEnd) {
      // フェードイン中は、目標値に向けてゆっくり上げ続ける
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(target, howl.rampEnd);
    } else {
      g.setTargetAtTime(target, now, 0.05);
    }
  }

  stopHowl(fade = 0.3): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const { sources, level } of this.howls) {
      level.gain.cancelScheduledValues(now);
      level.gain.setValueAtTime(level.gain.value, now);
      level.gain.linearRampToValueAtTime(0, now + fade);
      sources.forEach((src) => src.stop(now + fade + 0.05));
    }
    this.howls = [];
  }

  /** 聴き比べ用の短い音 */
  playTone(freq: number, dur = 1.2): void {
    this.stopTones();
    const ctx = this.ensure();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.4, now + 0.05);
    gain.gain.setValueAtTime(0.4, now + dur - 0.15);
    gain.gain.linearRampToValueAtTime(0, now + dur);
    gain.connect(this.master!);
    const oscs = this.voice(ctx, freq, gain);
    oscs.forEach((o) => {
      o.start(now);
      o.stop(now + dur + 0.05);
    });
    const tone = { oscs, gain };
    this.tones.add(tone);
    oscs[0].onended = () => this.tones.delete(tone);
  }

  /** 止めるまで鳴り続ける純音（音量チェックの 1kHz、練習モードの純音版） */
  startTone(freq: number): void {
    this.stopTones();
    const ctx = this.ensure();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(HOWL_BASE, now + 0.3);
    gain.connect(this.master!);
    const oscs = this.voice(ctx, freq, gain);
    oscs.forEach((o) => o.start(now));
    const tone = { oscs, gain };
    this.tones.add(tone);
    oscs[0].onended = () => this.tones.delete(tone);
  }

  startTestTone(): void {
    this.startTone(1000);
  }

  /** 背景音のバッファを読み込む（音楽・声はその音源を選んだときだけダウンロードする） */
  loadBed(source: Exclude<Source, 'howl'>): Promise<AudioBuffer> {
    const ctx = this.ensure();
    let p = this.buffers.get(source);
    if (!p) {
      if (source === 'noise') {
        const len = ctx.sampleRate * 6;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        buf.copyToChannel(pinkNoise(len) as Float32Array<ArrayBuffer>, 0);
        p = Promise.resolve(buf);
      } else {
        p = fetch(`${import.meta.env.BASE_URL}${BED_FILES[source]}`)
          .then((r) => {
            if (!r.ok) throw new Error(`${r.status}`);
            return r.arrayBuffer();
          })
          .then((data) => ctx.decodeAudioData(data));
        p.catch(() => this.buffers.delete(source)); // 失敗したら次回また読み込む
      }
      this.buffers.set(source, p);
    }
    return p;
  }

  /** 背景音をループ再生する。読み込みに失敗したら false */
  async startBed(source: Source): Promise<boolean> {
    this.stopBed(0.05);
    if (source === 'howl') return true;
    const token = ++this.bedToken;
    let buf: AudioBuffer;
    try {
      buf = await this.loadBed(source);
    } catch {
      return false;
    }
    if (token !== this.bedToken || !this.ctx) return true; // 読み込み中に止められた
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(BED_GAIN[source], now + 1);
    const eq = this.bedEq.map((x) => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = x.freq;
      f.gain.value = x.gain;
      f.Q.value = x.q;
      return f;
    });
    [...eq, this.master!].reduce<AudioNode>((from, to) => from.connect(to), src.connect(gain));
    // 毎回同じ所から始まらないように、ランダムな位置から再生する
    src.start(now, Math.random() * buf.duration);
    this.bed = { src, gain, eq };
    return true;
  }

  /** 背景音に PEQ をかける。フィルターの数は背景音を流し始めるときに決まる */
  setBedEq(filters: { freq: number; gain: number; q: number }[]): void {
    this.bedEq = filters.map((x) => ({ ...x }));
    if (!this.bed || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.bed.eq.forEach((node, i) => {
      const x = filters[i];
      if (!x) return;
      node.frequency.setTargetAtTime(x.freq, now, 0.02);
      node.gain.setTargetAtTime(x.gain, now, 0.02);
      node.Q.setTargetAtTime(x.q, now, 0.02);
    });
  }

  stopBed(fade = 0.4): void {
    this.bedToken++;
    if (!this.bed || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { src, gain } = this.bed;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + fade);
    src.stop(now + fade + 0.05);
    this.bed = null;
  }

  stopTones(fade = 0.05): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const t of this.tones) {
      t.gain.gain.cancelScheduledValues(now);
      t.gain.gain.setValueAtTime(t.gain.gain.value, now);
      t.gain.gain.linearRampToValueAtTime(0, now + fade);
      t.oscs.forEach((o) => o.stop(now + fade + 0.02));
    }
    this.tones.clear();
  }

  stopAll(): void {
    this.stopHowl(0.1);
    this.stopTones();
    this.stopBed(0.1);
  }
}
