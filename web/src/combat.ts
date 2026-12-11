import * as THREE from "three";
import type { Particles } from "./fx";
import type { Audio, GunSound } from "./audio";
import type { Collider } from "./collide";
import type { Traffic } from "./traffic";
import type { Humans, Ped, Pose } from "./peds";
import type { People } from "./people";
import type { RoadNet } from "./roads";
import type { Vehicle } from "./vehicle";

export type WKind = "fists" | "pistol" | "smg" | "shotgun" | "rifle";
export type WSpec = { name: string; dmg: number; car: number; rate: number; spread: number; pellets: number; mag: number; reload: number; range: number; auto: boolean; recoil: number; sound: GunSound; driveBy: boolean };
export const WEAPONS: Record<Exclude<WKind, "fists">, WSpec> = {
  pistol: { name: "Pistol", dmg: 34, car: 7, rate: 0.22, spread: 0.012, pellets: 1, mag: 15, reload: 1.3, range: 140, auto: false, recoil: 0.035, sound: "pistol", driveBy: true },
  smg: { name: "SMG", dmg: 22, car: 5, rate: 0.075, spread: 0.035, pellets: 1, mag: 30, reload: 1.7, range: 110, auto: true, recoil: 0.018, sound: "smg", driveBy: true },
  shotgun: { name: "Shotgun", dmg: 16, car: 5, rate: 0.8, spread: 0.07, pellets: 9, mag: 6, reload: 2.4, range: 45, auto: false, recoil: 0.11, sound: "shotgun", driveBy: false },
  rifle: { name: "Rifle", dmg: 40, car: 11, rate: 0.12, spread: 0.008, pellets: 1, mag: 30, reload: 2.0, range: 220, auto: true, recoil: 0.03, sound: "rifle", driveBy: false },
};
export const ORDER: WKind[] = ["fists", "pistol", "smg", "shotgun", "rifle"];

// ---------- gun models ----------
const gunMetal = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.38, metalness: 0.85 });
const gunPoly = new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.7, metalness: 0.1 });
const gunWood = new THREE.MeshStandardMaterial({ color: 0x4a2d18, roughness: 0.6, metalness: 0.0 });
const box = (w: number, h: number, l: number, x: number, y: number, z: number, m: THREE.Material, rx = 0) => {
  const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
  me.position.set(x, y, z); me.rotation.x = rx; me.castShadow = true; return me;
};
const cyl = (r: number, l: number, x: number, y: number, z: number, m: THREE.Material) => {
  const me = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10).rotateX(Math.PI / 2), m);
  me.position.set(x, y, z); me.castShadow = true; return me;
};
/** +z is the barrel, origin at the shooting hand's grip. */
export function makeGun(kind: string): THREE.Object3D {
  const g = new THREE.Group();
  if (kind === "pistol" || kind === "cop") {
    g.add(box(0.032, 0.036, 0.19, 0, 0.045, 0.06, gunMetal), box(0.03, 0.1, 0.05, 0, -0.005, -0.005, gunPoly, -0.3), box(0.028, 0.02, 0.05, 0, 0.02, 0.045, gunPoly));
    g.userData.len = 0.16;
  } else if (kind === "smg") {
    g.add(box(0.045, 0.06, 0.28, 0, 0.05, 0.08, gunMetal), cyl(0.012, 0.08, 0, 0.06, 0.25, gunMetal), box(0.03, 0.12, 0.04, 0, -0.02, 0.14, gunPoly),
      box(0.032, 0.09, 0.045, 0, -0.005, -0.01, gunPoly, -0.25), box(0.02, 0.03, 0.16, 0, 0.05, -0.12, gunMetal));
    g.userData.len = 0.3;
  } else if (kind === "shotgun") {
    g.add(cyl(0.017, 0.62, 0, 0.065, 0.3, gunMetal), cyl(0.014, 0.48, 0, 0.035, 0.26, gunMetal), box(0.045, 0.05, 0.15, 0, 0.03, 0.3, gunWood),
      box(0.05, 0.07, 0.2, 0, 0.05, 0.02, gunMetal), box(0.045, 0.09, 0.3, 0, 0.0, -0.2, gunWood, 0.12), box(0.035, 0.08, 0.04, 0, -0.01, 0.0, gunWood, -0.3));
    g.userData.len = 0.61;
  } else if (kind === "rifle") {
    g.add(box(0.05, 0.08, 0.34, 0, 0.05, 0.1, gunMetal), cyl(0.012, 0.32, 0, 0.065, 0.42, gunMetal), box(0.048, 0.05, 0.2, 0, 0.055, 0.32, gunPoly),
      box(0.03, 0.14, 0.05, 0, -0.04, 0.12, gunMetal, 0.25), box(0.032, 0.09, 0.045, 0, -0.01, -0.02, gunPoly, -0.25),
      box(0.04, 0.075, 0.24, 0, 0.03, -0.2, gunPoly), box(0.022, 0.035, 0.1, 0, 0.11, 0.08, gunMetal));
    g.userData.len = 0.58;
  }
  return g;
}

