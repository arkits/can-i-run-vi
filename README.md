<img src="assets/icon.svg" width="64" height="64" alt="">

# can-i-run-vi

Post your PC specs and the bouncer tells you if you can run GTA VI, judged against live
[PortWatch Lab](https://portwatch-vi.xyz/lab/#builds) test data for the community PC builds.

Live: https://can-i-run-vi.arkits.workers.dev

## How it works

- Each build's average fps is measured by PortWatch testers on an RTX 4070 + Ryzen 7 7700X
  (1440p render, 4K output, no frame generation).
- Your fps is scaled with the Lab's own model: `fps × (GPU/4070)^0.85 × (CPU/7700X)^0.35`.
  1440p and 1080p output are a rough extension.
- Admitted at 30+ fps, on probation at 20–30, denied below 20, or when VRAM/RAM falls well short.

## Develop

```sh
npm install
npm run dev          # wrangler dev
npm test             # parser + verdict tests
npm run update-data  # refresh bundled PortWatch snapshots
npm run deploy       # Cloudflare Workers
```

`src/worker.js` serves `public/` and proxies PortWatch's `community.json` (5 min cache,
bundled snapshot as fallback). `public/judge.js` holds the spec parser and verdict logic.

Fan project, not affiliated with Rockstar Games or PortWatch.
