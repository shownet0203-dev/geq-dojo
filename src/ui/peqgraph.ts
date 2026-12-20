import { PEQ_FREQ_MAX, PEQ_FREQ_MIN, PEQ_GAIN_MAX, PEQ_GAIN_MIN, peqResponseDb, type PeqFilter } from '../peq';

const NS = 'http://www.w3.org/2000/svg';
const GRAB_PX = 36; // この距離以内なら、押した所に近いポイントを掴む
const FREQ_LINES = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
const GAIN_LINES = [12, 6, 0, -6, -12, -18];
const OCTAVES = Math.log2(PEQ_FREQ_MAX / PEQ_FREQ_MIN);

function svg(tag: string, attrs: Record<string, string | number> = {}, text?: string): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

export interface PeqGraphEvents {
  onSelect(i: number): void;
  onMove(i: number, freq: number, gain: number): void;
  onReset(i: number): void;
  onQ(i: number, steps: number): void;
}

/** PEQ の特性グラフ。events を渡すとポイントをドラッグできる */
export function createPeqGraph(filters: PeqFilter[], events?: PeqGraphEvents) {
  const el = svg('svg', { class: events ? 'peq-graph' : 'peq-graph static', 'aria-hidden': 'true' }) as SVGSVGElement;
  const grid = svg('g', { class: 'peq-grid' });
  const marks = svg('g');
  const fill = svg('path', { class: 'peq-fill' });
  const single = svg('path', { class: 'peq-single' });
  const line = svg('path', { class: 'peq-line' });
  const nodes = filters.map((_, i) => {
    const g = svg('g', { class: `peq-node band-${i}` });
    g.append(svg('circle', { r: events ? 13 : 9 }), svg('text', { dy: '0.35em' }, String(i + 1)));
    return g;
  });
  el.append(grid, marks, fill, single, line, ...nodes);

  let W = 0;
  let H = 0;
  let selected = 0;
  let correct: number[] = [];
  let enabled = true;

  const xOf = (f: number) => (Math.log2(f / PEQ_FREQ_MIN) / OCTAVES) * W;
  const yOf = (g: number) => ((PEQ_GAIN_MAX - g) / (PEQ_GAIN_MAX - PEQ_GAIN_MIN)) * H;
  const freqAt = (x: number) => PEQ_FREQ_MIN * 2 ** ((x / W) * OCTAVES);
  const gainAt = (y: number) => PEQ_GAIN_MAX - (y / H) * (PEQ_GAIN_MAX - PEQ_GAIN_MIN);

  const curve = (fs: PeqFilter[]) => {
    // 細い Q の谷底を取りこぼさないよう、各フィルターの中心も計算点に含める
    const xs = Array.from({ length: Math.floor(W / 2) + 1 }, (_, i) => i * 2);
    xs.push(...fs.filter((x) => x.gain !== 0).map((x) => xOf(x.freq)));
    xs.sort((a, b) => a - b);
    return xs.map((x) => `${x.toFixed(1)},${yOf(peqResponseDb(freqAt(x), fs)).toFixed(1)}`).join(' L');
  };

  function renderGrid() {
    grid.replaceChildren();
    for (const f of FREQ_LINES) {
      const x = xOf(f);
      grid.append(svg('line', { x1: x, x2: x, y1: 0, y2: H }), svg('text', { x: x + 4, y: H - 6 }, f >= 1000 ? `${f / 1000}k` : String(f)));
    }
    for (const g of GAIN_LINES) {
      const y = yOf(g);
      grid.append(svg('line', { x1: 0, x2: W, y1: y, y2: y, class: g === 0 ? 'zero' : '' }));
      if (g > PEQ_GAIN_MIN && g < PEQ_GAIN_MAX) grid.append(svg('text', { x: 4, y: y - 4 }, g > 0 ? `+${g}` : String(g)));
    }
  }

  function render() {
    if (!W || !H) return;
    const d = curve(filters);
    line.setAttribute('d', `M${d}`);
    fill.setAttribute('d', `M0,${yOf(0)} L${d} L${W},${yOf(0)} Z`);
    single.setAttribute('d', events && filters[selected].gain !== 0 ? `M${curve([filters[selected]])}` : '');
    single.setAttribute('class', `peq-single band-${selected}`);
    nodes.forEach((n, i) => {
      n.setAttribute('transform', `translate(${xOf(filters[i].freq).toFixed(1)},${yOf(filters[i].gain).toFixed(1)})`);
      n.classList.toggle('selected', !!events && i === selected);
      n.classList.toggle('idle', filters[i].gain === 0);
    });
    marks.replaceChildren(...correct.map((f) => svg('line', { class: 'peq-correct', x1: xOf(f), x2: xOf(f), y1: 0, y2: H })));
  }

  const observer = new ResizeObserver(() => {
    W = el.clientWidth;
    H = el.clientHeight;
    if (!W || !H) return;
    el.setAttribute('viewBox', `0 0 ${W} ${H}`);
    renderGrid();
    render();
  });
  observer.observe(el);

  if (events) {
    let drag: { dx: number; dy: number } | null = null;
    let lastTap = { t: 0, i: -1 };
    const point = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const nearest = (p: { x: number; y: number }) => {
      const ds = filters.map((f) => Math.hypot(xOf(f.freq) - p.x, yOf(f.gain) - p.y));
      if (ds[selected] <= 16) return selected; // 重なっているときは選択中のポイントを優先
      const i = ds.indexOf(Math.min(...ds));
      return ds[i] <= GRAB_PX ? i : -1;
    };
    el.addEventListener('pointerdown', (e) => {
      if (!enabled || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      el.setPointerCapture(e.pointerId);
      const p = point(e);
      const i = nearest(p);
      if (i >= 0) {
        // すばやく 2 回押したらそのバンドを 0dB に戻す
        if (lastTap.i === i && e.timeStamp - lastTap.t < 350) {
          lastTap = { t: 0, i: -1 };
          events.onReset(i);
          return;
        }
        lastTap = { t: e.timeStamp, i };
        events.onSelect(i);
        drag = { dx: xOf(filters[i].freq) - p.x, dy: yOf(filters[i].gain) - p.y };
      } else {
        // 何もない所を押したら、選択中のポイントをそこへ動かす
        drag = { dx: 0, dy: 0 };
        events.onMove(selected, freqAt(p.x), gainAt(p.y));
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || !enabled || !e.isPrimary) return;
      const p = point(e);
      events.onMove(selected, freqAt(p.x + drag.dx), gainAt(p.y + drag.dy));
    });
    const end = () => (drag = null);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener(
      'wheel',
      (e) => {
        if (!enabled || !e.deltaY) return;
        e.preventDefault();
        events.onQ(selected, e.deltaY < 0 ? 1 : -1);
      },
      { passive: false },
    );
  }

  return {
    el,
    render,
    select(i: number) {
      selected = i;
      render();
    },
    /** 正解の周波数に線を引く */
    setCorrect(fs: number[]) {
      correct = fs;
      render();
    },
    setEnabled(v: boolean) {
      enabled = v;
    },
    destroy: () => observer.disconnect(),
  };
}
