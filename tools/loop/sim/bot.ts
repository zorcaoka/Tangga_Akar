// Headless run simulator for Ember Ascent (gameplay lane).
// Runs the real GameSimulation + CrateManager in Node with stubbed render/audio and simple bot
// policies, then prints a JSON/markdown report. Build+run with tools/loop/sim/run.sh.
import { clearStorage, seedMath } from './stubs';
import * as THREE from 'three';
import { GameSimulation } from '../../../src/game/simulation';
import { CrateManager } from '../../../src/game/crates';
import { FIXED_DT, SPT, HAMMER_LEVELS, HAMMER_MAX, STATION_INTERVAL, isGapStep, oreIndexAt, rockIndexAt } from '../../../src/game/constants';
import { seedGameRandom } from '../../../src/game/rng';

console.warn = () => {};
const audio: any = new Proxy({}, { get: () => () => {} });

class StubWorld {
  chunks = new Set<number>();
  constructor(private crates: CrateManager) {}
  setCheckpoint() {}
  clearCheckpoints() {}
  ensureChunks(idx: number) {
    const pc = Math.floor(idx / SPT);
    for (let c = Math.max(0, pc - 1); c <= pc + 2; c++) {
      if (!this.chunks.has(c)) { this.chunks.add(c); this.crates.populateChunk(c); }
    }
    for (const c of [...this.chunks]) {
      if (c < pc - 1 || c > pc + 2) { this.chunks.delete(c); this.crates.depopulateChunk(c); }
    }
  }
  reset(idx: number) {
    for (const c of [...this.chunks]) { this.chunks.delete(c); this.crates.depopulateChunk(c); }
    this.ensureChunks(idx);
  }
}

export interface Policy {
  name: string;
  crateGap: number; // min lava gap to stop for a crate
  crateMax: number; // max slots used before ignoring crates
  oreGap: number; // min lava gap to mine (Infinity = never)
  buyHammer: boolean;
  buyRope: boolean;
  clickHz: number;
  stationDwell: number;
  hesitate: number; // pauses per second of 0.4-2s (reading, nerves, thumb off the button)
}
export const POLICIES: Policy[] = [
  { name: 'runner', crateGap: Infinity, crateMax: 0, oreGap: Infinity, buyHammer: true, buyRope: false, clickHz: 6, stationDwell: 3, hesitate: 0 },
  { name: 'careful', crateGap: 14, crateMax: 8, oreGap: 24, buyHammer: true, buyRope: true, clickHz: 6, stationDwell: 6, hesitate: 0 },
  { name: 'greedy', crateGap: 7, crateMax: 16, oreGap: 12, buyHammer: true, buyRope: false, clickHz: 6, stationDwell: 6, hesitate: 0 },
  { name: 'casual', crateGap: 10, crateMax: 10, oreGap: 18, buyHammer: true, buyRope: true, clickHz: 4, stationDwell: 10, hesitate: 0.15 },
];

export interface RunReport {
  policy: string; seed: number; runNo: number;
  maxStep: number; timeSec: number; end: string; burns: number; ropeSaves: number;
  coinsEarned: number; cratesDelivered: number; oresMined: number; rocks: number;
  rockSecTotal: number; rockSecMax: number; stations: number;
  surges: number; closeCalls: number; meanGap: number; pctTimeCrit: number; pctTimeIdleSafe: number;
  choices: number; choicesPerMin: number; eventGapMean: number; eventGapMax: number;
  hammerEnd: number; oilOuts: number; darkSec: number; firstBurnSec: number;
  layout: string; // first rock/ore/chasm steps of this run (variety check)
}

const MAX_SEC = 20 * 60;

