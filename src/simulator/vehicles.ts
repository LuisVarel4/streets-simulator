/**
 * Draws moving vehicles as a MapLibre WebGL layer. Marks are placed where the model puts vehicles
 * (flow × travel time), move at the modelled speed and turn the way the modelled traffic turns.
 */
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapGL } from 'maplibre-gl';
import type { Result, Scenario } from '../sim/engine.ts';
import type { Network, TransitLine } from '../sim/types.ts';
import { metres, type LngLat } from './geometry.ts';

const F = 11; // floats per mark: x y  cos sin  length width  r g b a  outline
const mercX = (lon: number) => (lon + 180) / 360;
const mercY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const VEHICLE = { car: '#2B4570', moto: '#272838', other: '#FFFFFF' };
const KIND = [
  { len: 4.4, wid: 1.9, min: 2.5, color: hex(VEHICLE.car), ring: 0 },
  { len: 2.1, wid: 0.9, min: 1.7, color: hex(VEHICLE.moto), ring: 0 },
  { len: 8.5, wid: 2.5, min: 3.3, color: hex(VEHICLE.other), ring: 1 },
];
const TRAIN = { metro: { len: 67, wid: 3.4, min: 11 }, tram: { len: 39, wid: 2.8, min: 8 }, brt: { len: 18, wid: 2.7, min: 6 }, cable: { len: 3.5, wid: 2.6, min: 3.2 } };

interface Path { x: Float64Array; y: Float64Array; d: Float64Array; len: number }
const makePath = (pts: LngLat[]): Path => {
  const x = Float64Array.from(pts, (p) => mercX(p[0])), y = Float64Array.from(pts, (p) => mercY(p[1])), d = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) d[i] = d[i - 1] + metres(pts[i - 1], pts[i]);
  return { x, y, d, len: Math.max(1, d[pts.length - 1]) };
};
interface Mark { e: number; s: number; seg: number; kind: number; lane: number; life: number; age: number }
interface Train { path: Path; s: number; dir: 1 | -1; seg: number; speed: number; mode: keyof typeof TRAIN; color: number[] }

export class VehicleLayer implements CustomLayerInterface {
  id = 'vehicles'; type = 'custom' as const; renderingMode = '2d' as const;
  playing = true;
  /** vehicles represented by one mark */
  scale = 1;
  onScale: (n: number) => void = () => {};
  private map!: MapGL; private gl!: WebGL2RenderingContext;
  private prog!: WebGLProgram; private vao!: WebGLVertexArrayObject; private buf!: WebGLBuffer;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private paths: Path[] = []; private base: number;
  private flow: Float32Array = new Float32Array(0); private speed: Float32Array = new Float32Array(0);
  private lanes: (l: number) => [number, number] = () => [1, 1];
  private out: Uint32Array[] = []; private head = new Uint32Array(0);
  private pick: number[] = []; private cum: number[] = []; private marks: Mark[] = []; private trains: Train[] = [];
  private mix = [0.4, 0.4]; private perPce = 1; private data = new Float32Array(0); private last = 0; private max: number;
  private net: Network;

  constructor(net: Network, shapes: LngLat[][], max: number) {
    this.net = net; this.max = max; this.paths = shapes.map(makePath); this.base = this.paths.length;
  }

