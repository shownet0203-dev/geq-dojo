import type { Screen, SummaryData } from '../app';
import { BANDS_31, REGION_LABEL } from '../bands';
import { howlLevel } from '../eq';
import type { QuestionResult } from '../game';
import {
  assignFilters, defaultFilters, exactLabel, generatePeqQuestions, nearestBand31, octavesBetween, peqDistance, peqRegion, peqResponseDb,
  PEQ_BANDS, PEQ_FREQ_MAX, PEQ_FREQ_MIN, PEQ_GAIN_MAX, PEQ_GAIN_MIN, PEQ_Q_DEFAULT, PEQ_Q_MAX, PEQ_Q_MIN, wideCutSteps,
} from '../peq';
import { centsError, OVERCUT_PENALTY, scoreQuestion, targetDistance, type EndKind, type TargetOutcome } from '../scoring';
import { h, icon, ICONS } from './dom';
import { createPeqGraph } from './peqgraph';
import { createMeter, createPauseCard, createTrainHeader } from './trainparts';

const SLIDER_STEPS = 1000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fmtGain = (g: number) => (g > 0 ? `+${g.toFixed(1)}` : g.toFixed(1));
const fmtOct = (o: number) => `${o > 0 ? '+' : ''}${o.toFixed(2)}`;

/**
 * 4 バンド PEQ のトレーニング。
 * GEQ と違い、止まった瞬間には終わらない。周波数と Q を追い込んでから「決定」で答える。
 */
