/**
 * SPEEDRACER audio. Everything is synthesised at runtime with WebAudio: no
 * sample files, no licensing questions, a few KB of code.
 *
 * Buses:
 *   engine  layered oscillators + wavefolder, one sawtooth rev curve per gear
 *   music   a procedural synthwave loop whose intensity follows your speed
 *   crowd   applause and cheers for a win, a deflated groan for a loss
 *   sfx     countdown horns, gear clacks, typos, boost, keystrokes
 */

export type AudioPhase = "idle" | "countdown" | "racing" | "finished";

export type EngineState = {
  speed01: number;
  gear: number;
  phase: AudioPhase;
  boosting: boolean;
};

const GEAR_COUNT = 6;

type TrackStyle = "brazilian_phonk" | "club_boom" | "drift_phonk" | "hyper_synth" | "baile_bass";

type MusicTrack = {
  id: string;
  name: string;
  bpm: number;
  style: TrackStyle;
  bassBars: [number, number, number, number];
  leadScale: number[];
  patternA: number[];
  patternB: number[];
  kickStepsA: number[];
  kickStepsB: number[];
  percSteps: number[];
};

const MUSIC_TRACKS: MusicTrack[] = [
  {
    id: "rio-drift",
    name: "RIO DRIFT",
    bpm: 134,
    style: "brazilian_phonk",
    // F# Phrygian
    bassBars: [46.25, 49.0, 41.2, 36.71],
    leadScale: [369.99, 392.0, 440.0, 493.88, 554.37, 587.33, 659.25, 739.99],
    patternA: [
      0, -1, 0, 1, -1, 0, 4, -1, 3, -1, 1, 0, -1, 4, 5, 4,
      0, -1, 0, 1, -1, 0, 7, -1, 5, -1, 4, 3, -1, 1, 0, -1,
    ],
    patternB: [
      4, -1, 5, 4, -1, 3, 1, -1, 0, -1, 1, 4, -1, 5, 7, 5,
      4, -1, 3, 1, -1, 0, 4, -1, 3, -1, 1, 0, -1, 1, 0, -1,
    ],
    kickStepsA: [0, 4, 8, 12, 14],
    kickStepsB: [0, 3, 6, 8, 12, 14],
    percSteps: [3, 6, 11, 15],
  },
  {
    id: "midnight-club",
    name: "MIDNIGHT CLUB",
    bpm: 128,
    style: "club_boom",
    // C Minor warehouse club boom-boom
    bassBars: [32.7, 38.89, 43.65, 36.71],
    leadScale: [261.63, 311.13, 349.23, 392.0, 466.16, 523.25, 622.25, 698.46],
    patternA: [
      0, -1, -1, 3, -1, -1, 5, -1, 4, -1, 3, -1, 0, -1, 1, -1,
      0, -1, -1, 3, -1, 5, 6, -1, 5, -1, 3, -1, 4, -1, 3, -1,
    ],
    patternB: [
      5, -1, 5, -1, 6, -1, 5, 3, -1, 4, -1, 3, 1, -1, 0, -1,
      3, -1, 4, -1, 5, -1, 7, -1, 6, -1, 5, 3, 1, -1, 3, -1,
    ],
    kickStepsA: [0, 4, 8, 12],
    kickStepsB: [0, 4, 8, 12, 15],
    percSteps: [2, 6, 10, 14],
  },
  {
    id: "favela-turbo",
    name: "FAVELA TURBO",
    bpm: 142,
    style: "drift_phonk",
    // D Phrygian aggressive turbo drift phonk
    bassBars: [36.71, 38.89, 32.7, 43.65],
    leadScale: [293.66, 311.13, 349.23, 392.0, 440.0, 466.16, 523.25, 587.33],
    patternA: [
      4, 4, -1, 5, 4, -1, 1, 0, -1, 4, 4, -1, 7, -1, 5, 4,
      0, 1, -1, 4, -1, 5, 4, 1, 0, -1, 1, 0, 4, -1, 1, -1,
    ],
    patternB: [
      7, -1, 5, 4, 5, -1, 4, 1, 0, -1, 4, 5, 7, -1, 5, -1,
      4, -1, 1, 0, -1, 1, 4, 5, 4, -1, 1, 0, -1, 0, 1, -1,
    ],
    kickStepsA: [0, 3, 8, 11, 14],
    kickStepsB: [0, 3, 6, 10, 12, 14],
    percSteps: [2, 5, 9, 13],
  },
  {
    id: "neon-hyperdrive",
    name: "NEON HYPERDRIVE",
    bpm: 136,
    style: "hyper_synth",
    // G Minor dark rave synth-phonk
    bassBars: [49.0, 43.65, 38.89, 46.25],
    leadScale: [392.0, 440.0, 466.16, 523.25, 587.33, 622.25, 698.46, 783.99],
    patternA: [
      0, 2, 4, -1, 5, 4, 2, -1, 0, 4, 7, -1, 5, 4, 2, 0,
      2, 4, 5, -1, 7, 5, 4, -1, 2, 0, 4, -1, 2, 0, -1, -1,
    ],
    patternB: [
      7, -1, 5, 4, 7, -1, 5, 2, 4, -1, 5, 4, 2, -1, 0, -1,
      0, 2, 4, 5, 7, -1, 5, 4, 2, 4, 5, -1, 4, 2, 0, -1,
    ],
    kickStepsA: [0, 4, 8, 12],
    kickStepsB: [0, 4, 6, 8, 12, 14],
    percSteps: [3, 7, 11, 15],
  },
  {
    id: "baile-nocturne",
    name: "BAILE NOCTURNE",
    bpm: 130,
    style: "baile_bass",
    // A Phrygian deep hypnotic Brazilian baile funk
    bassBars: [55.0, 58.27, 49.0, 43.65],
    leadScale: [440.0, 466.16, 523.25, 587.33, 659.25, 698.46, 783.99, 880.0],
    patternA: [
      0, -1, -1, 1, -1, -1, 0, -1, 4, -1, -1, 5, -1, 4, 1, -1,
      0, -1, 1, -1, 4, -1, 5, -1, 4, -1, 1, -1, 0, -1, -1, -1,
    ],
    patternB: [
      4, -1, 5, -1, 4, 1, 0, -1, 1, -1, 0, -1, 4, -1, 5, 7,
      5, -1, 4, -1, 1, -1, 0, -1, 4, -1, 1, 0, -1, 1, 0, -1,
    ],
    kickStepsA: [0, 3, 6, 10, 12],
    kickStepsB: [0, 3, 6, 8, 11, 14],
    percSteps: [3, 6, 10, 14],
  },
];

