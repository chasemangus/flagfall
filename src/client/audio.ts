'use client';

// Tiny synthesized sound kit (WebAudio). No audio files to load.

export type Sfx =
  | 'tag'
  | 'tagged'
  | 'whiff'
  | 'blaster'
  | 'blasterFar'
  | 'twin'
  | 'lance'
  | 'cryo'
  | 'scatter'
  | 'freeze'
  | 'nova'
  | 'boom'
  | 'burn'
  | 'steal'
  | 'alarm'
  | 'capture'
  | 'enemyCapture'
  | 'drop'
  | 'return'
  | 'ability'
  | 'denied'
  | 'powerup'
  | 'trapped'
  | 'shield'
  | 'beep'
  | 'go'
  | 'win'
  | 'lose'
  | 'respawn'
  | 'zap'
  | 'overheat'
  | 'mount'
  | 'launch'
  | 'warp';

class SoundKit {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;
  /** Told when the global mute changes (the music follows it). */
  muteListeners = new Set<(m: boolean) => void>();

  constructor() {
    if (typeof window !== 'undefined') this.muted = localStorage.getItem('ff_muted') === '1';
  }

  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** The shared AudioContext (null until the first tap unlocks audio) and a white-noise buffer, for the music. */
  get context(): AudioContext | null {
    return this.ctx;
  }
  get noiseBuffer(): AudioBuffer | null {
    return this.noise;
  }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem('ff_muted', m ? '1' : '0');
    for (const f of this.muteListeners) f(m);
  }

  private tone(freq: number, dur: number, type: OscillatorType, at = 0, vol = 0.5, slideTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hiss(dur: number, at = 0, vol = 0.3, freq = 2000) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(freq * 0.3, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  play(name: Sfx) {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const arp = (notes: number[], step: number, type: OscillatorType = 'square', vol = 0.3) =>
      notes.forEach((n, i) => this.tone(n, step * 1.6, type, i * step, vol));
    switch (name) {
      case 'tag':
        this.tone(880, 0.12, 'square', 0, 0.35, 220);
        this.hiss(0.12, 0, 0.25, 4000);
        break;
      case 'tagged':
        this.tone(300, 0.4, 'sawtooth', 0, 0.35, 60);
        break;
      case 'whiff':
        this.hiss(0.1, 0, 0.12, 1500);
        break;
      case 'blaster':
        // classic "pew": a quick downward square chirp over a soft sine
        this.tone(1500, 0.13, 'square', 0, 0.16, 260);
        this.tone(900, 0.1, 'sine', 0, 0.18, 200);
        break;
      case 'twin':
        this.tone(1400, 0.1, 'square', 0, 0.13, 280);
        this.tone(1650, 0.1, 'square', 0.035, 0.11, 320);
        break;
      case 'lance':
        // charged zap: bright sweep plus a crackle
        this.tone(2200, 0.32, 'sawtooth', 0, 0.16, 500);
        this.tone(220, 0.3, 'sine', 0, 0.22, 110);
        this.hiss(0.25, 0, 0.12, 4000);
        break;
      case 'cryo':
        this.tone(600, 0.35, 'sine', 0, 0.22, 1800);
        this.tone(1200, 0.25, 'triangle', 0.05, 0.1, 2400);
        break;
      case 'scatter':
        this.hiss(0.18, 0, 0.35, 900);
        this.tone(180, 0.18, 'square', 0, 0.22, 60);
        break;
      case 'nova':
        // hollow thoomp as the bomb leaves the barrel
        this.tone(320, 0.28, 'sine', 0, 0.3, 90);
        this.tone(900, 0.2, 'triangle', 0, 0.08, 300);
        break;
      case 'burn':
        // sizzle and a low whoomp
        this.hiss(0.7, 0, 0.45, 3200);
        this.tone(140, 0.45, 'sawtooth', 0, 0.22, 50);
        break;
      case 'boom':
        this.hiss(0.6, 0, 0.5, 600);
        this.tone(110, 0.55, 'sawtooth', 0, 0.3, 35);
        this.tone(60, 0.6, 'sine', 0, 0.4, 30);
        break;
      case 'freeze':
        [0, 0.06, 0.12].forEach((t, i) => this.tone(1800 + i * 500, 0.18, 'triangle', t, 0.12));
        this.hiss(0.4, 0, 0.12, 6000);
        break;
      case 'blasterFar':
        this.tone(1300, 0.11, 'square', 0, 0.06, 300);
        break;
      case 'steal':
        arp([523, 659, 784, 1047], 0.06, 'square', 0.25);
        break;
      case 'alarm':
        [0, 0.22, 0.44].forEach((t) => this.tone(740, 0.16, 'sawtooth', t, 0.25, 520));
        break;
      case 'capture':
        arp([523, 659, 784, 1047, 1319], 0.08, 'triangle', 0.4);
        arp([262, 330, 392], 0.13, 'square', 0.12);
        break;
      case 'enemyCapture':
        arp([392, 311, 262, 196], 0.1, 'sawtooth', 0.25);
        break;
      case 'drop':
        this.tone(440, 0.25, 'triangle', 0, 0.3, 110);
        break;
      case 'return':
        arp([392, 523, 659], 0.07, 'triangle', 0.3);
        break;
      case 'ability':
        this.tone(200, 0.3, 'sine', 0, 0.35, 900);
        this.hiss(0.25, 0, 0.12, 3000);
        break;
      case 'denied':
        this.tone(160, 0.15, 'square', 0, 0.2);
        this.tone(130, 0.15, 'square', 0.12, 0.2);
        break;
      case 'powerup':
        arp([660, 880, 1320], 0.05, 'sine', 0.35);
        break;
      case 'trapped':
        this.tone(1200, 0.5, 'square', 0, 0.2, 80);
        this.hiss(0.3, 0, 0.3, 800);
        break;
      case 'shield':
        this.tone(1500, 0.2, 'sine', 0, 0.3, 700);
        break;
      case 'beep':
        this.tone(660, 0.12, 'square', 0, 0.25);
        break;
      case 'go':
        this.tone(1320, 0.35, 'square', 0, 0.3);
        break;
      case 'win':
        arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.11, 'square', 0.25);
        arp([262, 330, 392, 523], 0.22, 'triangle', 0.25);
        break;
      case 'lose':
        arp([392, 370, 349, 330, 262], 0.18, 'triangle', 0.3);
        break;
      case 'zap':
        this.tone(1400, 0.18, 'sawtooth', 0, 0.22, 300);
        this.hiss(0.1, 0, 0.18, 5000);
        break;
      case 'overheat':
        this.hiss(0.6, 0, 0.3, 1200);
        this.tone(220, 0.5, 'square', 0, 0.15, 110);
        break;
      case 'mount':
        this.tone(400, 0.12, 'square', 0, 0.2, 800);
        this.tone(800, 0.15, 'square', 0.1, 0.2, 1200);
        break;
      case 'launch':
        this.tone(180, 0.5, 'sine', 0, 0.35, 900);
        this.hiss(0.4, 0, 0.2, 2500);
        break;
      case 'warp':
        this.tone(900, 0.4, 'sine', 0, 0.25, 200);
        this.tone(1300, 0.35, 'triangle', 0.05, 0.15, 300);
        break;
      case 'respawn':
        this.tone(300, 0.25, 'sine', 0, 0.25, 1200);
        break;
    }
  }
}

export const sound = new SoundKit();
