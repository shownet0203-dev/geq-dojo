// Web Audio によるハウリング音の生成と聴覚保護（マスター音量の上限 + リミッター）

const MAX_MASTER = 0.5; // 音量スライダー最大でもこの倍率まで
const HOWL_BASE = 0.5;
const FADE_IN = 1.5; // ハウリングはいきなり大音量にしない

interface Howl {
  sources: OscillatorNode[];
  level: GainNode;
  rampEnd: number;
}

interface Tone {
  osc: OscillatorNode;
  gain: GainNode;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.4;
  private howl: Howl | null = null;
  private tones = new Set<Tone>();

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

  startHowl(freq: number): void {
    this.stopHowl(0.05);
    const ctx = this.ensure();
    const now = ctx.currentTime;

    const level = ctx.createGain();
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(HOWL_BASE, now + FADE_IN);

    // 音量のゆらぎ
    const trem = ctx.createGain();
    trem.gain.value = 1;
    const tremLfo = ctx.createOscillator();
    tremLfo.frequency.value = 0.9;
    const tremDepth = ctx.createGain();
    tremDepth.gain.value = 0.12;
    tremLfo.connect(tremDepth).connect(trem.gain);

    // 基音 + わずかなピッチのゆらぎ
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.3;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = freq * 0.002;
    vib.connect(vibDepth).connect(osc.frequency);

    // 小さな 2 倍音（スピーカーの歪み感）
    const osc2 = ctx.createOscillator();
    osc2.frequency.value = freq * 2;
    const vibDepth2 = ctx.createGain();
    vibDepth2.gain.value = freq * 0.004;
    vib.connect(vibDepth2).connect(osc2.frequency);
    const g2 = ctx.createGain();
    g2.gain.value = 0.05;

    osc.connect(level);
    osc2.connect(g2).connect(level);
    level.connect(trem).connect(this.master!);

    const sources = [osc, osc2, vib, tremLfo];
    sources.forEach((s) => s.start(now));
    this.howl = { sources, level, rampEnd: now + FADE_IN };
  }

  /** 1 = 通常、0 = 停止、>1 = ブーストで強まる */
  setHowlLevel(x: number): void {
    if (!this.howl || !this.ctx) return;
    const now = this.ctx.currentTime;
    const g = this.howl.level.gain;
    const target = x * HOWL_BASE;
    g.cancelScheduledValues(now);
    if (now < this.howl.rampEnd) {
      // フェードイン中は、目標値に向けてゆっくり上げ続ける
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(target, this.howl.rampEnd);
    } else {
      g.setTargetAtTime(target, now, 0.05);
    }
  }

  stopHowl(fade = 0.3): void {
    if (!this.howl || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { sources, level } = this.howl;
    level.gain.cancelScheduledValues(now);
    level.gain.setValueAtTime(level.gain.value, now);
    level.gain.linearRampToValueAtTime(0, now + fade);
    sources.forEach((s) => s.stop(now + fade + 0.05));
    this.howl = null;
  }

  /** 聴き比べ用の短い音 */
  playTone(freq: number, dur = 1.2): void {
    this.stopTones();
    const ctx = this.ensure();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.4, now + 0.05);
    gain.gain.setValueAtTime(0.4, now + dur - 0.15);
    gain.gain.linearRampToValueAtTime(0, now + dur);
    osc.connect(gain).connect(this.master!);
    osc.start(now);
    osc.stop(now + dur + 0.05);
    const tone = { osc, gain };
    this.tones.add(tone);
    osc.onended = () => this.tones.delete(tone);
  }

  /** 音量チェック用の 1kHz テスト音（止めるまで鳴る） */
  startTestTone(): void {
    this.stopTones();
    const ctx = this.ensure();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.value = 1000;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(HOWL_BASE, now + 0.3);
    osc.connect(gain).connect(this.master!);
    osc.start(now);
    const tone = { osc, gain };
    this.tones.add(tone);
    osc.onended = () => this.tones.delete(tone);
  }

  stopTones(fade = 0.05): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const t of this.tones) {
      t.gain.gain.cancelScheduledValues(now);
      t.gain.gain.setValueAtTime(t.gain.gain.value, now);
      t.gain.gain.linearRampToValueAtTime(0, now + fade);
      t.osc.stop(now + fade + 0.02);
    }
    this.tones.clear();
  }

  stopAll(): void {
    this.stopHowl(0.1);
    this.stopTones();
  }
}
