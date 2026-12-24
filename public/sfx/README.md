# Sound effects

Generated with ElevenLabs (model `eleven_text_to_sound_v3`, flow `9EmIgcMdwd1zoa7ohQuV`), then trimmed,
peak-normalised and converted to mono MP3 (72 kbps). `src/game/audio.ts` loads them at runtime and
falls back to the older synthesized sounds until a file has loaded.

| key | variants | prompt |
|---|---|---|
| step | 3 | Single footstep on old dry wooden stair, dull wooden thud with a faint creak, close, dry, no reverb, short |
| hit_rock | 2 | Metal hammer striking soft clay rock, dull heavy thunk with small crumble, short, dry |
| rock_break | 2 | Big rock shattering and collapsing into rubble, heavy crack followed by falling stone chunks, short |
| hit_ore | 2 | Pickaxe hitting a crystal vein, sharp metallic chink with a glassy ring, short, dry |
| ore_break | 3 | Crystal ore breaking free, bright glassy chime with falling gem shards, short |
| crate | 3 | Heavy wooden crate set down on wooden planks, solid thud with a rattle, short, dry |
| fall | 1 | Body falling and landing hard on wood, heavy dull impact with a grunt of breath, short |
| scrape | 2 | Rough wood scraping against bark, dry grinding scrape, short |
| growl | 2 | Giant monster growl, deep guttural rumbling roar of a huge creature, ominous, slow, echoing inside a hollow tree |
| warn | 2 | Low ominous warning drone, two deep descending brass-like tones, tense horror stinger, short |
| lava_rumble | 2 | Deep rumbling of a lava flow, low bubbling magma and distant rock rumble, menacing, steady |
| lava_burn | 4 | Person burned by hot lava, sizzling hiss and sharp fiery whoosh, painful, short |
| oil | 2 | Small glass flask of oil picked up, soft glass clink and liquid slosh, short, dry |
| achieve | 2 | Achievement unlocked, short warm rising chime, three soft bell notes, magical, subtle |
| gameover | 2 | Game over sting, low sinking tone with a final dull thud and fading echo, dark, short |
| heartbeat | 2 | Single heartbeat thump, deep muffled lub-dub, close, dry, short |

Music and the ambient bed are still synthesized in code.
