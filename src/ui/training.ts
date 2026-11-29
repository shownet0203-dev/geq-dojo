import type { Screen, SummaryData } from '../app';
import { bandsFor, freqLabel, octaveStepThirds, qFor, REGION_LABEL, regionOf } from '../bands';
import { eqResponseDb, howlLevel } from '../eq';
import { formatOctaves, generateQuestions, type QuestionResult } from '../game';
import { centsError, countOverCuts, pickAnswerBand, scoreQuestion, type EndKind } from '../scoring';
import { settingChips } from './common';
import { h, icon, ICONS } from './dom';
import { createFader } from './fader';

const LED_COUNT = 32;
const DEFAULT_MSG = 'フェーダーを下げてハウリングを止めよう';

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const trainingScreen: Screen = (app, root) => {
  const s = { ...app.store.settings };
  const centers = bandsFor(s.bands);
  const q = qFor(s.bands);
  const questions = generateQuestions(centers, s.range, s.count);
  const gains = centers.map(() => 0);
  const results: QuestionResult[] = [];

  let qi = 0;
  let state: 'playing' | 'paused' | 'result' = 'playing';
  let hintUsed = false;
  let total = 0;
  let acc = 0; // 一時停止までの経過秒
  let runStart = 0;
  let running = false;

  const elapsed = () => acc + (running ? (performance.now() - runStart) / 1000 : 0);
  const correctFreq = () => centers[questions[qi]];

  // ---------- ヘッダー ----------
  const qLabel = h('span', { class: 'mono muted' });
  const progressFill = h('div', { class: 'progress-fill' });
  const timerLabel = h('span', { class: 'muted tiny' }, s.timeLimit ? '残り時間' : '経過時間');
  const timerEl = h('span', { class: 'mono stat-num' }, '0:00');
  const scoreEl = h('span', { class: 'mono stat-num accent' }, '0');
  const stopBtn = h('button', { type: 'button', class: 'btn danger stop-btn', onclick: () => onStop() }, icon(ICONS.stop, 14), '停止');

  const header = h(
    'header',
    { class: 'train-header' },
    h('span', { class: 'brand' }, 'GEQ道場'),
    h('div', { class: 'progress-wrap' }, qLabel, h('div', { class: 'progress' }, progressFill)),
    h('div', { class: 'hide-narrow' }, settingChips(s)),
    h(
      'div',
      { class: 'header-right' },
      h('div', { class: 'stat' }, timerLabel, timerEl),
      h('div', { class: 'stat' }, h('span', { class: 'muted tiny' }, 'スコア'), scoreEl),
      stopBtn,
    ),
  );

  // ---------- ハウリングメーター ----------
  const leds = Array.from({ length: LED_COUNT }, () => h('div', { class: 'led' }));
  const msgEl = h('span', { class: 'meter-msg' }, DEFAULT_MSG);
  const meterDot = h('span', { class: 'howl-dot' });
  const meterLabel = h('span', { class: 'howl-label' }, 'HOWLING');
  const meter = h(
    'div',
    { class: 'panel meter' },
    h('div', { class: 'meter-status' }, meterDot, meterLabel),
    h('div', { class: 'leds', 'aria-hidden': 'true' }, ...leds),
    msgEl,
  );

  function renderMeter(level: number) {
    const lit = Math.round((Math.min(level, 1.3) / 1.3) * LED_COUNT);
    leds.forEach((el, i) => {
      el.className = i >= lit ? 'led' : i >= 24 ? 'led on red' : i >= 15 ? 'led on amber' : 'led on green';
    });
    const active = level > 0.001 && state === 'playing';
    meterDot.classList.toggle('on', active);
    meterLabel.textContent = active ? 'HOWLING' : 'STOPPED';
  }

  // ---------- GEQ ----------
  const faders = centers.map((f, i) =>
    createFader(freqLabel(f), (v) => {
      gains[i] = v;
      onGainChange();
    }),
  );
  const fadersWrap = h('div', { class: 'faders', style: `--n:${centers.length}` }, ...faders.map((f) => f.el));

  // 狭い画面用のミニマップ（全体図 + 表示中の範囲）
  const miniCells = centers.map((_, i) =>
    h('button', {
      type: 'button',
      class: 'mini-cell',
      tabindex: '-1',
      'aria-label': `${freqLabel(centers[i])}Hz へ移動`,
      onclick: () => faders[i].el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }),
    }),
  );
  const scrollBy = (dir: number) => fadersWrap.scrollBy({ left: dir * fadersWrap.clientWidth * 0.8, behavior: 'smooth' });
  const minimap = h(
    'div',
    { class: 'minimap' },
    h('button', { type: 'button', class: 'mini-arrow', 'aria-label': '低い帯域へ', onclick: () => scrollBy(-1) }, icon(ICONS.left, 16)),
    h('div', { class: 'mini-cells' }, ...miniCells),
    h('button', { type: 'button', class: 'mini-arrow', 'aria-label': '高い帯域へ', onclick: () => scrollBy(1) }, icon(ICONS.right, 16)),
  );
  function renderMinimap() {
    const wrap = fadersWrap.getBoundingClientRect();
    faders.forEach((f, i) => {
      const r = f.el.getBoundingClientRect();
      const visible = r.right > wrap.left + 4 && r.left < wrap.right - 4;
      miniCells[i].classList.toggle('in-view', visible);
      miniCells[i].style.setProperty('--g', String(gains[i]));
      miniCells[i].classList.toggle('cut', gains[i] < 0);
    });
  }
  fadersWrap.addEventListener('scroll', renderMinimap, { passive: true });

  // ←→ でバンド間を移動
  fadersWrap.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const idx = faders.findIndex((f) => f.track === document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = faders[Math.min(faders.length - 1, Math.max(0, idx + (e.key === 'ArrowRight' ? 1 : -1)))];
    next.track.focus();
    next.el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });

  const panel = h(
    'div',
    { class: 'geq-panel' },
    h('div', { class: 'scale mono', 'aria-hidden': 'true' }, ...['+12', '+6', '0', '-6', '-12'].map((t) => h('span', null, t))),
    fadersWrap,
  );

  // ---------- フッター ----------
  const hintBtn = h('button', { type: 'button', class: 'btn secondary', onclick: () => onHint() }, 'ヒント ', h('span', { class: 'muted small' }, '（-20点）'));
  const giveUpBtn = h('button', { type: 'button', class: 'btn secondary', onclick: () => state === 'playing' && finish('gaveup') }, 'ギブアップ');
  const flatBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn secondary',
      onclick: () => {
        if (state !== 'playing') return;
        gains.fill(0);
        faders.forEach((f) => f.setValue(0));
        onGainChange();
      },
    },
    'フラットに戻す',
  );
  const footer = h(
    'footer',
    { class: 'train-footer' },
    hintBtn,
    giveUpBtn,
    flatBtn,
    h('span', { class: 'kbd-help muted small' }, '↑↓ フェーダー　←→ バンド移動　ダブルクリックで 0dB　Esc 一時停止'),
  );

  const overlay = h('div', { class: 'overlay', hidden: true });
  const rotateHint = h('p', { class: 'rotate-hint' }, 'スマホは横向きにすると操作しやすくなります');

  root.append(h('main', { class: 'screen training' }, rotateHint, header, meter, minimap, panel, footer), overlay);

  // ---------- 進行 ----------
  function updateHeader() {
    qLabel.textContent = `Q${qi + 1} / ${questions.length}`;
    progressFill.style.width = `${(qi / questions.length) * 100}%`;
    scoreEl.textContent = String(total);
  }

  function startQuestion() {
    gains.fill(0);
    faders.forEach((f) => {
      f.setValue(0);
      f.setDisabled(false);
    });
    hintUsed = false;
    hintBtn.disabled = false;
    giveUpBtn.disabled = false;
    flatBtn.disabled = false;
    msgEl.textContent = DEFAULT_MSG;
    acc = 0;
    runStart = performance.now();
    running = true;
    state = 'playing';
    updateHeader();
    app.audio.startHowl(correctFreq());
    startBed();
    onGainChange();
  }

  function startBed() {
    void app.audio.startBed(s.source).then((ok) => {
      if (!ok && state === 'playing') msgEl.textContent = '背景音を読み込めませんでした（ハウリングのみで続行）';
    });
  }

  function onGainChange() {
    renderMinimap();
    if (state !== 'playing') return;
    const eqDb = eqResponseDb(correctFreq(), centers, gains, q);
    const level = howlLevel(eqDb, s.threshold);
    app.audio.setHowlLevel(level);
    renderMeter(level);
    if (eqDb <= -s.threshold + 0.01) finish('solved');
  }

  function onHint() {
    if (state !== 'playing' || hintUsed) return;
    hintUsed = true;
    hintBtn.disabled = true;
    msgEl.textContent = `ヒント：${REGION_LABEL[regionOf(correctFreq())]}のどこかです`;
  }

  function stopClock() {
    acc = elapsed();
    running = false;
  }

  function finish(kind: EndKind) {
    stopClock();
    state = 'result';
    app.audio.stopHowl(kind === 'solved' ? 0.8 : 0.3);
    app.audio.stopBed(0.8);
    renderMeter(0);
    faders.forEach((f) => f.setDisabled(true));
    hintBtn.disabled = giveUpBtn.disabled = flatBtn.disabled = true;

    const answerIndex = kind === 'gaveup' ? null : pickAnswerBand(gains);
    const outcome = {
      kind,
      correctIndex: questions[qi],
      answerIndex,
      timeSec: acc,
      hintUsed,
      overCuts: countOverCuts(gains, answerIndex),
    };
    const score = scoreQuestion(outcome, s.timeLimit || 30);
    const result: QuestionResult = { ...outcome, score };
    results.push(result);
    total += score.total;
    updateHeader();
    msgEl.textContent = kind === 'solved' ? 'ハウリングが止まりました！' : kind === 'timeout' ? '時間切れ' : 'ギブアップ';
    window.setTimeout(() => showResult(result), kind === 'solved' ? 700 : 250);
  }

  function verdict(r: QuestionResult): { text: string; sub: string; cls: string } {
    if (r.kind === 'gaveup') return { text: 'ギブアップ', sub: '正解を確認しましょう', cls: 'miss' };
    const d = r.score.distance;
    const tail = r.kind === 'timeout' ? '（時間切れ・得点半分）' : '';
    if (d === null) return { text: r.kind === 'timeout' ? '時間切れ' : 'はずれ', sub: 'カットしたバンドがありません', cls: 'miss' };
    if (d === 0) return { text: 'ぴったり！', sub: `正解のバンドです${tail}`, cls: 'perfect' };
    if (d === 1) return { text: 'おしい！', sub: `となりのバンドでした${tail}`, cls: 'near' };
    if (d === 2) return { text: 'あと少し', sub: `2つ隣のバンドでした${tail}`, cls: 'near' };
    return { text: 'はずれ', sub: `${d}バンド離れていました${tail}`, cls: 'miss' };
  }

  function showResult(r: QuestionResult) {
    const v = verdict(r);
    const cf = centers[r.correctIndex];
    const af = r.answerIndex !== null ? centers[r.answerIndex] : null;
    const isLast = qi >= questions.length - 1;

    const from = Math.max(0, r.correctIndex - 4);
    const to = Math.min(centers.length - 1, r.correctIndex + 4);
    const strip = [];
    for (let i = from; i <= to; i++) {
      const cls = i === r.correctIndex ? 'strip-cell correct' : i === r.answerIndex ? 'strip-cell answer' : 'strip-cell';
      strip.push(h('div', { class: 'strip-item' }, h('div', { class: cls }), h('span', { class: 'mono tiny muted' }, freqLabel(centers[i]))));
    }

    const rows: [string, string][] = [];
    if (af !== null && r.answerIndex !== null) {
      rows.push(['誤差', `${formatOctaves(r.answerIndex - r.correctIndex, octaveStepThirds(s.bands))} oct（${centsError(af, cf)} cent）`]);
    }
    rows.push(['所要時間', `${r.timeSec.toFixed(1)} 秒`]);
    const sc = r.score;
    const parts = [`${sc.base}`];
    if (sc.timeBonus) parts.push(`＋ 時間 ${sc.timeBonus}`);
    if (sc.hintPenalty) parts.push(`− ヒント ${sc.hintPenalty}`);
    if (sc.overCutPenalty) parts.push(`− 余計なカット ${sc.overCutPenalty}`);
    rows.push(['得点', `${parts.join(' ')} ＝ ${sc.total}`]);

    const nextBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn primary big',
        onclick: () => {
          app.audio.stopTones();
          overlay.hidden = true;
          if (isLast) {
            const data: SummaryData = { results, settings: s };
            app.go('summary', data);
          } else {
            qi++;
            startQuestion();
          }
        },
      },
      isLast ? '結果を見る' : '次の問題へ',
    );

    overlay.replaceChildren(
      h(
        'div',
        { class: 'result-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '結果' },
        h(
          'div',
          { class: 'result-head' },
          h('span', { class: 'mono tiny muted' }, `Q${qi + 1} / ${questions.length}`),
          h('span', { class: `verdict ${v.cls}` }, v.text),
          h('span', { class: 'muted small' }, v.sub),
        ),
        h(
          'div',
          { class: 'two-col' },
          h('div', { class: 'freq-box' }, h('span', { class: 'tiny muted' }, '正解'), h('span', { class: 'mono freq ok' }, freqLabel(cf), h('small', null, 'Hz'))),
          h(
            'div',
            { class: 'freq-box' },
            h('span', { class: 'tiny muted' }, 'あなたのカット'),
            h('span', { class: 'mono freq' }, af !== null ? freqLabel(af) : '—', af !== null ? h('small', null, 'Hz') : null),
          ),
        ),
        h('div', { class: 'strip', 'aria-hidden': 'true' }, ...strip),
        h(
          'dl',
          { class: 'result-dl' },
          ...rows.flatMap(([k, val]) => [h('dt', null, k), h('dd', { class: 'mono' }, val)]),
        ),
        h(
          'div',
          { class: 'two-col' },
          h('button', { type: 'button', class: 'btn outline ok', onclick: () => app.audio.playTone(cf) }, '正解の音を聴く'),
          h('button', { type: 'button', class: 'btn outline', disabled: af === null, onclick: () => af !== null && app.audio.playTone(af) }, '選んだ帯域を聴く'),
        ),
        nextBtn,
      ),
    );
    overlay.hidden = false;
    nextBtn.focus();
  }

  function pause() {
    if (state !== 'playing') return;
    stopClock();
    state = 'paused';
    app.audio.stopAll();
    renderMeter(0);
    const resumeBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn primary big',
        onclick: () => {
          overlay.hidden = true;
          state = 'playing';
          runStart = performance.now();
          running = true;
          app.audio.startHowl(correctFreq());
          startBed();
          onGainChange();
        },
      },
      '再開する',
    );
    overlay.replaceChildren(
      h(
        'div',
        { class: 'result-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '一時停止' },
        h('div', { class: 'result-head' }, h('span', { class: 'verdict' }, '一時停止中'), h('span', { class: 'muted small' }, '音を止めました。再開するとハウリングがフェードインします。')),
        resumeBtn,
        h('button', { type: 'button', class: 'btn secondary', onclick: () => app.go('top') }, 'トレーニングをやめてトップへ'),
      ),
    );
    overlay.hidden = false;
    resumeBtn.focus();
  }

  function onStop() {
    if (state === 'playing') pause();
    else app.audio.stopAll();
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onStop();
  };
  const onVisibility = () => {
    if (document.hidden) onStop();
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', renderMinimap);

  const timer = window.setInterval(() => {
    if (!running) return;
    const t = elapsed();
    if (s.timeLimit) {
      const remain = s.timeLimit - t;
      timerEl.textContent = fmtTime(remain);
      timerEl.classList.toggle('danger-text', remain <= 5);
      if (remain <= 0 && state === 'playing') finish('timeout');
    } else {
      timerEl.textContent = fmtTime(t);
    }
  }, 200);

  startQuestion();
  requestAnimationFrame(renderMinimap);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', renderMinimap);
    app.audio.stopAll();
  };
};
