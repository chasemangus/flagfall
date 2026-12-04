'use client';

// FLAGFALL soundtrack: original synthwave, composed in code and played live through WebAudio
// (no audio files). Two pieces share one A-minor palette:
//   menu  – 92 BPM, warm pads, a slow arpeggio and a soft pulse
//   match – 126 BPM, four-on-the-floor drums, octave bass, 16th arps; at high intensity
//           (a flag on the move, overtime, the last 30 s) the filter opens, hats double up
//           and a lead melody comes in.
// A look-ahead scheduler queues notes ~120 ms ahead so timing stays tight on phones.
import { sound } from './audio';

export type Track = 'menu' | 'match';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// Chords as MIDI notes (pad voicing), with the bass root. A minor throughout.
type Chord = { pad: number[]; root: number };
const C = (root: number, ...pad: number[]): Chord => ({ root, pad });
const Am = C(45, 57, 60, 64);
const F = C(41, 57, 60, 65);
const Cm = C(48, 55, 60, 64); // C major
const G = C(43, 55, 59, 62);
const Dm = C(50, 57, 62, 65);
const E = C(40, 56, 59, 64);
const Em = C(40, 55, 59, 64);

interface Piece {
  bpm: number;
  /** Four-bar phrases; the song plays phrases in `form` order and loops. */
  phrases: Chord[][];
  form: number[];
  /** Lead melody per phrase: [step-in-bar(0-15), midi, length in steps] per bar (match only). */
  lead?: [number, number, number][][][];
}

const PIECES: Record<Track, Piece> = {
  menu: {
    bpm: 92,
    phrases: [
      [Am, F, Cm, G],
      [Dm, Am, F, E],
    ],
    form: [0, 0, 1, 0],
  },
  match: {
    bpm: 126,
    phrases: [
      [Am, F, Cm, G],
      [F, G, Em, Am],
    ],
    form: [0, 0, 1, 1],
    lead: [
      // phrase A: a rising call and answer
      [
        [[0, 76, 3], [4, 74, 2], [6, 72, 2], [8, 69, 6]],
        [[0, 72, 3], [4, 74, 2], [6, 76, 2], [8, 77, 6]],
        [[0, 79, 3], [4, 76, 2], [6, 72, 2], [8, 76, 4], [12, 74, 4]],
        [[0, 74, 6], [8, 71, 3], [12, 67, 4]],
      ],
      // phrase B: higher and more urgent
      [
        [[0, 81, 2], [2, 79, 2], [4, 77, 4], [8, 72, 2], [10, 74, 2], [12, 77, 4]],
        [[0, 79, 2], [2, 77, 2], [4, 74, 4], [8, 71, 2], [10, 74, 2], [12, 79, 4]],
        [[0, 76, 4], [4, 79, 4], [8, 83, 4], [12, 79, 4]],
        [[0, 81, 8], [8, 76, 4], [12, 72, 4]],
      ],
    ],
  },
};

const LS_ON = 'ff_music';
const LS_VOL = 'ff_music_vol';

class Music {
  /** Player setting: music on/off (separate from the sound-effects mute). */
  enabled = true;
  /** 0..1 */
  volume = 0.6;

  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private bus: BiquadFilterNode | null = null; // brightens with intensity
  private track: Track | null = null;
  private want: Track | null = null;
  private intensity = 1;
  private step = 0;
  private nextTime = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  private unlockHooked = false;

  constructor() {
    if (typeof window === 'undefined') return;
    this.enabled = localStorage.getItem(LS_ON) !== '0';
    const v = Number(localStorage.getItem(LS_VOL));
    if (Number.isFinite(v) && localStorage.getItem(LS_VOL) !== null) this.volume = Math.min(1, Math.max(0, v));
    sound.muteListeners.add(() => this.applyGain());
    document.addEventListener('visibilitychange', () => {
      // don't pile up notes in a background tab
      if (document.hidden) this.stopClock();
      else this.startClock();
      this.applyGain();
    });
  }

  /** Which piece should be playing (null = silence). Safe to call before audio is unlocked. */
  play(t: Track | null) {
    this.hookUnlock();
    if (this.want === t) return;
    this.want = t;
    this.switchTo();
  }

