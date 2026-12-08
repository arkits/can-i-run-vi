// Browser error tracking (Sentry) and product analytics (PostHog), bundled by
// scripts/build-telemetry.mjs into public/telemetry.js. Mirrors the Road Rash setup.
import * as Sentry from '@sentry/browser';
import posthog from 'posthog-js/dist/module.slim';
import { ErrorTrackingExtensions } from 'posthog-js/dist/extension-bundles';
// Bundled locally: the slim SDK would otherwise fetch this from PostHog's CDN.
import 'posthog-js/dist/exception-autocapture';

// Public ingestion keys, never management credentials.
const SENTRY_DSN = 'https://cbaee706aab8b201658075f16fe49062@o425745.ingest.us.sentry.io/4512536381161472';
const POSTHOG_KEY = ''; // phc_… key of the "Can I Run VI" PostHog project; empty leaves PostHog off.

const enabled = location.hostname === 'viport.kindaworks.net';
const release = typeof CIRVI_RELEASE === 'string' ? CIRVI_RELEASE : 'development';
const safe = (fn) => { try { return fn(); } catch (err) { console.warn('Tracking unavailable:', err); } };
const cleanUrl = (value) => { try { const u = new URL(value); return u.origin + u.pathname; } catch { return undefined; } };
// Browser extensions (crypto wallets especially) inject scripts that reject promises on our page.
// Those carry non-Error objects, so Sentry's frame-based filters can't see them; check the payload.
const EXTENSION_RE = /(chrome|moz|safari(-web)?)-extension:\/\/|provider is disconnected/i;
const fromExtension = (event, hint) => {
  const orig = hint?.originalException;
  const text = [orig?.stack, orig?.message, JSON.stringify(event.extra?.__serialized__ || '')];
  for (const ex of event.exception?.values || []) {
    text.push(ex.value);
    for (const frame of ex.stacktrace?.frames || []) text.push(frame.filename);
  }
  return text.some((t) => typeof t === 'string' && EXTENSION_RE.test(t));
};
const posthogOn = enabled && Boolean(POSTHOG_KEY);

if (enabled) {
  safe(() => Sentry.init({
    dsn: SENTRY_DSN,
    environment: 'production', release, sendDefaultPii: false,
    // Same-origin tunnel in src/worker.js so blockers don't drop reports.
    tunnel: '/t/e',
    // No console, network or click breadcrumbs.
    integrations: (defaults) => defaults.filter((i) => i.name !== 'Breadcrumbs'),
    beforeSend(event, hint) {
      if (fromExtension(event, hint)) return null;
      delete event.user;
      if (event.request) {
        event.request.url = cleanUrl(event.request.url);
        delete event.request.headers; delete event.request.cookies; delete event.request.data;
      }
      for (const ex of event.exception?.values || []) {
        for (const frame of ex.stacktrace?.frames || []) {
          if (/^https?:/.test(frame.filename)) frame.filename = cleanUrl(frame.filename);
        }
      }
      return event;
    },
  }));
}
if (posthogOn) {
  safe(() => posthog.init(POSTHOG_KEY, {
    // PostHog managed reverse proxy (first-party host, fewer blocker drops).
    api_host: 'https://nazar.archit.xyz', ui_host: 'https://us.posthog.com', defaults: '2026-08-30',
    autocapture: false, capture_pageview: false, capture_pageleave: false,
    __extensionClasses: ErrorTrackingExtensions,
    capture_exceptions: { capture_unhandled_errors: true, capture_unhandled_rejections: true, capture_console_errors: false },
    disable_session_recording: true, disable_surveys: true, advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    person_profiles: 'never', persistence: 'localStorage',
    save_campaign_params: false, save_referrer: false,
    property_denylist: ['$initial_referrer', '$initial_referring_domain'],
    before_send(event) {
      if (!event) return null;
      // Shared verdict links carry specs in the query string; the verdict event already has them.
      for (const key of ['$current_url', '$referrer', '$session_entry_url', '$session_entry_referrer', '$initial_current_url']) {
        if (event.properties[key]) event.properties[key] = cleanUrl(event.properties[key]);
      }
      if (event.event === '$exception') {
        event.properties.release = release;
        for (const ex of event.properties.$exception_list || []) {
          for (const frame of ex.stacktrace?.frames || []) {
            for (const key of ['filename', 'abs_path']) if (/^https?:/.test(frame[key])) frame[key] = cleanUrl(frame[key]);
          }
        }
      }
      return event;
    },
  }));
}

// Event names and properties are allowlisted. The free-text spec box is never sent.
const EVENTS = new Set(['$pageview', 'data_loaded', 'verdict', 'joke', 'share_copied', 'web_error']);
const PROPS = ['source', 'via', 'tier', 'gpu', 'cpu', 'cpu_guessed', 'vram', 'ram', 'res', 'os', 'rt', 'best_build', 'fps', 'kind', 'phase'];

window.telemetry = Object.freeze({
  track(name, properties = {}) {
    if (!posthogOn || !EVENTS.has(name)) return;
    const data = { release };
    for (const key of PROPS) {
      if (['string', 'number', 'boolean'].includes(typeof properties[key])) data[key] = properties[key];
    }
    safe(() => posthog.capture(name, data));
  },
  error(error, phase) {
    if (!enabled) return;
    const exception = error instanceof Error ? error : new Error(error?.message || String(error));
    safe(() => Sentry.captureException(exception, { tags: { phase } }));
    if (posthogOn) safe(() => posthog.captureException(exception, { phase }));
    this.track('web_error', { phase });
  },
});
window.telemetry.track('$pageview');
