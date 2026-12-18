# Sterivox operator UI

Cleanroom tablet for Fill Suite 2. Built from [LiveKit agent-starter-react](https://github.com/livekit-examples/agent-starter-react) (Next.js and LiveKit components). Percept-1 joins every new room on its own, so this app never sends an agent name.

## Run

```bash
cd operator-ui
copy .env.local.example .env.local
```

Paste `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` into `.env.local`. Then:

```bash
npm install
npm run dev
```

The UI is [http://localhost:5174](http://localhost:5174). Tokens are issued by this app at `/api/token` on that same port. Do not use 5173 (dashboard) or 8787 (MCP). A standalone token server, if you run one, listens on 8790.

`npm run build` then `npm start` also serves the UI on 5174.
