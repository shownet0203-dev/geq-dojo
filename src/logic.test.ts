import { describe, expect, it } from 'vitest';
import { BANDS_15, BANDS_31, freqLabel, qFor, regionOf } from './bands';
import { effectiveThreshold, eqResponseDb, howlLevel, peakingDb } from './eq';
import { allowedIndices, formatOctaves, generateQuestions, generateSession, maxOffsetOctaves } from './game';
import { assignAnswers, centsError, countOverCuts, pickAnswerBand, scoreQuestion, type Outcome } from './scoring';

describe('bands', () => {
  it('has ISO band counts', () => {
    expect(BANDS_31).toHaveLength(31);
    expect(BANDS_15).toHaveLength(15);
  });
  it('labels frequencies', () => {
    expect(freqLabel(1600)).toBe('1.6k');
    expect(freqLabel(1250)).toBe('1.25k');
    expect(freqLabel(31.5)).toBe('31.5');
    expect(freqLabel(10000)).toBe('10k');
  });
  it('computes constant-Q values', () => {
    expect(qFor(31)).toBeCloseTo(4.32, 2);
    expect(qFor(15)).toBeCloseTo(2.145, 2);
  });
  it('classifies regions', () => {
    expect(regionOf(200)).toBe('low');
    expect(regionOf(250)).toBe('mid');
    expect(regionOf(3150)).toBe('high');
  });
});

describe('eq', () => {
  const q = qFor(31);
  it('gives the full cut at the center frequency', () => {
    expect(peakingDb(1000, 1000, -6, q)).toBeCloseTo(-6, 2);
  });
  it('gives a partial cut at the neighbouring band', () => {
    const v = peakingDb(1250, 1000, -6, q);
    expect(v).toBeLessThan(-0.5);
    expect(v).toBeGreaterThan(-4);
  });
  it('barely affects far bands', () => {
    expect(peakingDb(4000, 1000, -6, q)).toBeGreaterThan(-0.2);
  });
  it('sums all bands', () => {
    const gains = BANDS_31.map(() => 0);
    expect(eqResponseDb(1600, BANDS_31, gains, q)).toBe(0);
    gains[19] = -6; // 1.6k
    expect(eqResponseDb(1600, BANDS_31, gains, q)).toBeCloseTo(-6, 1);
  });
  it('maps EQ response to howl level', () => {
    expect(howlLevel(0, 6)).toBe(1);
    expect(howlLevel(-3, 6)).toBeCloseTo(0.5);
    expect(howlLevel(-6, 6)).toBe(0);
    expect(howlLevel(12, 6)).toBe(1.3);
  });
});

describe('scoring', () => {
  const one = (answerIndex: number | null, extra: Partial<Outcome> = {}): Outcome => ({
    kind: 'solved',
    targets: [{ correctIndex: 19, answerIndex, freq: 1600 }],
    timeSec: 30,
    hintUsed: false,
    overCuts: 0,
    ...extra,
  });
  it('awards by band distance', () => {
    expect(scoreQuestion(one(19)).base).toBe(100);
    expect(scoreQuestion(one(18)).base).toBe(50);
    expect(scoreQuestion(one(21)).base).toBe(20);
    expect(scoreQuestion(one(10)).total).toBe(0);
  });
  it('adds time bonus only when solved', () => {
    expect(scoreQuestion(one(19, { timeSec: 0 })).total).toBe(120);
    expect(scoreQuestion(one(19, { timeSec: 15 })).timeBonus).toBe(10);
    expect(scoreQuestion(one(19, { kind: 'timeout', timeSec: 0 })).timeBonus).toBe(0);
  });
  it('halves points on timeout', () => {
    expect(scoreQuestion(one(19, { kind: 'timeout' })).base).toBe(50);
  });
  it('applies penalties without going negative', () => {
    expect(scoreQuestion(one(19, { hintUsed: true, overCuts: 2 })).total).toBe(100 - 20 - 10);
    expect(scoreQuestion(one(10, { hintUsed: true })).total).toBe(0);
  });
  it('gives zero for give up or no answer', () => {
    expect(scoreQuestion(one(19, { kind: 'gaveup' })).total).toBe(0);
    expect(scoreQuestion(one(null)).distance).toBeNull();
  });
  it('averages two simultaneous howls', () => {
    const o: Outcome = {
      kind: 'solved',
      targets: [
        { correctIndex: 10, answerIndex: 10, freq: 200 },
        { correctIndex: 20, answerIndex: 21, freq: 2000 },
      ],
      timeSec: 30,
      hintUsed: false,
      overCuts: 0,
    };
    const sc = scoreQuestion(o);
    expect(sc.base).toBe(75);
    expect(sc.distance).toBe(1);
  });
  it('picks the most cut band', () => {
    expect(pickAnswerBand([0, -2, -6, -3])).toBe(2);
    expect(pickAnswerBand([0, -0.5, 3])).toBeNull();
  });
  it('matches answers to the nearest howls', () => {
    const g = Array(31).fill(0);
    g[21] = -6; // 2k 付近
    g[9] = -8; // 160 付近
    expect(assignAnswers(g, [10, 20])).toEqual([9, 21]);
    expect(assignAnswers(g.map((v, i) => (i === 9 ? 0 : v)), [10, 20])).toEqual([null, 21]);
  });
  it('counts unnecessary cuts', () => {
    expect(countOverCuts([0, -3, -6, -4, -1], [2])).toBe(2);
    expect(countOverCuts([0, -3, -6, -4, -1], [2, 3])).toBe(1);
  });
  it('computes cents', () => {
    expect(centsError(2000, 1000)).toBe(1200);
    expect(centsError(1250, 1600)).toBe(-427);
  });
});

