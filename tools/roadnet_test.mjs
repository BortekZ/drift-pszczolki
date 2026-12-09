// Self-check for src/roadnet.js on the real map: node tools/roadnet_test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildRoadNet } from '../src/roadnet.js';

const map = JSON.parse(readFileSync(new URL('../data/map.json', import.meta.url), 'utf8'));
const net = buildRoadNet(map.roads);
const junctions = net.nodes.filter(n => n.e.length > 2).length;
assert(junctions > 50, 'ways must share junction nodes, got ' + junctions);
const start = net.nearest(49, 870); // spawn on ul. Łąkowa
let reach = 0;
for (let i = 0; i < net.nodes.length; i += 25) if (net.nodes[i].e.length && net.path(start, i)) reach++;
const sampled = net.nodes.filter((n, i) => i % 25 === 0 && n.e.length).length;
assert(reach / sampled > 0.8, `most of the village must be reachable from the spawn: ${reach}/${sampled}`);
const p = net.path(start, start);
assert.deepEqual(p, [start]);
console.log('ok', { nodes: net.nodes.length, junctions, reachable: `${reach}/${sampled}` });
