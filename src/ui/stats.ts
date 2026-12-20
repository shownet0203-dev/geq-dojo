import type { Screen } from '../app';
import { bandsFor, freqLabel, REGION_LABEL, regionOf, type BandCount, type Region } from '../bands';
import { isPlayable } from '../game';
import { backHeader } from './common';
import { h } from './dom';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 成績の集計単位: GEQ のバンド数ごと、または PEQ */
type Group = BandCount | 'peq';

/** 成績画面: 帯域別の正答率ヒートマップとスコアの推移（データは端末内のみ） */
export const statsScreen: Screen = (app, root, raw) => {
  const cfg = app.store.settings;
  const group: Group = (raw as Group | undefined) ?? (cfg.eqMode === 'peq' ? 'peq' : cfg.bands);
  const bands: BandCount = group === 'peq' ? 31 : group; // PEQ は最寄りの 31 バンドで集計している
  const store = app.store;

  const centers = bandsFor(bands);
  const st = store.bandStats[String(group)] ?? { n: [], hit: [] };
  const history = store.history.filter((r) => (group === 'peq' ? r.eqMode === 'peq' : r.eqMode !== 'peq' && r.bands === bands));
  const bestScores = Object.entries(store.best)
    .filter(([k]) => k.startsWith(`${group}-`) && !k.startsWith(`${group}-0`)) // 無制限モードは平均点なので除く
    .map(([, v]) => v);
  const totalN = centers.reduce((a, _, i) => a + (st.n[i] ?? 0), 0);
  const totalHit = centers.reduce((a, _, i) => a + (st.hit[i] ?? 0), 0);
  const rate = (i: number) => ((st.n[i] ?? 0) > 0 ? (st.hit[i] ?? 0) / st.n[i] : null);

  const tabs = h(
    'div',
    { class: 'segment small-seg' },
    ...([31, 15, 'peq'] as Group[]).map((b) =>
      h(
        'button',
        { type: 'button', class: b === group ? 'seg on' : 'seg', 'aria-pressed': String(b === group), onclick: () => b !== group && app.go('stats', b) },
        b === 'peq' ? 'PEQ' : `${b}`,
      ),
    ),
  );

  const card = (label: string, value: string) =>
    h('div', { class: 'panel stat-box left' }, h('div', { class: 'tiny muted' }, label), h('div', { class: 'mono stat-big' }, value));

  // ---------- ヒートマップ ----------
  const regions: Region[] = ['low', 'mid', 'high'];
  const heat = regions.map((reg) => {
    const idx = centers.map((f, i) => ({ f, i })).filter((x) => isPlayable(x.f) && regionOf(x.f) === reg);
    return h(
      'div',
      { class: 'stack-s' },
      h('span', { class: 'tiny muted' }, REGION_LABEL[reg]),
      h(
        'div',
        { class: 'heat-row', style: `--cols:${bands === 31 ? 11 : 5}` },
        ...idx.map(({ f, i }) => {
          const r = rate(i);
          const pct = r === null ? null : Math.round(r * 100);
          const mix = r === null ? 0 : Math.round(15 + r * 85);
          return h(
            'div',
            {
              class: `heat-cell${r !== null && r >= 0.55 ? ' strong' : ''}${r === null ? ' empty' : ''}`,
              style: `--mix:${mix}%`,
              title: `${freqLabel(f)}Hz: ${pct === null ? '未出題' : `${pct}%（${st.hit[i]}/${st.n[i]}）`}`,
            },
            h('span', { class: 'mono heat-pct' }, pct === null ? '—' : `${pct}`),
            h('span', { class: 'mono heat-f' }, freqLabel(f)),
          );
        }),
      ),
    );
  });

  // 苦手: 2 回以上出題されて、正答率が低い順に 2 つ（60% 未満のもの）
  const weak = centers
    .map((f, i) => ({ f, r: rate(i), n: st.n[i] ?? 0 }))
    .filter((x) => x.r !== null && x.n >= 2 && x.r < 0.6)
    .sort((a, b) => (a.r ?? 0) - (b.r ?? 0))
    .slice(0, 2);

  // ---------- 推移 ----------
  const recent = history.slice(-20);
  let trend: Element;
  if (recent.length < 2) {
    trend = h('p', { class: 'muted small' }, 'セッションを2回以上行うと、スコアの推移が表示されます。');
  } else {
    const W = 330;
    const H = 100;
    const pts = recent.map((r, i) => {
      const x = 6 + (i / (recent.length - 1)) * (W - 12);
      const y = H - 8 - (r.max > 0 ? r.score / r.max : 0) * (H - 16);
      return [x, y];
    });
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'trend');
    svg.setAttribute('role', 'img');
    const first = Math.round((recent[0].score / recent[0].max) * 100);
    const last = Math.round((recent[recent.length - 1].score / recent[recent.length - 1].max) * 100);
    svg.setAttribute('aria-label', `直近${recent.length}セッションの得点率の推移。最初 ${first}%、最新 ${last}%`);
    const base = document.createElementNS(SVG_NS, 'line');
    Object.entries({ x1: '0', x2: String(W), y1: String(H - 8), y2: String(H - 8), class: 'trend-axis' }).forEach(([k, v]) => base.setAttribute(k, v));
    const line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
    line.setAttribute('class', 'trend-line');
    const dot = document.createElementNS(SVG_NS, 'circle');
    const [lx, ly] = pts[pts.length - 1];
    Object.entries({ cx: String(lx), cy: String(ly), r: '4', class: 'trend-dot' }).forEach(([k, v]) => dot.setAttribute(k, v));
    svg.append(base, line, dot);
    trend = h('div', { class: 'stack-s' }, svg, h('div', { class: 'row-between tiny muted' }, h('span', null, `${recent.length}回前`), h('span', null, `最新 ${last}%`)));
  }

  root.append(
    h(
      'main',
      { class: 'screen narrow stats' },
      h('div', { class: 'row-between' }, backHeader('成績', () => app.go('top')), tabs),
      h(
        'div',
        { class: 'three-col' },
        card('ベスト', bestScores.length ? String(Math.max(...bestScores)) : '—'),
        card('セッション', String(history.length)),
        card('正答率', totalN ? `${Math.round((totalHit / totalN) * 100)}%` : '—'),
      ),
      h(
        'section',
        { class: 'panel stack' },
        h('div', { class: 'row-between' }, h('strong', null, '帯域別の正答率'), h('span', { class: 'tiny muted' }, 'ぴったり正解の割合')),
        ...heat,
        h('div', { class: 'heat-legend tiny muted', 'aria-hidden': 'true' }, h('span', null, '0%'), h('div', { class: 'heat-scale' }), h('span', null, '100%')),
        h(
          'p',
          { class: 'small' },
          totalN === 0
            ? 'トレーニングを行うと、帯域ごとの正答率がここに表示されます。'
            : weak.length
              ? h('span', null, '苦手：', ...weak.flatMap((w, i) => [i ? '、' : '', h('b', { class: 'miss-text' }, `${freqLabel(w.f)}Hz`)]), `（正答率 ${weak.map((w) => Math.round((w.r ?? 0) * 100) + '%').join('・')}）`)
              : '目立った苦手帯域はありません。',
        ),
        weak.length ? h('button', { type: 'button', class: 'btn secondary', onclick: () => app.go('practice', { bands, highlight: weak.map((w) => centers.indexOf(w.f)) }) }, '苦手帯域を練習モードで聴く') : null,
      ),
      h('section', { class: 'panel stack' }, h('strong', null, 'スコアの推移（得点率）'), trend),
      h(
        'div',
        { class: 'row-between' },
        h('span', { class: 'tiny muted' }, '記録はこの端末のブラウザにのみ保存されます'),
        h(
          'button',
          {
            type: 'button',
            class: 'btn danger-outline',
            onclick: () => {
              if (!window.confirm('すべての成績（ベストスコア・履歴・帯域別の正答率）を削除します。元に戻せません。よろしいですか？')) return;
              store.best = {};
              store.history = [];
              store.bandStats = {};
              app.save();
              app.go('stats', group);
            },
          },
          '記録をリセット',
        ),
      ),
    ),
  );
};
