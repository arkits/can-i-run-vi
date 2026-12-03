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

## Error tracking and analytics

Same setup as Road Rash (`~/Dev/rr/native-port/docs/WEB_TELEMETRY.md`). `web/telemetry.js` is
bundled by `npm run build` (wrangler runs it before `dev`/`deploy`) into `public/telemetry.js`,
loaded deferred, and only initializes on `can-i-run-vi.arkits.workers.dev`.

- **Sentry** `archit-khode/can-i-run-vi`, browser SDK 11.9.0, through the same-origin tunnel
  `POST /t/e` in `src/worker.js`: fixed to this project's envelope endpoint, forwards only the
  body and content type, 1 MB cap, 60/min per client IP (`TUNNEL_LIMIT`). No breadcrumbs or PII.
- **PostHog** (US, via the `nazar.archit.xyz` managed proxy), slim SDK 1.438.21. Off until
  `POSTHOG_KEY` in `web/telemetry.js` is set. No autocapture, replay, surveys, flags or person
  profiles; pseudonymous localStorage ID; query strings stripped from URLs.

| Event | Properties |
| --- | --- |
| `$pageview` | |
| `data_loaded` | `source`: live or snapshot |
| `verdict` | `via` (text, form, link), `tier`, `gpu`, `cpu`, `cpu_guessed`, `vram`, `ram`, `res`, `os`, `rt`, `best_build`, `fps` |
| `joke` | `kind` (console, mac, potato, …) |
| `share_copied` | |
| `web_error` / `$exception` | `phase`; uncaught errors and rejections too |

Only names matched from `hardware.json` are sent; the free-text spec box never is.

Fan project, not affiliated with Rockstar Games or PortWatch.
