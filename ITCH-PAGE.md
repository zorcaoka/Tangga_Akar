# Ember Ascent: itch.io page kit

## Title
**Ember Ascent** (alternatives: *Rootlight*, *The Lantern Stairs*, *Root Stairs*)

## Short description (one line, max 100 characters)
Climb a giant tree. Carry crates. Keep the lantern lit. Outrun the lava.

## Page description (paste into the itch.io editor)
A tree grows through an old tower, and its stairs have no end.

**Ember Ascent** is a 1-bit 3D climbing game about carrying too much, too high, with lava rising behind you.

- Climb a spiral staircase wound around a giant tree, step by step.
- Pick up crates of strange artifacts: heavier loads are worth more but slow you down.
- Keep your lantern lit. When the oil runs out, the dark closes in.
- Smash rocks blocking the stairs with fast clicks, and upgrade your hammer at the Blacksmith.
- Mine crystal and gold from the tree trunk, but heavy ore fills your bag fast.
- Deliver crates at posts every 50 steps, take contracts, craft items and learn skills at Home.
- Free trapped fireflies, push root logs over chasms, survive lava surges.
- Daily mode with a shared seed, 22 achievements, a 25-artifact collection.

Controls: Arrow keys / WASD to climb, E to interact, click or tap to smash rocks, I inventory, Esc pause. Touch controls are built in.

## Development story (paste below the description, or as a devlog post)

**How Ember Ascent was made**

Ember Ascent started as a small idea: what if climbing a staircase was the whole game, and the dark was the enemy? It began life under a different name, "Tangga Akar" (Indonesian for "root stairs"), and slowly grew into what you see here.

**The look.** Everything is 1-bit. The 3D scene is rendered with three.js, then pushed through a Bayer-dither post-process so every pixel ends up black or white. The hero is not a 3D model. It is a 2D character drawn by a custom rasterizer that runs on the CPU every frame, so the cape, lantern and limbs can react to each step, slip, and hammer swing.

**The tech.** Vite, React 19, TypeScript and three.js. No game engine, no backend, no external assets. The simulation runs on a fixed 60 Hz timestep and the renderer just draws what it says. Sound is synthesized in code.

**What changed along the way.**
- The first version was only climbing and a rising lava. Then crates, a stash, and a trading post every 50 steps.
- A talking Cyclops who asked for items was cut. He still watches you and still catches you when you fall.
- Rock blocks now bar the stairs. You smash them with clicks, and a blacksmith sells hammer upgrades.
- Crystal and gold veins grow in the tree wall. They are heavy, so every nugget costs bag space.
- Lava now throws you up five steps instead of back three, because losing progress felt worse than fun.

**What was hard.** Performance. The hero is drawn pixel by pixel on the CPU, which looked great and ran badly on phones and older laptops. Version 2.9 shrank the hero canvas, caps phones at about 30 FPS, and skips redraws when the hero stands still. It may still be heavy on weak devices, and I would like to hear about it.

**How it was built.** I designed the game and made the calls. Most of the code was written together with Claude Code (an AI coding assistant), with me testing, rejecting what felt wrong, and asking for changes. Balance numbers for rocks, hammers and ore are still guesses, so your feedback matters.

**What is next.** Tuning the economy, a squirrel companion, lantern cosmetics, and performance work.

Thanks for playing. Tell me where you died.

## Upload settings
- Kind of project: **HTML**
- Upload `ember-ascent-itch.zip` and tick **This file will be played in the browser**
- Viewport size: 960 x 600 (or tick **Fullscreen button** and **Mobile friendly**)
- Enable **SharedArrayBuffer**: not needed
- Orientation: Landscape (default)
- Tags: 1-bit, pixel-art, 3d, climbing, roguelite, horror, atmospheric, singleplayer, short, lava
- Genre: Platformer or Adventure
- Pricing: your choice; Free works well for web builds

## Checklist before publishing
1. Upload the zip, tick the browser-play box, save, open the page and play for a few minutes.
2. Cover image 630x500 (itch also accepts 315x250 minimum) and 3-5 screenshots. Screenshots taken at a normal window size look better than very small ones.
3. Fonts (Silkscreen, VT323) load from Google Fonts; if they are blocked the game falls back to a system monospace font.
4. Progress is saved in the browser's localStorage, so players keep their progress per browser.