  /** 1 = normal, 2 = high stakes (flag on the move, overtime, final seconds). */
  setIntensity(level: number) {
    const lv = Math.max(0, Math.min(2, level));
    if (Math.abs(lv - this.intensity) < 0.01) return;
    this.intensity = lv;
    if (this.bus && this.ctx) this.bus.frequency.setTargetAtTime(this.cutoff(), this.ctx.currentTime, 0.4);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem(LS_ON, on ? '1' : '0');
    } catch {
      /* private mode */
    }
    if (on) this.kick();
    this.applyGain();
    this.emit();
  }

  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    try {
      localStorage.setItem(LS_VOL, String(this.volume));
    } catch {
      /* private mode */
    }
    this.applyGain();
    this.emit();
  }

  /** For React: re-render when the settings change. */
  subscribe(f: () => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  /** Call after a user gesture: starts the audio graph if it isn't running yet. */
  kick() {
    sound.unlock();
    this.ensureGraph();
    this.switchTo();
  }

  // ------------------------------------------------------------------ internals
  private emit() {
    for (const f of this.listeners) f();
  }

  private hookUnlock() {
    if (this.unlockHooked || typeof window === 'undefined') return;
    this.unlockHooked = true;
    // browsers only allow sound after a tap/click/key: start the music on the first one
    const go = () => this.kick();
    window.addEventListener('pointerdown', go, { passive: true });
    window.addEventListener('keydown', go);
  }

  private ensureGraph() {
    const ctx = sound.context;
    if (!ctx || this.ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.bus = ctx.createBiquadFilter();
    this.bus.type = 'lowpass';
    this.bus.frequency.value = this.cutoff();
    this.bus.Q.value = 0.4;
    this.bus.connect(this.out).connect(ctx.destination);
  }

  private cutoff() {
    return this.track === 'menu' ? 5200 : 2600 + this.intensity * 4200;
  }

  private audible() {
    return this.enabled && !sound.muted && this.track !== null && !(typeof document !== 'undefined' && document.hidden);
  }

  private applyGain() {
    if (!this.out || !this.ctx) return;
    const on = this.audible();
    const g = on ? 0.42 * this.volume * this.volume : 0;
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setTargetAtTime(g, this.ctx.currentTime, 0.25);
    // silent (music off, muted, hidden tab): stop composing altogether once the fade is done
    if (on) this.startClock();
    else
      setTimeout(() => {
        if (!this.audible()) this.stopClock();
      }, 600);
  }

  private switchTo() {
    this.ensureGraph();
    if (!this.ctx || !this.out) return;
    if (this.track === this.want) {
      this.applyGain();
      if (this.track) this.startClock();
      return;
    }
    // fade out what's playing, then start the new piece on a fresh bar
    const ctx = this.ctx;
    this.out.gain.cancelScheduledValues(ctx.currentTime);
    this.out.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    this.stopClock();
    const next = this.want;
    setTimeout(() => {
      if (this.want !== next) return;
      this.track = next;
      this.step = 0;
      if (this.bus) this.bus.frequency.value = this.cutoff();
      if (next) this.startClock();
      this.applyGain();
    }, 450);
  }

  private startClock() {
    if (this.timer || !this.ctx || !this.audible()) return;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.pump(), 40);
  }

  private stopClock() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private pump() {
    const ctx = this.ctx;
    if (!ctx || !this.track) return;
    if (ctx.state !== 'running') return;
    const piece = PIECES[this.track];
    const stepDur = 60 / piece.bpm / 4;
    // fell behind (tab throttled)? skip ahead instead of machine-gunning old notes
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(piece, this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(piece: Piece, step: number, t: number, sd: number) {
    const s16 = step % 16;
    const bar = Math.floor(step / 16);
    const phraseIdx = piece.form[Math.floor(bar / 4) % piece.form.length];
    const chord = piece.phrases[phraseIdx][bar % 4];
    const hi = this.intensity >= 1.5;
    if (this.track === 'menu') {
      if (s16 === 0) this.pad(t, chord.pad, sd * 16, 0.06);
      if (s16 === 0 || s16 === 8) this.bass(t, chord.root, sd * 6, 0.11, 500);
      // slow arpeggio: chord tones up an octave, every 8th
      if (s16 % 2 === 0) {
        const notes = [...chord.pad.map((n) => n + 12), chord.pad[1] + 24];
        this.pluck(t, notes[(s16 / 2) % notes.length], sd * 3, 0.045, 'triangle');
      }
      if (s16 === 0 || s16 === 8) this.kickDrum(t, 0.35);
      if (s16 === 4 || s16 === 12) this.hat(t, 0.025, true);
      return;
    }
    // ---- match
    if (s16 === 0) this.pad(t, chord.pad, sd * 16, hi ? 0.05 : 0.04);
    // drums: four on the floor, claps on 2 and 4, 8th (16th when it's tense) hats
    if (s16 % 4 === 0) this.kickDrum(t, 0.6);
    if (s16 === 4 || s16 === 12) this.snare(t, 0.16);
    if (hi ? true : s16 % 2 === 0) this.hat(t, s16 % 4 === 2 ? 0.05 : 0.025, s16 % 4 === 2);
    if (hi && bar % 4 === 3 && s16 >= 12) this.snare(t, 0.07); // fill into the next phrase
    // octave bass on 8ths
    if (s16 % 2 === 0) this.bass(t, chord.root + (s16 % 4 === 2 ? 12 : 0), sd * 1.8, 0.13, 700 + this.intensity * 500);
    // 16th arp over the chord
    const arp = [chord.pad[0] + 12, chord.pad[1] + 12, chord.pad[2] + 12, chord.pad[1] + 24];
    this.pluck(t, arp[s16 % 4], sd * 1.2, hi ? 0.04 : 0.03, 'square');
    // lead melody only when the stakes are high
    if (hi && piece.lead) {
      for (const [at, m, len] of piece.lead[phraseIdx][bar % 4]) if (at === s16) this.lead(t, m, sd * len, 0.06);
    }
  }

  // ---------------------------------------------------------------- instruments
  private env(g: GainNode, t: number, peak: number, attack: number, dur: number, release: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.setValueAtTime(Math.max(0.0002, peak), t + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  private voice(type: OscillatorType, freq: number, t: number, dur: number, dest: AudioNode, detune = 0) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  private pad(t: number, notes: number[], dur: number, vol: number) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1400;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.5, dur, 0.6);
    f.connect(g).connect(this.bus!);
    for (const n of notes) {
      this.voice('sawtooth', mtof(n), t, dur, f, -8);
      this.voice('sawtooth', mtof(n), t, dur, f, 8);
    }
  }

  private bass(t: number, m: number, dur: number, vol: number, cutoff: number) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff * 1.8, t);
    f.frequency.exponentialRampToValueAtTime(cutoff * 0.6, t + dur);
    const g = ctx.createGain();
    this.env(g, t, vol, 0.008, dur, dur * 0.5);
    f.connect(g).connect(this.bus!);
    this.voice('sawtooth', mtof(m), t, dur, f);
    this.voice('square', mtof(m - 12), t, dur, f);
  }

  private pluck(t: number, m: number, dur: number, vol: number, type: OscillatorType) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.004, dur, dur * 0.8);
    g.connect(this.bus!);
    this.voice(type, mtof(m), t, dur, g);
  }

  private lead(t: number, m: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.02, dur, Math.min(0.25, dur * 0.4));
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 3200;
    f.connect(g).connect(this.bus!);
    const o = this.voice('square', mtof(m), t, dur, f);
    this.voice('sawtooth', mtof(m), t, dur, f, 10);
    // a touch of vibrato on longer notes
    if (dur > 0.3) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = 9;
      lfo.connect(depth).connect(o.detune);
      lfo.start(t + 0.15);
      lfo.stop(t + dur + 0.05);
    }
  }

  private kickDrum(t: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    this.env(g, t, vol, 0.003, 0.28, 0.2);
    o.connect(g).connect(this.out!); // under the filter: the kick always thumps
    o.start(t);
    o.stop(t + 0.32);
  }

  private noiseHit(t: number, dur: number, vol: number, type: BiquadFilterType, freq: number) {
    const ctx = this.ctx!;
    const buf = sound.noiseBuffer;
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.002, dur, dur * 0.9);
    src.connect(f).connect(g).connect(this.bus!);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.02);
  }

  private snare(t: number, vol: number) {
    this.noiseHit(t, 0.16, vol, 'bandpass', 1900);
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, vol * 0.5, 0.002, 0.1, 0.08);
    g.connect(this.bus!);
    const o = this.voice('triangle', 190, t, 0.1, g);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.1);
  }

  private hat(t: number, vol: number, open: boolean) {
    this.noiseHit(t, open ? 0.12 : 0.035, vol, 'highpass', 7500);
  }
}

export const music = new Music();
if (typeof window !== "undefined") (window as unknown as { __ffMusic?: Music }).__ffMusic = music; // test hook