export type Hit = { t: number; x: number; y: number; z: number; kind: "none" | "ground" | "wall" | "car" | "ped" | "player"; car?: Vehicle; ped?: Ped; head?: boolean };

type Pickup = { kind: string; x: number; z: number; obj: THREE.Object3D; t: number };
export const PICKUP_COLORS: Record<string, string> = { pistol: "#d8d8d8", smg: "#d8d8d8", shotgun: "#d8d8d8", rifle: "#d8d8d8", health: "#5be37a", armor: "#57a6ff" };

export class Combat {
  private tracers: THREE.InstancedMesh;
  private tr: { a: THREE.Vector3; b: THREE.Vector3; life: number; w: number }[] = [];
  private flashes: THREE.Sprite[] = [];
  private flashLife: number[] = [];
  private lights: THREE.PointLight[] = [];
  private lightLife: number[] = [];
  private blood: THREE.InstancedMesh;
  private bl: { x: number; z: number; s: number; t: number; max: number }[] = [];
  private scorch: THREE.InstancedMesh;
  private sc: { x: number; z: number; r: number }[] = [];
  private fireLights: THREE.PointLight[] = [];
  private dummy = new THREE.Object3D();
  pickups: Pickup[] = [];
  officers: Ped[] = [];
  /** game callbacks */
  onPlayerHit: (dmg: number, fx: number, fz: number) => void = () => {};
  onCrime: (sev: number, why: string) => void = () => {};
  onPickup: (kind: string) => boolean = () => true;
  onWarn: (msg: string) => void = () => {};
  onShake: (s: number) => void = () => {};

