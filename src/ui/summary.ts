import type { Screen, SummaryData } from '../app';
import { bandsFor, freqLabel } from '../bands';
import { exactLabel } from '../peq';
import { MAX_PER_QUESTION, targetDistance, type TargetOutcome } from '../scoring';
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
  const peq = s.eqMode === 'peq';
  const bands = peq ? 31 : s.bands; // PEQ は最寄りの 31 バンドで集計する
  const centers = bandsFor(bands);
  const correctLabel = (t: TargetOutcome) => (peq ? exactLabel(t.freq) : freqLabel(centers[t.correctIndex]));
  const answerLabel = (t: TargetOutcome) => {
    if (t.answerIndex === null) return '—';
    return peq && t.answerFreq != null ? exactLabel(t.answerFreq) : freqLabel(centers[t.answerIndex]);
  };
  const total = results.reduce((a, r) => a + r.score.total, 0);
  const max = results.length * MAX_PER_QUESTION;
  const perfect = results.filter((r) => r.score.distance === 0).length;
  const near = results.filter((r) => r.score.distance === 1 || r.score.distance === 2).length;
  const miss = results.length - perfect - near;

  // 無制限モードは問題数が毎回違うので、1問あたりの平均点で比べる（5問以上のときだけ記録）
  const endless = s.count === 0;
  const avg = results.length ? Math.round(total / results.length) : 0;
  const finished = endless || results.length === s.count; // 途中で終了した固定問題数のセッションはベストにしない
  const key = bestKey(s);
  const prev = app.store.best[key];
  const value = endless ? avg : total;
  const eligible = endless ? results.length >= 5 : finished;
  const isBest = eligible && (prev == null || value > prev);
  if (isBest) app.store.best[key] = value;
  app.store.history.push({
    date: new Date().toISOString(),
    eqMode: s.eqMode,
    bands,
    count: results.length,
    threshold: s.threshold,
    source: s.source,
    offset: s.offset && !peq,
    dual: s.dual,
    answerMode: peq ? undefined : s.answerMode,
    score: total,
    max,
    perfect,
    near,
    miss,
  });
  for (const r of results) recordBandStats(app.store, peq ? 'peq' : s.bands, r.targets);
  app.save();

  const needBreak = app.playStartedAt !== null && Date.now() - app.playStartedAt > BREAK_AFTER_MS;
  if (needBreak) app.playStartedAt = null;

  /** はずれ・おしいだった正解帯域（練習モードで強調する） */
  const weakBands = () => ({
    bands,
    highlight: results.flatMap((r) => r.targets.filter((t) => targetDistance(t) !== 0).map((t) => t.correctIndex)),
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
        h('span', { class: 'muted small' }, `セッション終了 · ${peq ? '4バンドPEQ' : `${s.bands}バンド`} · ${SOURCE_LABEL[s.source]} · 判定 -${s.threshold}dB`),
        h('span', { class: 'mono total' }, String(total)),
        h(
          'span',
          { class: 'muted small' },
          endless ? `${results.length}問 · 平均 ${avg}点/問　` : `/ ${max} 点　`,
          isBest && total > 0 ? h('b', { class: 'ok-text' }, endless ? 'ベスト平均更新！' : 'ベスト更新！') : null,
        ),
        endless && results.length < 5 ? h('span', { class: 'tiny muted' }, 'ベスト平均は5問以上で記録されます') : null,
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
            h('span', null, r.targets.map(correctLabel).join(' / ')),
            h(
              'span',
              { class: cls },
              r.kind === 'gaveup'
                ? 'ギブ'
                : r.targets.map(answerLabel).join(' / '),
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
