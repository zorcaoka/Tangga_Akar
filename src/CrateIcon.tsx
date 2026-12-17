import type { CrateSpecialType } from './game/types';

// Ikon peti piksel 1-bit. Ukuran kotak mengikuti tier (kecil/sedang/besar), tanda retak untuk FRAGILE,
// tanda getar untuk VIBRATING.
const SIDE = [8, 11, 14];

export function CrateIcon({
  tier,
  sp,
  size = 28,
}: {
  tier: number;
  sp?: CrateSpecialType | null;
  size?: number;
}) {
  const s = SIDE[Math.min(2, Math.max(0, tier))];
  const x = Math.floor((16 - s) / 2);
  const y = 15 - s;
  return (
    <svg
      className="crate-icon"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x={x + 0.5} y={y + 0.5} width={s - 1} height={s - 1} fill="#000" stroke="#fff" />
      <path d={`M${x + 1} ${y + 1}L${x + s - 1} ${y + s - 1}M${x + s - 1} ${y + 1}L${x + 1} ${y + s - 1}`} stroke="#fff" strokeWidth="0.6" />
      {sp === 'fragile' && (
        <path
          d={`M${x + s / 2} ${y} L${x + s / 2 - 1} ${y + 3} L${x + s / 2 + 1} ${y + 5} L${x + s / 2} ${y + s}`}
          fill="none"
          stroke="#fff"
          strokeWidth="1.4"
        />
      )}
      {sp === 'vib' && (
        <>
          <path d={`M${x - 2} ${y + 2}V${y + s - 2}M${x - 3.5} ${y + 3}V${y + s - 3}`} stroke="#fff" />
          <path d={`M${x + s + 1.5} ${y + 2}V${y + s - 2}M${x + s + 3} ${y + 3}V${y + s - 3}`} stroke="#fff" />
        </>
      )}
    </svg>
  );
}

export function TrashIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      className="trash-icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      fill="currentColor"
    >
      <rect x="6" y="1" width="4" height="1" />
      <rect x="2" y="2" width="12" height="2" />
      <rect x="3" y="5" width="10" height="1" />
      <rect x="3" y="6" width="1" height="9" />
      <rect x="12" y="6" width="1" height="9" />
      <rect x="3" y="14" width="10" height="1" />
      <rect x="6" y="7" width="1" height="6" />
      <rect x="9" y="7" width="1" height="6" />
    </svg>
  );
}

