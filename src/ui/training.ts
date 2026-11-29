import type { Screen, SummaryData } from '../app';
import { bandsFor, freqLabel, octaveStepThirds, qFor, REGION_LABEL, regionOf } from '../bands';
import { effectiveThreshold, eqResponseDb, howlLevel } from '../eq';
import { formatOctaves, generateSession, isPlayable, type QuestionResult } from '../game';
import { assignAnswers, centsError, countOverCuts, scoreQuestion, targetDistance, type EndKind, type TargetOutcome } from '../scoring';
import { settingChips } from './common';
import { h, icon, ICONS } from './dom';
import { createFader } from './fader';

const LED_COUNT = 32;

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** ずらし出題のとき、実際の周波数を「1.72k」のように表示する */
const exactLabel = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(2)}k` : `${Math.round(f)}`);

export const trainingScreen: Screen = (app, root) => {
  const s = { ...app.store.settings };
  // 出題しない帯域（50Hz 以下・16kHz 以上）はトレーニング画面に出さない。
  // この画面の中のバンド番号は表示しているバンドだけで数え、記録するときに全バンドの番号に直す
  const allCenters = bandsFor(s.bands);
  const centers = allCenters.filter(isPlayable);
  const bandOffset = allCenters.findIndex(isPlayable);
  const q = qFor(s.bands);
  const endless = s.count === 0;
  // 無制限モードは 50 問ずつ出題を足していく
  const makeQuestions = (count: number) => generateSession(centers, { range: s.range, count, bands: s.bands, offset: s.offset, dual: s.dual });
  const questions = makeQuestions(endless ? 50 : s.count);
  const gains = centers.map(() => 0);
  const results: QuestionResult[] = [];
  const tap = s.answerMode === 'tap';
  const defaultMsg = tap
    ? s.dual
      ? '2か所でハウリング中。鳴っている帯域を2つタップ'
      : '鳴っている帯域のフェーダーをタップ'
    : s.dual
      ? '2か所でハウリング中。両方止めよう'
      : 'フェーダーを下げてハウリングを止めよう';
  // タップ回答: 正解するまで続ける。taps は押した順の全記録、found は当てたバンド、wrong は外したバンド
  let taps: number[] = [];
  let found: number[] = [];
  let wrong: number[] = [];

  let qi = 0;
  let state: 'playing' | 'paused' | 'result' = 'playing';
  let hintUsed = false;
  let total = 0;
  let acc = 0; // 一時停止までの経過秒
  let runStart = 0;
  let running = false;
  let thresholds: number[] = []; // ハウリングごとの実効的な判定量

  const elapsed = () => acc + (running ? (performance.now() - runStart) / 1000 : 0);
  const current = () => questions[qi];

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
  const msgEl = h('span', { class: 'meter-msg' }, defaultMsg);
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
    createFader(
      freqLabel(f),
      (v) => {
        gains[i] = v;
        onGainChange();
      },
      tap ? () => onTap(i) : undefined,
    ),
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
    // フェーダーが画面に収まらないときはミニマップを出す
    main.classList.toggle('is-overflow', fadersWrap.scrollWidth > fadersWrap.clientWidth + 2);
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

  // キーボードで選んでいるバンド（最初は真ん中）
  let cursor = Math.floor(faders.length / 2);
  function focusCursor() {
    faders[cursor].track.focus({ preventScroll: true });
    faders[cursor].el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  const panel = h(
    'div',
    { class: 'geq-panel' },
    h('div', { class: 'scale mono', 'aria-hidden': 'true' }, ...['+12', '+6', '0', '-6', '-12'].map((t) => h('span', null, t))),
    fadersWrap,
  );

  // ---------- タップ回答 ----------
  // フェーダーと同じ画面で、バンドをタップすると回答。正解するまで次の問題に進まない。
  // 当てたバンドは判定量だけ下がった表示（緑）、外したバンドは赤くする
  function renderKeys(correct: number[] = []) {
    faders.forEach((f, i) => {
      const hit = found.includes(i);
      f.setValue(hit ? -s.threshold : 0);
      f.el.classList.toggle('correct', hit || correct.includes(i));
      f.el.classList.toggle('wrong', wrong.includes(i));
      f.track.setAttribute('aria-pressed', String(hit));
      f.setDisabled(state !== 'playing');
    });
    renderMinimap();
  }
  function onTap(i: number) {
    if (state !== 'playing' || found.includes(i) || wrong.includes(i)) return;
    taps.push(i);
    const targets = current().indices;
    if (targets.includes(i)) {
      found.push(i);
      // 当たったハウリングだけ止める
      app.audio.setHowlLevel(0, targets.indexOf(i));
    } else {
      wrong.push(i);
    }
    renderKeys();
    if (found.length >= targets.length) {
      finish('solved');
      return;
    }
    const left = targets.length - found.length;
    const missText = wrong.length ? `はずれ ${wrong.length}回。` : '';
    msgEl.textContent = targets.length > 1 && found.length ? `${missText}あと${left}か所！` : wrong.length ? `${missText}もう一度！` : defaultMsg;
    if (wrong.includes(i)) {
      faders[i].el.classList.remove('shake');
      void faders[i].el.offsetWidth;
      faders[i].el.classList.add('shake');
    }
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
    tap ? null : flatBtn,
    h(
      'span',
      { class: 'kbd-help kbd-only muted small' },
      tap
        ? '←→ バンド選択　Enter 回答　H ヒント　G ギブアップ　Esc 一時停止'
        : '←→ バンド選択　↑↓ 上げ下げ（Shift で 3dB）　0 リセット　Space フラット　H ヒント　G ギブアップ　Esc 一時停止',
    ),
  );

  const overlay = h('div', { class: 'overlay', hidden: true });
  const rotateHint = h('p', { class: 'rotate-hint' }, 'スマホは横向きにすると操作しやすくなります');

  const main = h(
    'main',
    { class: `screen training size-${s.faderSize} answer-${s.answerMode}${s.faderSize === 'auto' ? '' : ' sized'}` },
    rotateHint,
    header,
    meter,
    minimap,
    panel,
    footer,
  );
  root.append(main, overlay);

  // ---------- 進行 ----------
  function updateHeader() {
    qLabel.textContent = endless ? `Q${qi + 1}` : `Q${qi + 1} / ${questions.length}`;
    progressFill.style.width = `${(qi / questions.length) * 100}%`;
    progressFill.parentElement!.hidden = endless;
    scoreEl.textContent = String(total);
  }

  function startSound() {
    app.audio.startHowls(current().freqs);
    void app.audio.startBed(s.source).then((ok) => {
      if (!ok && state === 'playing') msgEl.textContent = '背景音を読み込めませんでした（ハウリングのみで続行）';
    });
  }

  function startQuestion() {
    taps = [];
    found = [];
    wrong = [];
    gains.fill(0);
    faders.forEach((f) => {
      f.setValue(0);
      f.setDisabled(false);
    });
    const cq = current();
    thresholds = cq.freqs.map((f, k) => effectiveThreshold(f, centers[cq.indices[k]], s.threshold, q));
    hintUsed = false;
    hintBtn.disabled = false;
    giveUpBtn.disabled = false;
    flatBtn.disabled = false;
    msgEl.textContent = defaultMsg;
    acc = 0;
    runStart = performance.now();
    running = true;
    state = 'playing';
    if (tap) renderKeys();
    updateHeader();
    startSound();
    onGainChange();
  }

  /** ハウリングごとに、止まっているかどうかと強さを計算する */
  function howlStates() {
    const cq = current();
    return cq.freqs.map((f, k) => {
      const eqDb = eqResponseDb(f, centers, gains, q);
      return { level: howlLevel(eqDb, thresholds[k]), stopped: eqDb <= -thresholds[k] + 0.01 };
    });
  }

  function onGainChange() {
    renderMinimap();
    if (state !== 'playing') return;
    const st = howlStates();
    st.forEach((x, k) => app.audio.setHowlLevel(x.level, k));
    renderMeter(Math.max(...st.map((x) => x.level)));
    const remaining = st.filter((x) => !x.stopped).length;
    if (remaining === 0) finish('solved');
    else if (s.dual && !hintUsed) msgEl.textContent = remaining === 1 ? 'あと1か所！' : defaultMsg;
  }

  function onHint() {
    if (state !== 'playing' || hintUsed) return;
    hintUsed = true;
    hintBtn.disabled = true;
    const st = howlStates();
    const cq = current();
    const k = st.findIndex((x) => !x.stopped);
    msgEl.textContent = `ヒント：${s.dual ? '残りの1つは' : ''}${REGION_LABEL[regionOf(centers[cq.indices[Math.max(0, k)]])]}のどこかです`;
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
    if (tap) renderKeys(current().indices);

    const cq = current();
    // タップ回答では、選んだバンドを大きくカットしたものとみなして同じ方法で割り当てる
    // （タップ回答では、最初に押したバンド＝最初の答えで誤差を評価する）
    const firstTaps = taps.slice(0, cq.indices.length);
    const answerGains = tap ? centers.map((_, i) => (firstTaps.includes(i) ? -12 : 0)) : gains;
    const answers = kind === 'gaveup' ? cq.indices.map(() => null) : assignAnswers(answerGains, cq.indices);
    const targets: TargetOutcome[] = cq.indices.map((c, k) => ({ correctIndex: c, answerIndex: answers[k], freq: cq.freqs[k] }));
    const outcome = { kind, targets, timeSec: acc, hintUsed, overCuts: countOverCuts(answerGains, answers), misses: tap ? wrong.length : 0 };
    const score = scoreQuestion(outcome, s.timeLimit || 30);
    const result: QuestionResult = { ...outcome, score };
    results.push({
      ...result,
      targets: result.targets.map((t) => ({
        ...t,
        correctIndex: t.correctIndex + bandOffset,
        answerIndex: t.answerIndex === null ? null : t.answerIndex + bandOffset,
      })),
    });
    total += score.total;
    updateHeader();
    msgEl.textContent = kind === 'solved' ? 'ハウリングが止まりました！' : kind === 'timeout' ? '時間切れ' : 'ギブアップ';
    if (tap && kind === 'solved') {
      // タップ回答は正解したらそのまま次の問題へ（結果はメーターの横に短く表示）
      msgEl.textContent = `正解！ ${freqLabel(centers[cq.indices[0]])}${cq.indices.length > 1 ? ` / ${freqLabel(centers[cq.indices[1]])}` : ''}Hz　+${score.total}点`;
      window.setTimeout(() => state === 'result' && goNext(), 1000);
    } else {
      window.setTimeout(() => showResult(result), kind === 'solved' ? 700 : 250);
    }
  }

  function verdict(r: QuestionResult): { text: string; sub: string; cls: string } {
    if (r.kind === 'gaveup') return { text: 'ギブアップ', sub: '正解を確認しましょう', cls: 'miss' };
    const d = r.score.distance;
    const tail = r.kind === 'timeout' ? '（時間切れ・得点半分）' : '';
    const dists = r.targets.map(targetDistance);
    if (dists.every((x) => x === null)) return { text: r.kind === 'timeout' ? '時間切れ' : 'はずれ', sub: 'カットしたバンドがありません', cls: 'miss' };
    if (r.targets.length > 1) {
      const hits = dists.filter((x) => x === 0).length;
      if (hits === 2) return { text: 'ぴったり！', sub: `2か所とも正解です${tail}`, cls: 'perfect' };
      return { text: hits === 1 ? 'あと1か所' : 'おしい', sub: `${hits}か所正解${tail}`, cls: d !== null && d <= 2 ? 'near' : 'miss' };
    }
    if (d === 0) return { text: 'ぴったり！', sub: `正解のバンドです${tail}`, cls: 'perfect' };
    if (d === 1) return { text: 'おしい！', sub: `となりのバンドでした${tail}`, cls: 'near' };
    if (d === 2) return { text: 'あと少し', sub: `2つ隣のバンドでした${tail}`, cls: 'near' };
    return { text: 'はずれ', sub: `${d}バンド離れていました${tail}`, cls: 'miss' };
  }

  function targetBlock(t: TargetOutcome, label: string | null): HTMLElement[] {
    const cf = centers[t.correctIndex];
    const af = t.answerIndex !== null ? centers[t.answerIndex] : null;
    const exact = s.offset ? h('span', { class: 'tiny muted' }, `実際は ${exactLabel(t.freq)}Hz`) : null;
    const rows: HTMLElement[] = [];
    if (label) rows.push(h('span', { class: 'tiny muted target-label' }, label));
    rows.push(
      h(
        'div',
        { class: 'two-col' },
        h(
          'div',
          { class: 'freq-box' },
          h('span', { class: 'tiny muted' }, '正解'),
          h('span', { class: 'mono freq ok' }, freqLabel(cf), h('small', null, 'Hz')),
          exact,
          h('button', { type: 'button', class: 'listen-btn ok', onclick: () => app.audio.playTone(t.freq) }, icon(ICONS.play, 12), '聴く'),
        ),
        h(
          'div',
          { class: 'freq-box' },
          h('span', { class: 'tiny muted' }, tap ? 'あなたの回答' : 'あなたのカット'),
          h('span', { class: 'mono freq' }, af !== null ? freqLabel(af) : '—', af !== null ? h('small', null, 'Hz') : null),
          af !== null && t.answerIndex !== null
            ? h('span', { class: 'tiny muted' }, `誤差 ${formatOctaves(t.answerIndex - t.correctIndex, octaveStepThirds(s.bands))} oct（${centsError(af, t.freq)} cent）`)
            : null,
          h('button', { type: 'button', class: 'listen-btn', disabled: af === null, onclick: () => af !== null && app.audio.playTone(af) }, icon(ICONS.play, 12), '聴く'),
        ),
      ),
    );
    return rows;
  }

  function showResult(r: QuestionResult) {
    const v = verdict(r);
    const isLast = !endless && qi >= questions.length - 1;
    const corrects = r.targets.map((t) => t.correctIndex);
    const answers = r.targets.map((t) => t.answerIndex);

    const from = Math.max(0, Math.min(...corrects) - 3);
    const to = Math.min(centers.length - 1, Math.max(...corrects) + 3);
    const strip = [];
    for (let i = from; i <= to; i++) {
      const cls = corrects.includes(i) ? 'strip-cell correct' : answers.includes(i) ? 'strip-cell answer' : 'strip-cell';
      strip.push(h('div', { class: 'strip-item' }, h('div', { class: cls }), h('span', { class: 'mono tiny muted' }, freqLabel(centers[i]))));
    }

    const sc = r.score;
    const parts = [`${sc.base}`];
    if (sc.timeBonus) parts.push(`＋ 時間 ${sc.timeBonus}`);
    if (sc.hintPenalty) parts.push(`− ヒント ${sc.hintPenalty}`);
    if (sc.overCutPenalty) parts.push(`− 余計なカット ${sc.overCutPenalty}`);
    if (sc.missPenalty) parts.push(`− はずれ ${r.misses}回 ${sc.missPenalty}`);
    const rows: [string, string][] = [
      ['所要時間', `${r.timeSec.toFixed(1)} 秒`],
      ['得点', `${parts.join(' ')} ＝ ${sc.total}`],
    ];

    const nextBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn primary big',
        onclick: () => goNext(),
      },
      isLast ? '結果を見る' : '次の問題へ',
    );

    const multi = r.targets.length > 1;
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
        h('div', { class: 'strip', 'aria-hidden': 'true' }, ...strip),
        h(
          'dl',
          { class: 'result-dl' },
          ...rows.flatMap(([k, val]) => [h('dt', null, k), h('dd', { class: 'mono' }, val)]),
        ),
        h('p', { class: 'kbd-only tiny muted center' }, 'Enter 次へ　1 正解の音　2 選んだ帯域の音'),
        nextBtn,
        endless
          ? h(
              'button',
              { type: 'button', class: 'btn secondary', onclick: () => { app.audio.stopTones(); endSession(); } },
              `ここで終了して結果を見る（${results.length}問）`,
            )
          : null,
      ),
    );
    overlay.hidden = false;
    nextBtn.focus();
    overlayNext = nextBtn;
    const t0 = r.targets[0];
    listenKeys = [() => app.audio.playTone(t0.freq), () => t0.answerIndex !== null && app.audio.playTone(centers[t0.answerIndex])];
  }

  function goNext() {
    app.audio.stopTones();
    overlay.hidden = true;
    if (!endless && qi >= questions.length - 1) {
      endSession();
    } else {
      qi++;
      if (endless && qi >= questions.length) questions.push(...makeQuestions(50));
      startQuestion();
    }
  }

  function endSession() {
    const data: SummaryData = { results, settings: s };
    app.go('summary', data);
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
          startSound();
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
        results.length
          ? h('button', { type: 'button', class: 'btn secondary', onclick: () => endSession() }, `ここで終了して結果を見る（${results.length}問）`)
          : null,
        h('button', { type: 'button', class: 'btn secondary', onclick: () => app.go('top') }, '記録せずにトップへ'),
      ),
    );
    overlay.hidden = false;
    resumeBtn.focus();
    pauseResume = resumeBtn;
  }

  function onStop() {
    if (state === 'playing') pause();
    else app.audio.stopAll();
  }

  // ---------- キーボード操作（PC） ----------
  let overlayNext: HTMLButtonElement | null = null;
  let pauseResume: HTMLButtonElement | null = null;
  let listenKeys: (() => void)[] = [];

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const active = document.activeElement as HTMLElement | null;

    if (k === 'Escape') {
      e.preventDefault();
      if (state === 'paused') pauseResume?.click();
      else onStop();
      return;
    }
    if (state === 'result') {
      const onButton = active?.tagName === 'BUTTON' && overlay.contains(active);
      if ((k === 'Enter' || k === ' ') && !onButton) {
        e.preventDefault();
        overlayNext?.click();
      } else if (k === 'n') overlayNext?.click();
      else if (k === '1') listenKeys[0]?.();
      else if (k === '2') listenKeys[1]?.();
      return;
    }
    if (state !== 'playing') return;

    const onTrack = faders.findIndex((f) => f.track === active);
    if (onTrack >= 0) cursor = onTrack;

    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault();
      cursor = Math.min(faders.length - 1, Math.max(0, cursor + (k === 'ArrowRight' ? 1 : -1)));
      focusCursor();
      return;
    }
    const faderKeys = tap ? ['Enter', ' '] : ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', '0'];
    if (faderKeys.includes(k)) {
      // フェーダーにフォーカスがあるときはフェーダー自身が処理する。ボタン上の Enter / Space もそのまま
      if (onTrack >= 0 || active?.tagName === 'BUTTON') return;
      e.preventDefault();
      focusCursor();
      faders[cursor].track.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, shiftKey: e.shiftKey }));
      return;
    }
    if (k === 'h') onHint();
    else if (k === 'g') finish('gaveup');
    else if (k === ' ' && !tap && active?.tagName !== 'BUTTON') {
      e.preventDefault();
      flatBtn.click();
    }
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
