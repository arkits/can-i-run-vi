// Bundles web/telemetry.js (Sentry + PostHog) into one same-origin script, public/telemetry.js.
// Wrangler runs this before `wrangler dev` and `wrangler deploy` (see wrangler.jsonc "build").
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';

let sha = 'development';
try { sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* not a checkout */ }

await build({
  entryPoints: [new URL('../web/telemetry.js', import.meta.url).pathname],
  outfile: new URL('../public/telemetry.js', import.meta.url).pathname,
  bundle: true, minify: true, format: 'iife', target: 'es2020', legalComments: 'inline',
  define: { CIRVI_RELEASE: JSON.stringify(`can-i-run-vi@${sha}`) },
});
