// Refreshes the bundled snapshots in public/data from portwatch-vi.xyz.
// community.json is also fetched live by the Worker; the snapshot is the fallback.
// The hardware tables are a JS module upstream: we pull out just the two arrays with a regex
// and evaluate them as plain array literals, so none of the upstream module's code runs.
import { writeFile } from 'node:fs/promises';

const BASE = 'https://portwatch-vi.xyz';
const get = async (p) => { const r = await fetch(BASE + p); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.text(); };

const js = await get('/assets/js/lab-hardware.js');
const grab = (name) => {
  const m = js.match(new RegExp(`export const ${name} = (\\[[\\s\\S]*?\\n\\])\\.map`));
  if (!m) throw new Error(`no ${name} table`);
  const body = m[1].replace(/\/\/.*$/gm, '');
  if (!/^[\s\[\]'",.\w+()\-\/&:]*$/.test(body)) throw new Error(`${name} table has unexpected characters`);
  return JSON.parse(body.replace(/'/g, '"').replace(/,(\s*\])/g, '$1'));
};
const gpus = grab('GPUS').map(([name, vendor, vram, index]) => ({ name, vendor, vram, index }));
const cpus = grab('CPUS').map(([name, index]) => ({ name, index }));
const ref = 'RTX 4070 / Ryzen 7 7700X';
await writeFile('public/data/hardware.json', JSON.stringify({ source: `${BASE}/assets/js/lab-hardware.js`, fetched: new Date().toISOString(), reference: ref, gpuExponent: 0.85, cpuExponent: 0.35, gpus, cpus }, null, 1));
await writeFile('public/data/community.json', await get('/data/community.json'));
console.log(`hardware: ${gpus.length} GPUs, ${cpus.length} CPUs; community snapshot saved`);
