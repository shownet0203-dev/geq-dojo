import { describe, expect, it } from 'vitest';
import {
  assignFilters, exactLabel, generatePeqQuestions, nearestBand31, octavesBetween, peqDistance, peqRegion, peqResponseDb,
  PEQ_Q_DEFAULT, wideCutSteps, type PeqFilter,
} from './peq';
import { BANDS_31 } from './bands';
import { scoreQuestion } from './scoring';
import { bestKey, DEFAULT_SETTINGS } from './storage';

const cut = (freq: number, gain = -6, q = PEQ_Q_DEFAULT): PeqFilter => ({ freq, gain, q });

describe('peq', () => {
  it('reaches the full gain at the center and little two octaves away', () => {
    expect(peqResponseDb(1000, [cut(1000)])).toBeCloseTo(-6, 5);
    expect(Math.abs(peqResponseDb(4000, [cut(1000)]))).toBeLessThan(0.3);
  });
  it('classifies frequency error', () => {
    expect(peqDistance(1000, 1000)).toBe(0);
    expect(peqDistance(1000 * 2 ** (1 / 12), 1000)).toBe(0);
    expect(peqDistance(1000 * 2 ** -0.2, 1000)).toBe(1);
    expect(peqDistance(1000 * 2 ** 0.4, 1000)).toBe(2);
    expect(peqDistance(2000, 1000)).toBe(3);
  });
  it('keeps questions within the selected range', () => {
    for (const range of ['low', 'mid', 'high'] as const) {
      for (const [f] of generatePeqQuestions(range, 300, false)) expect(peqRegion(f)).toBe(range);
    }
    for (const [f] of generatePeqQuestions('all', 300, false)) {
      expect(f).toBeGreaterThanOrEqual(63);
      expect(f).toBeLessThanOrEqual(12500);
    }
  });
  it('separates dual howls by an octave, even with a degenerate rng', () => {
    for (const range of ['all', 'low', 'mid', 'high'] as const) {
      for (const [a, b] of generatePeqQuestions(range, 200, true)) expect(octavesBetween(b, a)).toBeGreaterThanOrEqual(1);
    }
    for (const [a, b] of generatePeqQuestions('low', 3, true, () => 0.5)) expect(octavesBetween(b, a)).toBeGreaterThanOrEqual(1);
  });
  it('assigns filters to the nearest howl and ignores uncut ones', () => {
    const a = cut(3000), b = cut(200);
    expect(assignFilters([a, b], [210, 2900])).toEqual([b, a]);
    expect(assignFilters([a, cut(200, 0)], [210, 2900])).toEqual([null, a]);
    expect(assignFilters([cut(200, 6)], [210])).toEqual([null]);
  });
  it('penalizes wide cuts only', () => {
    for (const th of [3, 6, 9, 12]) expect(wideCutSteps([cut(1000, -th)], [1000], th)).toBe(0);
    expect(wideCutSteps([cut(1000, -6, 12)], [1000], 6)).toBe(0);
    expect(wideCutSteps([cut(1000, -12, 0.5)], [1000], 6)).toBeGreaterThanOrEqual(4);
    expect(wideCutSteps([cut(300), cut(3000)], [300, 3000], 6)).toBe(0);
  });
  it('scores by the explicit distance, not by band index', () => {
    const t = { correctIndex: 5, answerIndex: 5, freq: 1000 };
    const base = { kind: 'solved' as const, timeSec: 30, hintUsed: false, overCuts: 0 };
    expect(scoreQuestion({ ...base, targets: [{ ...t, distance: 1 }] }).total).toBe(50);
    expect(scoreQuestion({ ...base, targets: [{ ...t, distance: null }] }).total).toBe(0);
  });
  it('labels and maps frequencies', () => {
    expect([87.3, 432.4, 999.7, 1723, 11340].map(exactLabel)).toEqual(['87.3', '432', '1.00k', '1.72k', '11.3k']);
    expect(BANDS_31[nearestBand31(1050)]).toBe(1000);
  });
  it('keeps PEQ best scores apart from GEQ ones', () => {
    expect(bestKey({ ...DEFAULT_SETTINGS, eqMode: 'peq', offset: true, answerMode: 'tap' })).toBe('peq-0');
    expect(bestKey(DEFAULT_SETTINGS)).toBe('31-0');
  });
});
