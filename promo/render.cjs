// node render.js stills t1,t2,...   |   node render.js video out.webm
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const { spawn } = require('child_process');
const path = require('path');
const FPS = 30;
(async () => {
  const [mode, arg] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: process.env.LOCALAPPDATA + '/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto('file:///' + path.resolve(__dirname, 'demo.html').replace(/\\/g, '/'));
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
  if (mode === 'stills') {
    for (const t of arg.split(',').map(Number)) { await p.evaluate((t) => seek(t), t); await p.screenshot({ path: path.join(__dirname, 'out', `still_${t.toFixed(1)}.png`) }); }
  } else {
    const d = await p.evaluate(() => window.DURATION);
    require('fs').writeFileSync(arg.replace(/\.[a-z0-9]+$/, '.cues.json'), JSON.stringify({ duration: d, cues: await p.evaluate(() => window.CUES) }));
    const ff = spawn(process.env.FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', arg], { stdio: ['pipe', 'inherit', 'inherit'] });
    const frames = Math.round(d * FPS);
    for (let i = 0; i < frames; i++) {
      await p.evaluate((t) => seek(t), i / FPS);
      const buf = await p.screenshot({ type: 'jpeg', quality: 92 });
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
      if (i % 300 === 0) console.log('frame', i, '/', frames);
    }
    ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  }
  await b.close();
})();