// Glyph piksel per item (X = terisi). Dipusatkan di kanvas 16x16.
const GLYPHS: Record<string, string[]> = {
 "?": [
  "..XXXXXX..",
  ".XX....XX.",
  ".XX....XX.",
  ".......XX.",
  "......XX..",
  "....XX....",
  "....XX....",
  "..........",
  "....XX....",
  "....XX...."
 ],
 "Wilted Mushroom": [
  "..XXXXXXX...",
  ".XXX.XX.XXX.",
  "XXXXXXXXXXXX",
  "XX.XXXXXX.XX",
  ".XXXXXXXXXX.",
  "....XXXX....",
  "....XXXX....",
  "....XXXX....",
  "...XXXXXX..."
 ],
 "Rat Bone": [
  "..XX....XX..",
  ".XXXXXXXXXX.",
  ".XXXXXXXXXX.",
  "..XX....XX.."
 ],
 "Dry Moss": [
  "..X..X..X...",
  ".XXX.XX.XX..",
  ".XXXXXXXXXX.",
  "XXXXXXXXXXXX",
  "X.XXXX.XXX.X",
  ".XXXXXXXXXX."
 ],
 "Lizard Skin": [
  "XXXXXXXXXXXX",
  "X.X.X.X.X.XX",
  "XX.X.X.X.X.X",
  "X.X.X.X.X.XX",
  "XX.X.X.X.X.X",
  "XXXXXXXXXXXX"
 ],
 "Spider Nest": [
  "X....X....X",
  ".X...X...X.",
  "..X..X..X..",
  "...X.X.X...",
  "XXXXXXXXXXX",
  "...X.X.X...",
  "..X..X..X..",
  ".X...X...X.",
  "X....X....X"
 ],
 "Bat Wing": [
  "X..........X",
  "XX........XX",
  "XXX..XX..XXX",
  "XXXXXXXXXXXX",
  "XX.XXXXXX.XX",
  "X...XXXX...X",
  ".....XX....."
 ],
 "Wolf Fang": [
  ".XXXXXXXXXX.",
  ".XXXXXXXXXX.",
  "..XXXXXXXX..",
  "..XXXXXXXX..",
  "...XXXXXX...",
  "...XXXXXX...",
  "....XXXX....",
  "....XXXX....",
  ".....XX.....",
  ".....XX....."
 ],
 "Old Tree Sap": [
  ".....XX.....",
  ".....XX.....",
  "....XXXX....",
  "...XXXXXX...",
  "..XXXXXXXX..",
  "..XX.XXXXX..",
  "..XXXXXXXX..",
  "...XXXXXX...",
  "....XXXX...."
 ],
 "Whispering Root": [
  "..X.........",
  "..XX..X.....",
  "...XX.XX....",
  "....XXXX.X..",
  "...XXXXXXXX.",
  "..XX.XX.XXXX",
  ".XX...X...XX",
  "XX....XX....",
  "X.....X....."
 ],
 "Black Candle": [
  ".....X......",
  "....XXX.....",
  "....XXX.....",
  ".....X......",
  "...XXXXX....",
  "...XXXXX....",
  "...X.XXX....",
  "...XXXXX....",
  "...XXXXX....",
  "..XXXXXXX..."
 ],
 "Cyclops Eyeball": [
  "...XXXXXX...",
  ".XXX....XXX.",
  "XX..XXXX..XX",
  "X..XX..XX..X",
  "X..XX..XX..X",
  "XX..XXXX..XX",
  ".XXX....XXX.",
  "...XXXXXX..."
 ],
 "Unicorn Seed": [
  ".....X......",
  "....XX......",
  "....XX......",
  "...XXXX.....",
  "..XXXXXX....",
  ".XXXXXXXX...",
  ".XXX.XXXX...",
  ".XXXXXXXX...",
  "..XXXXXX....",
  "...XXXX....."
 ],
 "Silver Snake Scale": [
  ".....XX.....",
  "....XXXX....",
  "...XX..XX...",
  "..XX.XX.XX..",
  ".XX.XXXX.XX.",
  "XX.XXXXXX.XX",
  ".XX.XXXX.XX.",
  "..XX.XX.XX..",
  "...XX..XX...",
  "....XXXX....",
  ".....XX....."
 ],
 "Moon Dust": [
  "...XXXX.....",
  "..XXX.......",
  ".XXX........",
  ".XXX.....X..",
  ".XXX........",
  ".XXX..X.....",
  "..XXX.......",
  "...XXXXX...."
 ],
 "Cracked Bell": [
  ".....XX.....",
  "....XXXX....",
  "...XXXXXX...",
  "...XXX.XX...",
  "...XXXX.X...",
  "..XXXXX.XX..",
  "..XXXX.XXX..",
  ".XXXXXXXXXX.",
  "XXXXXXXXXXXX",
  ".....XX....."
 ],
 "Troll Heart": [
  ".XXX....XXX.",
  "XXXXX..XXXXX",
  "XXXXXXXXXXXX",
  "XXXXXXXXXXXX",
  ".XXXXXXXXXX.",
  "..XXXXXXXX..",
  "...XXXXXX...",
  "....XXXX....",
  ".....XX....."
 ],
 "Ghost Tear": [
  ".....XX.....",
  "....XXXX....",
  "...XXXXXX...",
  "..XXXXXXXX..",
  ".XXX.XX.XXX.",
  ".XXX.XX.XXX.",
  ".XXXXXXXXXX.",
  "..XXXXXXXX..",
  "...XXXXXX..."
 ],
 "Crystal Horn": [
  ".....XX.....",
  "....XXXX....",
  "...XX.XXX...",
  "...XX.XXX...",
  "..XXX.XXXX..",
  "..XX..XXXX..",
  "..XX..XXXX..",
  "..XXX.XXXX..",
  "...XXXXXX..."
 ],
 "Upside-Down Hourglass": [
  "XXXXXXXXXXXX",
  ".X........X.",
  "..XX....XX..",
  "...XXXXXX...",
  "....XXXX....",
  ".....XX.....",
  ".....XX.....",
  "....X..X....",
  "...X.XX.X...",
  "..X.XXXX.X..",
  ".X.XXXXXX.X.",
  "XXXXXXXXXXXX"
 ],
 "Fairy Honey": [
  "...XXXXXX...",
  "..XXXXXXXX..",
  ".X........X.",
  ".X.XXXXXX.X.",
  ".XXXXXXXXXX.",
  ".XX.XXXXXXX.",
  ".XXXXXXXXXX.",
  ".X.XXXXXX.X.",
  "..XXXXXXXX.."
 ],
 "Dragon Egg": [
  "....XXXX....",
  "...XXXXXX...",
  "..XX.XX.XX..",
  "..XXXXXXXX..",
  ".XX.XXXX.XX.",
  ".XXXXXXXXXX.",
  ".XX.XXXX.XX.",
  ".XXXXXXXXXX.",
  "..XX.XX.XX..",
  "...XXXXXX..."
 ],
 "Root King's Crown": [
  "X....X....X.",
  "XX..XXX..XX.",
  "XXX.XXX.XXX.",
  "XXXXXXXXXXX.",
  "XXXXXXXXXXX.",
  "X.X.X.X.X.X.",
  "XXXXXXXXXXX."
 ],
 "Fallen Star": [
  ".....XX.....",
  ".....XX.....",
  "....XXXX....",
  "XXXXXXXXXXXX",
  ".XXXXXXXXXX.",
  "..XXXXXXXX..",
  "..XXXXXXXX..",
  ".XXXX..XXXX.",
  ".XX......XX."
 ],
 "Tower Rib Bone": [
  ".....XX.....",
  "..XXXXXXXX..",
  ".XX..XX..XX.",
  ".....XX.....",
  "..XXXXXXXX..",
  ".XX..XX..XX.",
  ".....XX.....",
  "..XXXXXXXX..",
  ".XX..XX..XX.",
  ".....XX....."
 ],
 "Moon Whisper": [
  "...XXXXXX...",
  "..X......X..",
  ".X..XX....X.",
  "X..XXX.....X",
  "X..XXX.....X",
  "X..XXX.....X",
  "X...XX.....X",
  ".X........X.",
  "..X......X..",
  "...XXXXXX..."
 ],
 "Oil Bottle": [
  "....XXXX....",
  "....XXXX....",
  ".....XX.....",
  "...XXXXXX...",
  "..XXXXXXXX..",
  "..X......X..",
  "..X.XXXX.X..",
  "..X.XXXX.X..",
  "..X......X..",
  "..XXXXXXXX.."
 ],
 "Safety Rope": [
  "..XXXXXXXX..",
  ".XX......XX.",
  "XX..XXXX..XX",
  "X..XX..XX..X",
  "X..X....X..X",
  "X..XX..XX..X",
  "XX..XXXX..XX",
  ".XX......XX.",
  "..XXXXXXXX..",
  ".....XX.....",
  ".....XXX...."
 ],
 "Spiked Boots": [
  "...XXXX.....",
  "...XXXX.....",
  "...XXXX.....",
  "...XXXXXXX..",
  "...XXXXXXXX.",
  "...XXXXXXXXX",
  "..XXXXXXXXXX",
  "..XXXXXXXXXX",
  "..X.X.X.X.X.",
  "..X.X.X.X.X."
 ],
 "Home Portal": [
  "...XXXXXX...",
  "..XX....XX..",
  ".XX.XXXX.XX.",
  ".X.XX..XX.X.",
  ".X.X.XX.X.X.",
  ".X.XX..XX.X.",
  ".XX.XXXX.XX.",
  "..XX....XX..",
  "...XXXXXX..."
 ],
 "Glass Bottle": [
  "....XXXX....",
  "....X..X....",
  "....X..X....",
  "...XX..XX...",
  "..XX....XX..",
  "..X......X..",
  "..X......X..",
  "..X......X..",
  "..XXXXXXXX.."
 ],
 "Hemp Rope": [
  "XX.XX.XX.XX.",
  ".XX.XX.XX.XX",
  "XX.XX.XX.XX.",
  ".XX.XX.XX.XX"
 ],
 "Iron Nail": [
  ".XXXXXX.",
  "...XX...",
  "...XX...",
  "...XX...",
  "...XX...",
  "...XX...",
  "....X..."
 ],
 "Light Powder": [
  ".....X......",
  ".....X......",
  "...X.X.X....",
  "....XXX.....",
  "XXXXXXXXXXX.",
  "....XXX.....",
  "...X.X.X....",
  ".....X......",
  ".....X......"
 ],
 "Thrifty Lantern": [
  "....XXXX....",
  "...XXXXXX...",
  "...X....X...",
  "..XX.XX.XX..",
  "..X..XX..X..",
  "..XX.XX.XX..",
  "...X....X...",
  "...XXXXXX..."
 ],
 "Rubber Gloves": [
  "..X.X.X.....",
  "..X.X.X.....",
  ".XXXXXXX....",
  ".XXXXXXXX...",
  "XXXXXXXXXX..",
  "XXXXXXXXX...",
  ".XXXXXXX....",
  "..XXXXX.....",
  "..XXXXX....."
 ]
};

