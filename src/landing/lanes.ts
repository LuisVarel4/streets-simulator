/** The two live streets of the landing page: one lane per scenario, and one lane per way of travelling. */
import { SIZE, draw, scene, seeded, still, type Kind } from './art.ts';

// ── Scenarios: the more hours a change costs, the more vehicles share its lane. Each driver only watches the one ahead.
document.querySelectorAll<HTMLCanvasElement>('canvas[data-flow]').forEach((c, n) => {
  const delay = +c.dataset.flow!, load = Math.min(0.74, Math.max(0.12, 0.36 * (1 + delay * 0.034)));
  type V = { kind: Kind; i: number; x: number; v: number; len: number; want: number; y: number };
  let rows: V[][] = [], L = 0, H = 0, ppm = 14;
  scene(c, (w, h) => {
    const rnd = seeded(n * 97 + 5); H = h; ppm = Math.min(14, h / 7.2); L = w + 14 * ppm; rows = [];
    for (let r = 0; r < 2; r++) {
      const row: V[] = []; let used = 0;
      while (used < load * L) {
        const p = rnd(), kind: Kind = p < 0.5 ? 'car' : p < 0.78 ? 'moto' : p < 0.87 ? 'taxi' : p < 0.95 ? 'van' : 'truck', len = SIZE[kind][0] * ppm + 0.35 * ppm;
        row.push({ kind, i: Math.floor(rnd() * 56), x: 0, v: 40, len, want: (105 + rnd() * 45) * (ppm / 14), y: kind === 'moto' ? (rnd() - 0.5) * 0.9 * ppm : 0 }); used += len;
      }
      const gap = (L - used) / row.length; let x = rnd() * 80; for (const v of row) { v.x = x; x += v.len + gap * (0.6 + rnd() * 0.8); }
      const over = x - row[0].x; for (const v of row) v.x *= L / Math.max(L, over); rows.push(row);
    }
    if (still) return; for (let k = 0; k < 400; k++) step(1 / 30); // arrive with the traffic already settled
  }, (g, dt) => {
    step(dt);
    rows.forEach((row, r) => { for (const v of row) { g.save(); g.translate((v.x % L) - 7 * ppm + v.len / 2, H * (r ? 0.73 : 0.27) + v.y); draw(g, v.kind, v.i, ppm); g.restore(); } });
  });
  function step(dt: number) {
    const s0 = 0.75 * ppm, T = 0.75, a = 8 * ppm, b = 12 * ppm;
    for (const row of rows) for (let k = 0; k < row.length; k++) {
      const v = row[k], ahead = row[(k + 1) % row.length], gap = Math.max(1, (((ahead.x - v.x) % L) + L) % L - v.len), want = s0 + Math.max(0, v.v * T + (v.v * (v.v - ahead.v)) / (2 * Math.sqrt(a * b)));
      v.v = Math.max(0, v.v + a * (1 - (v.v / v.want) ** 4 - (want / gap) ** 2) * dt); v.x = (v.x + v.v * dt) % L;
    }
  }
});

