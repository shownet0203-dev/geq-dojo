// GEQ / PEQ のトレーニング画面で共通に使う部品
import type { Settings } from '../storage';
import { settingChips } from './common';
import { h, icon, ICONS } from './dom';

const LED_COUNT = 32;

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** 問題番号・進み具合・時間・スコア・停止ボタン */
export function createTrainHeader(s: Settings, onStop: () => void) {
  const endless = s.count === 0;
  const qLabel = h('span', { class: 'mono muted' });
  const progressFill = h('div', { class: 'progress-fill' });
  const timerEl = h('span', { class: 'mono stat-num' }, '0:00');
  const scoreEl = h('span', { class: 'mono stat-num accent' }, '0');
  const el = h(
    'header',
    { class: 'train-header' },
    h('span', { class: 'brand' }, 'GEQ道場'),
    h('div', { class: 'progress-wrap' }, qLabel, h('div', { class: 'progress', hidden: endless }, progressFill)),
    h('div', { class: 'hide-narrow' }, settingChips(s)),
    h(
      'div',
      { class: 'header-right' },
      h('div', { class: 'stat' }, h('span', { class: 'muted tiny' }, s.timeLimit ? '残り時間' : '経過時間'), timerEl),
      h('div', { class: 'stat' }, h('span', { class: 'muted tiny' }, 'スコア'), scoreEl),
      h('button', { type: 'button', class: 'btn danger stop-btn', onclick: onStop }, icon(ICONS.stop, 14), '停止'),
    ),
  );
  return {
    el,
    update(qi: number, total: number) {
      qLabel.textContent = endless ? `Q${qi + 1}` : `Q${qi + 1} / ${s.count}`;
      progressFill.style.width = endless ? '0' : `${(qi / s.count) * 100}%`;
      scoreEl.textContent = String(total);
    },
    /** 経過秒を表示する。制限時間を過ぎていたら true */
    tick(elapsed: number): boolean {
      if (!s.timeLimit) {
        timerEl.textContent = fmtTime(elapsed);
        return false;
      }
      const remain = s.timeLimit - elapsed;
      timerEl.textContent = fmtTime(remain);
      timerEl.classList.toggle('danger-text', remain <= 5);
      return remain <= 0;
    },
  };
}

/** LED 風のハウリングメーターとメッセージ。耳で判断する練習なので、ゲージは普段隠しておき、ボタンで表示する */
export function createMeter(message: string) {
  const leds = Array.from({ length: LED_COUNT }, () => h('div', { class: 'led' }));
  const msgEl = h('span', { class: 'meter-msg' }, message);
  const dot = h('span', { class: 'howl-dot' });
  const label = h('span', { class: 'howl-label' }, 'HOWLING');
  const toggleBtn = h('button', { type: 'button', class: 'meter-toggle', 'aria-pressed': 'false', onclick: () => toggle() }, 'ゲージを見る');
  const el = h(
    'div',
    { class: 'panel meter gauge-off' },
    h('div', { class: 'meter-status' }, dot, label),
    h('div', { class: 'leds', 'aria-hidden': 'true' }, ...leds),
    msgEl,
    toggleBtn,
  );
  function toggle() {
    const off = el.classList.toggle('gauge-off');
    toggleBtn.textContent = off ? 'ゲージを見る' : 'ゲージを隠す';
    toggleBtn.setAttribute('aria-pressed', String(!off));
    toggleBtn.blur(); // 続けてキーボードで操作できるように、ボタンにフォーカスを残さない
  }
  return {
    el,
    msgEl,
    toggle,
    render(level: number, playing: boolean) {
      const lit = Math.round((Math.min(level, 1.3) / 1.3) * LED_COUNT);
      leds.forEach((led, i) => {
        led.className = i >= lit ? 'led' : i >= 24 ? 'led on red' : i >= 15 ? 'led on amber' : 'led on green';
      });
      const active = level > 0.001 && playing;
      dot.classList.toggle('on', active);
      label.textContent = active ? 'HOWLING' : 'STOPPED';
    },
  };
}

/** 一時停止中のカード */
export function createPauseCard(answered: number, on: { resume: () => void; end: () => void; quit: () => void }) {
  const resumeBtn = h('button', { type: 'button', class: 'btn primary big', onclick: on.resume }, '再開する');
  const el = h(
    'div',
    { class: 'result-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '一時停止' },
    h('div', { class: 'result-head' }, h('span', { class: 'verdict' }, '一時停止中'), h('span', { class: 'muted small' }, '音を止めました。再開するとハウリングがフェードインします。')),
    resumeBtn,
    answered ? h('button', { type: 'button', class: 'btn secondary', onclick: on.end }, `ここで終了して結果を見る（${answered}問）`) : null,
    h('button', { type: 'button', class: 'btn secondary', onclick: on.quit }, '記録せずにトップへ'),
  );
  return { el, resumeBtn };
}
