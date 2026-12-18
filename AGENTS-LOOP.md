# Ember Ascent — improve/judge loop for parallel agents

Each agent session owns ONE lane (below) and runs this loop on its own, pushing small
improvements straight to `main` (Google AI Studio syncs from `main`, so the user sees each push live).

## The loop (repeat)
1. `git pull --rebase origin main`. Run `npm install` once per session.
2. Pick the single most visible weakness in your lane. Compare against the reference games
   listed for your lane (from your own knowledge: there is no video access in this sandbox,
   YouTube and most sites are blocked by the network proxy).
3. Make ONE small, shippable change (aim: < 1 hour of work, < ~300 changed lines).
4. Before/after shots:
   `tools/loop/snap.sh HEAD   /tmp/loop/old <port>` and
   `tools/loop/snap.sh WORKTREE /tmp/loop/new <port+1>` (use ports from your lane range).
5. Blind judge: `tools/loop/blind.py /tmp/loop/old /tmp/loop/new /tmp/loop/judge`, then launch
   a FRESH subagent (Agent tool) with only: the rubric below, your lane name, and the paths
   `/tmp/loop/judge/X` and `/tmp/loop/judge/Y`. Tell it to look at the PNGs with Read, not to open
   `.key`, and not to read git history or source. It answers "X", "Y" or "TIE" with reasons per
   scene, and a 1-10 score per rubric line for each side.
6. Read `.key`. Ship only if NEW wins (TIE counts as a loss unless the change is a pure
   performance/bug fix whose metrics.json improved and visuals did not get worse).
   If NEW loses, use the judge's reasons, revise, and judge again (max 3 tries, then drop it).
7. Ship: `npx tsc --noEmit -p .` and `npx vite build` must pass. Bump `GAME_VERSION` in
   `src/game/constants.ts` by one patch step (V3.0.1 -> V3.0.2 ...) and append one short
   line to the version-history comment above it. Commit with a message starting `[lane] `,
   `git pull --rebase origin main` (on a GAME_VERSION conflict: take the remote value and bump
   it again), re-run tsc + build after the rebase, then `git push origin main`.
   Never force-push. Never push a broken build.
8. Append one line to the "Ship log" at the bottom of this file in the same commit:
   `- V3.0.x [lane] what changed (judge: NEW won X/Y scenes)`.

## Rubric for the judge (score each side 1-10)
- Readability: can a new player tell what is happening and what to do?
- Atmosphere: does it feel like a tense, beautiful 1-bit horror climb?
- Craft: line quality, silhouette, composition, consistency of the 1-bit style.
- Juice: does the action (step, smash, mine, fall, lava) feel weighty and satisfying?
- Phone: does the phone layout fit, stay readable and leave the play area clear?

## Hard rules (from the owner; do not break)
- Strictly 1-bit output (black/white after the dither pass). No color.
- No new npm dependencies, no API keys, no network calls, no external assets: everything procedural.
- No per-frame object allocation or React setState per frame in hot paths.
- Respect `prefers-reduced-motion` (and the in-game reduce-motion setting) for any new motion.
- Do not touch the "Do not remove" / "Do not modify" comments in `vite.config.ts`.
- The repo must contain 0 occurrences of `__sim` / `__eng` in `src/` (the snap tool injects them
  only into a temp copy). Check before every commit.
- No personal data or credentials in code.
- Do not remove features or change core rules (economy, lava, rocks, hammer, ore, save format)
  unless your lane is "gameplay" and the change is additive. Save data must stay compatible
  (`tangga-akar-*` storage keys stay).
- Do not regress performance: compare `metrics.json` fps of old vs new (sandbox uses software
  GL, so only large drops count). The owner already reported the game is heavy on phones.
- Stay inside your lane's files where you can. If you must touch a shared file
  (`engine.ts`, `App.tsx`, `index.css`, `constants.ts`, `types.ts`), keep the edit small and
  rebase often to avoid conflicts with the other lanes.
- Do not open pull requests. Do not create branches for shipping: ship to `main`.

## Lanes
| lane | owns | references to beat | ports |
|---|---|---|---|
| hero | `src/game/hero2d.ts` | Celeste, Hollow Knight, Prince of Persia (1989) rotoscoped motion, Downwell | 4810-4819 |
| world | `src/game/environment.ts`, `world.ts`, `textures.ts`, `materials.ts`, `cyclopsArm.ts` | Return of the Obra Dinn (1-bit dither), Minit, World of Horror, Inside | 4820-4829 |
| feel | `src/game/rocks.ts`, `haptics.ts`, camera/FX parts of `engine.ts` (audio moved to the audio lane) | Vlambeer "art of screenshake", Downwell, Getting Over It, Jump King | 4830-4839 |
| ui | `src/App.tsx`, `src/index.css`, `Settings.tsx`, `CrateIcon.tsx` | Minit, Inscryption menus, Downwell HUD, mobile one-thumb layouts | 4840-4849 |
| perf | renderer setup in `engine.ts`, raster loops in `hero2d.ts` (coordinate with hero via small commits) | 60 FPS on a mid-range phone; Obra Dinn-style post-process at low cost | 4850-4859 |

