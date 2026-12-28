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
  const rows = new Map<Element, (f: number) => void>(), running = new Set<Element>();
  const finish = () => { for (const [r, set] of rows) set(1), r.classList.remove('wait'); rows.clear(); };
  const seen = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting && !running.has(e.target)).forEach(({ target }, i) => {
      seen.unobserve(target); running.add(target);
      const t0 = performance.now() + i * 80;
      const step = (t: number) => {
        const set = rows.get(target); if (!set) return;
        const f = Math.max(0, Math.min(1, (t - t0) / MS));
        if (f > 0) target.classList.remove('wait');
        set(ease(f)); if (f < 1) requestAnimationFrame(step); else rows.delete(target);
      };
      requestAnimationFrame(step);
    });
  }, { threshold: 0.35 });
  document.querySelectorAll<HTMLElement>('[data-rise] > *').forEach((row) => {
    if (row.getBoundingClientRect().bottom < 0) return; // already scrolled past, as after a reload
    const set = [...row.querySelectorAll<HTMLElement>('[data-n]')].map(counter);
    rows.set(row, (f) => set.forEach((s) => s(f))); row.classList.add('wait'); set.forEach((s) => s(0)); seen.observe(row);
  });
  addEventListener('beforeprint', finish);
}