type EngineVoices = {
  osc: OscillatorNode[];
  gains: GainNode[];
  sub: OscillatorNode;
  whine: OscillatorNode;
  whineGain: GainNode;
  voiceGain: GainNode;
  drive: WaveShaperNode;
  tone: BiquadFilterNode;
  intake: AudioBufferSourceNode;
  intakeFilter: BiquadFilterNode;
  intakeGain: GainNode;
  wind: AudioBufferSourceNode;
  windFilter: BiquadFilterNode;
  windGain: GainNode;
};

function noiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = white * 0.55 + last * 3.2;
  }
  return buffer;
}

function shaperCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export class RaceAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicDrive: WaveShaperNode | null = null;
  private crowdBus: GainNode | null = null;
  private voices: EngineVoices | null = null;
  private noise: AudioBuffer | null = null;

  private sfxOn = true;
  private musicOn = true;
  private started = false;
  private unavailable = false;

  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicNextTime = 0;
  private musicIntensity = 0;
  private musicNodes: { osc: OscillatorNode; gain: GainNode }[] = [];
  private musicRunning = false;
  private trackQueue: number[] = [];
  private currentTrackIdx = 0;
  private trackPickedForSession = false;

  private lastGear = 1;
  private lastBoost = 0;
  private lastState: EngineState = { speed01: 0, gear: 1, phase: "idle", boosting: false };
  private lastKeystroke = 0;
  private crowdLock = 0;

  // Counters used by the test harness to prove lifecycle behaviour.
  private _updates = 0;
  private _cheers = 0;
  private _groans = 0;
  private _lastPhase: AudioPhase = "idle";

  constructor() {
    this.loadPrefs();
  }

  private loadPrefs(): void {
    if (typeof window === "undefined") return;
    try {
      const s = window.localStorage.getItem("sr:sfx");
      const m = window.localStorage.getItem("sr:music");
      if (s !== null) this.sfxOn = s === "1";
      if (m !== null) this.musicOn = m === "1";
    } catch {
      // private mode, ignore
    }
  }

  private savePrefs(): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("sr:sfx", this.sfxOn ? "1" : "0");
      window.localStorage.setItem("sr:music", this.musicOn ? "1" : "0");
    } catch {
      // ignore
    }
  }

  get sfxEnabled(): boolean {
    return this.sfxOn;
  }

  get musicEnabled(): boolean {
    return this.musicOn;
  }

  get currentTrackName(): string {
    return MUSIC_TRACKS[this.currentTrackIdx]?.name ?? "RIO DRIFT";
  }

  get engineRunning(): boolean {
    return this.started;
  }

  /** Live bus levels, used by the test harness to prove audio really stops. */
  get engineLevel(): number {
    return this.engineBus ? this.engineBus.gain.value : 0;
  }

  get musicLevel(): number {
    return this.musicBus ? this.musicBus.gain.value : 0;
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.unavailable) return;
    try {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume();
    } catch (error) {
      console.warn("[audio] unavailable", error);
      this.unavailable = true;
    }
  }

  private init(): void {
    const Ctor: typeof AudioContext | undefined =
      typeof window === "undefined"
        ? undefined
        : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      this.unavailable = true;
      return;
    }
    const ctx = new Ctor();
    this.ctx = ctx;
    this.noise = noiseBuffer(ctx);

    const master = ctx.createGain();
    master.gain.value = 0.92;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 24;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.master = master;

    this.engineBus = ctx.createGain();
    this.engineBus.gain.value = 0;
    this.engineBus.connect(master);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;

    // Warm club low-end boost + gentle saturation so Brazilian Phonk kicks & cowbells slam cleanly
    const musicLow = ctx.createBiquadFilter();
    musicLow.type = "lowshelf";
    musicLow.frequency.value = 85;
    musicLow.gain.value = 4.5;

    const musicDrive = ctx.createWaveShaper();
    musicDrive.curve = shaperCurve(12);
    musicDrive.oversample = "2x";
    this.musicDrive = musicDrive;

    this.musicBus.connect(musicLow);
    musicLow.connect(musicDrive);
    musicDrive.connect(master);

    this.crowdBus = ctx.createGain();
    this.crowdBus.gain.value = 1;
    this.crowdBus.connect(master);
  }

  setSfx(next: boolean): void {
    this.sfxOn = next;
    this.savePrefs();
    if (!next) this.stopEngine(0.25);
    else if (this.ctx && this.lastState.phase === "racing") this.startEngine();
  }

  setMusic(next: boolean): void {
    this.musicOn = next;
    this.savePrefs();
    if (next) {
      this.unlock();
      this.startMusic();
    } else {
      this.stopMusic();
    }
  }

  // ── engine ────────────────────────────────────────────────────────────────
  startEngine(): void {
    if (this.unavailable || !this.sfxOn) return;
    try {
      if (!this.ctx) this.init();
      const ctx = this.ctx;
      const master = this.master;
      if (!ctx || !this.engineBus || !this.noise || !master || this.voices) return;
      if (ctx.state === "suspended") void ctx.resume();

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 0.5;
      const drive = ctx.createWaveShaper();
      drive.curve = shaperCurve(15);
      drive.oversample = "2x";
      const tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      tone.frequency.value = 900;
      tone.Q.value = 1.05;
      voiceGain.connect(drive);
      drive.connect(tone);
      tone.connect(this.engineBus);

      const defs: { type: OscillatorType; ratio: number; gain: number; detune: number }[] = [
        { type: "sawtooth", ratio: 1, gain: 0.55, detune: 0 },
        { type: "sawtooth", ratio: 2, gain: 0.22, detune: 8 },
        { type: "square", ratio: 1.005, gain: 0.13, detune: -11 },
        { type: "sawtooth", ratio: 3, gain: 0.09, detune: 5 },
        { type: "triangle", ratio: 0.5, gain: 0.18, detune: 0 },
      ];
      const osc: OscillatorNode[] = [];
      const gains: GainNode[] = [];
      for (const def of defs) {
        const node = ctx.createOscillator();
        node.type = def.type;
        node.frequency.value = 70 * def.ratio;
        node.detune.value = def.detune;
        const g = ctx.createGain();
        g.gain.value = def.gain;
        node.connect(g);
        g.connect(voiceGain);
        node.start();
        osc.push(node);
        gains.push(g);
      }

      const sub = ctx.createOscillator();
      sub.type = "sine";
      sub.frequency.value = 33;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.45;
      sub.connect(subGain);
      subGain.connect(voiceGain);
      sub.start();

      const whine = ctx.createOscillator();
      whine.type = "triangle";
      whine.frequency.value = 1100;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0;
      whine.connect(whineGain);
      whineGain.connect(this.engineBus);
      whine.start();

      const intake = ctx.createBufferSource();
      intake.buffer = this.noise;
      intake.loop = true;
      const intakeFilter = ctx.createBiquadFilter();
      intakeFilter.type = "bandpass";
      intakeFilter.frequency.value = 1300;
      intakeFilter.Q.value = 0.75;
      const intakeGain = ctx.createGain();
      intakeGain.gain.value = 0;
      intake.connect(intakeFilter);
      intakeFilter.connect(intakeGain);
      intakeGain.connect(this.engineBus);
      intake.start();

      const wind = ctx.createBufferSource();
      wind.buffer = this.noise;
      wind.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = "highpass";
      windFilter.frequency.value = 900;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      wind.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      wind.start();

      this.voices = {
        osc,
        gains,
        sub,
        whine,
        whineGain,
        voiceGain,
        drive,
        tone,
        intake,
        intakeFilter,
        intakeGain,
        wind,
        windFilter,
        windGain,
      };
      this.started = true;
      this.lastGear = 1;
      this.apply(this.lastState, true);
    } catch (error) {
      console.warn("[audio] engine failed", error);
      this.unavailable = true;
    }
  }

  get updateCount(): number {
    return this._updates;
  }

  get cheerCount(): number {
    return this._cheers;
  }

  get groanCount(): number {
    return this._groans;
  }

  get lastPhase(): AudioPhase {
    return this._lastPhase;
  }

  update(state: EngineState): void {
    this._updates += 1;
    this._lastPhase = state.phase;
    this.lastState = state;
    if (!this.voices || !this.ctx) return;
    this.apply(state, false);
    this.musicIntensity = state.phase === "racing" ? Math.max(0, Math.min(1, state.speed01)) : 0;
  }

  private apply(state: EngineState, force: boolean): void {
    const v = this.voices;
    const ctx = this.ctx;
    if (!v || !ctx) return;
    const now = ctx.currentTime;
    const smooth = force ? 0.02 : 0.08;
    const speed01 = Math.max(0, Math.min(1, state.speed01));

    // When the car isn't moving (typing paused/slowed to nil, idle, countdown, or finished),
    // smoothly silence the engine completely so there is zero stationary noise.
    const isMoving = state.phase === "racing" && speed01 > 0.025;
    const motionFade = isMoving ? Math.max(0, Math.min(1, (speed01 - 0.025) / 0.14)) : 0;

    const gear = Math.max(1, Math.min(GEAR_COUNT, state.gear));
    const span = speed01 * GEAR_COUNT;
    const rev = span - Math.floor(span);
    const rpm01 = isMoving ? 0.16 + rev * 0.84 : 0.04;
    const baseHz = 44 + rpm01 * 176;
    const ratios = [1, 2, 1.005, 3, 0.5];

    for (let i = 0; i < v.osc.length; i += 1) {
      v.osc[i].frequency.setTargetAtTime(baseHz * ratios[i], now, smooth);
    }
    v.sub.frequency.setTargetAtTime(baseHz * 0.5, now, smooth);
    v.whine.frequency.setTargetAtTime(680 + rpm01 * 2800, now, smooth);
    v.whineGain.gain.setTargetAtTime(motionFade * rpm01 * rpm01 * 0.06, now, 0.08);
    v.tone.frequency.setTargetAtTime(520 + rpm01 * 5200, now, smooth);
    v.intakeGain.gain.setTargetAtTime(motionFade * (0.015 + rpm01 * 0.085), now, 0.08);
    v.intakeFilter.frequency.setTargetAtTime(900 + rpm01 * 2600, now, 0.12);
    v.windGain.gain.setTargetAtTime(motionFade * Math.pow(speed01, 1.7) * 0.1, now, 0.14);
    v.windFilter.frequency.setTargetAtTime(700 + speed01 * 1900, now, 0.16);

    const busLevel = isMoving ? motionFade * (0.14 + speed01 * 0.34) : 0;
    const fadeTc = isMoving ? 0.1 : 0.07;
    this.engineBus?.gain.setTargetAtTime(this.sfxOn ? busLevel : 0, now, fadeTc);

    if (isMoving && state.boosting && now - this.lastBoost > 1.2) {
      this.lastBoost = now;
      this.boost();
    }
    if (isMoving && speed01 > 0.09 && gear !== this.lastGear) {
      const up = gear > this.lastGear;
      this.lastGear = gear;
      this.playShift(up);
    }
  }

  stopEngine(fade = 0.5): void {
    const ctx = this.ctx;
    if (!ctx || !this.engineBus) return;
    try {
      const now = ctx.currentTime;
      this.engineBus.gain.cancelScheduledValues(now);
      this.engineBus.gain.setTargetAtTime(0, now, Math.max(0.03, fade / 3));
      if (this.voices) {
        this.voices.windGain.gain.setTargetAtTime(0, now, 0.2);
        this.voices.intakeGain.gain.setTargetAtTime(0, now, 0.2);
        this.voices.whineGain.gain.setTargetAtTime(0, now, 0.2);
      }
    } catch {
      // ignore
    }
    this.lastState = { ...this.lastState, phase: "finished", speed01: 0, boosting: false };
  }

  /** Hard stop: silence everything and tear the voices down. */
  silenceAll(): void {
    this.stopEngine(0.15);
    this.stopMusic();
  }

  dispose(): void {
    this.silenceAll();
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    const v = this.voices;
    this.voices = null;
    this.started = false;
    try {
      v?.osc.forEach((o) => o.stop());
      v?.sub.stop();
      v?.whine.stop();
      v?.intake.stop();
      v?.wind.stop();
    } catch {
      // ignore
    }
    this.musicNodes.forEach((n) => {
      try {
        n.osc.stop();
      } catch {
        // ignore
      }
    });
    this.musicNodes = [];
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.engineBus = null;
    this.musicBus = null;
    this.musicDrive = null;
    this.crowdBus = null;
    this.noise = null;
    if (ctx) window.setTimeout(() => void ctx.close().catch(() => undefined), 200);
  }

  // ── one shot helpers ──────────────────────────────────────────────────────
  private blip(freq: number, dur: number, type: OscillatorType, level: number, sweepTo?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.sfxOn) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (sweepTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, sweepTo), now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(level, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    } catch {
      // ignore
    }
  }

  private burst(dur: number, freq: number, level: number, type: BiquadFilterType = "bandpass", q = 1.2, bus?: GainNode | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.sfxOn) return;
    const dest = bus ?? this.master;
    if (!dest) return;
    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(level, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + dur + 0.02);
    } catch {
      // ignore
    }
  }

  countdownTick(step: 3 | 2 | 1): void {
    this.blip(step === 1 ? 900 : 520, 0.24, "square", 0.17);
  }

  go(): void {
    this.blip(1200, 0.5, "sawtooth", 0.2, 600);
    this.blip(600, 0.55, "square", 0.14, 300);
    this.burst(0.5, 320, 0.16, "lowpass");
    this.startMusic();
    if (this.voices) this.apply({ ...this.lastState, phase: "racing" }, true);
  }

  private playShift(up: boolean): void {
    this.burst(0.09, up ? 2600 : 1700, 0.1, "bandpass");
    this.blip(up ? 180 : 130, 0.07, "square", 0.05);
  }

  private boost(): void {
    this.burst(0.7, 1400, 0.13, "highpass");
    this.blip(220, 0.6, "sawtooth", 0.07, 1500);
  }

  typo(): void {
    this.burst(0.16, 420, 0.2, "lowpass");
    this.blip(150, 0.14, "square", 0.09, 90);
  }

  keystroke(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastKeystroke < 0.022) return;
    this.lastKeystroke = now;
    this.burst(0.018, 3400, 0.02, "highpass");
  }

  ui(kind: "click" | "back"): void {
    if (!this.sfxOn) return;
    if (kind === "back") this.blip(300, 0.1, "square", 0.06, 180);
    else this.blip(1500, 0.07, "square", 0.07, 900);
  }

  // ── crowd ─────────────────────────────────────────────────────────────────
  /** Big cheer plus applause for the winner. */
  cheer(): void {
    const ctx = this.ctx;
    const dest = this.crowdBus;
    if (!ctx || !this.sfxOn || !dest || !this.noise) return;
    const now = ctx.currentTime;
    if (now - this.crowdLock < 1.2) return;
    this.crowdLock = now;
    this._cheers += 1;

    // swelling crowd bed
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1250;
    band.Q.value = 0.55;
    const swell = ctx.createGain();
    swell.gain.setValueAtTime(0.0001, now);
    swell.gain.exponentialRampToValueAtTime(0.3, now + 0.25);
    swell.gain.setValueAtTime(0.3, now + 1.7);
    swell.gain.exponentialRampToValueAtTime(0.0001, now + 3.1);
    src.connect(band);
    band.connect(swell);
    swell.connect(dest);
    src.start(now);
    src.stop(now + 3.2);

    // whistles and voices over the top
    for (let i = 0; i < 9; i += 1) {
      const t = now + 0.1 + Math.random() * 1.9;
      const osc = ctx.createOscillator();
      osc.type = i % 3 === 0 ? "sine" : "triangle";
      const f = 620 + Math.random() * 1500;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * (1.25 + Math.random() * 0.5), t + 0.35);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.045 + Math.random() * 0.03, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4 + Math.random() * 0.3);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.8);
    }

    // applause: dense short claps
    for (let i = 0; i < 130; i += 1) {
      const t = now + Math.random() * 2.8;
      const clap = ctx.createBufferSource();
      clap.buffer = this.noise;
      const hp = ctx.createBiquadFilter();
      hp.type = "bandpass";
      hp.frequency.value = 1800 + Math.random() * 2600;
      hp.Q.value = 1.4;
      const g = ctx.createGain();
      const level = 0.02 + Math.random() * 0.05;
      g.gain.setValueAtTime(level, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.025 + Math.random() * 0.03);
      clap.connect(hp);
      hp.connect(g);
      g.connect(dest);
      clap.start(t, Math.random() * 1.5, 0.08);
      clap.stop(t + 0.09);
    }
  }

  /** Deflated "awww" for a loss or a DNF. */
  groan(): void {
    const ctx = this.ctx;
    const dest = this.crowdBus;
    if (!ctx || !this.sfxOn || !dest || !this.noise) return;
    const now = ctx.currentTime;
    if (now - this.crowdLock < 1.2) return;
    this.crowdLock = now;
    this._groans += 1;

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 0.7;
    band.frequency.setValueAtTime(1100, now);
    band.frequency.exponentialRampToValueAtTime(330, now + 1.5);
    const swell = ctx.createGain();
    swell.gain.setValueAtTime(0.0001, now);
    swell.gain.exponentialRampToValueAtTime(0.22, now + 0.22);
    swell.gain.exponentialRampToValueAtTime(0.0001, now + 2.1);
    src.connect(band);
    band.connect(swell);
    swell.connect(dest);
    src.start(now);
    src.stop(now + 2.2);

    // falling vowel voices
    for (let i = 0; i < 6; i += 1) {
      const t = now + Math.random() * 0.25;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      const f = 180 + Math.random() * 130;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, t + 1.3);
      const formant = ctx.createBiquadFilter();
      formant.type = "bandpass";
      formant.frequency.value = 480 + Math.random() * 220;
      formant.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.035, t + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      osc.connect(formant);
      formant.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 1.6);
    }
  }

  finish(win: boolean): void {
    this.stopEngine(win ? 1.2 : 0.9);
    this.stopMusic(win ? 1.6 : 1.0);
    if (!this.sfxOn) return;
    const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [392, 329.63, 261.63];
    notes.forEach((freq, i) => {
      window.setTimeout(() => this.blip(freq, 0.42, "triangle", 0.15), i * 135);
    });
    window.setTimeout(() => (win ? this.cheer() : this.groan()), win ? 260 : 200);
  }

  dnf(): void {
    this.stopEngine(0.7);
    this.stopMusic(0.8);
    this.blip(196, 0.5, "sawtooth", 0.13, 70);
    window.setTimeout(() => this.groan(), 240);
  }

  // ── Multi-Track Shuffled Brazilian Phonk / Club Boom-Boom Playlist ────────
  private pickNextTrackIdx(avoidIdx?: number): number {
    if (this.trackQueue.length === 0) {
      const idxs = MUSIC_TRACKS.map((_, i) => i);
      for (let i = idxs.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = idxs[i];
        idxs[i] = idxs[j];
        idxs[j] = tmp;
      }
      if (avoidIdx !== undefined && idxs.length > 1 && idxs[idxs.length - 1] === avoidIdx) {
        const tmp = idxs[idxs.length - 1];
        idxs[idxs.length - 1] = idxs[0];
        idxs[0] = tmp;
      }
      this.trackQueue = idxs;
    }
    return this.trackQueue.pop() ?? 0;
  }

  /** Advance immediately to a fresh random track in the playlist. */
  nextTrack(): string {
    this.currentTrackIdx = this.pickNextTrackIdx(this.currentTrackIdx);
    this.trackPickedForSession = true;
    this.musicStep = 0;
    if (this.ctx && this.musicRunning) {
      this.musicNextTime = this.ctx.currentTime + 0.04;
    }
    return this.currentTrackName;
  }

  /** Pick a fresh track for a new race so consecutive races never repeat. */
  rotateTrackForNewRace(): string {
    this.currentTrackIdx = this.pickNextTrackIdx(this.currentTrackIdx);
    this.trackPickedForSession = true;
    this.musicStep = 0;
    if (this.ctx && this.musicRunning) {
      this.musicNextTime = this.ctx.currentTime + 0.05;
    }
    return this.currentTrackName;
  }

  startMusic(): void {
    if (!this.musicOn || this.musicRunning || this.unavailable) return;
    try {
      if (!this.ctx) this.init();
      const ctx = this.ctx;
      if (!ctx || !this.musicBus) return;
      if (ctx.state === "suspended") void ctx.resume();
      if (!this.trackPickedForSession) {
        this.currentTrackIdx = this.pickNextTrackIdx(this.currentTrackIdx);
        this.trackPickedForSession = true;
      }
      this.musicRunning = true;
      this.musicStep = 0;
      this.musicNextTime = ctx.currentTime + 0.05;
      this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
      this.musicBus.gain.setTargetAtTime(0.54, ctx.currentTime, 0.22);
      if (this.musicTimer === null) {
        this.musicTimer = window.setInterval(() => this.schedule(), 22);
      }
    } catch (error) {
      console.warn("[audio] music failed", error);
      this.musicRunning = false;
    }
  }

  stopMusic(fade = 0.35): void {
    const ctx = this.ctx;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicRunning = false;
    this.trackPickedForSession = false;
    if (!ctx || !this.musicBus) return;
    try {
      const now = ctx.currentTime;
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(0, now, Math.max(0.03, fade / 3));
    } catch {
      // ignore
    }
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicRunning || ctx.state !== "running") return;
    if (this.musicNextTime < ctx.currentTime - 0.15) {
      this.musicNextTime = ctx.currentTime + 0.04;
    }
    const track = MUSIC_TRACKS[this.currentTrackIdx] ?? MUSIC_TRACKS[0];
    const stepDur = 60 / track.bpm / 4;
    const horizon = ctx.currentTime + 0.14;
    let guard = 0;
    while (this.musicNextTime < horizon && guard < 64) {
      guard += 1;
      this.playStep(this.musicStep, this.musicNextTime, track, stepDur);
      this.musicNextTime += stepDur;
      this.musicStep += 1;
      // On long endurance races, seamlessly switch to the next track every 256 steps (~28s)
      if (this.musicStep > 0 && this.musicStep % 256 === 0) {
        this.currentTrackIdx = this.pickNextTrackIdx(this.currentTrackIdx);
      }
    }
  }

  /** Heavy club boom-boom 808 kick with punchy transient and deep sub tail. */
  private phonkKick(t: number, accent = 1): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(175, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.24);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.82 * accent, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.32 * accent, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

    // Subtle click punch on the beater
    const click = ctx.createOscillator();
    click.type = "triangle";
    click.frequency.setValueAtTime(360, t);
    click.frequency.exponentialRampToValueAtTime(90, t + 0.025);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.3 * accent, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);

    osc.connect(g);
    g.connect(bus);
    click.connect(cg);
    cg.connect(bus);

    osc.start(t);
    osc.stop(t + 0.31);
    click.start(t);
    click.stop(t + 0.04);
  }

  /** Classic TR-808 distorted drift/Brazilian phonk metallic cowbell lead. */
  private phonkCowbell(freq: number, t: number, dur: number, level: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = "square";
    osc2.type = "square";
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 1.498, t);

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(Math.min(2800, freq * 2.4), t);
    bp.Q.value = 2.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(level * 0.36, t + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(g);
    g.connect(bus);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + dur + 0.03);
  }

  /** Deep slamming distorted 808 sub-bass with optional slide. */
  private phonkBass(freq: number, t: number, dur: number, level: number, glideTo?: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;

    const sub = ctx.createOscillator();
    sub.type = "triangle";
    sub.frequency.setValueAtTime(freq, t);
    if (glideTo) sub.frequency.exponentialRampToValueAtTime(glideTo, t + dur * 0.65);

    const grit = ctx.createOscillator();
    grit.type = "sawtooth";
    grit.frequency.setValueAtTime(freq * 2, t);
    if (glideTo) grit.frequency.exponentialRampToValueAtTime(glideTo * 2, t + dur * 0.65);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(240 + this.musicIntensity * 260, t);
    lp.Q.value = 1.6;

    const gritGain = ctx.createGain();
    gritGain.gain.value = 0.28;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    sub.connect(lp);
    grit.connect(gritGain);
    gritGain.connect(lp);
    lp.connect(g);
    g.connect(bus);

    sub.start(t);
    grit.start(t);
    sub.stop(t + dur + 0.04);
    grit.stop(t + dur + 0.04);
  }

  /** Club clap / trap snare, Brazilian funk rim/tom, and tight trap hi-hat. */
  private phonkDrum(t: number, kind: "clap" | "hat" | "openhat" | "perc"): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || !this.noise) return;

    if (kind === "perc") {
      // Classic Brazilian funk "tamborzao" hollow tom/rim pop
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(255, t);
      osc.frequency.exponentialRampToValueAtTime(118, t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.095);
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();

    if (kind === "clap") {
      filter.type = "bandpass";
      filter.frequency.value = 1650;
      filter.Q.value = 0.85;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.38, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.14, t + 0.025);
      g.gain.linearRampToValueAtTime(0.32, t + 0.032);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    } else if (kind === "openhat") {
      filter.type = "highpass";
      filter.frequency.value = 6400;
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    } else {
      filter.type = "highpass";
      filter.frequency.value = 7800;
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.038);
    }

    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    src.start(t, Math.random(), 0.25);
    src.stop(t + 0.28);
  }

  /** Short Montagem-style vocal formant stab for high-speed club hype. */
  private phonkChop(freq: number, t: number, level: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.94, t + 0.09);

    const formant = ctx.createBiquadFilter();
    formant.type = "bandpass";
    formant.frequency.setValueAtTime(980, t);
    formant.frequency.exponentialRampToValueAtTime(1450, t + 0.07);
    formant.Q.value = 4.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    osc.connect(formant);
    formant.connect(g);
    g.connect(bus);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  /** Punchy club / rave acid lead stab for non-cowbell tracks. */
  private clubLead(freq: number, t: number, dur: number, level: number, acid = false): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc2.type = acid ? "square" : "sawtooth";
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * (acid ? 0.5 : 1.007), t);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(acid ? 2600 : 1900 + this.musicIntensity * 1400, t);
    lp.frequency.exponentialRampToValueAtTime(380, t + dur);
    lp.Q.value = acid ? 6.5 : 2.8;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(g);
    g.connect(bus);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.04);
    osc2.stop(t + dur + 0.04);
  }

  private playStep(step: number, t: number, track: MusicTrack, stepDur: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;

    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;
    const step32 = step % 32;
    const phrase = Math.floor(step / 32) % 2;
    const section = Math.floor(step / 64) % 4; // Evolves energy across 4-bar sections
    const intensity = this.musicIntensity;
    const root = track.bassBars[bar];

    // 1. Track-specific club boom-boom / Brazilian funk kick pattern
    const kickSteps = bar % 2 === 0 ? track.kickStepsA : track.kickStepsB;
    if (kickSteps.includes(s)) {
      const accent = s % 4 === 0 ? 1.0 : 0.84;
      this.phonkKick(t, accent);
    }

    // 2. Hard club clap on 2 & 4 + Brazilian funk / rave percussion
    if (s === 4 || s === 12) this.phonkDrum(t, "clap");
    if (track.percSteps.includes(s)) {
      this.phonkDrum(t, "perc");
    }

    // 3. Driving hi-hats & rolling trap/club fills
    if (s === 2 || s === 10) {
      this.phonkDrum(t, "openhat");
    } else if (s % 2 === 0 || intensity > 0.14 || section >= 1) {
      this.phonkDrum(t, "hat");
    }
    if ((bar === 1 || bar === 3) && (s === 14 || s === 15)) {
      this.phonkDrum(t + stepDur * 0.5, "hat");
    }

    // 4. Deep slamming 808 / club bassline tailored to track style
    if (track.style === "club_boom" || track.style === "hyper_synth") {
      // Pumping off-beat club bassline ("BOOM-bwa BOOM-bwa")
      if (s === 2 || s === 6 || s === 10 || s === 14) {
        const mult = s === 14 ? 1.189 : 1.0;
        this.phonkBass(root * mult, t, stepDur * 1.9, 0.44);
      } else if (s === 0) {
        this.phonkBass(root, t, stepDur * 2.2, 0.36);
      }
    } else {
      // Syncopated sliding Brazilian Phonk / Drift 808 bass
      if (s === 0) {
        this.phonkBass(root, t, stepDur * 3.2, 0.46);
      } else if (s === 6) {
        this.phonkBass(root, t, stepDur * 2.2, 0.4, root * 1.06);
      } else if (s === 10) {
        this.phonkBass(root * 1.122, t, stepDur * 2.4, 0.42, root);
      } else if (s === 14) {
        this.phonkBass(root * 1.5, t, stepDur * 1.8, 0.36);
      }
    }

    // 5. Track-specific melodic lead hook (rotates between cowbell, acid rave stab & dark synth)
    const pattern = phrase === 0 ? track.patternA : track.patternB;
    const noteIdx = pattern[step32];
    if (noteIdx >= 0) {
      const freq = track.leadScale[noteIdx % track.leadScale.length];
      if (track.style === "club_boom") {
        this.clubLead(freq, t, stepDur * 1.8, 0.19 + intensity * 0.06, true);
      } else if (track.style === "hyper_synth") {
        this.clubLead(freq, t, stepDur * 1.55, 0.17 + intensity * 0.06, false);
        if (section >= 1 && s % 4 === 0) {
          this.phonkCowbell(freq * 1.0, t, stepDur * 1.2, 0.14);
        }
      } else {
        this.phonkCowbell(freq, t, stepDur * 1.65, 0.24 + intensity * 0.08);
      }
    }

    // 6. Montagem vocal-formant chop stabs on peak sections
    if (
      (track.style === "brazilian_phonk" || track.style === "baile_bass" || section >= 2) &&
      (s === 2 || s === 10 || (intensity > 0.32 && s === 14)) &&
      bar % 2 === 1
    ) {
      this.phonkChop(root * 4, t, 0.11 + intensity * 0.07);
    }
  }
}

let shared: RaceAudio | null = null;

export function getRaceAudio(): RaceAudio {
  if (!shared) shared = new RaceAudio();
  return shared;
}

export function disposeRaceAudio(): void {
  shared?.dispose();
  shared = null;
}