const glyphPath = new Map<string, string>();
function pathFor(name: string): string | null {
  const g = GLYPHS[name];
  if (!g) return null;
  let p = glyphPath.get(name);
  if (p === undefined) {
    const ox = Math.floor((16 - g[0].length) / 2);
    const oy = Math.floor((16 - g.length) / 2);
    p = '';
    g.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === 'X') p += `M${ox + x} ${oy + y}h1v1h-1z`;
    });
    glyphPath.set(name, p);
  }
  return p;
}

// Ikon per item (sesuai nama); tanda FRAGILE/VIBRATING tetap ditumpuk di atasnya.
export function ItemIcon({
  name,
  tier = 1,
  sp,
  size = 28,
}: {
  name?: string | null;
  tier?: number;
  sp?: CrateSpecialType | null;
  size?: number;
}) {
  const d = name ? pathFor(name) : null;
  if (!d) return <CrateIcon tier={tier} sp={sp} size={size} />;
  return (
    <svg className="crate-icon" viewBox="0 0 16 16" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">
      <path d={d} fill="#fff" />
      {sp === 'fragile' && (
        <path d="M8 0L6.5 4L9.5 8L7 12L8 16" fill="none" stroke="#000" strokeWidth="2.4" />
      )}
      {sp === 'fragile' && <path d="M8 0L6.5 4L9.5 8L7 12L8 16" fill="none" stroke="#fff" strokeWidth="0.7" />}
      {sp === 'vib' && (
        <path d="M0.5 5V11M2 6V10M15.5 5V11M14 6V10" stroke="#fff" strokeWidth="0.8" fill="none" />
      )}
    </svg>
  );
}
