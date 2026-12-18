# Sterivox promo video (16:9, 73 s)

Animated explainer built from real screenshots of the app (HTML + GSAP, rendered frame by frame).

| Time | Scene |
|---|---|
| 0–6 s | Problem: Grade A cleanroom, gowned operator can't type |
| 6–13 s | 4,180 particles vs limit 3,520 — today: days of paperwork |
| 13–18 s | Sterivox logo and one-line pitch |
| 18–30 s | 1 · Say it, show it (operator console + transcript bubbles) |
| 30–40 s | 2 · Code decides (dashboard, ACTION, deviation, statement) |
| 40–51 s | 3 · Grok writes the investigation (draft scroll; Daytona, Olostep, Grok, Langfuse) |
| 51–59 s | 4 · A human signs (sign-off, APPROVED stamp, SHA-256 audit chain) |
| 59–65 s | 3D view + trend chart |
| 65–73 s | Tagline + sponsors |

## Rebuild

```
# screenshots: promo/assets/*.png (real UI, 1600x1000 @1.2x)
set FFMPEG=%LOCALAPPDATA%\ms-playwright\ffmpeg-1013\ffmpeg-win64.exe
node promo/render.cjs stills 27,37,49,57     # check frames in promo/out/
node promo/render.cjs video promo/out/video.mp4
python promo/mix.py   (music + SFX -> promo/out/sterivox_promo.mp4)
```

`render.cjs` needs `playwright-core` (set `PW_CORE` to its path if it is not installed in the repo). The bundled Playwright ffmpeg only encodes VP9/WebM; for MP4 + music use a full ffmpeg:
`ffmpeg -i sterivox_promo.webm -i music.mp3 -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -shortest sterivox_promo.mp4`

No audio yet (silent, readable without sound). Fonts: Instrument Sans, JetBrains Mono (OFL). GSAP standard license.