describe('advanced options', () => {
  const q = qFor(31);
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  it('keeps offset howls nearest to their own band', () => {
    const qs = generateSession(BANDS_31, { range: 'all', count: 200, bands: 31, offset: true }, rng);
    for (const qq of qs) {
      const f = qq.freqs[0];
      const nearest = BANDS_31.reduce((best, c, i) => (Math.abs(Math.log2(c / f)) < Math.abs(Math.log2(BANDS_31[best] / f)) ? i : best), 0);
      expect(nearest).toBe(qq.indices[0]);
      expect(Math.abs(Math.log2(f / BANDS_31[qq.indices[0]]))).toBeLessThanOrEqual(maxOffsetOctaves(31) + 1e-9);
    }
  });
  it('separates the two howls in dual mode', () => {
    const qs = generateSession(BANDS_31, { range: 'mid', count: 100, bands: 31, dual: true }, rng);
    for (const qq of qs) {
      expect(qq.indices).toHaveLength(2);
      expect(qq.indices[1] - qq.indices[0]).toBeGreaterThanOrEqual(3);
    }
  });
  it('stops an offset howl when the correct band is cut by the threshold', () => {
    const f = 1600 * Math.pow(2, 1 / 8);
    const thr = effectiveThreshold(f, 1600, 6, q);
    expect(thr).toBeGreaterThan(2);
    expect(thr).toBeLessThan(6);
    const g = BANDS_31.map(() => 0);
    g[19] = -6;
    expect(eqResponseDb(f, BANDS_31, g, q)).toBeLessThanOrEqual(-thr + 1e-6);
  });
});

describe('game', () => {
  it('filters by range', () => {
    const low = allowedIndices(BANDS_31, 'low').map((i) => BANDS_31[i]);
    expect(low.every((f) => f <= 200)).toBe(true);
    expect(low).toHaveLength(11);
  });
  it('generates questions without immediate repeats', () => {
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const qs = generateQuestions(BANDS_31, 'mid', 50, rng);
    expect(qs).toHaveLength(50);
    qs.forEach((q, i) => {
      expect(regionOf(BANDS_31[q])).toBe('mid');
      if (i > 0) expect(q).not.toBe(qs[i - 1]);
    });
  });
  it('formats octave differences', () => {
    expect(formatOctaves(-1, 1)).toBe('-1/3');
    expect(formatOctaves(3, 1)).toBe('+1');
    expect(formatOctaves(1, 2)).toBe('+2/3');
    expect(formatOctaves(0, 1)).toBe('0');
  });
});

describe('noise', async () => {
  const { pinkNoise } = await import('./noise');
  it('normalizes to the requested peak', () => {
    const n = pinkNoise(48000, 0.9);
    const peak = n.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeCloseTo(0.9, 5);
  });
  it('has more low than high frequency energy', () => {
    const n = pinkNoise(1 << 16);
    // 隣り合うサンプルの差（高域成分）より、値そのもの（全帯域）のほうが大きい
    let diff = 0, sum = 0;
    for (let i = 1; i < n.length; i++) {
      diff += (n[i] - n[i - 1]) ** 2;
      sum += n[i] ** 2;
    }
    expect(diff / sum).toBeLessThan(1);
  });
});

describe('speaker assist', async () => {
  const { assistAmount, assistHarmonics } = await import('./assist');
  it('is full for very low and off above 250Hz', () => {
    expect(assistAmount(40)).toBe(1);
    expect(assistAmount(250)).toBe(0);
    expect(assistAmount(1000)).toBe(0);
    expect(assistAmount(150)).toBeCloseTo(0.5);
  });
  it('adds 2nd to 5th harmonics only for low notes', () => {
    expect(assistHarmonics(50).map((h) => h.ratio)).toEqual([2, 3, 4, 5]);
    expect(assistHarmonics(2000)).toEqual([]);
  });
});
