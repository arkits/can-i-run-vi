<img src="assets/icon.svg" width="64" height="64" alt="">

# can-i-run-vi

Post your PC specs and the bouncer tells you if you can run GTA VI, judged against live
[PortWatch Lab](https://portwatch-vi.xyz/lab/#builds) test data for the community PC builds.

Live: https://viport.kindaworks.net

## How it works

- Each build's average fps is measured by PortWatch testers on an RTX 4070 + Ryzen 7 7700X
  (1440p render, 4K output, no frame generation).
- Your fps is scaled with the Lab's own model: `fps × (GPU/4070)^0.85 × (CPU/7700X)^0.35`.
  1440p and 1080p output are a rough extension (GPU side ×1.35 and ×1.7).
- Estimates are capped at 2× the measured lab fps, since nobody has measured anything faster
  than the reference PC. The page shows the measured number beside every estimate.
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

To deploy your own copy, change the custom domain under `routes` in `wrangler.jsonc`. Telemetry
only runs on `viport.kindaworks.net`, so a fork sends nothing to this project's Sentry or PostHog.
To use your own, set `SENTRY_DSN`, `POSTHOG_KEY` and the hostname check in `web/telemetry.js`,
and `SENTRY_ENVELOPE` in `src/worker.js`.

## Error tracking and analytics

`web/telemetry.js` is bundled by `npm run build` (wrangler runs it before `dev`/`deploy`) into
`public/telemetry.js`, loaded deferred, and only initializes on `viport.kindaworks.net`.

- **Sentry** browser SDK 11.9.0, sent through the same-origin tunnel `POST /t/e` in
  `src/worker.js`. The tunnel only forwards to this project's envelope endpoint, passes on just
  the body and content type, caps requests at 1 MB and allows 60 a minute per client IP
  (`TUNNEL_LIMIT`). No breadcrumbs or PII.
- **PostHog** slim SDK 1.438.21 (US region, through a managed reverse proxy). Currently off: it
  stays off while `POSTHOG_KEY` is empty. No autocapture, replay, surveys, feature flags or
  person profiles; a pseudonymous localStorage ID; query strings stripped from URLs.

| Event | Properties |
| --- | --- |
| `$pageview` | |
| `data_loaded` | `source`: live or snapshot |
| `verdict` | `via` (text, form, link), `tier`, `gpu`, `cpu`, `cpu_guessed`, `vram`, `ram`, `res`, `os`, `rt`, `best_build`, `fps` |
| `joke` | `kind` (console, mac, potato, …) |
| `share_copied` | |
| `web_error` / `$exception` | `phase`; uncaught errors and rejections too |

Only names matched from `hardware.json` are sent; the free-text spec box never is.

## Credits

- Performance data: [PortWatch Lab](https://portwatch-vi.xyz/lab/), fetched live and bundled
  as a fallback snapshot in `public/data/`.
- Fonts: [Barlow, Barlow Condensed](https://fonts.google.com/specimen/Barlow) and
  [Permanent Marker](https://fonts.google.com/specimen/Permanent+Marker), self-hosted under the
  SIL Open Font License.
- The bouncer photos are a well-known internet meme; rights belong to their owners.

Fan project, not affiliated with Rockstar Games, Take-Two Interactive or PortWatch. Grand Theft
Auto is a trademark of Take-Two Interactive.
