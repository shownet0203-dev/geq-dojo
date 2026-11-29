import type { Screen, SummaryData } from '../app';
import { bandsFor, freqLabel } from '../bands';
import { MAX_PER_QUESTION } from '../scoring';
import { bestKey, recordBandStats, SOURCE_LABEL } from '../storage';
import { h } from './dom';

const BREAK_AFTER_MS = 30 * 60 * 1000;

export const summaryScreen: Screen = (app, root, raw) => {
  const data = raw as SummaryData | undefined;
  if (!data) {
    app.go('top');
    return;
  }
  const { results, settings: s } = data;
  const centers = bandsFor(s.bands);
  const total = results.reduce((a, r) => a + r.score.total, 0);
  const max = results.length * MAX_PER_QUESTION;
  const perfect = results.filter((r) => r.score.distance === 0).length;
  const near = results.filter((r) => r.score.distance === 1 || r.score.distance === 2).length;
  const miss = results.length - perfect - near;

  const key = bestKey(s);
  const prev = app.store.best[key];
  const isBest = prev == null || total > prev;
  if (isBest) app.store.best[key] = total;
  app.store.history.push({
    date: new Date().toISOString(),
    bands: s.bands,
    count: s.count,
    threshold: s.threshold,
    source: s.source,
    offset: s.offset,
    dual: s.dual,
    score: total,
    max,
    perfect,
    near,
    miss,
  });
  for (const r of results) recordBandStats(app.store, s.bands, r.targets);
  app.save();

  const needBreak = app.playStartedAt !== null && Date.now() - app.playStartedAt > BREAK_AFTER_MS;
  if (needBreak) app.playStartedAt = null;

  /** はずれ・おしいだった正解帯域（練習モードで強調する） */
  const weakBands = () => ({
    bands: s.bands,
    highlight: results.flatMap((r) => r.targets.filter((t) => t.answerIndex !== t.correctIndex).map((t) => t.correctIndex)),
  });

  const stat = (n: number, label: string, cls: string) =>
    h('div', { class: 'panel stat-box' }, h('div', { class: `mono stat-big ${cls}` }, String(n)), h('div', { class: 'tiny muted' }, label));

  root.append(
    h(
      'main',
      { class: 'screen narrow summary' },
      h(
        'div',
        { class: 'summary-head' },
        h('span', { class: 'muted small' }, `セッション終了 · ${s.bands}バンド · ${SOURCE_LABEL[s.source]} · 判定 -${s.threshold}dB`),
        h('span', { class: 'mono total' }, String(total)),
        h('span', { class: 'muted small' }, `/ ${max} 点　`, isBest && total > 0 ? h('b', { class: 'ok-text' }, 'ベスト更新！') : null),
      ),
      needBreak ? h('p', { class: 'panel break-note' }, '30分以上続けています。耳を休めるために少し休憩しましょう。') : null,
      h('div', { class: 'three-col' }, stat(perfect, 'ぴったり', 'ok-text'), stat(near, 'おしい', 'accent'), stat(miss, 'はずれ', 'miss-text')),
      h(
        'div',
        { class: 'panel table' },
        h('div', { class: 'tr th' }, h('span', null, '#'), h('span', null, '正解'), h('span', null, 'あなた'), h('span', { class: 'right' }, '得点')),
        ...results.map((r, i) => {
          const cls = r.score.distance === 0 ? 'ok-text' : r.score.distance === 1 || r.score.distance === 2 ? 'accent' : 'miss-text';
          return h(
            'div',
            { class: 'tr mono' },
            h('span', { class: 'muted' }, String(i + 1)),
            h('span', null, r.targets.map((t) => freqLabel(centers[t.correctIndex])).join(' / ')),
            h(
              'span',
              { class: cls },
              r.kind === 'gaveup'
                ? 'ギブ'
                : r.targets.map((t) => (t.answerIndex !== null ? freqLabel(centers[t.answerIndex]) : '—')).join(' / '),
            ),
            h('span', { class: 'right' }, String(r.score.total)),
          );
        }),
      ),
      h(
        'div',
        { class: 'stack' },
        h('button', { type: 'button', class: 'btn primary big', onclick: () => app.go('safety') }, 'もう一度'),
        h(
          'div',
          { class: 'two-col' },
          h('button', { type: 'button', class: 'btn secondary', onclick: () => app.go('practice', weakBands()) }, '苦手帯域を練習'),
          h('button', { type: 'button', class: 'btn secondary', onclick: () => app.go('top') }, 'トップへ'),
        ),
      ),
    ),
  );
};
