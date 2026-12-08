import { RESOLUTIONS, MAX_SCALE, FPS_IN, FPS_SQUEEZE, LINUX_ONLY, parseSpecs, judge, findGpu, findCpu } from './judge.js';

const $ = (s) => document.querySelector(s);
const el = {
  form: $('#specs'), free: $('#free'), gpu: $('#gpu'), cpu: $('#cpu'), vram: $('#vram'), ram: $('#ram'),
  res: $('#res'), hint: $('#hint'), photo: $('#photo'), img: $('#bouncer'), stamp: $('#stamp'), line: $('#line'),
  band: $('#band'), bandBuild: $('#band-build'), bandFps: $('#band-fps'), meter: $('#meter'), facts: $('#band-facts'),
  share: $('#share'), builds: $('#builds'), lineupSub: $('#lineup-sub'), dataStamp: $('#data-stamp'),
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const repoUrl = (repo) => (/^[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(repo) ? `https://${repo}` : `https://github.com/${repo}`);

let hw, community, judged = false, jokes = [], lastParsed = "";

// web/telemetry.js (deferred) may be missing, blocked or still loading; never let it break the page.
const track = (name, props) => { try { window.telemetry?.track(name, props); } catch {} };
const report = (err, phase) => { try { window.telemetry?.error(err, phase); } catch {} };

// ---------- Lines ----------
const LINES = {
  idle: ['Specs. Now.', 'Line starts behind the velvet rope. Specs first.', 'No specs, no entry.'],
  in: [
    'You\'re good. Go on in. Don\'t touch the DJ.',
    'Yeah, alright. Leonida\'s that way.',
    'Nice rig. Door\'s open, champ.',
    'Respect. Wristband\'s on me.',
  ],
  squeeze: [
    '…Fine. You can squeeze in. One crash and you\'re out.',
    'I\'ll let it slide. Don\'t make me regret this.',
    'You\'re on the list. Barely. Keep the settings humble.',
  ],
  out: [
    'Not tonight, pal.',
    'Nah. Step aside.',
    'Turn around. Walk away.',
    'Try again after payday.',
  ],
};
function reasonLine(best, rig) {
  if (!best) return 'None of tonight\'s builds run on that setup. Not tonight.';
  const p = best.problems.join(' ');
  if (/VRAM/.test(p) && best.needVram - rig.vram > 2) return `${rig.vram} gigs of VRAM? These builds eat ~${Math.round(best.needVram)}. Not tonight.`;
  if (/RAM/.test(p) && best.needRam - rig.ram > 4) return `${rig.ram} gigs of RAM? It wants ~${best.needRam}. Come back with more sticks.`;
  if (best.fps < 8) return `~${best.fps.toFixed(0)} fps. That's a PowerPoint, not a party.`;
  return `~${best.fps.toFixed(0)} fps on your best shot. That's a slideshow. Not tonight.`;
}
function jokeLine(tier) {
  if (jokes.includes('console')) return 'Consoles use the front entrance, pal. This line\'s for PCs.';
  if (jokes.includes('mac')) return 'Is that a Mac? Sir, this is a nightclub.';
  if (jokes.includes('potato')) return 'I don\'t judge produce. Next.';
  if (jokes.includes('calories') && tier !== 'out') return 'Calories checked. FatBoy ✅ — get in.';
  if (jokes.includes('plusone') && tier === 'out') return 'Your plus-ones can come in. You can\'t.';
  if (jokes.includes('plusone') && tier === 'in') return 'For the plus-ones alone. Get in.';
  if (jokes.includes('igpu')) return 'Integrated graphics? Kid, go home.';
  return null;
}

// ---------- Setup ----------
// One retry covers a dropped connection or flaky mobile network ("Failed to fetch").
async function getJson(url, tries = 2) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url} returned ${r.status}`);
      return await r.json();
    } catch (err) {
      if (i >= tries) throw err;
      await new Promise((ok) => setTimeout(ok, 800));
    }
  }
}

async function load() {
  const [h, c] = await Promise.all([
    getJson('/data/hardware.json'),
    fetch('/api/community').then((r) => {
      if (!r.ok) throw new Error();
      r._src = r.headers.get('x-data-source') || 'live';
      return r.json().then((j) => Object.assign(j, { _src: r._src }));
    }).catch(() => getJson('/data/community.json').then((j) => Object.assign(j, { _src: 'snapshot' }))),
  ]);
  hw = h; community = c;
  track('data_loaded', { source: c._src });
  $('#gpu-list').innerHTML = hw.gpus.map((g) => `<option value="${esc(g.name)}">${esc(g.vendor)} · ${g.vram} GB</option>`).join('');
  $('#cpu-list').innerHTML = hw.cpus.map((x) => `<option value="${esc(x.name)}"></option>`).join('');
  el.res.insertAdjacentHTML('beforeend', Object.entries(RESOLUTIONS).map(([k, r]) =>
    `<label><input type="radio" name="res" value="${k}"${k === '1080p' ? ' checked' : ''}><span>${esc(r.label)}<small>${esc(r.sub)}</small></span></label>`).join(''));
  const when = new Date(community.updated);
  const tot = community.totals || {};
  el.dataStamp.textContent = `PortWatch Lab data (${community._src}) · updated ${isNaN(when) ? '?' : when.toLocaleString()} · ${tot.testers ?? '?'} testers · ${tot.reports ?? '?'} reports`;
  fromUrl();
}

function fromUrl() {
  const q = new URLSearchParams(location.search);
  if (!q.get('gpu')) { renderLineup(null); return; }
  el.gpu.value = q.get('gpu');
  el.cpu.value = q.get('cpu') || '';
  el.vram.value = q.get('vram') || findGpu(hw, q.get('gpu'))?.vram || '';
  if (q.get('ram')) setSelect(el.ram, q.get('ram'));
  for (const [name, key] of [['res', 'res'], ['os', 'os'], ['rt', 'rt']]) {
    const v = q.get(key);
    const input = v && el.form.querySelector(`input[name="${name}"][value="${CSS.escape(v)}"]`);
    if (input) input.checked = true;
  }
  run('link');
}

function setSelect(sel, value) {
  const v = String(value);
  if (![...sel.options].some((o) => o.value === v)) {
    const o = new Option(v, v);
    const after = [...sel.options].find((x) => +x.value > +v);
    sel.add(o, after || null);
  }
  sel.value = v;
}

// ---------- Reading the form ----------
function readRig() {
  const gpu = findGpu(hw, el.gpu.value.trim()) || hw.gpus.find((g) => g.name.toLowerCase() === el.gpu.value.trim().toLowerCase());
  const cpuText = el.cpu.value.trim();
  const cpu = findCpu(hw, cpuText) || hw.cpus.find((c) => c.name.toLowerCase() === cpuText.toLowerCase())
    || (cpuText ? (() => { const p = parseSpecs(cpuText, hw); return p.cpu ? findCpu(hw, p.cpu) : null; })() : null);
  const radio = (n) => el.form.querySelector(`input[name="${n}"]:checked`)?.value;
  return {
    gpu, cpu,
    cpuGuessed: !cpu,
    vram: +el.vram.value || gpu?.vram || 8,
    ram: +el.ram.value || 16,
    os: radio('os') || 'Windows',
    res: radio('res') || '1080p',
    rt: radio('rt') === 'on',
  };
}

function run(via) {
  const rig = readRig();
  el.gpu.classList.toggle('unknown', Boolean(el.gpu.value.trim()) && !rig.gpu);
  el.cpu.classList.toggle('unknown', Boolean(el.cpu.value.trim()) && !rig.cpu);
  if (!rig.gpu) {
    show('out', el.gpu.value.trim() ? 'Never heard of that card. Pick one off the list.' : jokeLine('out') || 'No graphics card? No entry.', null, rig);
    el.hint.textContent = el.gpu.value.trim() ? 'Pick your graphics card from the list so he can look it up.' : 'Tell him your graphics card at least.';
    renderLineup(null);
    return;
  }
  // An unknown processor: assume a mid-range one rather than turning them away for it.
  const cpu = rig.cpu || { name: 'unknown CPU', index: 70 };
  el.hint.textContent = rig.cpu ? '' : el.cpu.value.trim() ? 'Processor not on his list. Guessing a mid-range one (about a Ryzen 5 5600).' : 'No processor given. Guessing a mid-range one.';
  const result = judge({ ...rig, cpu }, community, hw);
  const tier = result.verdict;
  const line = jokeLine(tier) || (tier === 'out' ? `${pick(LINES.out)} ${reasonLine(result.best, rig)}` : pick(LINES[tier]));
  show(tier, line, result, rig);
  renderLineup(result, rig);
  judged = true;
  if (via) {
    track('verdict', {
      via, tier, gpu: rig.gpu.name, cpu: rig.cpu?.name, cpu_guessed: rig.cpuGuessed, vram: rig.vram, ram: rig.ram,
      res: rig.res, os: rig.os, rt: rig.rt, best_build: result.best?.id, fps: result.best ? Math.round(result.best.fps * 10) / 10 : undefined,
    });
  }
}

// ---------- Rendering ----------
const STAMP = { in: 'Admitted', squeeze: 'On probation', out: 'Denied' };

function show(tier, line, result, rig) {
  const wasTier = el.photo.dataset.tier;
  const src = tier === 'out' ? '/img/bouncer-no.jpg?v=2' : '/img/bouncer-in.jpg?v=2';
  if (!el.img.src.endsWith(src)) {
    el.img.src = src;
    el.img.alt = tier === 'out' ? 'The bouncer, arms folded, blocking the door' : 'The bouncer holding the door open for you';
    el.photo.classList.remove('swap'); void el.photo.offsetWidth; el.photo.classList.add('swap');
  }
  el.photo.dataset.tier = tier;
  if (wasTier === tier && tier === 'out') { el.photo.style.animation = 'none'; void el.photo.offsetWidth; el.photo.style.animation = ''; }
  el.stamp.textContent = STAMP[tier];
  el.stamp.classList.remove('on'); void el.stamp.offsetWidth; el.stamp.classList.add('on');
  el.line.textContent = line;

  const best = result?.best;
  if (!best) { el.band.hidden = true; return; }
  el.band.hidden = false;
  el.bandBuild.textContent = best.name;
  el.bandBuild.href = repoUrl(best.repo);
  el.bandFps.textContent = best.fps.toFixed(1);
  el.meter.className = `meter-fill ${best.tier}`;
  requestAnimationFrame(() => { el.meter.style.width = `${Math.min(100, (best.fps / 60) * 100)}%`; });
  const facts = [];
  facts.push([`${rig.gpu.name} · ${rig.cpuGuessed ? '~mid CPU' : rig.cpu.name}`, '']);
  facts.push([`${RESOLUTIONS[rig.res].label}${rig.rt ? ' · RT on' : ''}`, '']);
  facts.push([`measured ${best.refFps.toFixed(1)} fps on RTX 4070 · no frame gen`, '']);
  if (best.capped) facts.push([`capped at ${MAX_SCALE}× measured: nothing tested faster`, 'warn']);
  if (best.needVram) facts.push([`${rig.vram} GB VRAM · needs ~${Math.round(best.needVram)}`, rig.vram >= best.needVram ? 'good' : best.needVram - rig.vram > 2 ? 'bad' : 'warn']);
  if (best.needRam) facts.push([`${rig.ram} GB RAM · needs ~${best.needRam}`, rig.ram >= best.needRam ? 'good' : best.needRam - rig.ram > 4 ? 'bad' : 'warn']);
  if (best.verified) facts.push([`${best.testers} testers`, 'good']); else facts.push([`only ${best.testers} testers`, 'warn']);
  if (best.crashesPerHour != null) facts.push([`${best.crashesPerHour.toFixed(1)} crashes/hr`, best.crashesPerHour > 1 ? 'warn' : '']);
  for (const n of best.notes) facts.push([n, 'warn']);
  if (best.flagged) facts.push(['many reports from new accounts', 'warn']);
  el.facts.innerHTML = facts.map(([t, c]) => `<li class="${c}">${esc(t)}</li>`).join('');
  el.share.textContent = 'Copy link to this verdict';
}

function renderLineup(result, rig) {
  if (!result) {
    // Before judging: show builds by the Lab's reference fps.
    const rows = Object.entries(community.builds)
      .map(([id, e]) => ({ id, e, m: e.modes?.off || e }))
      .filter((x) => x.m.lab?.playable && Number.isFinite(x.m.fps))
      .sort((a, b) => b.m.fps - a.m.fps);
    el.lineupSub.textContent = 'Every playable community build, by average fps on the Lab\'s reference RTX 4070 + Ryzen 7 7700X at 1440p→4K. Post your specs to see yours.';
    el.builds.innerHTML = rows.map(({ id, e, m }, i) => row({
      id, name: e.name, repo: e.repo, fps: m.fps, tier: m.fps >= FPS_IN ? 'in' : m.fps >= FPS_SQUEEZE ? 'squeeze' : 'out',
      testers: m.testers, verified: m.testers >= 25, needVram: m.gta?.vramGb, needRam: m.gta?.ramGb, problems: [], notes: LINUX_ONLY.has(id) ? ['Linux only'] : [], flagged: m.burst ?? e.burst, compatible: true,
    }, i, null)).join('');
    return;
  }
  el.lineupSub.textContent = `Your estimated average fps on each playable build at ${RESOLUTIONS[rig.res].label}${rig.rt ? ' with ray tracing' : ''}. Scaled from the Lab's RTX 4070 measurement, never past ${MAX_SCALE}× it, no frame gen. Marks at 20 and 30 fps.`;
  const rows = [...result.results].sort((a, b) => (b.compatible - a.compatible) || (b.fps - a.fps));
  el.builds.innerHTML = rows.length ? rows.map((b, i) => row(b, i, rig, result.best?.id === b.id)).join('')
    : '<li class="empty">No playable builds in that mode yet. Try ray tracing off.</li>';
}

