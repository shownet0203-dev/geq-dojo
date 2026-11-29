import { describe, expect, it } from 'vitest';
import { BANDS_15, BANDS_31, freqLabel, qFor, regionOf } from './bands';
import { eqResponseDb, howlLevel, peakingDb } from './eq';
import { allowedIndices, formatOctaves, generateQuestions } from './game';
import { centsError, countOverCuts, pickAnswerBand, scoreQuestion, type Outcome } from './scoring';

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
  const base: Outcome = { kind: 'solved', correctIndex: 19, answerIndex: 19, timeSec: 0, hintUsed: false, overCuts: 0 };
  it('awards by band distance', () => {
    expect(scoreQuestion({ ...base, timeSec: 30 }).base).toBe(100);
    expect(scoreQuestion({ ...base, answerIndex: 18, timeSec: 30 }).base).toBe(50);
    expect(scoreQuestion({ ...base, answerIndex: 21, timeSec: 30 }).base).toBe(20);
    expect(scoreQuestion({ ...base, answerIndex: 10, timeSec: 30 }).total).toBe(0);
  });
  it('adds time bonus only when solved', () => {
    expect(scoreQuestion({ ...base, timeSec: 0 }).total).toBe(120);
    expect(scoreQuestion({ ...base, timeSec: 15 }).timeBonus).toBe(10);
    expect(scoreQuestion({ ...base, kind: 'timeout' }).timeBonus).toBe(0);
  });
  it('halves points on timeout', () => {
    expect(scoreQuestion({ ...base, kind: 'timeout' }).base).toBe(50);
  });
  it('applies penalties without going negative', () => {
    const s = scoreQuestion({ ...base, timeSec: 30, hintUsed: true, overCuts: 2 });
    expect(s.total).toBe(100 - 20 - 10);
    expect(scoreQuestion({ ...base, answerIndex: 10, hintUsed: true }).total).toBe(0);
  });
  it('gives zero for give up', () => {
    expect(scoreQuestion({ ...base, kind: 'gaveup' }).total).toBe(0);
  });
  it('picks the most cut band', () => {
    expect(pickAnswerBand([0, -2, -6, -3])).toBe(2);
    expect(pickAnswerBand([0, -0.5, 3])).toBeNull();
  });
  it('counts unnecessary cuts', () => {
    expect(countOverCuts([0, -3, -6, -4, -1], 2)).toBe(2);
  });
  it('computes cents', () => {
    expect(centsError(2000, 1000)).toBe(1200);
    expect(centsError(1250, 1600)).toBe(-427);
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
