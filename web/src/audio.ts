/** All sound is synthesized with WebAudio: engine, tires, siren, horn, impacts, guns, explosions, city bed.
 *  Every sound goes through a category bus so each can be turned up, down or off in Settings. */
export type Bus = "engine" | "sfx" | "weapons" | "sirens" | "ambience";
export type Mix = { master: number; muted: boolean } & Record<Bus, number>;

const DEFAULT: Mix = { master: 0.7, muted: false, engine: 0.8, sfx: 0.9, weapons: 0.85, sirens: 0.6, ambience: 0.7 };
const KEY = "gl-mix";

export function loadMix(): Mix {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...DEFAULT }; }
}

export type GunSound = "pistol" | "smg" | "shotgun" | "rifle" | "cop";

export class Audio {
  ctx: AudioContext | null = null;
  mix: Mix = loadMix();
  master!: GainNode;
  bus = {} as Record<Bus, GainNode>;
  eng!: { o1: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode };
  tire!: { g: GainNode };
  siren!: { o: OscillatorNode; lfo: OscillatorNode; g: GainNode };
  city!: GainNode;
  noise!: AudioBuffer;
  white!: AudioBuffer;
  verb!: ConvolverNode;
  verbIn!: GainNode;

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.mix)); } catch {} this.applyMix(); }
  set(k: keyof Mix, v: number | boolean) { (this.mix as any)[k] = v; this.save(); }
  applyMix() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.mix.muted ? 0 : this.mix.master, t, 0.03);
    for (const k of Object.keys(this.bus) as Bus[]) this.bus[k].gain.setTargetAtTime(this.mix[k], t, 0.03);
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    // a gentle limiter so a shootout next to a siren doesn't clip
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(c.destination);
    for (const k of ["engine", "sfx", "weapons", "sirens", "ambience"] as Bus[]) {
      const g = c.createGain(); g.connect(this.master); this.bus[k] = g;
    }
    this.applyMix();
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    this.white = c.createBuffer(1, len, c.sampleRate);
    const wd = this.white.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
    // street-canyon reverb: a decaying noise impulse with a couple of slap echoes off facades
    const ir = c.createBuffer(2, c.sampleRate * 2.2, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const b = ir.getChannelData(ch);
      for (let i = 0; i < b.length; i++) {
        const t = i / c.sampleRate;
        let v = (Math.random() * 2 - 1) * Math.exp(-t * 3.2) * 0.5;
        for (const [at, amp] of [[0.09 + ch * 0.013, 0.5], [0.23 - ch * 0.02, 0.32], [0.41, 0.18]]) if (Math.abs(t - at) < 0.004) v += (Math.random() * 2 - 1) * amp;
        b[i] = v;
      }
    }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    this.verbIn = c.createGain(); this.verbIn.gain.value = 0.55;
    this.verbIn.connect(this.verb); this.verb.connect(this.bus.weapons);
    // engine
    const o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o1.type = "sawtooth"; o2.type = "square";
    f.type = "lowpass"; f.frequency.value = 600; f.Q.value = 2;
    g.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.bus.engine);
    o1.start(); o2.start();
    this.eng = { o1, o2, f, g };
    // tires: band-passed noise
    const tn = c.createBufferSource(); tn.loop = true; tn.buffer = this.white;
    const tb = c.createBiquadFilter(); tb.type = "bandpass"; tb.frequency.value = 1400; tb.Q.value = 3;
    const tg = c.createGain(); tg.gain.value = 0;
    tn.connect(tb); tb.connect(tg); tg.connect(this.bus.engine); tn.start();
    this.tire = { g: tg };
    // siren
    const so = c.createOscillator(); so.type = "sawtooth";
    const lfo = c.createOscillator(); lfo.frequency.value = 0.35;
    const lg = c.createGain(); lg.gain.value = 420;
    lfo.connect(lg); lg.connect(so.frequency); so.frequency.value = 1000;
    const sf = c.createBiquadFilter(); sf.type = "lowpass"; sf.frequency.value = 2200;
    const sg = c.createGain(); sg.gain.value = 0;
    so.connect(sf); sf.connect(sg); sg.connect(this.bus.sirens); so.start(); lfo.start();
    this.siren = { o: so, lfo, g: sg };
    // city bed: brown noise
    const cn = c.createBufferSource(); cn.buffer = this.noise; cn.loop = true;
    const cf = c.createBiquadFilter(); cf.type = "lowpass"; cf.frequency.value = 500;
    this.city = c.createGain(); this.city.gain.value = 0.12;
    cn.connect(cf); cf.connect(this.city); this.city.connect(this.bus.ambience); cn.start();
    // rain hiss (silent until it rains)
    const rn = c.createBufferSource(); rn.buffer = this.white; rn.loop = true;
    const rf = c.createBiquadFilter(); rf.type = "highpass"; rf.frequency.value = 1800;
    const rf2 = c.createBiquadFilter(); rf2.type = "lowpass"; rf2.frequency.value = 7000;
    this.rainG = c.createGain(); this.rainG.gain.value = 0;
    rn.connect(rf); rf.connect(rf2); rf2.connect(this.rainG); this.rainG.connect(this.bus.ambience); rn.start();
  }
  rainG: GainNode | null = null;

  update(o: { driving: boolean; rpm: number; throttle: number; slip: number; sirenDist: number; rain?: number }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 38 + o.rpm * 120;
    this.eng.o1.frequency.setTargetAtTime(f, t, 0.05);
    this.eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.eng.f.frequency.setTargetAtTime(300 + o.rpm * 900 + o.throttle * 600, t, 0.05);
    this.eng.g.gain.setTargetAtTime(o.driving ? 0.05 + o.throttle * 0.07 : 0, t, 0.08);
    this.tire.g.gain.setTargetAtTime(o.driving ? Math.min(0.12, Math.max(0, o.slip - 2.5) * 0.02) : 0, t, 0.05);
    const sv = o.sirenDist < 400 ? Math.min(0.09, 0.09 * (1 - o.sirenDist / 400) ** 1.5 + 0.004) : 0;
    this.siren.g.gain.setTargetAtTime(sv, t, 0.2);
    this.rainG?.gain.setTargetAtTime((o.rain ?? 0) * 0.09, t, 0.5);
  }

  horn(dist = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const g = c.createGain();
    const v = 0.12 / (1 + dist / 25);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.02); g.gain.setValueAtTime(v, t + 0.35); g.gain.linearRampToValueAtTime(0, t + 0.45);
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1800;
    for (const fr of [370 + Math.random() * 60, 466 + Math.random() * 60]) {
      const o = c.createOscillator(); o.type = "square"; o.frequency.value = fr; o.connect(f); o.start(t); o.stop(t + 0.5);
    }
    f.connect(g); g.connect(this.bus.sfx);
  }

  thud(strength: number) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 260 + strength * 30;
    const g = c.createGain();
    const v = Math.min(0.9, 0.12 + strength * 0.04);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    s.connect(f); f.connect(g); g.connect(this.bus.sfx); s.start(t, Math.random()); s.stop(t + 0.6);
  }

  chime() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    [659, 880, 1318].forEach((fr, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = fr;
      g.gain.setValueAtTime(0, t + i * 0.09); g.gain.linearRampToValueAtTime(0.09, t + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.5);
      o.connect(g); g.connect(this.bus.sfx); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.6);
    });
  }

  /** A gunshot: a sharp noise crack, a low body thump and a street-canyon echo. dist in meters. */
  gun(kind: GunSound, dist = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const P = {
      pistol: { crack: 2600, body: 150, len: 0.16, vol: 0.55, verb: 0.5 },
      smg: { crack: 3200, body: 170, len: 0.09, vol: 0.4, verb: 0.35 },
      shotgun: { crack: 1500, body: 90, len: 0.32, vol: 0.85, verb: 0.75 },
      rifle: { crack: 3800, body: 120, len: 0.2, vol: 0.7, verb: 0.7 },
      cop: { crack: 2300, body: 140, len: 0.15, vol: 0.5, verb: 0.55 },
    }[kind];
    const att = 1 / (1 + dist / 30);
    const far = Math.min(1, dist / 160); // distant shots lose their highs
    const out = c.createGain(); out.gain.value = P.vol * att;
    out.connect(this.bus.weapons);
    const send = c.createGain(); send.gain.value = P.verb * (0.4 + far * 0.8) * att; send.connect(this.verbIn);
    // crack
    const s = c.createBufferSource(); s.buffer = this.white;
    const hp = c.createBiquadFilter(); hp.type = "bandpass"; hp.frequency.value = P.crack * (1 - far * 0.6) * (0.9 + Math.random() * 0.2); hp.Q.value = 0.7;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 9000 - far * 7000;
    const g = c.createGain();
    g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + P.len);
    s.connect(hp); hp.connect(lp); lp.connect(g); g.connect(out); g.connect(send);
    s.start(t, Math.random() * 1.5); s.stop(t + P.len + 0.05);
    // body thump
    const o = c.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(P.body * 1.6, t); o.frequency.exponentialRampToValueAtTime(P.body * 0.5, t + 0.12);
    const og = c.createGain(); og.gain.setValueAtTime(0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(og); og.connect(out); og.connect(send);
    o.start(t); o.stop(t + 0.2);
  }

  click() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = "square"; o.frequency.value = 1900;
    const g = c.createGain(); g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    o.connect(g); g.connect(this.bus.weapons); o.start(t); o.stop(t + 0.04);
  }

  reload() {
    if (!this.ctx) return;
    [0, 0.35, 0.55].forEach((d, i) => {
      const c = this.ctx!, t = c.currentTime + d;
      const s = c.createBufferSource(); s.buffer = this.white;
      const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = [2400, 1600, 3000][i]; f.Q.value = 4;
      const g = c.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      s.connect(f); f.connect(g); g.connect(this.bus.weapons); s.start(t, Math.random()); s.stop(t + 0.08);
    });
  }

  /** Bullet impact: metal ping on cars, dull smack on concrete, soft on people. */
  impact(kind: "metal" | "concrete" | "flesh", dist = 0) {
    if (!this.ctx || dist > 90) return;
    const c = this.ctx, t = c.currentTime;
    const att = 1 / (1 + dist / 12);
    const s = c.createBufferSource(); s.buffer = this.white;
    const f = c.createBiquadFilter();
    f.type = "bandpass"; f.frequency.value = kind === "metal" ? 3500 : kind === "concrete" ? 1800 : 500; f.Q.value = kind === "metal" ? 6 : 1.2;
    const g = c.createGain(); g.gain.setValueAtTime(0.22 * att, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === "metal" ? 0.15 : 0.07));
    s.connect(f); f.connect(g); g.connect(this.bus.sfx); s.start(t, Math.random()); s.stop(t + 0.2);
    if (kind === "metal") {
      const o = c.createOscillator(); o.type = "sine"; o.frequency.value = 2200 + Math.random() * 1500;
      const og = c.createGain(); og.gain.setValueAtTime(0.05 * att, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(og); og.connect(this.bus.sfx); o.start(t); o.stop(t + 0.3);
    }
  }

  explosion(dist = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const att = 1 / (1 + dist / 60);
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(2200, t); f.frequency.exponentialRampToValueAtTime(120, t + 1.8);
    const g = c.createGain(); g.gain.setValueAtTime(1.4 * att, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
    s.connect(f); f.connect(g); g.connect(this.bus.sfx); g.connect(this.verbIn);
    s.start(t, Math.random()); s.stop(t + 2.7);
    const o = c.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(25, t + 0.8);
    const og = c.createGain(); og.gain.setValueAtTime(1.2 * att, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    o.connect(og); og.connect(this.bus.sfx); o.start(t); o.stop(t + 1.1);
  }

  pickup() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    [523, 784].forEach((fr, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "triangle"; o.frequency.value = fr;
      g.gain.setValueAtTime(0, t + i * 0.07); g.gain.linearRampToValueAtTime(0.1, t + i * 0.07 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.25);
      o.connect(g); g.connect(this.bus.sfx); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.3);
    });
  }
}