function row(b, i, rig, mine = false) {
  const pct = Math.min(100, (b.fps / 60) * 100);
  const tags = [];
  if (mine) tags.push(['your pick', 'ok']);
  tags.push([b.verified ? `${b.testers} testers` : `${b.testers} testers · unverified`, b.verified ? '' : 'warn']);
  if (!b.compatible) tags.push([b.problems[0], 'bad']);
  for (const n of b.notes || []) tags.push([n, 'warn']);
  if (b.flagged) tags.push(['new-account surge', 'warn']);
  const need = (have, want, slack, unit) => {
    if (!want) return `<span>${unit} ?</span>`;
    const cls = rig == null ? '' : have >= want ? '' : want - have > slack ? 'need-bad' : 'need-warn';
    return `<span class="${cls}">${unit} ~${Math.round(want)} GB</span>`;
  };
  return `<li class="b ${b.tier}${mine ? ' mine' : ''}" style="animation-delay:${Math.min(i, 12) * 35}ms">
    <div class="b-name"><a href="${esc(repoUrl(b.repo))}" target="_blank" rel="noopener">${esc(b.name)}</a>
      <div class="b-tags">${tags.map(([t, c]) => `<span class="tag ${c}">${esc(t)}</span>`).join('')}</div></div>
    <div class="b-bar"><div class="bar"><span style="width:${pct}%"></span><i style="left:33.33%"></i><i style="left:50%"></i></div>
      <div class="bar-cap">${need(rig?.vram, b.needVram, 2, 'VRAM')}${need(rig?.ram, b.needRam, 4, 'RAM')}<span>${rig ? `lab ref ${b.refFps.toFixed(1)}${b.capped ? ' · capped' : ''}` : 'ref PC'}</span></div></div>
    <div class="b-fps">${b.fps.toFixed(1)}<small>fps</small></div>
  </li>`;
}

