import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSpecs, judge, findGpu, findCpu, predictFps } from '../public/judge.js';

const hw = JSON.parse(readFileSync(new URL('../public/data/hardware.json', import.meta.url)));
const community = JSON.parse(readFileSync(new URL('../public/data/community.json', import.meta.url)));

// Real comments from the r/FitGirlRepack thread, with what the parser should read.
const cases = [
  ['Intel i9 10900f - RTX 3090 - 32GB ddr4 3200mhz ram', { gpu: 'RTX 3090', ram: 32 }],
  ['CPU: AMD Ryzen 7 9700X\n\nRAM: 64 GB DDR5-6000\n\nGPU: RTX 5070\n\nCalories per day: 5000', { gpu: 'RTX 5070', cpu: 'Ryzen 7 9700X', ram: 64 }],
  ['Ryzen 5 7640hs\n\nRTX 3050 6GB\n\n16GB RAM', { gpu: 'RTX 3050', ram: 16 }],
  ['13900k 4080, 64gb 6400mhz ddr5.', { gpu: 'RTX 4080', cpu: 'Core i9-13900K', ram: 64 }],
  ['3060ti 5700x 16gb ram 3200mhz', { gpu: 'RTX 3060 Ti', cpu: 'Ryzen 7 5700X', ram: 16 }],
  ['4070 Ti S - 5800x - 32GB DDR4', { gpu: 'RTX 4070 Ti Super', cpu: 'Ryzen 7 5800X', ram: 32 }],
  ['Rtx 2060 super, i9 10900k, 64gb trident z royale ram', { gpu: 'RTX 2060 Super', cpu: 'Core i9-10900K', ram: 64 }],
  ['Ryzen 7 5700x3d, 16gb ddr4 (can get 16 more) RTX 3070 8gb', { gpu: 'RTX 3070', cpu: 'Ryzen 7 5700X3D', ram: 16 }],
  ['RX 6700 xt, 12 VRAM, 16 RAM, ryzen 7 3700x', { gpu: 'RX 6700 XT', cpu: 'Ryzen 7 3700X' }],
  ['rtx 3060 12gb, i5-12400f, 32gb', { gpu: 'RTX 3060 12GB', cpu: 'Core i5-12400F', ram: 32 }],
  ['1080ti', { gpu: 'GTX 1080 Ti' }],
];

for (const [text, want] of cases) {
  test(`parses: ${text.slice(0, 40)}`, () => {
    const got = parseSpecs(text, hw);
    for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, `${k} in ${JSON.stringify(got)}`);
  });
}

test('console owners get the joke', () => assert.deepEqual(parseSpecs('I have a ps5.', hw).jokes, ['console']));

const rig = (g, c, ram, res = '1080p', os = 'Windows') => {
  const gpu = findGpu(hw, g), cpu = findCpu(hw, c);
  return { gpu, cpu, vram: gpu.vram, ram, os, res, rt: false };
};

test('reference PC reproduces the lab fps at 4K', () => {
  assert.equal(predictFps(18.6, findGpu(hw, 'RTX 4070'), findCpu(hw, 'Ryzen 7 7700X'), '4k', hw), 18.6);
});
test('RTX 4090 + 9800X3D + 64GB walks in at 1080p', () => assert.equal(judge(rig('RTX 4090', 'Ryzen 7 9800X3D', 64), community, hw).verdict, 'in'));
test('RTX 3070 8GB + 16GB RAM is turned away (as in the thread)', () => assert.equal(judge(rig('RTX 3070', 'Ryzen 7 5700X3D', 16), community, hw).verdict, 'out'));
test('GT 1030 is turned away', () => assert.equal(judge(rig('GT 1030', 'Core i5-4590', 8), community, hw).verdict, 'out'));
test('Linux-only builds never seat a Windows guest', () => {
  const r = judge(rig('RX 7900 XTX', 'Ryzen 7 7800X3D', 32), community, hw);
  assert.ok(r.results.filter((b) => b.id === 'victory-xmem').every((b) => b.tier === 'out'));
});

test('estimates never exceed 2x the lab measurement', () => {
  const fps = predictFps(14, findGpu(hw, 'RTX 5090'), findCpu(hw, 'Ryzen 7 9800X3D'), '1440p', hw);
  assert.equal(fps, 28);
});
test('a 5090 at 1440p output with RT on is flagged as capped, not promised 50 fps', () => {
  const r = judge({ ...rig('RTX 5090', 'Ryzen 7 9800X3D', 64, '1440p'), rt: true }, community, hw);
  const fox = r.results.find((b) => b.id === 'foxhound');
  assert.ok(fox.capped);
  assert.ok(fox.fps <= fox.refFps * 2);
});
