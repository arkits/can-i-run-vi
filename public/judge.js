// The bouncer's brain. Pure functions, no DOM: shared by the page and the tests.
//
// Performance model is PortWatch Lab's own (lab-engine.js): a build's measured fps on the reference
// PC (RTX 4070 + Ryzen 7 7700X, 1440p rendered, 4K output) scales with
//   (gpuIndex / 100) ^ 0.85  ×  (cpuIndex / 100) ^ 0.35
// The lower output resolutions are our own rough extension, applied to the graphics side only.
// Fewer pixels never pay off one-for-one, so their factors are deliberately modest.
// Nothing is measured above the reference PC, so an estimate is capped at MAX_SCALE × the lab fps:
// a bigger card can't be shown scaling where no tester has seen it scale.

export const RESOLUTIONS = {
  '4k': { label: '4K output', sub: 'Lab standard: 1440p render, upscaled', gpu: 1, vram: 1 },
  '1440p': { label: '1440p output', sub: '≈960p render, upscaled', gpu: 1.35, vram: 0.88 },
  '1080p': { label: '1080p output', sub: '≈720p render, upscaled', gpu: 1.7, vram: 0.78 },
};

export const MAX_SCALE = 2; // estimates never exceed 2× what the Lab measured

export const FPS_IN = 30; // smooth enough: door opens
export const FPS_SQUEEZE = 20; // he'll let you in, but he's watching you
export const MIN_TESTERS = 25; // PortWatch's own bar for a build's score to count
export const VENDOR_MIN_REPORTS = 5;
export const LINUX_ONLY = new Set(['victory-xmem', 'vktory']);

// ---------- Reading "Post your specs" free text ----------

