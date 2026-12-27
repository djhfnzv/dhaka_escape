// dev: time the roads start-up pass headless, with its phases (node game/dev/road_time.mjs)
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { THREE, stubScene } from './test/three_stub.mjs';
const GAME = join(dirname(fileURLToPath(import.meta.url)), '..');
const M = JSON.parse(fs.readFileSync(join(GAME, 'world', 'base.json'), 'utf8'));
const { createRoadsAsync } = await import(pathToFileURL(join(GAME, 'roads.js')).href);
const t0 = Date.now();
const roads = await createRoadsAsync({ THREE, scene: stubScene(), M, lazy: true, createCanvas: () => ({}) });
console.log('roads', Date.now() - t0, 'ms');
const st = roads.stats || roads.debug?.stats; console.log(JSON.stringify(st && st.phases));
console.log(JSON.stringify(roads.stats && roads.stats.pedestrian));
