# Recording the live demo video (about 3 minutes)

One continuous screen recording of both apps side by side, with your voice explaining. The operator part is you talking to Sterivox; the narration is you talking to the viewer.

## Setup (5 min)

1. `npm run reset-demo`, then `npm run preflight` (ALL GOOD).
2. Chrome window 1: http://localhost:5174 (operator), **Win + ←** to snap it left. Guided, Noise filter on, **Hold to talk on** (you narrate, so the agent must only hear you when you press Space).
3. Chrome window 2: http://localhost:5173 (dashboard), **Win + →** to snap it right. Guided, Suite tab.
4. Close notifications (Focus assist on), hide the bookmarks bar (Ctrl+Shift+B), zoom both pages to 90% if the screen is small (Ctrl −).
5. Counter image on your phone: **4,180** (≥0.5 µm) and **12** (≥5 µm). Backup: same image open in a window for Share screen.
6. Recorder: **Snipping Tool** → Record (Win + Shift + R) → select the whole screen → turn the **microphone on** in the toolbar → Start. (Alternative: OBS, Display Capture + Mic.)
7. Use earbuds with a mic if you have them: cleaner voice, no echo from Sterivox.

Rule while recording: **hold Space only for the lines marked 🎙 (to Sterivox)**. Everything else is narration with Space released.

## Script

| # | Do | Say |
|---|---|---|
| 1 | Both windows visible, dashboard all green | "This is Sterivox. On the left, the console for the operator inside a Grade A cleanroom: gowned, gloved, no keyboard. On the right, the live dashboard for Quality Assurance." |
| 2 | Click **Start session** (left). Wait for the greeting. | "The operator starts a session. Sterivox listens and sees through the camera." |
| 3 | Hold Space, hold the phone up to the webcam | 🎙 "Particle count, needle zone." |
| 4 | Release Space, wait for the read-back | "It reads the counter from the camera: 4,180 particles." |
| 5 | Hold Space | 🎙 "Yes." |
| 6 | Release. Point at the right window turning red | "The decision is made by code, not by AI: the Grade A action limit is 3,520, so this is an ACTION. The needle zone turns red and a deviation opens automatically." |
| 7 | When Sterivox asks about interventions, hold Space | 🎙 "Stopper jam on FL-02 about five minutes ago, glove port three." |
| 8 | Release. Right window: point at the guided strip "AI investigating" | "Now Grok Bot investigates through our MCP server: it pulls the history from Supabase, runs a statistical baseline in a Daytona sandbox and finds the EU GMP Annex 1 references with Olostep." |
| 9 | (optional, while waiting) hold Space | 🎙 "What does the SOP say for a Grade A action?" |
| 10 | Optional: click **3D view**, then back | "QA sees the whole suite live, in 2D or 3D." |
| 11 | When step 3 "Draft ready" lights up (about 1 min), click **Open the draft**, scroll slowly | "About a minute later the draft is ready: summary, event table, the statistics showing how far this is above normal, ranked root causes, CAPA and the regulatory references." |
| 12 | Scroll to sign-off, type your name, click **Approve** | "But AI never closes a deviation. A person reads it and signs. The signature goes into a SHA-256 audit chain." |
| 13 | Click **End session** (left) | "Code decides, Grok writes, a human signs. Built with Mazed Percept-1, Grok and Grok Bot, LiveKit, Supabase, Daytona, Olostep, Langfuse and Cursor. This is Sterivox." |

Stop the recording (Snipping Tool stop button). The file is saved in Videos\Screen Recordings.

## If something goes wrong

- Sterivox doesn't answer: hold Space again and repeat slowly. Long pauses can be cut later.
- Camera not read: **Share screen** → window with the counter image → repeat line 3.
- Draft takes longer than 90 s: keep talking about the 3D view or the trend chart; cut the wait later.
- Restart from zero: End session, `npm run reset-demo`, reload both pages.

## After

`npm run reset-demo` before the live presentation.