const PREFIX = new Set(['rtx', 'gtx', 'gt', 'rx', 'arc', 'radeon', 'core', 'ryzen', 'ultra', 'i3', 'i5', 'i7', 'i9', 'ai', 'pro', 'threadripper', 'xeon', 'platinum', 'quadro', 'geforce']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "RTX 4070 Ti Super" → /(?<![a-z0-9])(?:rtx\s*)?4070\s*ti\s*(?:super|s)(?![a-z0-9])/
function patternFor(name) {
  const toks = name.toLowerCase().replace(/-/g, ' ').split(/\s+/).filter(Boolean);
  let core = toks.findIndex((t) => /\d{3}/.test(t));
  if (core < 0) core = toks.findIndex((t) => /\d/.test(t) && !PREFIX.has(t));
  const parts = toks.map((t, i) => {
    let p = esc(t);
    if (t === 'super') p = '(?:super|s)';
    if (/^\d+gb$/.test(t)) p = `(?:${t.replace('gb', '')}\\s*gb)`;
    if (/^\d+[a-z0-9]*$/.test(t) && /[a-z]/.test(t)) p = t.replace(/^(\d+)([a-z].*)$/, (_, n, s) => `${n}\\s*-?\\s*${esc(s)}`);
    const optional = i < core || (PREFIX.has(t) && i !== core);
    return optional ? `(?:${p}[\\s-]*)?` : p;
  });
  // sized variants (12GB) are optional so "RTX 3060" still matches "RTX 3060 12GB" at lower priority
  let src = '';
  parts.forEach((p, i) => {
    const sized = /^\d+gb$/.test(toks[i]);
    src += sized ? `(?:[\\s-]*${p})?` : (i && !parts[i - 1].endsWith(')?') ? '[\\s-]*' : '') + p;
  });
  return new RegExp(`(?<![a-z0-9])${src}(?![a-z0-9])`, 'i');
}

function bestMatch(list, text) {
  const t = ` ${text.toLowerCase()} `;
  let best = null, bestScore = 0;
  for (const item of list) {
    item._re ||= patternFor(item.name);
    const m = t.match(item._re);
    if (!m) continue;
    // Longer real matches win; an explicit memory size in the text breaks ties toward the sized variant.
    const sized = /(\d+)gb$/i.exec(item.name.replace(/\s/g, ''));
    const score = m[0].trim().length + (sized && new RegExp(`${sized[1]}\\s*gb`, 'i').test(m[0]) ? 0.5 : sized ? -0.25 : 0);
    if (score > bestScore) { best = item; bestScore = score; }
  }
  return best;
}

// Fallback for chips that aren't listed (i9-10900F, Ryzen 5 7640HS): same model number, nearest listed sibling.
function nearbyCpu(cpus, text) {
  const m = text.toLowerCase().match(/(?<![a-z0-9])(?:i[3579][\s-]*)?(\d{4,5})[a-z0-9]*(?![a-z0-9])/g) || [];
  for (const raw of m) {
    const num = raw.match(/\d{4,5}/)[0];
    const hit = cpus.find((c) => new RegExp(`(?<!\\d)${num}`).test(c.name));
    if (hit) return { ...hit, approx: raw.trim() };
  }
  return null;
}

export function parseSpecs(text, hw) {
  const raw = String(text || '');
  const lower = raw.toLowerCase();
  const gpu = bestMatch(hw.gpus, raw);
  let cpu = bestMatch(hw.cpus, raw);
  if (!cpu) cpu = nearbyCpu(hw.cpus, raw.replace(gpu ? patternFor(gpu.name) : /$^/, ' '));
  // RAM: a size next to "ram"/"ddr", else the biggest plausible size that isn't the card's memory.
  let ram = null;
  const near = lower.match(/(\d{1,3})\s*gb[^,\n;|]{0,24}?(?:ram|ddr\d|memory)|(?:ram|memory)[^\d\n]{0,12}(\d{1,3})\s*gb?/);
  if (near) ram = +(near[1] || near[2]);
  if (!ram) {
    const sizes = [...lower.matchAll(/(\d{1,3})\s*gb/g)].map((m) => +m[1]).filter((n) => [8, 12, 16, 24, 32, 48, 64, 96, 128, 192].includes(n));
    const notVram = sizes.filter((n) => !gpu || n !== gpu.vram || sizes.filter((x) => x === n).length > 1);
    if (notVram.length) ram = Math.max(...notVram);
  }
  const vramMatch = lower.match(/(\d{1,2})\s*gb?\s*(?:of\s*)?vram/);
  const os = /linux|arch|ubuntu|fedora|mint|bazzite|steam ?os|nobara|cachy/.test(lower) ? 'Linux' : 'Windows';
  const jokes = [];
  if (/\bps[45]\b|playstation|xbox|series [xs]|console/.test(lower)) jokes.push('console');
  if (/\bmac(book)?\b|apple|m[1-4] (pro|max|ultra)/.test(lower)) jokes.push('mac');
  if (/calorie|kcal/.test(lower)) jokes.push('calories');
  if (/girlfriend|gf|wife|femboy/.test(lower)) jokes.push('plusone');
  if (/potato|toaster|calculator|nokia/.test(lower)) jokes.push('potato');
  if (/\bintegrated\b|uhd graphics|iris|vega \d/.test(lower) && !gpu) jokes.push('igpu');
  return {
    gpu: gpu ? gpu.name : null,
    cpu: cpu ? cpu.name : null,
    cpuApprox: cpu?.approx || null,
    vram: vramMatch ? +vramMatch[1] : gpu ? gpu.vram : null,
    ram,
    os,
    jokes,
  };
}

// ---------- Judging ----------

const modeOf = (entry, rt) => {
  const want = rt ? 'on' : 'off';
  if (entry.modes?.[want]) return entry.modes[want];
  return entry.rt === want ? entry : null;
};

// Can this build run on that brand / system, by the Lab's own labels?
function compat(entry, id, vendor, os) {
  const notes = [];
  if (LINUX_ONLY.has(id) && os !== 'Linux') return { ok: false, why: 'Linux-only build' };
  const byV = entry.byVendor || {};
  const vendors = Object.entries(byV).filter(([, x]) => x.reports >= VENDOR_MIN_REPORTS && Number.isFinite(x.fps));
  const best = Math.max(0, ...vendors.map(([, x]) => x.fps));
  const mine = byV[vendor];
  let vendorTested = false;
  if (mine && mine.reports >= VENDOR_MIN_REPORTS && Number.isFinite(mine.fps)) {
    if (mine.fps < best * 0.5) return { ok: false, why: `runs badly on ${vendor}` };
    vendorTested = true;
  } else notes.push(`few ${vendor} reports`);
  if (os === 'Linux' && !LINUX_ONLY.has(id)) {
    const lin = entry.byOs?.Linux;
    if (!lin || lin.reports < VENDOR_MIN_REPORTS) notes.push('barely tested on Linux');
  }
  return { ok: true, vendorTested, notes };
}

// Raw multiplier over the lab fps, before the cap.
export function scaleFor(gpu, cpu, res, hw) {
  const r = RESOLUTIONS[res] || RESOLUTIONS['4k'];
  const g = Math.max(1, gpu.index * r.gpu) / 100;
  const c = Math.max(1, cpu.index) / 100;
  return g ** hw.gpuExponent * c ** hw.cpuExponent;
}

export function predictFps(refFps, gpu, cpu, res, hw) {
  return refFps * Math.min(MAX_SCALE, scaleFor(gpu, cpu, res, hw));
}

const tierRank = { in: 2, squeeze: 1, out: 0 };

export function judgeBuild(id, entry, rig, hw) {
  const m = modeOf(entry, rig.rt);
  if (!m || !m.lab?.playable || !Number.isFinite(m.fps)) return null;
  const c = compat(m, id, rig.gpu.vendor, rig.os);
  const res = RESOLUTIONS[rig.res] || RESOLUTIONS['4k'];
  const fps = predictFps(m.fps, rig.gpu, rig.cpu, rig.res, hw);
  const capped = scaleFor(rig.gpu, rig.cpu, rig.res, hw) > MAX_SCALE;
  const needVram = m.gta?.vramGb ? m.gta.vramGb * res.vram : null;
  const needRam = m.gta?.ramGb || null;
  const vramShort = needVram ? needVram - rig.vram : 0;
  const ramShort = needRam ? needRam - rig.ram : 0;
  const problems = [];
  let tier = fps >= FPS_IN ? 'in' : fps >= FPS_SQUEEZE ? 'squeeze' : 'out';
  if (vramShort > 2) { tier = 'out'; problems.push(`needs ~${needVram.toFixed(0)} GB VRAM`); }
  else if (vramShort > 0) { tier = tier === 'in' ? 'squeeze' : tier; problems.push(`VRAM tight (~${needVram.toFixed(0)} GB used)`); }
  if (ramShort > 4) { tier = 'out'; problems.push(`needs ~${needRam} GB RAM`); }
  else if (ramShort > 0) { tier = tier === 'in' ? 'squeeze' : tier; problems.push(`RAM tight (~${needRam} GB used)`); }
  if (!c.ok) { tier = 'out'; problems.unshift(c.why); }
  const testers = m.testers || 0;
  return {
    id, name: entry.name, repo: entry.repo, fps, refFps: m.fps, capped, needVram, needRam, tier,
    problems, notes: c.ok ? c.notes : [], compatible: c.ok, vendorTested: c.ok && c.vendorTested,
    verified: testers >= MIN_TESTERS, testers, flagged: Boolean(m.burst ?? entry.burst),
    score: m.lab?.score ?? null, render: m.render ?? m.gta?.render ?? null, crashesPerHour: m.crashesPerHour ?? null,
  };
}

// Best seat in the house: verdict first, then trust (verified, tested on your brand, not flagged), then fps.
const rank = (b) => [tierRank[b.tier], b.compatible ? 1 : 0, b.verified ? 1 : 0, b.vendorTested ? 1 : 0, b.flagged ? 0 : 1, b.fps];
const cmp = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };

export function judge(rig, community, hw) {
  const results = Object.entries(community.builds || {})
    .map(([id, e]) => judgeBuild(id, e, rig, hw))
    .filter(Boolean)
    .sort(cmp);
  const best = results[0] || null;
  const verdict = best ? best.tier : 'out';
  return { verdict, best, results };
}

export function findGpu(hw, name) { return hw.gpus.find((g) => g.name === name) || null; }
export function findCpu(hw, name) { return hw.cpus.find((c) => c.name === name) || null; }