export function playRun(sim: GameSimulation, pol: Policy, seed: number, runNo: number): RunReport {
  const s: any = sim;
  sim.restartRun();
  const pts0 = sim.pts; const del0 = sim.delivered;
  let t = 0; let clickT = 0; let stationT = 0; let lastStationIdx = -1; let stationDone = -1;
  let burns = 0; let ropes0 = sim.items.rope ?? 0; let ropeSaves = 0; let prevFalls = 0;
  let rocks = 0; let rockSec = 0; let rockSecMax = 0; let curRock = -1; let curRockT = 0;
  let stations = 0; let surges = 0; let prevTide = 'none'; let closeCalls = 0; let inClose = false;
  let gapSum = 0; let gapN = 0; let critT = 0; let safeT = 0; let oresMined = 0; let prevOres = 0;
  const seenCrate = new Set<number>(); const seenOre = new Set<number>(); const countedOre = new Set<number>(); let choices = 0;
  const events: number[] = []; let lastIdx = 0; let lastMoveT = 0; let end = 'timeout';
  let pauseT = 0; let oilOuts = 0; let darkT = 0; let prevOilOut = false; let firstBurn = -1; let prevCargo = 0;
  const ev = () => events.push(t);

  while (t < MAX_SEC) {
    if (sim.flow === 'gameover') { end = sim.gameOverReason; break; }
    if (sim.flow === 'station') {
      if (stationT === 0) {
        sim.sellAll();
        if (pol.buyHammer) while (sim.hammerLv < HAMMER_MAX && sim.pts >= HAMMER_LEVELS[sim.hammerLv + 1].price) sim.buyHammer();
        if (pol.buyRope && (sim.items.rope ?? 0) < 1 && sim.pts >= 60) sim.buyItem('rope' as any);
        if (pol.buyRope && (sim.items.oil ?? 0) < 1 && sim.pts >= 25) sim.buyItem('oil' as any);
        if (sim.offeredContracts.length) choices++;
      }
      stationT += FIXED_DT;
      if (stationT >= pol.stationDwell) { sim.closeStation(); stationT = 0; }
    } else if (sim.flow === 'playing') {
      const gap = sim.getLavaGapSteps();
      const free = sim.prog >= 1 && !sim.picking && !sim.putting && !sim.fallS && !sim.rescue && !sim.pushing;
      let move = 1 as -1 | 0 | 1;
      if (pauseT <= 0 && Math.random() < pol.hesitate * FIXED_DT) pauseT = 0.4 + Math.random() * 1.6;
      if (pauseT > 0) { pauseT -= FIXED_DT; move = 0; }
      else if (free) {
        const tg = sim.hammerTarget();
        const adj = sim.adjCrate();
        if (adj && adj.d === 1 && !seenCrate.has(adj.c.k)) { seenCrate.add(adj.c.k); choices++; }
        if (sim.stationHere() && stationDone !== sim.idx) {
          stationDone = sim.idx; stations++; ev();
          sim.doPut(); move = 0;
        } else if (tg && tg.kind === 'rock') {
          move = 0;
          if (curRock !== tg.n) { curRock = tg.n; curRockT = 0; }
          clickT -= FIXED_DT;
          if (clickT <= 0) { clickT = 1 / pol.clickHz; sim.hammerHit(); }
        } else if (tg && tg.kind === 'ore' && !seenOre.has(tg.n) && gap >= pol.oreGap) {
          move = 0; clickT -= FIXED_DT;
          if (clickT <= 0) { clickT = 1 / pol.clickHz; const before = sim.ores.length; sim.hammerHit();
            if (sim.ores.length === before && s.skillBanner?.text?.startsWith('BAG')) seenOre.add(tg.n); }
        } else if (s.pushableGap() >= 0) {
          s.doPush(); move = 0;
        } else if (adj && adj.d === 1 && gap >= pol.crateGap && sim.usedSlots() < pol.crateMax) {
          sim.doTake(); move = 0;
        } else if (s.allyReachable() && pol.buyRope) {
          s.freeAlly(); move = 0;
        }
        if (tg && tg.kind === 'ore' && !countedOre.has(tg.n)) { countedOre.add(tg.n); choices++; }
        if ((sim.items.oil ?? 0) > 0 && sim.oil < 12) sim.useItem('oil' as any);
      }
      if (!free && sim.prog < 1 && sim.moveDir === 1) {
        // Look at where this step lands: stop there if something needs a decision.
        const k = sim.idx;
        const c = s.crates.crates.get(k + 1);
        const wantCrate = c && gap >= pol.crateGap && sim.usedSlots() < pol.crateMax;
        if ((k > 0 && k % STATION_INTERVAL === 0) || wantCrate || sim.rockBlocks(k + 1) || isGapStep(k + 1)
          || (oreIndexAt(k) >= 0 && !s.oresMined.has(oreIndexAt(k)) && gap >= pol.oreGap && !seenOre.has(oreIndexAt(k)))
          || (s.ally?.state === 'stuck' && Math.abs(s.ally.k - k) <= 1 && pol.buyRope)) move = 0;
      }
      sim.setMoveHold(move);
      gapSum += gap; gapN++;
      if (gap <= 8) critT += FIXED_DT;
      if (gap > 30) safeT += FIXED_DT;
      if (gap < 4 && !inClose) { inClose = true; }
      if (gap > 10 && inClose) { inClose = false; closeCalls++; }
    }
    sim.fixedUpdate(FIXED_DT);
    t += FIXED_DT;
    if (curRock >= 0) {
      if (sim.rocksDone.has(curRock)) {
        rocks++; rockSec += curRockT; rockSecMax = Math.max(rockSecMax, curRockT); curRock = -1; ev();
      } else curRockT += FIXED_DT;
    }
    if (sim.runFalls > prevFalls) { burns += sim.runFalls - prevFalls; prevFalls = sim.runFalls; inClose = false; ev(); if (firstBurn < 0) firstBurn = t; }
    const ropesNow = sim.items.rope ?? 0;
    if (ropesNow < ropes0) { ropeSaves++; ev(); }
    ropes0 = ropesNow;
    if (s.oresMined.size > prevOres) { oresMined++; prevOres = s.oresMined.size; ev(); }
    if (sim.tidePhase !== prevTide) { if (sim.tidePhase === 'warn') { surges++; ev(); } prevTide = sim.tidePhase; }
    if (sim.cargo.length > prevCargo) ev();
    prevCargo = sim.cargo.length;
    const out = sim.oil <= 0; if (out && !prevOilOut) oilOuts++; prevOilOut = out; if (out) darkT += FIXED_DT;
    if (sim.idx !== lastIdx) { lastIdx = sim.idx; lastMoveT = t; }
    if (t - lastMoveT > 90 && sim.flow === 'playing') { end = 'stuck'; break; }
  }
  if (curRock >= 0) { rockSec += curRockT; rockSecMax = Math.max(rockSecMax, curRockT); }
  const gaps: number[] = [];
  let prev = 0; for (const e of events) { gaps.push(e - prev); prev = e; }
  gaps.push(t - prev);
  return {
    policy: pol.name, seed, runNo, maxStep: sim.maxStepSession, timeSec: +t.toFixed(1), end, burns, ropeSaves,
    coinsEarned: sim.pts - pts0 + 0, cratesDelivered: sim.delivered - del0, oresMined, rocks,
    rockSecTotal: +rockSec.toFixed(1), rockSecMax: +rockSecMax.toFixed(1), stations, surges, closeCalls,
    meanGap: +(gapSum / Math.max(1, gapN)).toFixed(1), pctTimeCrit: +(100 * critT / t).toFixed(1),
    pctTimeIdleSafe: +(100 * safeT / t).toFixed(1), choices, choicesPerMin: +(choices / (t / 60)).toFixed(2),
    eventGapMean: +(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1), eventGapMax: +Math.max(...gaps).toFixed(1),
    hammerEnd: sim.hammerLv, oilOuts, darkSec: +darkT.toFixed(1), firstBurnSec: +firstBurn.toFixed(1),
    layout: layoutSig(),
  };
}

