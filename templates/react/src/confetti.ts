// A small burst of confetti: one canvas over the page, removed when the last piece has fallen.
const COLORS = ['#f472b6', '#38bdf8', '#facc15', '#4ade80', '#a78bfa'];

export function confetti(x = innerWidth / 2, y = innerHeight * 0.8, count = 60): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
  if (!g) return;
  canvas.width = innerWidth; canvas.height = innerHeight;
  canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9';
  document.body.appendChild(canvas);
  const bits = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6, speed = 300 + Math.random() * 500;
    return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, spin: Math.random() * 6, color: COLORS[i % COLORS.length] };
  });
  let last = performance.now(), left = 2.2;
  const step = (now: number) => {
    const dt = Math.min(0.04, (now - last) / 1000);
    last = now; left -= dt;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.globalAlpha = Math.max(0, Math.min(1, left));
    for (const b of bits) {
      b.vy += 900 * dt; b.vx *= 0.99; b.x += b.vx * dt; b.y += b.vy * dt; b.spin += 8 * dt;
      g.fillStyle = b.color;
      g.fillRect(b.x, b.y, 8, 8 * Math.cos(b.spin));   // a flat piece that turns
    }
    if (left > 0) requestAnimationFrame(step); else canvas.remove();
  };
  requestAnimationFrame(step);
}
