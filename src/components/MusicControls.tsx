'use client';

// Music on/off button and the Sound settings panel (music on/off + volume, sound effects on/off).
import { useEffect, useState } from 'react';
import { sound } from '../client/audio';
import { music } from '../client/music';

function useMusic() {
  const [, bump] = useState(0);
  useEffect(() => {
    const off = music.subscribe(() => bump((n) => n + 1));
    return () => {
      off();
    };
  }, []);
  return music;
}

/** A small round button that turns the music on and off. */
export function MusicToggle({ className = 'icon-btn' }: { className?: string }) {
  const m = useMusic();
  return (
    <button
      type="button"
      className={`${className} music-toggle ${m.enabled ? '' : 'off'}`}
      aria-label={m.enabled ? 'Turn music off' : 'Turn music on'}
      aria-pressed={m.enabled}
      onClick={() => m.setEnabled(!m.enabled)}
    >
      <span aria-hidden="true">🎵</span>
    </button>
  );
}

/** Settings: music on/off with a volume slider, and sound effects on/off. */
export function SoundSettings() {
  const m = useMusic();
  const [sfxOn, setSfxOn] = useState(!sound.muted);
  return (
    <section className="panel sound-settings">
      <h3>Sound</h3>
      <div className="ss-row">
        <span>Music</span>
        <button type="button" className={`switch ${m.enabled ? 'on' : ''}`} role="switch" aria-checked={m.enabled} aria-label="Music" onClick={() => m.setEnabled(!m.enabled)}>
          <i />
        </button>
      </div>
      <label className="ss-row">
        <span>Music volume</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(m.volume * 100)}
          disabled={!m.enabled}
          onChange={(e) => {
            m.setVolume(Number(e.target.value) / 100);
            if (!m.enabled) m.setEnabled(true);
          }}
          aria-label="Music volume"
        />
        <b className="ss-val">{Math.round(m.volume * 100)}%</b>
      </label>
      <div className="ss-row">
        <span>Sound effects</span>
        <button
          type="button"
          className={`switch ${sfxOn ? 'on' : ''}`}
          role="switch"
          aria-checked={sfxOn}
          aria-label="Sound effects"
          onClick={() => {
            sound.unlock();
            sound.setMuted(sfxOn);
            setSfxOn(!sfxOn);
          }}
        >
          <i />
        </button>
      </div>
      <p className="muted small">Muting sound effects (🔇 in a match, or M) silences the music too.</p>
    </section>
  );
}
