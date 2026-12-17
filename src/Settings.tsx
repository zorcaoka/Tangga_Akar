import { useEffect, useState } from 'react';
import { getPrefs, setPrefs, subscribePrefs, type Prefs } from './game/prefs';

const SCALE_LABELS = ['NORMAL', 'LARGE', 'VERY LARGE'] as const;

// Pengaturan aksesibilitas dan umpan (P20, P10, P18). Dipakai di layar judul dan menu jeda.
export function SettingsPanel() {
  const [prefs, setLocal] = useState<Prefs>(getPrefs());
  useEffect(() => subscribePrefs(setLocal), []);

  return (
    <div className="settings-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="settings-row">
        <span>Reduce motion</span>
        <button
          type="button"
          className="pixel-btn"
          aria-pressed={prefs.reduceMotion}
          onClick={() => setPrefs({ reduceMotion: !prefs.reduceMotion })}
        >
          {prefs.reduceMotion ? 'ON' : 'OFF'}
        </button>
      </div>
      <div className="settings-row">
        <span>Text size</span>
        <button
          type="button"
          className="pixel-btn"
          onClick={() => setPrefs({ textScale: ((prefs.textScale + 1) % 3) as 0 | 1 | 2 })}
          aria-label={`Text size: ${SCALE_LABELS[prefs.textScale]}. Tap to change.`}
        >
          {SCALE_LABELS[prefs.textScale]}
        </button>
      </div>
      <div className="settings-row">
        <span>Vibration (mobile)</span>
        <button
          type="button"
          className="pixel-btn"
          aria-pressed={prefs.haptics}
          onClick={() => setPrefs({ haptics: !prefs.haptics })}
        >
          {prefs.haptics ? 'ON' : 'OFF'}
        </button>
      </div>
      <div className="settings-row">
        <label htmlFor="musicVolSlider">Music ({Math.round(prefs.musicVol * 100)}%)</label>
        <input
          id="musicVolSlider"
          className="pixel-slider"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={prefs.musicVol}
          onChange={(e) => setPrefs({ musicVol: Number(e.target.value) })}
        />
      </div>
    </div>
  );
}
