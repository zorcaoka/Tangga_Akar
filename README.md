# Ember Ascent

A 1-bit 3D browser game. Climb a spiral staircase winding around a giant tree, carry crates on your back, keep your lantern burning and outrun the lava rising from the base of the tower. Built with Vite, React, TypeScript and three.js (no backend, no API keys).

Full design notes, balance numbers and changelog are in [GDD.md](./GDD.md) (written in Indonesian). Current version: **V2.8**.

## Run locally

Requires Node.js 22+.

```
npm install --legacy-peer-deps
npm run dev      # http://localhost:3000
npm run lint     # tsc --noEmit
npm run build    # output in dist/, uses base './' so it works from any sub-path
```

## How to play

- Climb with `↑` / `W` / `Space` / `Enter`, go down with `↓` / `S`. `E` / `F` picks up crates and oil bottles, delivers at posts, pushes root logs, frees fireflies, smashes rocks and mines ore (you can also click or tap the screen). `I` opens the inventory, `1`–`3` use items, `Esc` / `P` pause, `M` mutes.
- The lava never stops rising. Getting burned flings you 5 steps up; the 4th burn ends the run. Rocks block the stairs: smash them with fast clicks, or forge a stronger hammer at the Blacksmith (tab at every post). Crystal and gold can be mined from the tree trunk, but they are heavy.
- At posts (every 50 steps): sell crates into your stash, shop, pick one of two optional contracts, or use a Home Portal to craft items and learn skills at Home.
- **DAILY** mode on the title screen uses the UTC date as the seed. Settings (reduce motion, text size, vibration, music) are on the title screen and the pause menu.

## Notes

- Progress is stored in `localStorage`; export/import lives in Collection › DATA. If storage is blocked (private mode) the title screen shows a warning.
- URL hash `#raw` disables the 1-bit post-process shader for inspection. `?dynres` enables experimental dynamic resolution.
- The Dev Panel has been removed from this build.
