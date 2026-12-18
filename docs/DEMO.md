# Sterivox live demo

Two screens side by side: **operator console** (http://localhost:5174, tablet or left half) and **QA dashboard** (http://localhost:5173, right half, Guided mode). One presenter (P) talks to the judges; the same person or a teammate plays the operator (O).

Rule of the demo: **Code decides, Grok writes, a human signs.**

---

## Pre-flight (T−10 min)

1. `npm run dev` is running (MCP 8787, ngrok tunnel, agent, dashboard 5173, operator 5174, token 8790). Only **one** `agent.py dev`.
2. `npm run reset-demo` → all rooms OK, no open deviations.
3. `npm run preflight` → ALL GOOD.
4. Grok Bot webhook reachable (public MCP URL printed by the launcher matches the Grok Bot connector).
5. Operator page reloaded, **Guided** mode, **Noise filter: on**. In a noisy room turn on **Hold to talk** (tap Space → speak → tap Space).
6. Counter image ready: a phone or printout showing **4,180** (≥0.5 µm) and **12** (≥5 µm). Backup: the same image in a window for **Share screen**.
7. Dashboard reloaded on **Suite**, Guided mode, 2D map visible. Second tab ready on Investigations.
8. Backup video open in a paused player.
9. Mic test: say "hello" once, see the transcript line.

---

## 3-minute script

| Time | Who | Say (exact) | On screen |
|---|---|---|---|
| 0:00 | P | "In a sterile fill suite the operator is gowned, gloved and behind a barrier. They cannot type. When a particle count goes over the limit, today it means paper, phone calls and a deviation report that takes days." | Dashboard: all rooms green |
| 0:20 | P | "Sterivox is a voice and camera assistant for the cleanroom. Watch." | O presses **Start session** |
| 0:25 | O | (wait for the greeting) | Operator: *Listening*, guided step 2 lit |
| 0:30 | O | **"Particle count, needle zone."** (hold the counter to the camera) | Operator: *Looking* → *Checking* |
| 0:40 | Agent | reads back "4,180 and 12, correct?" | transcript |
| 0:45 | O | **"Yes."** | Operator: **ACTION**, red |
| 0:50 | P | "The decision is code, not AI: Grade A action limit is 3,520, so this is ACTION. No model can talk it down." | Dashboard: needle zone turns red and pulses, banner "Too many particles", trend chart over the red band |
| 1:00 | Agent | asks about interventions | |
| 1:05 | O | **"Stopper jam on FL-02 about five minutes ago, glove port three."** | statement saved on the deviation |
| 1:15 | P | "A deviation is already open. Grok Bot is now investigating through our MCP server: it pulls the history, runs a statistical baseline in a Daytona sandbox and finds the Annex 1 references with Olostep." | Dashboard guided strip: step 2 *AI investigating*; optionally show 3D view |
| 1:35 | O | (optional) **"What does the SOP say for a Grade A action?"** | agent answers from SOP-EM-022 |
| 1:50 | P | "Here's the draft." | Click **Open the draft**: summary, event table, Daytona baseline (× over normal, z-score), ranked root causes, CAPA, EU GMP Annex 1 references |
| 2:15 | P | "QA can join the operator live from here." | (optional) **Join cleanroom call** |
| 2:25 | P | "And only a human can sign." | Type a name in sign-off → **Approve** → status *approved*, audit hash chain still valid |
| 2:40 | P | "Code decides, Grok writes, a human signs. Built with Mazed Percept-1 for voice and vision, Grok and Grok Bot for the investigation, Supabase, Daytona, Olostep, Langfuse for tracing, LiveKit, and Cursor. Thank you." | Dashboard: approved |

### Fallbacks

- **Agent does not hear**: Hold to talk on, tap Space, speak slowly, tap again. Still nothing → End session, Start session.
- **Camera not read**: **Share screen** → pick the window with the counter image → say "particle count, needle zone" again.
- **Draft slow (> 90 s)**: keep talking through the architecture slide or open a previous approved deviation on Investigations.
- **Anything breaks**: play the backup video from the matching timestamp and narrate over it.

---

## 60-second version

| Time | Say / do |
|---|---|
| 0:00 | "Gowned operators can't type. Over-limit particle counts mean days of paperwork. Sterivox fixes that with voice and camera." |
| 0:10 | O: **"Particle count, needle zone."** + counter → **"Yes."** → operator turns red: ACTION. |
| 0:25 | "Code decides: 4,180 over the 3,520 limit. The dashboard goes red and a deviation opens." |
| 0:35 | O: **"Stopper jam on FL-02, glove port three."** "Grok Bot investigates with Daytona statistics and Annex 1 references." |
| 0:45 | Open the draft, sign with a name → approved. |
| 0:55 | "Code decides, Grok writes, a human signs." |

---

## After the demo

`npm run reset-demo` before the next run.