  /** New traffic picture. Marks keep moving; new ones appear where traffic grew. */
  update(r: Result, sc: Scenario) {
    this.paths.length = this.base;
    for (const s of sc.streets) this.paths.push(makePath(s.path));
    const L = this.net.meta.links, E = 2 * (L + sc.streets.length);
    this.flow = r.flow; this.speed = r.speed;
    this.lanes = (l) => (l < L ? sc.lanes[l] ?? [this.net.lanesF[l], this.net.lanesB[l]] : [sc.streets[l - L].lanes, sc.streets[l - L].twoWay ? sc.streets[l - L].lanes : 0]);
    this.head = new Uint32Array(E);
    const out: number[][] = Array.from({ length: this.net.meta.nodes }, () => []);
    for (let l = 0; l < E / 2; l++) {
      const a = l < L ? this.net.linkA[l] : sc.streets[l - L].a, b = l < L ? this.net.linkB[l] : sc.streets[l - L].b;
      this.head[2 * l] = b; this.head[2 * l + 1] = a;
      if (r.flow[2 * l] > 0) out[a].push(2 * l);
      if (r.flow[2 * l + 1] > 0) out[b].push(2 * l + 1);
    }
    this.out = out.map((o) => Uint32Array.from(o));
    const s = r.stats; this.mix = [s.carsNow / s.vehicles, s.motosNow / s.vehicles];
    let pce = 0; for (let e = 0; e < E; e++) if (r.flow[e] && r.speed[e]) pce += (r.flow[e] * this.paths[e >> 1].len) / 1000 / r.speed[e];
    this.perPce = s.vehicles / (pce || 1);
    this.refill();
  }

  setLines(lines: (TransitLine & { headway: number })[]) {
    this.trains = lines.flatMap((l) => {
      const path = makePath(l.path), n = Math.min(l.mode === 'cable' ? 60 : 40, Math.max(2, Math.round((path.len / 1000 / l.speed) * 60 / l.headway)));
      return ([1, -1] as const).flatMap((dir) => Array.from({ length: n }, (_, i) => ({ path, dir, seg: 1, s: ((i + 0.5) / n) * path.len, speed: l.speed, mode: l.mode, color: hex(l.color) })));
    });
  }

  /** Decide which streets on screen get marks, and how many vehicles each mark stands for */
  refill() {
    if (!this.map || !this.flow.length) return;
    const b = this.map.getBounds(), w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth(), px = (e - w) * 0.08, py = (n - s) * 0.08;
    const x0 = mercX(w - px), x1 = mercX(e + px), y0 = mercY(n + py), y1 = mercY(s - py);
    this.pick = []; this.cum = []; let total = 0;
    for (let l = 0; l < this.paths.length; l++) {
      const p = this.paths[l], m = p.x.length >> 1, near = [0, m, p.x.length - 1].some((i) => p.x[i] > x0 && p.x[i] < x1 && p.y[i] > y0 && p.y[i] < y1);
      if (!near) continue;
      for (const d of [2 * l, 2 * l + 1]) if (this.flow[d] > 0 && this.speed[d] > 0) { total += ((this.flow[d] * p.len) / 1000 / this.speed[d]) * this.perPce; this.pick.push(d); this.cum.push(total); }
    }
    // fewer marks at city scale, where they would bury the street colours
    // fewer marks when the whole valley shows, or they would hide the streets' colours
    const z = this.map.getZoom(), room = this.max * (z < 11.8 ? Math.max(0.07, 0.28 - (11.8 - z) * 0.17) : Math.min(1, Math.max(0.28, 0.28 + (z - 12.2) * 0.3)));
    const count = Math.min(Math.round(room), Math.round(total)), scale = Math.max(1, total / Math.max(1, count));
    if (Math.abs(scale - this.scale) > 0.01) (this.scale = scale), this.onScale(scale);
    this.marks.length = Math.min(this.marks.length, count);
    for (const m of this.marks) if (m.e >= this.flow.length || !this.flow[m.e]) this.spawn(m, false);
    while (this.marks.length < count) { const m = { e: 0, s: 0, seg: 1, kind: 0, lane: 0, life: 0, age: 0 }; this.spawn(m, true); this.marks.push(m); }
    this.map.triggerRepaint();
  }

  private spawn(m: Mark, anyAge: boolean) {
    const total = this.cum[this.cum.length - 1];
    if (!total) return;
    const r = Math.random() * total; let a = 0, b = this.cum.length - 1;
    while (a < b) { const k = (a + b) >> 1; this.cum[k] < r ? (a = k + 1) : (b = k); }
    m.e = this.pick[a]; m.s = Math.random() * this.paths[m.e >> 1].len; m.seg = 1;
    const q = Math.random(); m.kind = q < this.mix[0] ? 0 : q < this.mix[0] + this.mix[1] ? 1 : 2;
    m.life = 5 + Math.random() * 9; m.age = anyAge ? Math.random() * m.life : 0; m.lane = Math.random();
  }