// ---------- Events ----------
el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.free.value.trim();
  // Read the post only when it's new, so fixes made in the boxes afterwards aren't overwritten.
  if (text && text !== lastParsed) {
    lastParsed = text;
    const p = parseSpecs(text, hw);
    jokes = p.jokes;
    const filled = [];
    if (p.gpu) { el.gpu.value = p.gpu; el.vram.value = p.vram ?? ''; filled.push(el.gpu, el.vram); } else if (!p.jokes.length) el.gpu.value = '';
    if (p.cpu) { el.cpu.value = p.cpu; filled.push(el.cpu); }
    if (p.ram) { setSelect(el.ram, p.ram); filled.push(el.ram); }
    for (const f of filled) { f.classList.remove('filled'); void f.offsetWidth; f.classList.add('filled'); }
    const os = el.form.querySelector(`input[name="os"][value="${p.os}"]`); if (os) os.checked = true;
    for (const kind of p.jokes) track('joke', { kind });
    if (!p.gpu && p.jokes.length) {
      show('out', jokeLine('out'), null, readRig());
      el.hint.textContent = '';
      return;
    }
  } else if (!text) jokes = [];
  run(text ? 'text' : 'form');
  syncUrl();
  if (window.matchMedia('(max-width: 880px)').matches) $('.door').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