| gameplay | `src/game/simulation.ts`, `crates.ts`, `ally.ts`, balance blocks in `constants.ts` | Downwell, Spelunky, Jump King, Dead Cells run structure | 4860-4869 |
| audio | `src/game/audio.ts` (procedural WebAudio only) | Inside, Limbo, Downwell, Celeste sound design | 4870-4879 |

### Judging lanes that screenshots cannot show
- gameplay: judge with numbers as well as screenshots. Write a headless bot/sim script (run the
  `GameSimulation` in Node or in the page via `__sim`) that plays many seeded runs with simple
  policies and reports run length, deaths by cause, coins, decisions per minute, time between
  events. Give the judge both builds' reports as X/Y and ask which run would be more fun and fair.
  Gameplay changes must be additive: no removed features, save data stays compatible.
- audio: the judge cannot hear. Render each sound offline (OfflineAudioContext in the page) to
  WAV, then give the judge X/Y spectrogram and waveform PNGs plus a measured report (peak/RMS
  loudness, duration, frequency content, clipping, how many voices play at once during a busy
  moment). Never raise master loudness to win; keep the mute and music settings working.

## Ship log
- V3.0.1 [hero] white hood framing black face, thicker 2px white silhouette rim (judge: NEW won 3/3 hero scenes)
- V3.0.2 [audio] material-aware hammer (rock clack / crystal ring / gold ring), break with debris + ore chime, transparent soft-clip, growl no longer truncated; offline render tools in tools/loop/audio (judge: NEW won 4/4 scenes)
- V3.0.3 [hero] cloak back/shade folds become a solid black mass, lantern-lit front: volume + light direction (judge: NEW won 3/3 hero scenes)
- V3.0.4 [audio] wooden footsteps: alternating feet, pitched knock + scuff with variation, occasional rung creak; fewer debris voices (judge: NEW won 2/3 scenes)
- V3.0.5 [feel] hammer impact frame: starburst flash, shock ring, dust puffs, rock squash, hit-stop + haptics on every hit; seq-* flipbook capture in shots.cjs (judge: NEW won smash+hit seqs, rest TIE)
- V3.0.6 [audio] lava rumble rises with danger (longer sub, more bubbles, hiss when close), sizzling burn (judge: NEW won 1/2 scenes, verdict NEW)
- V3.0.7 [audio] Cyclops growl with throat formants and rough tremolo, low tritone warning; 24-voice cap for phones (judge: NEW won 2/2 scenes)
- V3.0.8 [hero] hammer strike: 1px speed arcs + impact lines, body leans into the blow, raised hammer held further back; idle raster-skip no longer drops swing frames (judge: NEW won 2/3 hero scenes, 1 tie)
- V3.0.9 [audio] ambient bed audible on phones: swaying wind, faint high dissonant drone, distant creaks under the music setting (judge: NEW won 1/2 scenes, verdict NEW; busy mix slightly masked)
- V3.0.10 [feel] fall landing dust burst + chips, slide-step dust, rising ember shards on lava hit, spring camera dip/lift; dust gets black rim to read on white (judge: NEW won smash+lava seqs, fall TIE)
- V3.0.11 [audio] game-over sting (thud, low inharmonic bell, falling 3-note line); ambience ducks under steps, hammer, growl, burn (judge: NEW won 2/2 scenes)
- V3.0.12 [ui] caption band: story + hint moved bottom-left out of the play area; phone action button sits above ▲▼ with touch wording (judge: NEW won 10/14 scenes, 3 ties)
- V3.0.13 [hero] lantern gets a Bayer-dithered glow halo with gentle flame flicker (static under reduce-motion) (judge: NEW won 3 hero scenes, 3 ties)
- V3.0.14 [perf] hero CPU raster ~6x cheaper (ink/outline limited to dirty box, scanline polygon fill), pixel-identical output (judge: TIE 34 scenes, no visual change; 18.5 -> 3.1 ms/raster)
- V3.0.15 [gameplay] per-run layout: rocks, ore veins, chasms and cliff lengths reshuffle each run from the run seed (daily = date seed); headless bot/sim in tools/loop/sim (judge: NEW won; layouts 24/24 distinct vs 1/24, balance unchanged)
- V3.0.16 [hero] heavy loads show: knees bend, torso pitches forward, head bows, heavier breathing (judge: NEW won 2/2 load poses, rest tie)
- V3.0.17 [world] lava surface becomes black crust split by white-hot cracks (no grey dither wash); lava light falls off fast so the scene above stays dark and readable (judge: NEW won 10/18 scenes, 1 loss, 7 ties)
- V3.0.18 [hero] hammer wind-up held behind the shoulder with a backward counter-lean (anticipation); lantern no longer covered (judge: NEW won the wind-up pose, rest tie)
- V3.0.19 [gameplay] tighter lava chase: rubber-band from 26 steps (was 42), speed cap creeps up past step 700 (max 1.7) (judge: NEW won; careful idle-safe 45%->6%, runner/greedy can now die, casual run length ~unchanged)
- V3.0.20 [perf] lantern shadow map 256/face (atlas 1024x512 instead of 2048x1024, 4x less shadow fill and bandwidth per update); snap tool seeds Math.random so old/new builds share one layout (judge: TIE, shadows judged identical)
- V3.0.21 [world] stone treads get bright up-facing faces with a faint self-glow, risers/undersides darken: the spiral path reads as white strips against the dark (judge: NEW won 9/18 scenes, 2 losses, 7 ties)
- V3.0.22 [ui] hit ring clamped under the HUD and slid off the hero, pure 1-bit ring; ore tooltip docks under the ring as a short label (judge: NEW won 4/14 scenes, lost 1, 9 ties)
- V3.0.23 [perf] adaptive quality: when real frame time stays >1.3x target (30 FPS phones / 60 FPS others), lantern shadow-cube refresh drops to every 2nd frame while moving (every 4th idle), recovers with backoff (judge: TIE with slow tier forced on, no stale shadows; climbing shadow passes 45 -> 24 per 45 frames)
- V3.0.24 [feel] rock smash chunks: bigger, thrown away from the hero, bounce and settle on the step as rubble; shots.cjs adds climb/mine flipbooks and captures the fall landing (judge: NEW won smash + 3 slight, rest TIE)
- V3.0.25 [feel] ore mining twinkle: pulsing 4-point black-rimmed sparkles around the node on every hit (burst of 7 on the final hit), so mining reads as loot, distinct from rock smashing (judge: NEW won s6-mine, rest TIE)
- V3.0.26 [gameplay] daring grab: crates picked with lava within 10 steps sell +60% at the next post, own recap row and banner (judge: NEW won; greedy coins 339->524, careful unchanged, casual 768->941 steps)
- V3.0.27 [perf] non-touch high-refresh displays render every Nth rAF (median rAF interval at start): 144 Hz -> 72 FPS, 120/240 Hz -> 60, 60/75/90/100 Hz unchanged; halves GPU+CPU per second on gaming monitors/laptops (judge: TIE). Note: V3.0.20's shadow is a depth cubemap in three r187 (6x256^2 vs 6x512^2 depth px), not an RGBA atlas.
- V3.0.28 [ui] title screen: giant 1-bit EMBER/ASCENT wordmark with pixel ember, menu slab at the bottom for thumbs, gameplay HUD hidden on title (judge: NEW won 2/2 title scenes, rest identical)
- V3.0.29 [perf] paused game renders the frozen scene at ~10 FPS instead of display rate (60 -> 10 renders/s at 60 Hz; saves battery/heat behind the pause menu) (judge: TIE)
- V3.0.30 [ui] phone top bar no longer overlaps (sound in pause menu), log shows only newest lines and drops achievement duplicates (judge: NEW won 4/14 scenes, lost 1, 9 ties)
- V3.0.31 [world] Mushroom Forest (steps 31-60) gets dense faintly glowing mushroom clusters on the stair rim and trunk, giving the zone its own identity (judge: NEW won 3 scenes, 1 loss, 16 ties; verdict NEW)
- V3.0.32 [ui] strictly 1-bit modals: screen-door dither backdrop instead of grey dim, disabled buttons dashed (no grey), game-over box slams in (judge: NEW won 3/14 scenes, lost 1, 10 ties)
- V3.0.33 [world] Old Tower (steps 91+) gets a rhythm of stone balusters on the outer stair edge, some broken: the path edge reads and the zone looks like a ruined building (judge: NEW won 3 scenes, 2 losses from UI timing, 15 ties; verdict NEW)
- V3.0.34 [ui] hit ring steps beside the hero's body instead of over it (big phone hero), docked ore label stays a tidy two-liner (judge: NEW won 3/14 scenes, 11 ties)
- V3.0.35 [world] Whispering Root (steps 61-90) gets roots arching from the trunk over the path and drooping past the edge, a root tunnel framing the climb (judge on standard scenes + an extra step-72 scene, since no standard scene reaches this zone: NEW won 1, 0 losses, 5 ties; verdict NEW)
- V3.0.36 [world] Shallow Roots (steps 1-30) gets curtains of root hairs hanging from the outer stair lips, grounding the stairs and giving the first zone its own look (judge on title/ore + an extra step-18 scene: NEW won 3, 1 loss, 2 ties; verdict NEW)
