/** Counts figures up and grows bars as they scroll into view. The page ships with the final values, so nothing is lost without this. */
const loc = document.documentElement.lang === 'es' ? 'es-CO' : 'en-US', [group, point] = loc === 'es-CO' ? ['.', ','] : [',', '.'];
const MS = 950, ease = (x: number) => 1 - (1 - x) ** 4;

/** "2,54 millones" → a function that writes it at any fraction of the way there */
function counter(node: HTMLElement) {
  const final = node.textContent!, parts = final.split(/(\d[\d.,]*\d|\d)/).map((s, i) => {
    if (i % 2 === 0) return () => s;
    const plain = s.replaceAll(group, '').replace(point, '.'), v = +plain, d = plain.split('.')[1]?.length ?? 0;
    return (f: number) => (v * f).toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d });
  });
  return (f: number) => { node.textContent = f >= 1 ? final : parts.map((p) => p(f)).join(''); };
}

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  type Row = { set(f: number): void; state: 'idle' | 'armed' | 'done' };
  const rows = new Map<Element, Row>();
  const reset = (el: Element, r: Row, armed: boolean) => { r.state = armed ? 'armed' : 'idle'; r.set(armed ? 0 : 1); el.classList.toggle('wait', armed); };
  // a row only drops to zero when it is just outside the screen, so anywhere else the page always shows real figures
  const near = new IntersectionObserver((entries) => {
    for (const e of entries) { const r = rows.get(e.target)!; if (r.state !== 'done') reset(e.target, r, e.isIntersecting); }
  }, { rootMargin: '200px 0px' });
  const seen = new IntersectionObserver((entries) => {
    entries.filter((e) => (e.intersectionRatio >= 0.35 || e.intersectionRect.height > 90) && rows.get(e.target)!.state !== 'done').forEach(({ target }, i) => {
      const r = rows.get(target)!, t0 = performance.now() + i * 80;
      r.state = 'done'; seen.unobserve(target); near.unobserve(target);
      const step = (t: number) => { const f = Math.max(0, Math.min(1, (t - t0) / MS)); if (f > 0) target.classList.remove('wait'); r.set(ease(f)); if (f < 1) requestAnimationFrame(step); };
      target.classList.add('wait'); r.set(0); requestAnimationFrame(step);
    });
  }, { threshold: [0.1, 0.2, 0.35] });
  document.querySelectorAll<HTMLElement>('[data-rise] > *').forEach((row) => {
    const set = [...row.querySelectorAll<HTMLElement>('[data-n]')].map(counter);
    rows.set(row, { set: (f) => set.forEach((s) => s(f)), state: 'idle' }); near.observe(row); seen.observe(row);
  });
  addEventListener('beforeprint', () => { for (const [el, r] of rows) if (r.state === 'armed') reset(el, r, false); });
}
