import * as pw from 'playwright';
const b = await pw[process.env.BROWSER].launch(), p = await b.newPage();
p.on('console', (m) => console.log('CON', m.text()));
await p.setContent('<iframe id=f sandbox="allow-scripts"></iframe>');
await p.evaluate(() => {
  const loader = `<!doctype html><html><head><meta charset="utf-8"><script>(${function () {
    addEventListener('message', function on(ev) {
      if (!ev.data.html) return; removeEventListener('message', on);
      const u = (t) => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
      let h = ev.data.html; for (const [k, v] of Object.entries(ev.data.files)) h = h.replace('@' + k + '@', u(v));
      document.open(); document.write(h); document.close();
    }); parent.postMessage('up', '*');
  }})();<\/script></head><body></body></html>`;
  const S = (n) => `\nP('${n}');\nsetTimeout(() => { null.x${n} }, 10);\n//# sourceURL=pf:@inline/${n}.js\n`;
  const html = '<!doctype html><html><head><script src="@boot@"><\/script></head><body><b>x</b><script>' + S(1) + '<\/script>\n<p>\n</p>\n<script>' + S(2) + '<\/script>\n<script type="module">' + S(3) + '<\/script><script src="@ext@"><\/script></body></html>';
  addEventListener('message', (e) => { if (e.data === 'up') document.getElementById('f').contentWindow.postMessage({ html, files: { boot: 'var P0=console.log.bind(console);function P(n){P0("STACK",n,JSON.stringify(new Error("q").stack))}addEventListener("error",function(e){P0("ERR",JSON.stringify([e.message,e.filename,e.lineno,e.colno,e.error&&e.error.stack]))});', ext: '\nP("ext");\nsetTimeout(() => { null.xe }, 10);\n//# sourceURL=pf:js/ext.js' } }, '*'); });
  document.getElementById('f').srcdoc = loader;
});
await p.waitForTimeout(2000); await b.close();
