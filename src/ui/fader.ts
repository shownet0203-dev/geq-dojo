import { h } from './dom';

export type FaderMode = 'slide' | 'button';

export interface Fader {
  el: HTMLElement;
  track: HTMLElement;
  setValue(v: number): void;
  setDisabled(d: boolean): void;
}

const MIN = -12;
const MAX = 12;
const STEP = 0.5;
/** ボタンモードで 1 回押したときの変化量。判定カット量（3 の倍数）にちょうど届く刻み */
export const BUTTON_STEP = 1.5;

const clamp = (v: number) => Math.min(MAX, Math.max(MIN, Math.round(v / STEP) * STEP));
const fmt = (v: number) => (v === 0 ? '0' : v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));

/**
 * 押している間、繰り返し実行するボタン（長押しで連続して上げ下げ）。
 * マウス・タッチは pointerdown で即反応し、キーボード（Enter / Space）は click で 1 回ずつ。
 */
function repeatButton(btn: HTMLButtonElement, fn: () => void, isDisabled: () => boolean) {
  let delay = 0;
  let interval = 0;
  const stop = () => {
    window.clearTimeout(delay);
    window.clearInterval(interval);
  };
  btn.addEventListener('pointerdown', (e) => {
    if (isDisabled()) return;
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    fn();
    delay = window.setTimeout(() => (interval = window.setInterval(fn, 110)), 400);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) btn.addEventListener(ev, stop);
  btn.addEventListener('click', (e) => {
    if (e.detail === 0 && !isDisabled()) fn(); // キーボード操作のときだけ
  });
}

/**
 * 縦フェーダー。
 * - スライドモード: つまみを掴むと相対ドラッグ、溝をタップするとその位置へ移動
 * - ボタンモード: ▲▼ ボタンで 1.5dB ずつ（長押しで連続）
 * どちらもキーボード（↑↓ 0.5dB、PageUp/PageDown 3dB、Home で 0dB）とダブルクリックで 0dB に対応。
 */
export function createFader(label: string, onChange: (v: number) => void, mode: FaderMode = 'slide'): Fader {
  let value = 0;
  let disabled = false;

  const valEl = h('span', { class: 'fader-val' }, '0');
  const fill = h('div', { class: 'fader-fill' });
  const knob = h('div', { class: 'fader-knob' }, h('div', { class: 'fader-knob-line' }));
  const track = h(
    'div',
    {
      class: 'fader-track',
      role: 'slider',
      tabindex: '0',
      'aria-label': `${label}Hz`,
      'aria-orientation': 'vertical',
      'aria-valuemin': String(MIN),
      'aria-valuemax': String(MAX),
      'aria-valuenow': '0',
      'aria-valuetext': '0 dB',
    },
    h('div', { class: 'fader-zero' }),
    h('div', { class: 'fader-slot' }),
    fill,
    knob,
  );

  const upBtn = h('button', { type: 'button', class: 'fader-btn', 'aria-label': `${label}Hz を ${BUTTON_STEP}dB 上げる` }, '▲') as HTMLButtonElement;
  const downBtn = h('button', { type: 'button', class: 'fader-btn', 'aria-label': `${label}Hz を ${BUTTON_STEP}dB 下げる` }, '▼') as HTMLButtonElement;

  const el =
    mode === 'button'
      ? h('div', { class: 'fader mode-button' }, valEl, upBtn, track, downBtn, h('span', { class: 'fader-label' }, label))
      : h('div', { class: 'fader' }, valEl, track, h('span', { class: 'fader-label' }, label));

  function render() {
    const pos = ((MAX - value) / (MAX - MIN)) * 100;
    knob.style.top = `${pos}%`;
    fill.style.top = `${Math.min(pos, 50)}%`;
    fill.style.height = `${Math.abs(pos - 50)}%`;
    valEl.textContent = fmt(value);
    el.classList.toggle('is-cut', value < 0);
    el.classList.toggle('is-boost', value > 0);
    track.setAttribute('aria-valuenow', String(value));
    track.setAttribute('aria-valuetext', `${fmt(value)} dB`);
    upBtn.disabled = disabled || value >= MAX;
    downBtn.disabled = disabled || value <= MIN;
  }

  function set(v: number, notify = true) {
    const nv = clamp(v);
    if (nv === value) return;
    value = nv;
    render();
    if (notify) onChange(value);
  }

  if (mode === 'button') {
    repeatButton(upBtn, () => set(value + BUTTON_STEP), () => disabled);
    repeatButton(downBtn, () => set(value - BUTTON_STEP), () => disabled);
  } else {
    const valueAtY = (clientY: number) => {
      const r = track.getBoundingClientRect();
      return MAX - ((clientY - r.top) / r.height) * (MAX - MIN);
    };
    let drag: { startY: number; startValue: number; relative: boolean } | null = null;

    track.addEventListener('pointerdown', (e) => {
      if (disabled) return;
      e.preventDefault();
      track.focus();
      track.setPointerCapture(e.pointerId);
      const relative = e.target === knob || knob.contains(e.target as Node);
      drag = { startY: e.clientY, startValue: value, relative };
      if (!relative) set(valueAtY(e.clientY));
    });
    track.addEventListener('pointermove', (e) => {
      if (!drag || disabled) return;
      if (drag.relative) {
        const r = track.getBoundingClientRect();
        set(drag.startValue - ((e.clientY - drag.startY) / r.height) * (MAX - MIN));
      } else {
        set(valueAtY(e.clientY));
      }
    });
    const end = () => (drag = null);
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
  }

  track.addEventListener('dblclick', () => !disabled && set(0));
  track.addEventListener('keydown', (e) => {
    if (disabled) return;
    const k = e.key;
    let d: number | null = null;
    if (k === 'ArrowUp') d = e.shiftKey ? 3 : STEP;
    else if (k === 'ArrowDown') d = e.shiftKey ? -3 : -STEP;
    else if (k === 'PageUp') d = 3;
    else if (k === 'PageDown') d = -3;
    if (d !== null) {
      e.preventDefault();
      set(value + d);
    } else if (k === 'Home' || k === '0') {
      e.preventDefault();
      set(0);
    }
  });

  render();
  return {
    el,
    track,
    setValue: (v) => set(v, false),
    setDisabled: (d) => {
      disabled = d;
      el.classList.toggle('is-disabled', d);
      render();
    },
  };
}
