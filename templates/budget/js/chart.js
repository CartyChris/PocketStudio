// The bar chart: two bars per month, drawn as SVG text so it stays sharp at any size.
/** A round number at or just above the highest bar, to label the top line with. */
export function niceTop(cents) { if (cents <= 0) return 10000; const p = 10 ** Math.floor(Math.log10(cents)), n = cents / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
export function barChart(data, money, monthName, current) {
  const W = 340, H = 170, left = 4, base = H - 24, top = niceTop(Math.max(...data.map((m) => Math.max(m.in, m.out)))), step = (W - left * 2) / data.length, bar = Math.min(18, step / 3);
  const h = (v) => (v ? Math.max(2, (v / top) * (base - 22)) : 0);
  const lines = [1, .5].map((k) => { const y = base - (base - 22) * k; return `<line x1="${left}" x2="${W - left}" y1="${y}" y2="${y}" class="grid"/><text x="${left}" y="${y - 4}" class="tick">${money(top * k)}</text>`; }).join('');
  const bars = data.map((m, i) => {
    const x = left + step * i + step / 2, now = m.month === current;
    return `<g><title>${monthName(m.month)}: in ${money(m.in)}, out ${money(m.out)}</title>` +
      `<rect x="${x - bar - 1}" y="${base - h(m.in)}" width="${bar}" height="${h(m.in)}" rx="3" class="bar-in"/><rect x="${x + 1}" y="${base - h(m.out)}" width="${bar}" height="${h(m.out)}" rx="3" class="bar-out"/>` +
      `<text x="${x}" y="${H - 7}" class="month${now ? ' now' : ''}">${monthName(m.month)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${data.map((m) => monthName(m.month) + ': in ' + money(m.in) + ', out ' + money(m.out)).join('. ')}">${lines}<line x1="${left}" x2="${W - left}" y1="${base}" y2="${base}" class="axis"/>${bars}</svg>`;
}