  constructor(public scene: THREE.Scene, public fx: Particles, public audio: Audio, public col: Collider,
    public traffic: Traffic, public humans: Humans, public people: People, public net: RoadNet) {
    const tg = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.tracers = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.6), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), 96);
    this.tracers.count = 0; this.tracers.frustumCulled = false;
    scene.add(this.tracers);
    // muzzle flash sprite
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const x = c.getContext("2d")!;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,250,220,1)"); gr.addColorStop(0.25, "rgba(255,190,80,.9)"); gr.addColorStop(1, "rgba(255,120,20,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    x.globalCompositeOperation = "lighter"; x.strokeStyle = "rgba(255,220,150,.8)"; x.lineWidth = 3;
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; x.beginPath(); x.moveTo(32, 32); x.lineTo(32 + Math.cos(a) * 31, 32 + Math.sin(a) * 31); x.stroke(); }
    const ft = new THREE.CanvasTexture(c); ft.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, color: new THREE.Color(3, 2.5, 1.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.visible = false; scene.add(s); this.flashes.push(s); this.flashLife.push(0);
    }
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 14, 1.6); scene.add(l); this.lights.push(l); this.lightLife.push(0);
    }
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xff7a2a, 0, 22, 1.6); scene.add(l); this.fireLights.push(l); }
    // blood pools: wet, dark red
    const bm = new THREE.MeshStandardMaterial({ color: 0x3a0306, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, depthWrite: false });
    this.blood = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2), bm, 48);
    this.blood.count = 0; this.blood.frustumCulled = false; this.blood.receiveShadow = true;
    scene.add(this.blood);
    const sm = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, depthWrite: false });
    this.scorch = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), sm, 24);
    this.scorch.count = 0; this.scorch.frustumCulled = false;
    scene.add(this.scorch);
  }

  // ---------- ray casting ----------
  raycast(o: THREE.Vector3, d: THREE.Vector3, range: number, ignoreCar: Vehicle | null, ignore: Pose | null, player: Pose | null): Hit {
    let best = range;
    const hit: Hit = { t: range, x: 0, y: 0, z: 0, kind: "none" };
    if (d.y < -1e-4) { const tg = -o.y / d.y; if (tg > 0 && tg < best) { best = tg; hit.kind = "ground"; } }
    // buildings: march + refine
    for (let t = 0.3; t < best; t += 0.6) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < 0) break;
      if (this.col.heightAt(x, z) > y) {
        let lo = t - 0.6, hi = t;
        for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (this.col.heightAt(o.x + d.x * m, o.z + d.z * m) > o.y + d.y * m) hi = m; else lo = m; }
        best = hi; hit.kind = "wall"; break;
      }
    }
    // cars: oriented boxes
    for (const c of this.traffic.cars) {
      if (c === ignoreCar) continue;
      const dx = c.x - o.x, dz = c.z - o.z;
      if (dx * dx + dz * dz > (best + 8) * (best + 8)) continue;
      const fx = Math.cos(c.heading), fz = Math.sin(c.heading);
      const lx = -dx * fx - dz * fz, lz = dx * fz - dz * fx; // ray origin in car frame
      const ldx = d.x * fx + d.z * fz, ldz = -d.x * fz + d.z * fx;
      const s = c.spec;
      let tmin = 0, tmax = best;
      const slab = (p: number, v: number, lo: number, hi: number) => {
        if (Math.abs(v) < 1e-8) return p >= lo && p <= hi;
        let t1 = (lo - p) / v, t2 = (hi - p) / v;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        return tmin <= tmax;
      };
      if (slab(lx, ldx, -s.L / 2, s.L / 2) && slab(o.y, d.y, 0.25, s.roof) && slab(lz, ldz, -s.W / 2, s.W / 2) && tmin < best && tmin > 0) {
        best = tmin; hit.kind = "car"; hit.car = c;
      }
    }
    // people: vertical cylinders (lying bodies: low wide ones)
    const testPose = (p: Pose, r: number, h: number) => {
      const fx = o.x - p.x, fz = o.z - p.z;
      const a = d.x * d.x + d.z * d.z;
      if (a < 1e-6) return -1;
      const b = 2 * (fx * d.x + fz * d.z), cc = fx * fx + fz * fz - r * r;
      const disc = b * b - 4 * a * cc;
      if (disc < 0) return -1;
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t <= 0 || t >= best) continue;
        const y = o.y + d.y * t;
        if (y >= p.y && y <= p.y + h) return t;
      }
      return -1;
    };
    for (const p of this.humans.peds) {
      if (p === ignore) continue;
      const dx = p.x - o.x, dz = p.z - o.z;
      if (dx * dx + dz * dz > (best + 2) * (best + 2)) continue;
      const down = p.state === "down";
      const t = testPose(p, down ? 0.75 : 0.3, down ? 0.35 : 1.8 * p.scale);
      if (t > 0) { best = t; hit.kind = "ped"; hit.ped = p; hit.head = !down && o.y + d.y * t > p.y + 1.52 * p.scale; }
    }
    if (player && player !== ignore) {
      const t = testPose(player, 0.34, 1.8);
      if (t > 0) { best = t; hit.kind = "player"; hit.ped = undefined; }
    }
    hit.t = best;
    hit.x = o.x + d.x * best; hit.y = o.y + d.y * best; hit.z = o.z + d.z * best;
    return hit;
  }

  // ---------- visuals ----------
  tracer(a: THREE.Vector3, b: THREE.Vector3, w = 0.012) {
    if (this.tr.length >= 96) this.tr.shift();
    this.tr.push({ a: a.clone(), b: b.clone(), life: 0.07, w });
  }
  flash(p: THREE.Vector3, size = 0.55) {
    let i = this.flashLife.indexOf(Math.min(...this.flashLife));
    if (i < 0) i = 0;
    const s = this.flashes[i];
    s.position.copy(p); s.scale.setScalar(size * (0.8 + Math.random() * 0.5)); s.material.rotation = Math.random() * 6.28; s.visible = true;
    this.flashLife[i] = 0.045;
    this.light(p, 38, 0.06);
  }
  light(p: THREE.Vector3, power: number, life: number, dist = 14) {
    let i = this.lightLife.indexOf(Math.min(...this.lightLife));
    if (i < 0) i = 0;
    const l = this.lights[i];
    l.position.copy(p); l.intensity = power; l.distance = dist; l.userData.p0 = power; l.userData.l0 = life;
    this.lightLife[i] = life;
  }
  sparks(x: number, y: number, z: number, n = 6) {
    for (let k = 0; k < n; k++) this.fx.emit(x, y, z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 0.25 + Math.random() * 0.2, 0.05, 1, { r: 1, g: 0.75, b: 0.35, glow: 1, grav: 12, grow: 0, alpha: 1 });
  }
  dust(x: number, y: number, z: number) {
    for (let k = 0; k < 4; k++) this.fx.emit(x, y, z, (Math.random() - 0.5) * 1.2, Math.random() * 0.8, (Math.random() - 0.5) * 1.2, 0.7 + Math.random() * 0.4, 0.25, 0.55, { grow: 1.2, alpha: 0.5 });
  }
  bloodPuff(x: number, y: number, z: number, dx: number, dz: number) {
    for (let k = 0; k < 8; k++) this.fx.emit(x, y, z, dx * 2 + (Math.random() - 0.5) * 2, Math.random() * 1.5, dz * 2 + (Math.random() - 0.5) * 2, 0.4 + Math.random() * 0.3, 0.12, 1, { r: 0.35, g: 0.02, b: 0.02, grav: 9, grow: 0.3, alpha: 0.9 });
  }
  bloodPool(x: number, z: number) {
    if (this.bl.length >= 48) this.bl.shift();
    this.bl.push({ x, z, s: 0.1, t: 0, max: 0.7 + Math.random() * 0.5 });
  }

  // ---------- shooting ----------
  /** Fire one shot from `from` along `dir`. Returns what it hit (already applied damage). */
  shoot(from: THREE.Vector3, dir: THREE.Vector3, w: WSpec, shooter: "player" | "cop", ignoreCar: Vehicle | null, ignore: Pose | null, player: Pose | null, listener: THREE.Vector3) {
    const hits: Hit[] = [];
    for (let k = 0; k < w.pellets; k++) {
      const d = dir.clone();
      d.x += (Math.random() - 0.5) * 2 * w.spread; d.y += (Math.random() - 0.5) * 2 * w.spread; d.z += (Math.random() - 0.5) * 2 * w.spread;
      d.normalize();
      const h = this.raycast(from, d, w.range, ignoreCar, ignore, shooter === "cop" ? player : null);
      hits.push(h);
      const end = new THREE.Vector3(h.x, h.y, h.z);
      if (Math.random() < (w.pellets > 1 ? 0.4 : 0.8)) this.tracer(from.clone().addScaledVector(d, 0.3), end, w.pellets > 1 ? 0.008 : 0.012);
      const ld = end.distanceTo(listener);
      if (h.kind === "wall" || h.kind === "ground") { this.dust(h.x, h.y, h.z); this.sparks(h.x, h.y, h.z, 3); if (k === 0) this.audio.impact("concrete", ld); }
      else if (h.kind === "car" && h.car) {
        this.sparks(h.x, h.y, h.z, 7); if (k < 2) this.audio.impact("metal", ld);
        h.car.damage += w.car;
        if (h.car.driver === "ai") this.bail(h.car);
      } else if (h.kind === "ped" && h.ped) {
        const p = h.ped;
        this.bloodPuff(h.x, h.y, h.z, d.x, d.z);
        if (k < 2) this.audio.impact("flesh", ld);
        const dmg = w.dmg * (h.head ? 3 : 1);
        p.hp = (p.hp ?? (p.state === "cop" ? 100 : 50)) - dmg;
        if (p.hp <= 0 && p.state !== "down") {
          this.humans.knock(p, d.x * 3, d.z * 3, true);
          p.gun = undefined; p.aiming = false;
          setTimeout(() => this.bloodPool(p.x, p.z), 700);
          if (p.cop) { this.officers = this.officers.filter((o) => o !== p); if (Math.random() < 0.7) this.drop(Math.random() < 0.25 ? "shotgun" : "pistol", p.x, p.z); }
          if (shooter === "player") this.onCrime(p.cop ? 2 : 1, p.cop ? "Officer down" : "Murder");
        } else if (p.state === "down") {
          /* shooting a body */
        } else {
          if (!p.cop) { p.state = "flee"; p.t = 0; }
          if (shooter === "player") this.onCrime(p.cop ? 1.5 : 1, p.cop ? "Shot a police officer" : "Assault with a deadly weapon");
        }
      } else if (h.kind === "player") {
        this.onPlayerHit(w.dmg, from.x, from.z);
      }
    }
    // everyone within earshot panics
    this.humans.scare(from.x, from.z, 45);
    return hits;
  }

  /** The AI driver of a shot car jumps out and runs. */
  bail(c: Vehicle) {
    c.driver = "none"; c.physics = true; c.throttle = 0; c.brake = 1;
    c.vx = Math.cos(c.heading) * c.speed; c.vz = Math.sin(c.heading) * c.speed;
    const lx = Math.sin(c.heading), lz = -Math.cos(c.heading);
    const pd = this.humans.spawnAt(c.x + lx * (c.spec.W / 2 + 0.8), c.z + lz * (c.spec.W / 2 + 0.8));
    pd.state = "flee"; pd.t = 0;
  }

  // ---------- explosions & fire ----------
  explode(c: Vehicle, ctx: { me: Pose; myCar: Vehicle | null; listener: THREE.Vector3 }) {
    const x = c.x, z = c.z, y = 1.0;
    c.wreck();
    this.audio.explosion(Math.hypot(x - ctx.listener.x, z - ctx.listener.z));
    this.light(new THREE.Vector3(x, 3, z), 2400, 0.9, 60);
    for (let k = 0; k < 70; k++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 7;
      this.fx.emit(x, y + Math.random(), z, Math.cos(a) * u, 2 + Math.random() * 6, Math.sin(a) * u, 0.5 + Math.random() * 0.7, 0.9 + Math.random() * 1.2, 1,
        { r: 1, g: 0.45 + Math.random() * 0.3, b: 0.1, glow: 1, grow: 2.5, alpha: 0.85 });
    }
    for (let k = 0; k < 50; k++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 3;
      this.fx.emit(x, y + Math.random() * 2, z, Math.cos(a) * u, 2.5 + Math.random() * 4, Math.sin(a) * u, 3 + Math.random() * 3, 1.6 + Math.random(), 0.06, { grow: 2.6, alpha: 0.75 });
    }
    this.sparks(x, y, z, 40);
    if (this.sc.length >= 24) this.sc.shift();
    this.sc.push({ x, z, r: 3.2 });
    const dp = Math.hypot(x - ctx.listener.x, z - ctx.listener.z);
    this.onShake(Math.max(0, 1.2 - dp / 60));
    // blast: cars, people, the player
    for (const o of this.traffic.cars) {
      if (o === c) continue;
      const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz) || 1;
      if (d > 11) continue;
      const f = (1 - d / 11);
      o.damage += 90 * f;
      if (!o.physics) { o.physics = true; o.vx = Math.cos(o.heading) * o.speed; o.vz = Math.sin(o.heading) * o.speed; }
      o.vx += (dx / d) * 14 * f; o.vz += (dz / d) * 14 * f;
      if (o.driver === "ai") this.bail(o);
    }
    c.vx += (Math.random() - 0.5) * 2; c.vz += (Math.random() - 0.5) * 2;
    for (const p of this.humans.peds) {
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || 1;
      if (d > 12 || p.state === "down") continue;
      const f = 1 - d / 12;
      this.humans.knock(p, (dx / d) * 12 * f, (dz / d) * 12 * f, f > 0.35);
      if (f > 0.35) { p.hp = 0; if (p.cop) this.officers = this.officers.filter((o) => o !== p); }
    }
    this.humans.scare(x, z, 80);
    if (ctx.myCar === c) this.onPlayerHit(400, x, z);
    else {
      const d = Math.hypot(ctx.me.x - x, ctx.me.z - z);
      if (!ctx.myCar && d < 10) this.onPlayerHit(110 * (1 - d / 10), x, z);
    }
  }

  // ---------- police on foot ----------
  spawnOfficer(x: number, z: number) {
    const p = this.humans.spawnAt(x, z);
    p.state = "cop"; p.cop = true; p.look = 1; p.gun = "cop"; p.hp = 100; p.fireT = 0.8 + Math.random(); p.scale = 1.0;
    this.officers.push(p);
    return p;
  }

  drop(kind: string, x: number, z: number) { this.addPickup(kind, x, z); }

  addPickup(kind: string, x: number, z: number) {
    const g = new THREE.Group();
    if (kind === "health" || kind === "armor") {
      const m = new THREE.MeshStandardMaterial({ color: kind === "health" ? 0x2ecc71 : 0x2f80ed, emissive: kind === "health" ? 0x0d5a2a : 0x0b3a7a, roughness: 0.4 });
      if (kind === "health") { g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.16), m), new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), m)); }
      else g.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.14), m));
    } else {
      const gun = makeGun(kind); gun.scale.setScalar(2.2); gun.rotation.y = Math.PI / 2; g.add(gun);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(PICKUP_COLORS[kind]).multiplyScalar(2), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = -0.85;
    g.add(ring);
    g.position.set(x, 0.9, z);
    this.scene.add(g);
    this.pickups.push({ kind, x, z, obj: g, t: Math.random() * 6 });
  }

  /** Keep a few weapon / health / armor pickups lying around the player's neighbourhood. */
  stockPickups(px: number, pz: number) {
    for (const p of [...this.pickups]) if (Math.hypot(p.x - px, p.z - pz) > 650) { this.scene.remove(p.obj); this.pickups.splice(this.pickups.indexOf(p), 1); }
    let tries = 0;
    while (this.pickups.length < 14 && tries++ < 20) {
      const a = Math.random() * Math.PI * 2, R = 40 + Math.random() * 420;
      const h = this.net.nearest(px + Math.cos(a) * R, pz + Math.sin(a) * R, 60, (e) => !e.hw);
      if (!h) continue;
      const e = this.net.edges[h.e];
      const o = { x: 0, z: 0, tx: 0, tz: 0 };
      this.net.at(e, h.s, o);
      const side = Math.random() < 0.5 ? 1 : -1, off = e.w / 2 + 1.4;
      const x = o.x - o.tz * side * off, z = o.z + o.tx * side * off;
      if (this.col.inside(x, z) >= 0) continue;
      const r = Math.random();
      const kind = r < 0.3 ? "pistol" : r < 0.5 ? "smg" : r < 0.62 ? "shotgun" : r < 0.72 ? "rifle" : r < 0.88 ? "health" : "armor";
      this.addPickup(kind, x, z);
    }
  }

  update(dt: number, ctx: {
    me: Pose; myCar: Vehicle | null; stars: number; listener: THREE.Vector3; mySpeed: number; night: number;
  }) {
    // tracers
    for (const t of this.tr) t.life -= dt;
    this.tr = this.tr.filter((t) => t.life > 0);
    this.tracers.count = this.tr.length;
    this.tr.forEach((t, i) => {
      const len = t.a.distanceTo(t.b);
      this.dummy.position.copy(t.a); this.dummy.lookAt(t.b); this.dummy.scale.set(t.w, t.w, len);
      this.dummy.updateMatrix(); this.tracers.setMatrixAt(i, this.dummy.matrix);
    });
    this.tracers.instanceMatrix.needsUpdate = true;
    this.flashes.forEach((s, i) => { this.flashLife[i] -= dt; if (this.flashLife[i] <= 0) s.visible = false; });
    this.lights.forEach((l, i) => {
      this.lightLife[i] -= dt;
      l.intensity = this.lightLife[i] > 0 ? l.userData.p0 * (this.lightLife[i] / l.userData.l0) : 0;
    });
    // blood + scorch decals
    for (const b of this.bl) { b.t += dt; b.s = Math.min(b.max, b.s + dt * 0.35); }
    this.blood.count = this.bl.length;
    this.bl.forEach((b, i) => { this.dummy.position.set(b.x, 0.035, b.z); this.dummy.rotation.set(0, i, 0); this.dummy.scale.set(b.s, 1, b.s * 0.8); this.dummy.updateMatrix(); this.blood.setMatrixAt(i, this.dummy.matrix); });
    this.blood.instanceMatrix.needsUpdate = true;
    this.scorch.count = this.sc.length;
    this.sc.forEach((b, i) => { this.dummy.position.set(b.x, 0.03, b.z); this.dummy.rotation.set(0, i, 0); this.dummy.scale.set(b.r, 1, b.r); this.dummy.updateMatrix(); this.scorch.setMatrixAt(i, this.dummy.matrix); });
    this.scorch.instanceMatrix.needsUpdate = true;

    // burning cars
    const burning: Vehicle[] = [];
    for (const c of [...this.traffic.cars]) {
      if (c.wrecked) {
        if (c.fire > 0) { c.fire -= dt; if (Math.random() < 0.5) this.flame(c, 0.6); }
        continue;
      }
      if (c.damage >= 150 && c.fire <= 0) {
        c.fire = 7;
        if (ctx.myCar === c) this.onWarn("Your car is on fire. Get out!");
      }
      if (c.fire > 0) {
        c.fire -= dt;
        burning.push(c);
        this.flame(c, 1);
        if (c.fire <= 0) { c.fire = 12; this.explode(c, ctx); }
      }
    }
    for (const c of this.traffic.cars) if (c.wrecked && c.fire > 0) burning.push(c);
    burning.sort((a, b) => Math.hypot(a.x - ctx.listener.x, a.z - ctx.listener.z) - Math.hypot(b.x - ctx.listener.x, b.z - ctx.listener.z));
    this.fireLights.forEach((l, i) => {
      const c = burning[i];
      if (!c) { l.intensity = 0; return; }
      l.position.set(c.x + Math.cos(c.heading) * c.spec.L * 0.3, 1.6, c.z + Math.sin(c.heading) * c.spec.L * 0.3);
      l.intensity = (60 + Math.random() * 50) * (0.5 + ctx.night);
    });

    // pickups
    for (const p of [...this.pickups]) {
      p.t += dt;
      p.obj.rotation.y = p.t * 1.6;
      p.obj.position.y = 0.95 + Math.sin(p.t * 2.4) * 0.1;
      const r = ctx.myCar ? 3.2 : 1.4;
      const px = ctx.myCar ? ctx.myCar.x : ctx.me.x, pz = ctx.myCar ? ctx.myCar.z : ctx.me.z;
      if (Math.hypot(p.x - px, p.z - pz) < r && this.onPickup(p.kind)) {
        this.scene.remove(p.obj); this.pickups.splice(this.pickups.indexOf(p), 1);
        this.audio.pickup();
      }
    }

    // officers on foot
    const me = ctx.me;
    const tx = ctx.myCar ? ctx.myCar.x : me.x, tz = ctx.myCar ? ctx.myCar.z : me.z;
    const o = { x: 0, z: 0, nx: 0, nz: 0, hit: false };
    for (const p of [...this.officers]) {
      if (p.state === "down") continue;
      if (p.state !== "cop") p.state = "cop";
      if (!this.humans.peds.includes(p)) { this.officers.splice(this.officers.indexOf(p), 1); continue; }
      if (ctx.stars === 0) {
        // stand down: holster and go back to walking the beat
        p.gun = undefined; p.aiming = false; p.state = "flee"; p.t = 4;
        this.officers.splice(this.officers.indexOf(p), 1);
        continue;
      }
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      const los = d < 70 && this.col.los(p.x, p.z, tx, tz);
      const shoot = ctx.stars >= 2 && los && d < 38;
      p.fireT = (p.fireT ?? 1) - dt;
      if (shoot && d < 30) {
        p.spd = 0; p.amp = 0;
        p.heading += angd(p.heading, Math.atan2(dz, dx)) * Math.min(1, dt * 8);
        p.aiming = true;
        const ty = ctx.myCar ? 1.0 : me.y + 1.25;
        p.aimYaw = Math.atan2(dz, dx); p.aimPitch = -Math.atan2(ty - 1.45, d);
        if ((p.fireT ?? 0) <= 0) {
          p.fireT = 0.55 + Math.random() * 0.8;
          this.copShot(p, ctx, d);
        }
      } else {
        // run at the suspect (or, at one star, walk up to arrest)
        p.aiming = false;
        const sp = ctx.stars >= 2 ? 4.6 : d < 6 ? 1.6 : 4.4;
        const want = Math.atan2(dz, dx);
        p.heading += angd(p.heading, want) * Math.min(1, dt * 6);
        if (d > 1.6) {
          p.x += Math.cos(p.heading) * sp * dt; p.z += Math.sin(p.heading) * sp * dt;
          this.col.circle(p.x, p.z, 0.3, o);
          if (o.hit) { p.x = o.x; p.z = o.z; p.heading += 0.5 * dt * 10; }
          p.spd = sp; p.amp = 1; p.phase += dt * (sp > 3 ? 11 : 6.5);
        } else { p.spd = 0; p.amp = 0; }
      }
    }
  }

  nearestOfficer(x: number, z: number) {
    let d = 1e9;
    for (const p of this.officers) if (p.state !== "down") d = Math.min(d, Math.hypot(p.x - x, p.z - z));
    return d;
  }

  copShot(p: Ped, ctx: { me: Pose; myCar: Vehicle | null; listener: THREE.Vector3; mySpeed: number }, d: number) {
    const mz = new THREE.Vector3();
    const muzzle = this.people.muzzle(p, mz) ?? mz.set(p.x + Math.cos(p.heading) * 0.6, 1.45, p.z + Math.sin(p.heading) * 0.6);
    const me = ctx.me;
    const tx = ctx.myCar ? ctx.myCar.x : me.x, tz = ctx.myCar ? ctx.myCar.z : me.z;
    const ty = ctx.myCar ? 1.0 : me.y + 1.2;
    const acc = THREE.MathUtils.clamp(0.62 - d * 0.009 - ctx.mySpeed * 0.035, 0.1, 0.62);
    const hitIt = Math.random() < acc;
    const aim = new THREE.Vector3(tx, ty, tz);
    if (!hitIt) aim.add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 2.4));
    const dir = aim.sub(muzzle).normalize();
    this.flash(muzzle, 0.3);
    this.audio.gun("cop", muzzle.distanceTo(ctx.listener));
    const spec = { ...WEAPONS.pistol, dmg: ctx.myCar ? 4 : 8, spread: 0.004, car: 5 };
    // a miss can still hit whatever is behind you; a hit goes straight to you (or your car)
    if (hitIt && ctx.myCar) {
      const end = new THREE.Vector3(tx, 1.0, tz);
      this.tracer(muzzle, end);
      this.sparks(end.x, end.y, end.z, 5); this.audio.impact("metal", end.distanceTo(ctx.listener));
      ctx.myCar.damage += 3;
      this.onPlayerHit(spec.dmg, p.x, p.z);
      return;
    }
    this.shoot(muzzle, dir, spec, "cop", null, p, ctx.myCar ? null : me, ctx.listener);
  }

  private flame(c: Vehicle, k: number) {
    const hx = c.x + Math.cos(c.heading) * c.spec.L * 0.3, hz = c.z + Math.sin(c.heading) * c.spec.L * 0.3;
    for (let i = 0; i < 2; i++)
      this.fx.emit(hx + (Math.random() - 0.5) * 1.2, c.spec.belt + 0.1, hz + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6, 1.8 + Math.random() * 1.5, (Math.random() - 0.5) * 0.6,
        0.45 + Math.random() * 0.3, 0.55 * k + Math.random() * 0.3, 1, { r: 1, g: 0.42 + Math.random() * 0.25, b: 0.08, glow: 1, grow: -0.4, alpha: 0.9 });
    if (Math.random() < 0.6) this.fx.emit(hx, c.spec.roof + 0.3, hz, (Math.random() - 0.5) * 0.8, 2 + Math.random() * 1.5, (Math.random() - 0.5) * 0.8, 3 + Math.random() * 2, 0.9, 0.05, { grow: 1.8, alpha: 0.6 });
  }
}

function angd(a: number, b: number) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