el.gpu.addEventListener('change', () => {
  const g = findGpu(hw, el.gpu.value.trim());
  if (g) el.vram.value = g.vram;
});
for (const ev of ['change', 'input']) {
  el.form.addEventListener(ev, (e) => {
    if (e.target === el.free || !judged) return;
    if (ev === 'input' && (e.target === el.gpu || e.target === el.cpu)) return; // wait for a pick
    jokes = [];
    run();
    syncUrl();
  });
}

function syncUrl() {
  const rig = readRig();
  if (!rig.gpu) return;
  const q = new URLSearchParams({ gpu: rig.gpu.name, vram: rig.vram, ram: rig.ram, res: rig.res, os: rig.os, rt: rig.rt ? 'on' : 'off' });
  if (rig.cpu) q.set('cpu', rig.cpu.name);
  history.replaceState(null, '', `?${q}`);
}

el.share.addEventListener('click', async () => {
  syncUrl();
  track('share_copied');
  try { await navigator.clipboard.writeText(location.href); el.share.textContent = 'Copied. Go flex (or cope).'; }
  catch { el.share.textContent = location.href; }
});

load().catch((err) => {
  console.error(err);
  report(err, 'load');
  el.line.textContent = 'Guest list didn\'t load. Refresh and try again.';
});