function layoutSig(): string {
  const out: string[] = [];
  for (let k = 0; k < 400; k++) {
    if (rockIndexAt(k) >= 0) out.push('r' + k);
    else if (oreIndexAt(k) >= 0) out.push('o' + k);
    else if (isGapStep(k)) out.push('g' + k);
  }
  return out.join(',');
}

function makeSim(): GameSimulation {
  const scene = new THREE.Scene();
  const crates = new CrateManager(scene, { crate: null, glow: null, stationSign: null } as any, () => {});
  const world = new StubWorld(crates);
  const sim = new GameSimulation(audio, world as any, crates, { reset() {} } as any, {} as any);
  world.ensureChunks(0);
  return sim;
}

// campaign: `runs` consecutive runs on one fresh profile (hammer/coins persist like a real player).
export function campaign(pol: Policy, seed: number, runs: number): RunReport[] {
  clearStorage(); seedMath(seed); seedGameRandom(seed);
  const sim = makeSim();
  sim.start?.();
  const out: RunReport[] = [];
  for (let r = 0; r < runs; r++) out.push(playRun(sim, pol, seed, r));
  return out;
}

const args = process.argv.slice(2);
const seeds = Number(args[0] ?? 12);
const runs = Number(args[1] ?? 6);
const all: RunReport[] = [];
const only = args[2];
for (const pol of POLICIES) {
  if (only && pol.name !== only) continue;
  for (let sd = 1; sd <= seeds; sd++) { const t0 = Date.now(); all.push(...campaign(pol, sd * 7919, runs)); process.stderr.write(`${pol.name} seed ${sd} ${Date.now() - t0}ms\n`); }
}
console.log(JSON.stringify(all));
