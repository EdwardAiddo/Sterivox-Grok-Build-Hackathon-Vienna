// Renders transparent 1920x1080 caption overlays for the live demo edit.
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const path = require('path');
const CAPS = {
  a: ['1', 'Say it, show it.', 'One tap to start. Sterivox listens and watches the camera.'],
  b1: ['1', 'Say it, show it.', '“Particle count, needle zone.” Sterivox reads 4,180 · 12 from the camera.'],
  b2: ['2', 'Code decides.', '4,180 is over the 3,520 limit → ACTION. A deviation opens by itself.'],
  c: ['2', 'The operator explains.', '“Stopper jam on FL-02 about five minutes ago, glove port three.”'],
  d: ['3', 'Grok writes the investigation.', 'Daytona statistics · ranked root causes · CAPA · EU GMP Annex 1 references'],
  e: ['4', 'A human signs.', 'Only a person can approve. The signature is sealed in a SHA-256 audit chain.'],
};
const html = (n, t, s) => `<!doctype html><html><head><style>
@font-face{font-family:Inst;src:url(${'file:///' + path.resolve(__dirname, 'fonts/instrument-sans-latin-600-normal.woff2').replace(/\\/g, '/')});font-weight:600}
@font-face{font-family:Inst;src:url(${'file:///' + path.resolve(__dirname, 'fonts/instrument-sans-latin-400-normal.woff2').replace(/\\/g, '/')});font-weight:400}
@font-face{font-family:Mono;src:url(${'file:///' + path.resolve(__dirname, 'fonts/jetbrains-mono-latin-600-normal.woff2').replace(/\\/g, '/')})}
html,body{margin:0;width:1920px;height:1080px;background:transparent}
.cap{position:absolute;left:56px;bottom:64px;display:flex;gap:22px;align-items:center;padding:22px 34px 22px 22px;border-radius:30px;background:rgba(251,250,247,.96);border:1.5px solid #d9d4ca;box-shadow:0 24px 60px -24px rgba(28,27,25,.55);max-width:1300px;font-family:Inst,sans-serif;color:#1c1b19}
.n{flex:none;width:70px;height:70px;border-radius:20px;background:#0c4a45;color:#fff;font:600 36px Mono,monospace;display:grid;place-items:center}
h2{margin:0;font-size:42px;font-weight:600;letter-spacing:-.02em}
p{margin:4px 0 0;font-size:27px;font-weight:400;color:#5f5b54}
</style></head><body><div class="cap"><div class="n">${n}</div><div><h2>${t}</h2><p>${s}</p></div></div></body></html>`;
(async () => {
  const b = await chromium.launch({ executablePath: process.env.LOCALAPPDATA + '/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const [k, [n, t, s]] of Object.entries(CAPS)) {
    await p.setContent(html(n, t, s)); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(150);
    await p.screenshot({ path: path.join(__dirname, 'out', 'ov', k + '.png'), omitBackground: true });
  }
  await b.close();
})();
