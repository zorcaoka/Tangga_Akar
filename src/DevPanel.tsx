import { useState, type SyntheticEvent } from 'react';
import {
  DEV_CARGO_PRESETS,
  DEV_MIN_CYCLOPS_STEP,
  DEV_OIL_PRESETS,
  DEV_STORAGE_PREFIX,
  DEV_TELEPORT_PRESETS,
  GAME_COMMIT,
  GAME_VERSION,
} from './game/constants';
import type { GameEngine } from './game/engine';
import type { GameFlowState } from './game/types';

export const DEV_DEFAULT_STEP = '1';

export interface DevPanelProps {
  engine: GameEngine | null;
  flow: GameFlowState;
  onClose: () => void;
  onOpenInventory: () => void;
  onOpenCatalog: (tab: 'catalog' | 'achievements') => void;
}

const FLOW_LABELS: Record<GameFlowState, string> = {
  title: 'judul (title)',
  playing: 'bermain (playing)',
  paused: 'jeda (paused)',
  station: 'pos (station)',
  home: 'rumah (home)',
  gameover: 'kalah (gameover)',
};

export function DevPanel({
  engine,
  flow,
  onClose,
  onOpenInventory,
  onOpenCatalog,
}: DevPanelProps) {
  const [stepInput, setStepInput] = useState<string>(DEV_DEFAULT_STEP);
  const [confirmClearSave, setConfirmClearSave] = useState(false);

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleTeleport = (raw: string | number) => {
    const parsed = Math.max(0, Math.floor(Number(raw) || 0));
    setStepInput(String(parsed));
    setConfirmClearSave(false);
    engine?.dev('tp', parsed);
  };

  const handleClearSave = () => {
    if (!confirmClearSave) {
      setConfirmClearSave(true);
      return;
    }
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(DEV_STORAGE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
      }
    } catch {
      // Abaikan error penyimpanan jika browser membatasi akses storage
    }
    window.location.reload();
  };

  return (
    <aside
      id="devPanel"
      role="region"
      aria-label="Panel Dev"
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onPointerMove={stopProp}
      onTouchStart={stopProp}
      onClick={stopProp}
    >
      <div className="dev-head">
        <div>
          <h2>PANEL DEV · {GAME_VERSION} · #{GAME_COMMIT}</h2>
          <span className="dev-flow">Alur: {FLOW_LABELS[flow]}</span>
          <span className="dev-flow">Render: {engine?.getRenderInfo() ?? '-'}</span>
        </div>
        <button
          type="button"
          className="dev-close"
          onClick={onClose}
          aria-label="Tutup panel dev"
        >
          [ X ]
        </button>
      </div>

      <div className="dev-body">
        <section className="dev-sec" aria-label="Teleport">
          <h3>TELEPORT</h3>
          <div className="dev-tp-row">
            <input
              type="number"
              min={0}
              step={1}
              value={stepInput}
              aria-label="Anak tangga tujuan"
              onChange={(e) => setStepInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleTeleport(stepInput);
                }
              }}
            />
            <button type="button" onClick={() => handleTeleport(stepInput)}>
              PERGI
            </button>
          </div>
          <div className="dev-grid dev-grid-presets">
            {DEV_TELEPORT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleTeleport(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
        </section>

        <section className="dev-sec" aria-label="Menu dan Alur">
          <h3>MENU / ALUR</h3>
          <div className="dev-grid">
            <button type="button" onClick={() => engine?.dev('station')}>
              POS (rekap)
            </button>
            <button type="button" onClick={() => engine?.dev('home')}>
              RUMAH
            </button>
            <button type="button" onClick={() => engine?.dev('gameover')}>
              GAME OVER
            </button>
            <button type="button" onClick={onOpenInventory}>
              INVENTORY
            </button>
            <button type="button" onClick={() => onOpenCatalog('catalog')}>
              KOLEKSI
            </button>
            <button type="button" onClick={() => onOpenCatalog('achievements')}>
              REKOR
            </button>
            <button type="button" onClick={() => engine?.dev('pause')}>
              JEDA
            </button>
            <button type="button" onClick={() => engine?.dev('resume')}>
              LANJUT
            </button>
          </div>
        </section>

        <section className="dev-sec" aria-label="Adegan dan Animasi">
          <h3>ADEGAN / ANIMASI</h3>
          <div className="dev-grid">
            <button type="button" onClick={() => engine?.dev('fall')}>
              Jatuh
            </button>
            <button type="button" onClick={() => engine?.dev('lavaClose')}>
              Dekatkan lava
            </button>
            <button type="button" onClick={() => engine?.dev('lavaSurge')}>
              Amuk sekarang
            </button>
            <button type="button" onClick={() => engine?.dev('tideEbb')}>
              Surut sekarang
            </button>
            <button type="button" onClick={() => engine?.dev('tideRise')}>
              Pasang sekarang
            </button>
            <button type="button" onClick={() => engine?.dev('lavaReset')}>
              Turunkan lava
            </button>
            <button type="button" onClick={() => engine?.dev('checkpoint')}>
              Checkpoint
            </button>
            <button type="button" onClick={() => engine?.dev('rescue')}>
              Penyelamatan Cyclops
            </button>
            <button type="button" className="dev-warn" onClick={() => engine?.dev('stop')}>
              Hentikan adegan
            </button>
          </div>
        </section>

        <section className="dev-sec" aria-label="Cyclops">
          <h3>CYCLOPS (butuh tangga &ge; {DEV_MIN_CYCLOPS_STEP})</h3>
          <div className="dev-grid">
            <button type="button" onClick={() => engine?.dev('allySpawn')}>
              Mitra tersangkut
            </button>
            <button type="button" onClick={() => engine?.dev('allyGive')}>
              Beri mitra
            </button>
            <button type="button" onClick={() => engine?.dev('allyClear')}>
              Hapus mitra
            </button>
            <button type="button" onClick={() => engine?.dev('gapTp')}>
              Ke jurang balok
            </button>
            <button type="button" onClick={() => engine?.dev('gapSolve')}>
              Selesaikan jembatan
            </button>
            <button type="button" onClick={() => engine?.dev('cliffTp')}>
              Ke tebing samping
            </button>
            {[0, 1, 2, 3, 4].map((t) => (
              <button key={`rk${t}`} type="button" onClick={() => engine?.dev('rockTp', t)}>
                Ke batu material {t + 1}
              </button>
            ))}
            <button type="button" onClick={() => engine?.dev('oreTp', 0)}>
              Ke tambang kristal
            </button>
            <button type="button" onClick={() => engine?.dev('oreTp', 1)}>
              Ke tambang emas
            </button>
            <button type="button" onClick={() => engine?.dev('hammerSet', 0)}>
              Palu level 0
            </button>
            <button type="button" onClick={() => engine?.dev('hammerSet', 3)}>
              Palu level 3
            </button>
            <button type="button" onClick={() => engine?.dev('hammerSet', 5)}>
              Palu level maks
            </button>
            <button type="button" onClick={() => engine?.dev('tired')}>
              Paksa capek
            </button>
            <button type="button" onClick={() => engine?.devSlip()}>
              Paksa tergelincir
            </button>
            <button type="button" onClick={() => engine?.devCyclops('peek')}>
              Wajah di jendela
            </button>
            <button type="button" onClick={() => engine?.devCyclops('arm')}>
              Julurkan tangan
            </button>
            <button type="button" onClick={() => engine?.devCyclops('gaze')}>
              Tatapan
            </button>
          </div>
        </section>

        <section className="dev-sec" aria-label="Sumber Daya">
          <h3>SUMBER DAYA</h3>
          <div className="dev-grid">
            <button type="button" onClick={() => engine?.dev('coins100')}>
              +100 koin
            </button>
            <button type="button" onClick={() => engine?.dev('coins1000')}>
              +1000 koin
            </button>
            <button type="button" onClick={() => engine?.dev('matsFull')}>
              Semua bahan craft (penuh)
            </button>
            <button type="button" onClick={() => engine?.dev('artifacts3')}>
              Semua artefak x3
            </button>
            <button type="button" onClick={() => engine?.dev('itemsFull')}>
              Semua item pakai-habis (penuh)
            </button>
            <button type="button" onClick={() => engine?.dev('skillMax')}>
              Skill MAX
            </button>
            <button type="button" onClick={() => engine?.dev('skillReset')}>
              Reset skill
            </button>
          </div>
          <div className="dev-subrow">
            {DEV_OIL_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => engine?.dev('oil', pct)}
              >
                Minyak {pct}
              </button>
            ))}
          </div>
          <div className="dev-subrow">
            {DEV_CARGO_PRESETS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => engine?.dev('cargo', cnt)}
              >
                Peti {cnt}
              </button>
            ))}
          </div>
        </section>

        <section className="dev-sec" aria-label="Data">
          <h3>DATA</h3>
          <button
            type="button"
            className={confirmClearSave ? 'dev-danger' : ''}
            onClick={handleClearSave}
          >
            {confirmClearSave ? 'YAKIN? HAPUS SAVE' : 'Hapus save'}
          </button>
        </section>
      </div>
    </aside>
  );
}