export const peqTrainingScreen: Screen = (app, root) => {
  const s = { ...app.store.settings };
  const endless = s.count === 0;
  const makeQuestions = (count: number) => generatePeqQuestions(s.range, count, s.dual);
  const questions = makeQuestions(endless ? 50 : s.count);
  const filters = defaultFilters();
  const results: QuestionResult[] = [];
  const defaultMsg = s.dual ? '2か所でハウリング中。両方止めよう' : 'ポイントを動かしてハウリングを止めよう';

  let qi = 0;
  let state: 'playing' | 'paused' | 'result' = 'playing';
  let selected = 1;
  let hintUsed = false;
  let total = 0;
  let acc = 0; // 一時停止までの経過秒
  let runStart = 0;
  let running = false;
  let resultTimer = 0;

  const elapsed = () => acc + (running ? (performance.now() - runStart) / 1000 : 0);

  const header = createTrainHeader(s, () => onStop());
  const meter = createMeter(defaultMsg);

  // ---------- グラフとつまみ ----------
  function setFilter(i: number, next: { freq?: number; gain?: number; q?: number }) {
    if (state !== 'playing') return;
    const x = filters[i];
    if (next.freq !== undefined) x.freq = clamp(next.freq, PEQ_FREQ_MIN, PEQ_FREQ_MAX);
    if (next.gain !== undefined) x.gain = clamp(Math.round(next.gain * 2) / 2, PEQ_GAIN_MIN, PEQ_GAIN_MAX);
    if (next.q !== undefined) x.q = clamp(next.q, PEQ_Q_MIN, PEQ_Q_MAX);
    onChange();
  }
  const stepQ = (i: number, steps: number) => setFilter(i, { q: filters[i].q * 2 ** (steps / 6) });
  function select(i: number) {
    selected = i;
    graph.select(i);
    renderControls();
  }

  const graph = createPeqGraph(filters, {
    onSelect: select,
    onMove: (i, freq, gain) => setFilter(i, { freq, gain }),
    onReset: (i) => setFilter(i, { gain: 0 }),
    onQ: stepQ,
  });

  const bandVals = filters.map(() => h('span', { class: 'mono tiny' }));
  const bandBtns = filters.map((_, i) =>
    h('button', { type: 'button', class: `peq-band band-${i}`, onclick: () => select(i) }, h('b', null, `${i + 1} ${PEQ_BANDS[i].name}`), bandVals[i]),
  );

  /** 対数のつまみ（周波数・Q）と直線のつまみ（ゲイン）を同じ形で作る */
  function control(label: string, min: number, max: number, log: boolean, text: (v: number) => string, get: () => number, set: (v: number) => void) {
    const input = h('input', { type: 'range', min: '0', max: String(SLIDER_STEPS), 'aria-label': label }) as HTMLInputElement;
    const val = h('b', { class: 'mono' });
    input.addEventListener('input', () => {
      const t = Number(input.value) / SLIDER_STEPS;
      set(log ? min * (max / min) ** t : min + (max - min) * t);
    });
    return {
      input,
      el: h('label', { class: 'peq-control' }, h('span', { class: 'row-between small' }, h('span', { class: 'muted' }, label), val), input),
      render() {
        const v = get();
        const t = log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min);
        // 操作中のつまみの位置は書き換えない（0.5dB 刻みの丸めで動かなくなるのを防ぐ）
        if (document.activeElement !== input || Math.abs(Number(input.value) - t * SLIDER_STEPS) > 10) input.value = String(Math.round(t * SLIDER_STEPS));
        val.textContent = text(v);
        input.setAttribute('aria-valuetext', text(v));
      },
    };
  }
  const controls = [
    control('周波数', PEQ_FREQ_MIN, PEQ_FREQ_MAX, true, (v) => `${exactLabel(v)}Hz`, () => filters[selected].freq, (freq) => setFilter(selected, { freq })),
    control('ゲイン', PEQ_GAIN_MIN, PEQ_GAIN_MAX, false, (v) => `${fmtGain(v)}dB`, () => filters[selected].gain, (gain) => setFilter(selected, { gain })),
    control('Q（幅）', PEQ_Q_MIN, PEQ_Q_MAX, true, (v) => v.toFixed(1), () => filters[selected].q, (q) => setFilter(selected, { q })),
  ];
  function renderControls() {
    controls.forEach((c) => c.render());
    bandBtns.forEach((b, i) => {
      b.classList.toggle('on', i === selected);
      b.setAttribute('aria-pressed', String(i === selected));
      bandVals[i].textContent = `${exactLabel(filters[i].freq)} / ${fmtGain(filters[i].gain)}dB`;
    });
  }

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
        filters.forEach((x) => (x.gain = 0));
        onChange();
      },
    },
    'フラット',
  );
  const decideBtn = h('button', { type: 'button', class: 'btn primary peq-decide', onclick: () => decide() }, '決定', h('span', { class: 'kbd-only kbd-key' }, 'Enter'));

  const overlay = h('div', { class: 'overlay', hidden: true });
  root.append(
    h(
      'main',
      { class: 'screen training peq' },
      header.el,
      meter.el,
      h('div', { class: 'peq-panel' }, graph.el),
      h('div', { class: 'peq-bands', role: 'group', 'aria-label': '操作するバンド' }, ...bandBtns),
      h('div', { class: 'peq-controls' }, ...controls.map((c) => c.el)),
      h('footer', { class: 'train-footer' }, hintBtn, giveUpBtn, flatBtn, decideBtn),
      h(
        'p',
        { class: 'kbd-help kbd-only muted small' },
        '1〜4 バンド選択　←→ 周波数　↑↓ ゲイン（Shift で大きく）　Z/X・ホイール Q　0 リセット　Space フラット　H ヒント　M ゲージ　G ギブアップ　Esc 一時停止',
      ),
    ),
    overlay,
  );

  // ---------- 進行 ----------
  function startSound() {
    app.audio.setBedEq(filters);
    app.audio.startHowls(questions[qi]);
    void app.audio.startBed(s.source).then((ok) => {
      if (!ok && state === 'playing') meter.msgEl.textContent = '背景音を読み込めませんでした（ハウリングのみで続行）';
    });
  }

  function setEnabled(on: boolean) {
    graph.setEnabled(on);
    [...controls.map((c) => c.input), ...bandBtns, hintBtn, giveUpBtn, flatBtn, decideBtn].forEach((x) => (x.disabled = !on));
  }

  function startQuestion() {
    // グラフが同じオブジェクトを見ているので、中身だけ初期値に戻す
    defaultFilters().forEach((x, i) => Object.assign(filters[i], x));
    hintUsed = false;
    acc = 0;
    runStart = performance.now();
    running = true;
    state = 'playing';
    setEnabled(true);
    header.update(qi, total);
    startSound();
    onChange();
  }

  function howlStates() {
    return questions[qi].map((f) => {
      const eqDb = peqResponseDb(f, filters);
      return { level: howlLevel(eqDb, s.threshold), stopped: eqDb <= -s.threshold + 0.01 };
    });
  }

  function onChange() {
    graph.render();
    renderControls();
    if (state !== 'playing') return;
    const st = howlStates();
    st.forEach((x, k) => app.audio.setHowlLevel(x.level, k));
    app.audio.setBedEq(filters);
    meter.render(Math.max(...st.map((x) => x.level)), true);
    const remaining = st.filter((x) => !x.stopped).length;
    decideBtn.classList.toggle('ready', remaining === 0);
    if (remaining === 0) meter.msgEl.textContent = '止まった！ 追い込んだら「決定」';
    else if (hintUsed) meter.msgEl.textContent = hintText();
    else meter.msgEl.textContent = s.dual && remaining === 1 ? 'あと1か所！' : defaultMsg;
  }

  function hintText() {
    const k = Math.max(0, howlStates().findIndex((x) => !x.stopped));
    return `ヒント：${s.dual ? '残りの1つは' : ''}${REGION_LABEL[peqRegion(questions[qi][k])]}のどこかです`;
  }
  function onHint() {
    if (state !== 'playing' || hintUsed) return;
    hintUsed = true;
    hintBtn.disabled = true;
    meter.msgEl.textContent = hintText();
  }

  function decide() {
    if (state !== 'playing') return;
    if (howlStates().some((x) => !x.stopped)) {
      meter.msgEl.textContent = 'まだ止まっていません。止めてから決定';
      return;
    }
    finish('solved');
  }

  function stopClock() {
    acc = elapsed();
    running = false;
  }

  function finish(kind: EndKind) {
    stopClock();
    state = 'result';
    app.audio.stopHowl(0.3);
    app.audio.stopBed(0.5);
    meter.render(0, false);
    setEnabled(false);

    const freqs = questions[qi];
    const picks = kind === 'gaveup' ? freqs.map(() => null) : assignFilters(filters, freqs);
    const targets: TargetOutcome[] = freqs.map((freq, k) => {
      const x = picks[k];
      return {
        freq,
        answerFreq: x?.freq ?? null,
        distance: x ? peqDistance(x.freq, freq) : null,
        correctIndex: nearestBand31(freq),
        answerIndex: x ? nearestBand31(x.freq) : null,
      };
    });
    const outcome = { kind, targets, timeSec: acc, hintUsed, overCuts: kind === 'gaveup' ? 0 : wideCutSteps(filters, freqs, s.threshold) };
    const result: QuestionResult = { ...outcome, score: scoreQuestion(outcome, s.timeLimit || 30) };
    results.push(result);
    total += result.score.total;
    header.update(qi, total);
    meter.msgEl.textContent = kind === 'solved' ? '決定！' : kind === 'timeout' ? '時間切れ' : 'ギブアップ';
    resultTimer = window.setTimeout(() => showResult(result), 300);
  }

  function verdict(r: QuestionResult): { text: string; sub: string; cls: string } {
    if (r.kind === 'gaveup') return { text: 'ギブアップ', sub: '正解を確認しましょう', cls: 'miss' };
    const tail = r.kind === 'timeout' ? '（時間切れ・得点半分）' : '';
    const dists = r.targets.map(targetDistance);
    if (dists.every((d) => d === null)) return { text: r.kind === 'timeout' ? '時間切れ' : 'はずれ', sub: 'カットしたバンドがありません', cls: 'miss' };
    if (dists.includes(null)) return { text: 'あと1か所', sub: `カットしたバンドが1つだけです${tail}`, cls: 'miss' };
    const worst = Math.max(...(dists as number[]));
    if (worst === 0) return { text: 'ぴったり！', sub: `誤差 1/12 オクターブ以内です${tail}`, cls: 'perfect' };
    if (worst === 1) return { text: 'おしい！', sub: `誤差 1/4 オクターブ以内です${tail}`, cls: 'near' };
    if (worst === 2) return { text: 'あと少し', sub: `誤差 1/2 オクターブ以内です${tail}`, cls: 'near' };
    return { text: 'はずれ', sub: `1/2 オクターブより離れていました${tail}`, cls: 'miss' };
  }

  let resultGraph: ReturnType<typeof createPeqGraph> | null = null;
  let overlayMain: HTMLButtonElement | null = null;
  let listenKeys: (() => void)[] = [];

  function targetBlock(t: TargetOutcome, label: string | null): HTMLElement[] {
    const af = t.answerFreq ?? null;
    const boxes = h(
      'div',
      { class: 'two-col' },
      h(
        'div',
        { class: 'freq-box' },
        h('span', { class: 'tiny muted' }, '正解'),
        h('span', { class: 'mono freq ok' }, exactLabel(t.freq), h('small', null, 'Hz')),
        h('span', { class: 'tiny muted' }, `GEQ なら ${exactLabel(BANDS_31[t.correctIndex])}Hz`),
        h('button', { type: 'button', class: 'listen-btn ok', onclick: () => app.audio.playTone(t.freq) }, icon(ICONS.play, 12), '聴く'),
      ),
      h(
        'div',
        { class: 'freq-box' },
        h('span', { class: 'tiny muted' }, 'あなたのカット'),
        h('span', { class: 'mono freq' }, af !== null ? exactLabel(af) : '—', af !== null ? h('small', null, 'Hz') : null),
        af !== null ? h('span', { class: 'tiny muted' }, `誤差 ${fmtOct(octavesBetween(af, t.freq))} oct（${centsError(af, t.freq)} cent）`) : null,
        h('button', { type: 'button', class: 'listen-btn', disabled: af === null, onclick: () => af !== null && app.audio.playTone(af) }, icon(ICONS.play, 12), '聴く'),
      ),
    );
    return label ? [h('span', { class: 'tiny muted target-label' }, label), boxes] : [boxes];
  }

  function showResult(r: QuestionResult) {
    const v = verdict(r);
    const isLast = !endless && qi >= questions.length - 1;
    const multi = r.targets.length > 1;
    const sc = r.score;
    const parts = [`${sc.base}`];
    if (sc.timeBonus) parts.push(`＋ 時間 ${sc.timeBonus}`);
    if (sc.hintPenalty) parts.push(`− ヒント ${sc.hintPenalty}`);
    if (sc.overCutPenalty) parts.push(`− 広すぎ ${sc.overCutPenalty}`);

    resultGraph?.destroy();
    resultGraph = createPeqGraph(filters.map((x) => ({ ...x })));
    resultGraph.setCorrect(r.targets.map((t) => t.freq));

    const nextBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => goNext() }, isLast ? '結果を見る' : '次の問題へ');
    overlay.replaceChildren(
      h(
        'div',
        { class: 'result-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '結果' },
        h(
          'div',
          { class: 'result-head' },
          h('span', { class: 'mono tiny muted' }, endless ? `Q${qi + 1}` : `Q${qi + 1} / ${questions.length}`),
          h('span', { class: `verdict ${v.cls}` }, v.text),
          h('span', { class: 'muted small' }, v.sub),
        ),
        ...r.targets.flatMap((t, k) => targetBlock(t, multi ? `ハウリング ${k + 1}` : null)),
        resultGraph.el,
        h(
          'dl',
          { class: 'result-dl' },
          h('dt', null, '所要時間'),
          h('dd', { class: 'mono' }, `${r.timeSec.toFixed(1)} 秒`),
          h('dt', null, '得点'),
          h('dd', { class: 'mono' }, `${parts.join(' ')} ＝ ${sc.total}`),
        ),
        sc.overCutPenalty
          ? h('p', { class: 'tiny muted' }, `EQ で変えた範囲が広すぎました（1/3オクターブごとに -${OVERCUT_PENALTY}点）。Q を上げる、使わないバンドを 0dB に戻すと減点を防げます。`)
          : null,
        h('p', { class: 'kbd-only tiny muted center' }, 'Enter 次へ　1 正解の音　2 カットした音'),
        nextBtn,
        endless ? h('button', { type: 'button', class: 'btn secondary', onclick: () => endSession() }, `ここで終了して結果を見る（${results.length}問）`) : null,
      ),
    );
    overlay.hidden = false;
    nextBtn.focus();
    overlayMain = nextBtn;
    const t0 = r.targets[0];
    listenKeys = [() => app.audio.playTone(t0.freq), () => t0.answerFreq != null && app.audio.playTone(t0.answerFreq)];
  }

  function goNext() {
    app.audio.stopTones();
    overlay.hidden = true;
    overlayMain = null;
    listenKeys = [];
    if (!endless && qi >= questions.length - 1) {
      endSession();
      return;
    }
    qi++;
    if (qi >= questions.length) questions.push(...makeQuestions(50));
    startQuestion();
  }

  function endSession() {
    const data: SummaryData = { results, settings: s };
    app.go('summary', data);
  }

  function onStop() {
    if (state !== 'playing') {
      app.audio.stopAll();
      return;
    }
    stopClock();
    state = 'paused';
    app.audio.stopAll();
    meter.render(0, false);
    const { el, resumeBtn } = createPauseCard(results.length, {
      resume: () => {
        overlay.hidden = true;
        overlayMain = null;
        state = 'playing';
        runStart = performance.now();
        running = true;
        startSound();
        onChange();
      },
      end: endSession,
      quit: () => app.go('top'),
    });
    overlay.replaceChildren(el);
    overlay.hidden = false;
    resumeBtn.focus();
    overlayMain = resumeBtn;
  }

  // ---------- キーボード操作（PC） ----------
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const active = document.activeElement as HTMLElement | null;
    const onButton = active?.tagName === 'BUTTON';

    if (k === 'Escape') {
      e.preventDefault();
      if (state === 'paused') overlayMain?.click();
      else onStop();
      return;
    }
    if (state === 'result') {
      if ((k === 'Enter' || k === ' ') && !(onButton && overlay.contains(active))) {
        e.preventDefault();
        overlayMain?.click();
      } else if (k === 'n') overlayMain?.click();
      else if (k === '1' || k === '2') listenKeys[Number(k) - 1]?.();
      return;
    }
    if (state !== 'playing') return;
    // つまみにフォーカスがあるときの矢印キーは、つまみ自身に任せる
    if (active?.tagName === 'INPUT' && /^(Arrow|Page|Home|End)/.test(e.key)) return;
    if (onButton && (k === 'Enter' || k === ' ')) return;

    const x = filters[selected];
    const dir = k === 'ArrowRight' || k === 'ArrowUp' ? 1 : -1;
    const band = ['1', '2', '3', '4'].indexOf(k);
    if (band >= 0) select(band);
    else if (k === 'ArrowLeft' || k === 'ArrowRight') setFilter(selected, { freq: x.freq * 2 ** ((dir * (e.shiftKey ? 8 : 1)) / 24) });
    else if (k === 'ArrowUp' || k === 'ArrowDown') setFilter(selected, { gain: x.gain + dir * (e.shiftKey ? 3 : 0.5) });
    else if (k === 'z' || k === 'x') stepQ(selected, k === 'x' ? 1 : -1);
    else if (k === '0') setFilter(selected, { gain: 0, q: PEQ_Q_DEFAULT });
    else if (k === ' ') flatBtn.click();
    else if (k === 'Enter') decide();
    else if (k === 'h') onHint();
    else if (k === 'm') meter.toggle();
    else if (k === 'g') finish('gaveup');
    else return;
    e.preventDefault();
  };
  const onVisibility = () => {
    if (document.hidden) onStop();
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVisibility);

  const timer = window.setInterval(() => {
    if (running && header.tick(elapsed()) && state === 'playing') finish('timeout');
  }, 200);

  graph.select(selected);
  startQuestion();

  return () => {
    window.clearInterval(timer);
    window.clearTimeout(resultTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisibility);
    graph.destroy();
    resultGraph?.destroy();
    app.audio.stopAll();
    app.audio.setBedEq([]);
  };
};
