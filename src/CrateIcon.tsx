import type { CrateSpecialType } from './game/types';

// Ikon peti piksel 1-bit. Ukuran kotak mengikuti tier (kecil/sedang/besar), tanda retak untuk RAPUH,
// tanda getar untuk GETAR.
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