// ── A hundred trips: every mark is one of them
const TRIP: Record<string, { kind: Kind; ppm: number; rows: number; speed: number }> = {
  'A pie': { kind: 'person', ppm: 46, rows: 4, speed: 26 }, Masivo: { kind: 'train', ppm: 25, rows: 1, speed: 95 }, TPC: { kind: 'bus', ppm: 27, rows: 1, speed: 58 }, Motocicleta: { kind: 'moto', ppm: 24, rows: 3, speed: 84 },
  'Automóvil': { kind: 'car', ppm: 15.5, rows: 2, speed: 62 }, Otros: { kind: 'van', ppm: 15.5, rows: 2, speed: 56 }, Taxi: { kind: 'taxi', ppm: 17, rows: 1, speed: 66 }, Bicicleta: { kind: 'bike', ppm: 27, rows: 1, speed: 44 },
};
document.querySelectorAll<HTMLCanvasElement>('canvas[data-trips]').forEach((c, n) => {
  const T = TRIP[c.dataset.mode!], count = +c.dataset.trips!, whole = T.kind === 'bus' || T.kind === 'train'; let W = 0, H = 0, ppm = 1, len = 0, cross = 0, up = true;
  type V = { at: number; y: number; v: number; i: number }; let all: V[] = [];
  scene(c, (w, h) => {
    const rnd = seeded(n * 53 + 9); W = w; H = h; up = h > w; cross = up ? w : h; ppm = T.ppm * Math.min(1.12, Math.max(0.4, cross / 160));
    const L = SIZE[T.kind][0] * ppm; if (whole) ppm *= Math.min(1, ((up ? h : w) * 0.86) / L);
    len = (up ? h : w) + SIZE[T.kind][0] * ppm + 10; all = [];
    const marks = whole ? 1 : count, per = Math.ceil(marks / T.rows);
    for (let k = 0; k < marks; k++) { const r = k % T.rows, slot = len / per; all.push({ at: ((k / T.rows | 0) + 0.5 + (r % 2) * 0.45 + (rnd() - 0.5) * (T.kind === 'person' ? 0.5 : 0.18)) * slot, y: ((r + 0.5) / T.rows - 0.5) * cross * (T.rows > 1 ? 0.92 : 0), v: T.speed * (T.kind === 'person' ? 0.75 + rnd() * 0.5 : 1) * Math.min(1, cross / 130), i: Math.floor(rnd() * 56) }); }
  }, (g, dt, t) => {
    for (const v of all) {
      v.at = (v.at + v.v * dt) % len; const s = v.at - (SIZE[T.kind][0] * ppm) / 2;
      g.save(); if (up) g.translate(W / 2 + v.y, H - s), g.rotate(-Math.PI / 2); else g.translate(s, H / 2 + v.y);
      if (T.kind === 'person' && !still) g.rotate(Math.sin(t * 6 + v.i) * 0.12);
      draw(g, T.kind, v.i, ppm, whole ? count : 0); g.restore();
    }
  });
});

// ── The car park: what every thousand residents keep at home
const lot = document.querySelector<HTMLCanvasElement>('canvas[data-lot]');
if (lot) {
  const [motos, cars] = lot.dataset.lot!.split(',').map(Number); type B = { kind: Kind; x: number; y: number; flip: boolean; i: number; when: number };
  let bays: B[] = [], pc = 1, pm = 1, start = still ? -99 : Infinity, lines: number[][] = [];
  const plan = (w: number) => {
    const small = w < 700, bw = small ? 26 : 38, mw = small ? 14.5 : 20, bh = bw * 1.95, mh = mw * 2.35, rnd = seeded(41); pc = bw / 2.55; pm = mw / 1.25; bays = []; lines = [];
    let y = 0, k = 0;
    const put = (n: number, kind: Kind, cw: number, ch: number, aisle: number) => {
      const per = Math.max(1, Math.floor((w + cw) / cw)); let left = n, r = 0;
      const rows = Math.ceil(n / per), each = Math.ceil(n / rows);
      while (left > 0) { const m = Math.min(each, left), x0 = (w - each * cw) / 2; for (let i = 0; i <= m; i++) lines.push([x0 + i * cw, y + 2, x0 + i * cw, y + ch]); for (let i = 0; i < m; i++) bays.push({ kind, x: x0 + (i + 0.5) * cw, y: y + ch / 2 + 2, flip: r % 2 === 0, i: Math.floor(rnd() * 56), when: (k++ % each) * 0.016 + rnd() * 0.5 + r * 0.12 }); left -= m; y += ch + (r % 2 === 0 ? aisle : 5); r++; }
      y += r % 2 ? 6 : aisle;
    };
    put(cars, 'car', bw, bh, small ? 22 : 38); put(motos, 'moto', mw, mh, small ? 16 : 26); return y;
  };
  const fit = () => { const w = lot.clientWidth; if (w) lot.style.height = `${Math.ceil(plan(w))}px`; };
  fit(); new ResizeObserver(fit).observe(lot.parentElement!);
  scene(lot, (w) => { plan(w); }, (g, _dt, t) => {
    if (start === Infinity && lot.getBoundingClientRect().top < innerHeight * 0.8) start = t;
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 2; g.beginPath(); for (const [a, b, c, d] of lines) g.moveTo(a, b), g.lineTo(c, d); g.stroke();
    for (const b of bays) { const f = Math.min(1, Math.max(0, (t - start - b.when) / 0.9)); if (!f) continue; const e = 1 - (1 - f) ** 3; g.save(); g.globalAlpha = Math.min(1, f * 4); g.translate(b.x, b.y + (b.flip ? 1 : -1) * (1 - e) * 46); g.rotate(b.flip ? -Math.PI / 2 : Math.PI / 2); draw(g, b.kind, b.i, b.kind === 'car' ? pc : pm); g.restore(); }
  });
}
