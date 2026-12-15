import { useState } from 'react';
import type { GameEngine } from './game/engine';
import type { GameFlowState } from './game/types';

interface Props {
  engine: GameEngine | null;
  flow: GameFlowState;
  onClose: () => void;
  onOpenInventory: () => void;
  onOpenCatalog: (tab: 'catalog' | 'achievements') => void;
}

// Panel pengujian: memicu adegan, animasi, menu, dan sumber daya tanpa harus memainkannya.
// Buka dengan tombol ` (backtick) / F2, atau tombol DEV di menu jeda dan layar judul.
export function DevPanel({ engine, flow, onClose, onOpenInventory, onOpenCatalog }: Props) {
  const [tp, setTp] = useState(50);
  const [armed, setArmed] = useState(false);
  const d = (action: string, n = 0) => () => engine?.dev(action, n);
  const B = ({ label, onClick, title }: { label: string; onClick: () => void; title?: string }) => (
    <button type="button" className="dev-btn" title={title} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <div id="devpanel" role="dialog" aria-label="Panel dev" onPointerDown={(e) => e.stopPropagation()}>
      <div className="dev-head">
        <b>PANEL DEV</b>
        <small>alur: {flow}</small>
        <button type="button" className="dev-btn" onClick={onClose} aria-label="Tutup panel dev">
          [ X ]
        </button>
      </div>
      <div className="dev-body">
        <h4>TELEPORT (anak tangga)</h4>
        <div className="dev-row">
          <input
            type="number"
            min={0}
            value={tp}
            onChange={(e) => setTp(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            aria-label="Anak tangga tujuan"
          />
          <B label="PERGI" onClick={d('tp', tp)} />
        </div>
        <div className="dev-row">
          {[1, 12, 33, 49, 50, 99, 100, 150, 300].map((n) => (
            <B key={n} label={String(n)} onClick={d('tp', n)} />
          ))}
        </div>

        <h4>MENU / ALUR</h4>
        <div className="dev-row">
          <B label="POS (rekap)" onClick={d('station')} />
          <B label="RUMAH" onClick={d('home')} />
          <B label="GAME OVER" onClick={d('gameover')} />
          <B label="INVENTORY" onClick={onOpenInventory} />
          <B label="KOLEKSI" onClick={() => onOpenCatalog('catalog')} />
          <B label="REKOR" onClick={() => onOpenCatalog('achievements')} />
          <B label="JEDA" onClick={() => engine?.pause()} />
          <B label="LANJUT" onClick={() => engine?.resume()} />
        </div>

        <h4>ADEGAN / ANIMASI</h4>
        <div className="dev-row">
          <B label="Jatuh" onClick={d('fall')} />
          <B label="Jatuh ke lubang" onClick={d('pitfall')} />
          <B label="Tepi runtuh" onClick={d('edge')} title="Teeter lalu skill lompat" />
          <B label="Tanda bahaya" onClick={d('danger')} />
          <B label="Skill licin" onClick={d('skillMoss')} />
          <B label="Skill angin" onClick={d('skillWind')} />
          <B label="Skill lompat" onClick={d('skillJump')} />
          <B label="Checkpoint" onClick={d('checkpoint')} />
          <B label="Penyelamatan Cyclops" onClick={d('rescue')} />
          <B label="Hentikan adegan" onClick={d('clear')} />
        </div>

        <h4>CYCLOPS (butuh anak tangga ≥ 10)</h4>
        <div className="dev-row">
          <B label="Wajah di jendela" onClick={() => engine?.devCyclops('peek')} />
          <B label="Julurkan tangan" onClick={() => engine?.devCyclops('arm')} title="Wajah harus sudah terlihat" />
          <B label="Tatapan" onClick={() => engine?.devCyclops('gaze')} />
        </div>

        <h4>SUMBER DAYA</h4>
        <div className="dev-row">
          <B label="+100 koin" onClick={d('coins', 100)} />
          <B label="+1000 koin" onClick={d('coins', 1000)} />
          <B label="Semua bahan craft" onClick={d('allMats')} />
          <B label="Semua artefak ×3" onClick={d('allArtifacts', 3)} />
          <B label="Semua item pakai" onClick={d('allItems')} />
        </div>
        <div className="dev-row">
          <B label="Skill MAX" onClick={d('allSkills')} />
          <B label="Reset skill" onClick={d('resetSkills')} />
          <B label="Minyak 100" onClick={d('oil', 100)} />
          <B label="Minyak 30" onClick={d('oil', 30)} />
          <B label="Minyak 0 (gelap)" onClick={d('oil', 0)} />
        </div>
        <div className="dev-row">
          <B label="Peti 0" onClick={d('cargo', 0)} />
          <B label="Peti 5" onClick={d('cargo', 5)} />
          <B label="Peti 10" onClick={d('cargo', 10)} />
          <B label="Peti 16" onClick={d('cargo', 16)} />
        </div>

        <h4>DATA</h4>
        <div className="dev-row">
          <button
            type="button"
            className={`dev-btn${armed ? ' warn' : ''}`}
            onClick={() => {
              if (!armed) {
                setArmed(true);
                return;
              }
              try {
                Object.keys(localStorage)
                  .filter((k) => k.startsWith('tangga-akar'))
                  .forEach((k) => localStorage.removeItem(k));
              } catch {
                /* abaikan */
              }
              window.location.reload();
            }}
          >
            {armed ? 'YAKIN? HAPUS SAVE' : 'Hapus save'}
          </button>
        </div>
      </div>
    </div>
  );
}
