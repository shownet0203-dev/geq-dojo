import type { PracticeData, Screen } from '../app';
import { bandCharacter, bandsFor, freqLabel, REGION_LABEL, regionOf, type BandCount } from '../bands';
import { backHeader, speakerAssistToggle } from './common';
import { h, icon, ICONS } from './dom';

type Mode = 'howl' | 'pure';

/** 練習モード: バンドをタップしてその周波数を聴く。採点も時間制限もなし */
export const practiceScreen: Screen = (app, root, raw) => {
  const data = (raw ?? {}) as PracticeData;
  const s = app.store.settings;
  let bands: BandCount = data.bands ?? s.bands;
  let highlight = new Set(data.highlight ?? []);
  let mode: Mode = 'howl';
  let playing: number | null = null; // 再生中の周波数

  const readout = h('div', { class: 'panel practice-readout', 'aria-live': 'polite' });
  const grid = h('div', { class: 'practice-grid' });
  const modeSeg = h('div', { class: 'segment' });
  const bandSeg = h('div', { class: 'segment' });

  function stop() {
    app.audio.stopAll();
    playing = null;
    render();
  }

  function play(f: number) {
    if (playing === f) {
      stop();
      return;
    }
    if (mode === 'howl') {
      app.audio.stopTones();
      app.audio.startHowl(f);
    } else {
      app.audio.stopHowl(0.05);
      app.audio.startTone(f);
    }
    playing = f;
    render();
  }

  function seg<T>(el: HTMLElement, opts: { value: T; label: string }[], current: T, pick: (v: T) => void) {
    el.replaceChildren(
      ...opts.map((o) =>
        h(
          'button',
          { type: 'button', class: o.value === current ? 'seg on' : 'seg', 'aria-pressed': String(o.value === current), onclick: () => pick(o.value) },
          o.label,
        ),
      ),
    );
  }

  function render() {
    seg(modeSeg, [{ value: 'howl' as Mode, label: 'ハウリング版' }, { value: 'pure' as Mode, label: '純音版' }], mode, (v) => {
      mode = v;
      const f = playing;
      stop();
      if (f !== null) play(f);
    });
    seg(bandSeg, [{ value: 15 as BandCount, label: '15バンド' }, { value: 31 as BandCount, label: '31バンド' }], bands, (v) => {
      if (v === bands) return;
      bands = v;
      highlight = new Set(); // インデックスがずれるので強調は解除
      stop();
    });

    if (playing === null) {
      readout.replaceChildren(
        h('span', { class: 'howl-dot' }),
        h('span', { class: 'muted' }, 'バンドをタップすると、その中心周波数の音が鳴ります（もう一度タップで停止）'),
      );
    } else {
      readout.replaceChildren(
        h('span', { class: 'howl-dot on ok' }),
        h('span', { class: 'mono practice-freq' }, freqLabel(playing), h('small', null, 'Hz')),
        h(
          'span',
          { class: 'practice-desc' },
          h('b', null, REGION_LABEL[regionOf(playing)]),
          h('span', { class: 'muted small' }, bandCharacter(playing)),
        ),
      );
    }

    const centers = bandsFor(bands);
    grid.style.setProperty('--cols', bands === 31 ? '16' : '15');
    grid.replaceChildren(
      ...centers.map((f, i) =>
        h(
          'button',
          {
            type: 'button',
            class: ['band-key', playing === f ? 'on' : '', highlight.has(i) ? 'weak' : ''].join(' '),
            'aria-pressed': String(playing === f),
            'aria-label': `${freqLabel(f)}Hz${highlight.has(i) ? '（苦手）' : ''}`,
            onclick: () => play(f),
          },
          h('span', { class: 'mono' }, freqLabel(f)),
          highlight.has(i) ? h('small', null, '苦手') : null,
        ),
      ),
    );
  }

  const slider = h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(s.volume * 100)), 'aria-label': 'アプリ内音量' }) as HTMLInputElement;
  slider.addEventListener('input', () => {
    s.volume = Number(slider.value) / 100;
    app.audio.setVolume(s.volume);
  });
  slider.addEventListener('change', () => app.save());

  root.append(
    h(
      'main',
      { class: 'screen practice' },
      h(
        'div',
        { class: 'practice-top' },
        backHeader('練習モード', () => app.go('top')),
        h('div', { class: 'practice-controls' }, modeSeg, bandSeg),
        h('button', { type: 'button', class: 'btn danger stop-btn', onclick: stop }, icon(ICONS.stop, 14), '停止'),
      ),
      readout,
      highlight.size ? h('p', { class: 'muted small' }, '直前のセッションで外した帯域に「苦手」の印を付けています。') : null,
      grid,
      h(
        'div',
        { class: 'practice-volume' },
        h('label', { class: 'stack-s grow' }, h('span', { class: 'muted small' }, 'アプリ内音量'), slider),
        h(
          'div',
          { class: 'toggle-list grow' },
          speakerAssistToggle(app, () => {
            // 鳴っている音に補正の切り替えを反映する
            const f = playing;
            if (f === null) return;
            playing = null;
            play(f);
          }),
        ),
        h('p', { class: 'notice-line' }, icon(ICONS.warn, 16), h('span', null, '音量に注意して、ヘッドホンでは時々休憩してください。')),
      ),
    ),
  );
  render();

  const onVisibility = () => document.hidden && stop();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    app.audio.stopAll();
  };
};