  onAdd(map: MapGL, gl: WebGL2RenderingContext) {
    this.map = map; this.gl = gl;
    const sh = (t: number, src: string) => { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); return s; };
    const p = (this.prog = gl.createProgram()!);
    gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es
      layout(location=0) in vec2 q; layout(location=1) in vec2 pos; layout(location=2) in vec2 dir; layout(location=3) in vec2 size; layout(location=4) in vec4 col; layout(location=5) in float ring;
      uniform mat4 m; uniform float px; out vec2 v; out vec2 half_; out vec4 c; out float r;
      void main(){ half_=size*.5/px; vec2 o=q*(size*.5+px); v=o/px; c=col; r=ring; gl_Position=m*vec4(pos+vec2(dir.x*o.x-dir.y*o.y,dir.y*o.x+dir.x*o.y),0.,1.); }`));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; in vec2 v; in vec2 half_; in vec4 c; in float r; out vec4 o;
      void main(){ float k=min(min(half_.x,half_.y),max(1.,half_.y*.45)); vec2 d=abs(v)-half_+k; float s=length(max(d,0.))+min(max(d.x,d.y),0.)-k;
        float a=clamp(.5-s,0.,1.); vec3 rgb=r>.5?mix(c.rgb,vec3(.153,.157,.22),clamp(s+1.6,0.,1.)):c.rgb; if(r>1.5) rgb=mix(c.rgb,vec3(1.),clamp(s+1.9,0.,1.));
        o=vec4(rgb,1.)*a*c.a; }`));
    gl.linkProgram(p);
    this.u = { m: gl.getUniformLocation(p, 'm'), px: gl.getUniformLocation(p, 'px') };
    this.vao = gl.createVertexArray()!; gl.bindVertexArray(this.vao);
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    [[1, 2, 0], [2, 2, 2], [3, 2, 4], [4, 4, 6], [5, 1, 10]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, F * 4, o * 4); gl.vertexAttribDivisor(i, 1); });
    gl.bindVertexArray(null);
    map.on('moveend', () => this.refill());
    this.refill();
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const now = performance.now(), dt = this.playing ? Math.min(0.1, (now - this.last) / 1000) : 0; this.last = now;
    const c = this.map.getCenter(), cx = mercX(c.lng), cy = mercY(c.lat), zoom = this.map.getZoom();
    const mpp = (40075016.7 * Math.cos((c.lat * Math.PI) / 180)) / (512 * 2 ** zoom), perM = 1 / (40075016.7 * Math.cos((c.lat * Math.PI) / 180));
    // speeds are exaggerated when zoomed out, or nothing would seem to move
    const rush = Math.max(1, 2.6 * mpp), size = Math.min(1.5, Math.max(0.7, 0.7 + (zoom - 11) * 0.14));
    const n = this.marks.length + this.trains.length;
    if (this.data.length < n * F) this.data = new Float32Array(n * F * 1.2 | 0);
    const D = this.data; let k = 0;
    for (const m of this.marks) {
      m.age += dt;
      let v = this.speed[m.e];
      if (m.age > m.life || !(v > 0)) { this.spawn(m, false); v = this.speed[m.e]; }
      m.s += (v / 3.6) * rush * dt;
      let p = this.paths[m.e >> 1];
      for (let hop = 0; m.s > p.len && hop < 4; hop++) {
        const o = this.out[this.head[m.e]], back = m.e ^ 1; let t = 0;
        if (o) for (const x of o) if (x !== back) t += this.flow[x];
        if (!t) { this.spawn(m, false); p = this.paths[m.e >> 1]; break; }
        let r = Math.random() * t, nx = -1; for (const x of o) if (x !== back) { nx = x; r -= this.flow[x]; if (r <= 0) break; }
        m.s -= p.len; m.e = nx; m.seg = 1; p = this.paths[nx >> 1];
      }
      const rev = m.e & 1, s = Math.min(p.len, Math.max(0, rev ? p.len - m.s : m.s));
      let i = Math.min(m.seg, p.d.length - 1); while (i < p.d.length - 1 && p.d[i] < s) i++; while (i > 1 && p.d[i - 1] > s) i--; m.seg = i;
      const f = (s - p.d[i - 1]) / (p.d[i] - p.d[i - 1] || 1), sg = rev ? -1 : 1, dx = (p.x[i] - p.x[i - 1]) * sg, dy = (p.y[i] - p.y[i - 1]) * sg, h = Math.hypot(dx, dy) || 1, ux = dx / h, uy = dy / h;
      const [lf, lb] = this.lanes(m.e >> 1), ln = rev ? lb : lf, two = lf && lb, lane = Math.min(ln - 1, Math.floor(m.lane * ln));
      const off = Math.max(1, mpp * 0.42) * 3.1 * (two ? lane + 0.5 : lane - (ln - 1) / 2) * perM; // keep right
      const K = KIND[m.kind], fade = Math.min(1, m.age * 2.5, (m.life - m.age) * 2.5 + 0.02);
      D[k++] = p.x[i - 1] + (p.x[i] - p.x[i - 1]) * f - uy * off - cx; D[k++] = p.y[i - 1] + (p.y[i] - p.y[i - 1]) * f + ux * off - cy; D[k++] = ux; D[k++] = uy;
      D[k++] = Math.max(K.len, K.min * size * mpp * 1.25) * perM; D[k++] = Math.max(K.wid, K.min * size * mpp * 0.8) * perM;
      D[k++] = K.color[0]; D[k++] = K.color[1]; D[k++] = K.color[2]; D[k++] = Math.max(0, fade); D[k++] = K.ring;
    }
    for (const t of this.trains) {
      if (zoom < 12.8 && t.mode !== 'metro' && t.mode !== 'tram') continue;
      const p = t.path, T = TRAIN[t.mode]; t.s += (t.speed / 3.6) * rush * dt;
      if (t.s > p.len) t.s %= p.len;
      const s = t.dir > 0 ? t.s : p.len - t.s; let i = t.seg; while (i < p.d.length - 1 && p.d[i] < s) i++; while (i > 1 && p.d[i - 1] > s) i--; t.seg = i;
      const f = (s - p.d[i - 1]) / (p.d[i] - p.d[i - 1] || 1), dx = (p.x[i] - p.x[i - 1]) * t.dir, dy = (p.y[i] - p.y[i - 1]) * t.dir, h = Math.hypot(dx, dy) || 1, off = Math.max(2, mpp * 0.9) * perM;
      D[k++] = p.x[i - 1] + (p.x[i] - p.x[i - 1]) * f - (dy / h) * off - cx; D[k++] = p.y[i - 1] + (p.y[i] - p.y[i - 1]) * f + (dx / h) * off - cy; D[k++] = dx / h; D[k++] = dy / h;
      D[k++] = Math.max(T.len, T.min * size * mpp) * perM; D[k++] = Math.max(T.wid, Math.min(5, T.min * 0.6 + 1.5) * size * mpp) * perM; D[k++] = t.color[0]; D[k++] = t.color[1]; D[k++] = t.color[2]; D[k++] = 1; D[k++] = 2;
    }
    // mercator positions are relative to the map centre: float32 cannot hold a street corner otherwise
    const M = args.defaultProjectionData.mainMatrix as ArrayLike<number>, R = new Float32Array(16);
    for (let i = 0; i < 16; i++) R[i] = M[i];
    for (let i = 0; i < 4; i++) R[12 + i] = M[i] * cx + M[4 + i] * cy + M[12 + i];
    gl.useProgram(this.prog); gl.uniformMatrix4fv(this.u.m, false, R); gl.uniform1f(this.u.px, mpp * perM);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, D.subarray(0, k), gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, k / F);
    gl.bindVertexArray(null);
    if (this.playing) this.map.triggerRepaint();
  }
}
