# Sterivox agent – step 1 (Percept-1 talks + sees)

Python 3.10+ needed. From this folder, in PowerShell:

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python agent.py dev
```

Keys are read from the repo root `.env` (git-ignored). Add `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
`LIVEKIT_API_SECRET` there, next to `MAZED_API_KEY` (LiveKit Cloud -> project -> Settings -> API keys).
Percept-1 needs a public LiveKit URL: LiveKit Cloud, not localhost.

Test: open https://agents-playground.livekit.io , connect to your LiveKit Cloud project,
turn on mic + camera, wait for "Sterivox" to greet you (English only), then say
"Particle count, needle zone" and hold a photo of the particle counter (e.g. `counter_4180.png` from the setup kit) up to the camera
(on your phone). Expected: it reads 4,180 back, you confirm, `check_reading` logs ACTION
in the terminal and the agent asks about interventions.
