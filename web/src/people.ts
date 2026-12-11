import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import type { Pose } from "./peds";

/**
 * Real skinned, animated humans for everyone near the camera (the instanced capsule crowd
 * only draws people further away). Bodies: a casual man (Ready Player Me avatar) and a woman
 * (Mixamo), animated with Mixamo idle / walk / run, retargeted by bone name. Arms are driven by
 * a two-bone IK when someone holds a gun, so they actually aim where they shoot.
 */

type Look = {
  base: "man" | "woman";
  top?: number; bottom?: number; shoes?: number; hat?: number | null; beard?: boolean; tint?: number;
};
// 0 = player, 1 = cop, 2+ = civilians
export const LOOKS: Look[] = [
  { base: "man", top: 0x3a2a20, bottom: 0x2b3a55, shoes: 0x1a1a1a, hat: 0x1c1a18, beard: true },
  { base: "man", top: 0x1a2440, bottom: 0x161c2e, shoes: 0x0d0d0d, hat: 0x141a2c, beard: false },
  { base: "man", top: 0x8d8f93, bottom: 0x2a2b30, shoes: 0x202020, hat: null, beard: false },
  { base: "man", top: 0x6b1d22, bottom: 0x23324a, shoes: 0xdedede, hat: null, beard: true },
  { base: "man", top: 0x2e4a3a, bottom: 0x4a4136, shoes: 0x3a2a1a, hat: 0x2b2b2b, beard: false },
  { base: "man", top: 0xd8d2c4, bottom: 0x3a3a3a, shoes: 0x151515, hat: null, beard: false },
  { base: "man", top: 0x111111, bottom: 0x111111, shoes: 0x111111, hat: 0x111111, beard: true },
  { base: "man", top: 0x2b4f7a, bottom: 0x5b5f66, shoes: 0x1a1a1a, hat: null, beard: false },
  { base: "man", top: 0x7c6a55, bottom: 0x1a1b20, shoes: 0x2a1a10, hat: null, beard: true },
  { base: "woman", tint: 0xffffff },
  { base: "woman", tint: 0xd8dde6 },
  { base: "woman", tint: 0xf0e0d0 },
  { base: "woman", tint: 0xcfd6cf },
];
export const CIVILIAN_LOOKS = LOOKS.length - 2;
export const randomLook = () => 2 + Math.floor(Math.random() * CIVILIAN_LOOKS);

/** Colour a textured garment while keeping the fabric detail: desaturate the texture, then tint. */
function tintMat(m: THREE.MeshStandardMaterial, hex: number) {
  const c = m.clone();
  c.color.set(hex);
  c.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", `
      #ifdef USE_MAP
        vec4 tc = texture2D(map, vMapUv);
        float lum = dot(tc.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb *= clamp(lum * 1.7, 0.0, 1.3);
      #endif`);
  };
  c.customProgramCacheKey = () => "tint";
  return c;
}

type Bones = Record<"hips" | "spine" | "spine2" | "neck" | "rArm" | "rFore" | "rHand" | "lArm" | "lFore" | "lHand", THREE.Bone>;

class Char {
  root = new THREE.Group();
  mixer: THREE.AnimationMixer;
  act: { idle: THREE.AnimationAction; walk: THREE.AnimationAction; run: THREE.AnimationAction };
  b: Bones;
  rest = new Map<THREE.Bone, THREE.Quaternion>();
  gun: THREE.Object3D | null = null;
  gunKind = "";
  pose: Pose | null = null;
  constructor(public look: number, model: THREE.Object3D, clips: Record<string, THREE.AnimationClip>, scale: number) {
    model.scale.setScalar(scale);
    this.root.add(model);
    const find = (n: string) => {
      let r: THREE.Bone | null = null;
      model.traverse((o) => { if (!r && (o as THREE.Bone).isBone && (o.name === n || o.name === "mixamorig" + n)) r = o as THREE.Bone; });
      if (!r) throw new Error("bone " + n);
      return r as THREE.Bone;
    };
    this.b = {
      hips: find("Hips"), spine: find("Spine"), spine2: find("Spine2"), neck: find("Neck"),
      rArm: find("RightArm"), rFore: find("RightForeArm"), rHand: find("RightHand"),
      lArm: find("LeftArm"), lFore: find("LeftForeArm"), lHand: find("LeftHand"),
    };
    model.traverse((o) => { if ((o as THREE.Bone).isBone) this.rest.set(o as THREE.Bone, o.quaternion.clone()); });
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; }
    });
    this.mixer = new THREE.AnimationMixer(model);
    this.act = { idle: this.mixer.clipAction(clips.Idle), walk: this.mixer.clipAction(clips.Walk), run: this.mixer.clipAction(clips.Run) };
    for (const a of Object.values(this.act)) { a.play(); a.setEffectiveWeight(0); }
    this.act.idle.setEffectiveWeight(1);
    this.mixer.update(Math.random() * 3);
  }
}

const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _t = V(), _u = V(), _w = V();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** Rotate `bone` so the direction bone→child points at `target` (world space). */
function aimBone(bone: THREE.Bone, child: THREE.Object3D, target: THREE.Vector3) {
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  _b.sub(_a).normalize();
  _c.copy(target).sub(_a).normalize();
  if (_b.lengthSq() < 1e-8 || _c.lengthSq() < 1e-8) return;
  _q.setFromUnitVectors(_b, _c);
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent!.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateMatrixWorld(true);
}

/** Two-bone IK: place `hand` at target, elbow bent toward `pole`. */
function twoBone(upper: THREE.Bone, fore: THREE.Bone, hand: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3) {
  upper.getWorldPosition(_a); fore.getWorldPosition(_b); hand.getWorldPosition(_d);
  const la = _a.distanceTo(_b), lb = _b.distanceTo(_d);
  _t.copy(target).sub(_a);
  let d = _t.length();
  d = Math.min(Math.max(d, Math.abs(la - lb) + 1e-3), (la + lb) * 0.999);
  _u.copy(_t).normalize();
  const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _w.copy(pole).sub(_a);
  _w.sub(_e.copy(_u).multiplyScalar(_w.dot(_u))).normalize();
  const elbow = _e.copy(_a).addScaledVector(_u, la * cosA).addScaledVector(_w, la * sinA);
  const el = elbow.clone();
  aimBone(upper, fore, el);
  aimBone(fore, hand, _c.copy(_a).addScaledVector(_u, d));
}

export class People {
  ready = false;
  private src: Record<"man" | "woman", { scene: THREE.Object3D; scale: number; clips: Record<string, THREE.AnimationClip> }> = {} as any;
  private free: Char[][] = LOOKS.map(() => []);
  private live = new Map<Pose, Char>();
  private mats = new Map<string, THREE.Material>();
  max = 28;
  makeGun: ((kind: string) => THREE.Object3D) | null = null;

  constructor(public scene: THREE.Scene) {}

  async load(onProg?: (f: number) => void) {
    const L = new GLTFLoader();
    const [sol, man, wom] = await Promise.all(["/models/Soldier.glb", "/models/man.glb", "/models/Michelle.glb"].map((u, i) =>
      L.loadAsync(u, (e) => onProg?.((i + (e.total ? e.loaded / e.total : 0)) / 3))));
    const base: Record<string, THREE.AnimationClip> = {};
    for (const c of sol.animations) base[c.name] = c;
    // Retarget in world space: sample the source skeleton each frame and give every target bone
    // the same world-space rotation change from its rest pose. Robust to rigs whose armatures or
    // bone axes differ (they only need to share bone names).
    const bonesOf = (root: THREE.Object3D) => {
      const m = new Map<string, THREE.Bone>();
      root.traverse((o) => { if ((o as THREE.Bone).isBone) m.set(o.name.replace(/^mixamorig:?/, ""), o as THREE.Bone); });
      return m;
    };
    const tpose = (root: THREE.Object3D, clips: THREE.AnimationClip[]) => {
      const tp = clips.find((c) => /tpose/i.test(c.name));
      if (!tp) return;
      const m = new THREE.AnimationMixer(root);
      m.clipAction(tp).play(); m.setTime(0);
    };
    const retarget = (targetScene: THREE.Object3D, targetClips: THREE.AnimationClip[]) => {
      const src = SkeletonUtils.clone(sol.scene), tgt = SkeletonUtils.clone(targetScene);
      const sb = bonesOf(src), tb = bonesOf(tgt);
      // measure both rigs in their T-pose (the Soldier's default node pose isn't one)
      tpose(src, sol.animations); tpose(tgt, targetClips);
      src.rotation.y = Math.PI; // the soldier rig faces -Z; the bodies face +Z
      src.updateMatrixWorld(true); tgt.updateMatrixWorld(true);
      // the man is authored in an A-pose: lift his arms into a true T so both rests match
      for (const [side, sgn] of [["Left", 1], ["Right", -1]] as const) {
        const arm = tb.get(side + "Arm"), fore = tb.get(side + "ForeArm"), hand = tb.get(side + "Hand");
        if (!arm || !fore || !hand) continue;
        const out = (b: THREE.Bone) => b.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(sgn, 0, 0));
        aimBone(arm, fore, out(arm));
        aimBone(fore, hand, out(fore));
      }
      tgt.updateMatrixWorld(true);
      const sRest = new Map<string, THREE.Quaternion>(), tRest = new Map<string, THREE.Quaternion>(), tLocal = new Map<string, THREE.Quaternion>();
      for (const [n, b] of tb) { tRest.set(n, b.getWorldQuaternion(new THREE.Quaternion())); tLocal.set(n, b.quaternion.clone()); const s2 = sb.get(n); if (s2) sRest.set(n, s2.getWorldQuaternion(new THREE.Quaternion())); }
      const order: [string, THREE.Bone][] = [];
      tgt.traverse((o) => { if ((o as THREE.Bone).isBone) { const n = o.name.replace(/^mixamorig:?/, ""); if (sb.has(n)) order.push([n, o as THREE.Bone]); } });
      const out: Record<string, THREE.AnimationClip> = {};
      const D = new THREE.Quaternion(), W = new THREE.Quaternion(), PW = new THREE.Quaternion();
      for (const name of ["Idle", "Walk", "Run"]) {
        const clip = base[name];
        const mixer = new THREE.AnimationMixer(src);
        const act = mixer.clipAction(clip); act.play();
        const fps = 30, n = Math.max(2, Math.round(clip.duration * fps) + 1);
        const times = new Float32Array(n);
        const vals = new Map<string, Float32Array>(order.map(([k]) => [k, new Float32Array(n * 4)]));
        for (let i = 0; i < n; i++) {
          const t = Math.min(clip.duration, i / fps);
          times[i] = t;
          mixer.setTime(t);
          src.updateMatrixWorld(true);
          for (const [k, b] of tb) b.quaternion.copy(tLocal.get(k)!);
          for (const [k, b] of order) {
            sb.get(k)!.getWorldQuaternion(D).multiply(W.copy(sRest.get(k)!).invert());
            W.copy(D).multiply(tRest.get(k)!);
            b.parent!.getWorldQuaternion(PW).invert();
            b.quaternion.copy(PW.multiply(W));
            b.updateMatrixWorld(true);
            const v = vals.get(k)!;
            v[i * 4] = b.quaternion.x; v[i * 4 + 1] = b.quaternion.y; v[i * 4 + 2] = b.quaternion.z; v[i * 4 + 3] = b.quaternion.w;
          }
        }
        out[name] = new THREE.AnimationClip(name, clip.duration, order.map(([k, b]) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, vals.get(k)!)));
      }
      return out;
    };
    const height = (o: THREE.Object3D) => { o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); return b.max.y - b.min.y; };
    this.src.man = { scene: man.scene, scale: 1.78 / (height(man.scene) || 1.78), clips: retarget(man.scene, man.animations) };
    this.src.woman = { scene: wom.scene, scale: 1.66 / (height(wom.scene) || 1.66), clips: retarget(wom.scene, wom.animations) };
    this.ready = true;
  }

  private mat(key: string, m: THREE.MeshStandardMaterial, hex: number) {
    let r = this.mats.get(key);
    if (!r) { r = tintMat(m, hex); this.mats.set(key, r); }
    return r;
  }

  private make(look: number) {
    const L = LOOKS[look];
    const s = this.src[L.base];
    const model = SkeletonUtils.clone(s.scene);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mm = m.material as THREE.MeshStandardMaterial;
      const n = mm.name || m.name;
      if (L.base === "man") {
        if (/Outfit_Top/.test(n) && L.top != null) m.material = this.mat(`${look}top`, mm, L.top);
        else if (/Outfit_Bottom/.test(n) && L.bottom != null) m.material = this.mat(`${look}bot`, mm, L.bottom);
        else if (/Footwear/.test(n) && L.shoes != null) m.material = this.mat(`${look}shoe`, mm, L.shoes);
        else if (/Headwear/.test(n)) { if (L.hat == null) m.visible = false; else m.material = this.mat(`${look}hat`, mm, L.hat); }
        else if (/Beard/.test(n)) m.visible = !!L.beard;
      } else if (L.tint != null && L.tint !== 0xffffff) {
        const k = `${look}w`;
        let r = this.mats.get(k);
        if (!r) { r = mm.clone(); (r as THREE.MeshStandardMaterial).color.set(L.tint); this.mats.set(k, r); }
        m.material = r;
      }
    });
    return new Char(look, model, s.clips, s.scale);
  }

  has(p: Pose) { return this.live.has(p); }

  /** Assign skinned bodies to the given poses (nearest first), release the rest. */
  sync(list: Pose[], dt: number) {
    if (!this.ready) return;
    const want = new Set(list.slice(0, this.max));
    for (const [p, c] of this.live) if (!want.has(p) || (p.look ?? 2) !== c.look) {
      this.live.delete(p); this.scene.remove(c.root); c.pose = null; this.free[c.look].push(c);
    }
    for (const p of want) {
      if (this.live.has(p)) continue;
      const look = p.look ?? 2;
      const c = this.free[look].pop() ?? this.make(look);
      c.pose = p; this.live.set(p, c); this.scene.add(c.root);
    }
    for (const [p, c] of this.live) this.drive(p, c, dt);
  }

  private drive(p: Pose, c: Char, dt: number) {
    const S = p.scale;
    c.root.position.set(p.x, p.y, p.z);
    c.root.scale.setScalar(S);
    c.root.rotation.set(0, Math.PI / 2 - p.heading, 0);
    const down = p.fall > 0;
    if (down) {
      // tip over backwards, arms out: a limp body rather than a falling plank
      c.root.rotateX(-p.fall * Math.PI * 0.5);
      c.root.position.y += p.fall * 0.12;
      c.act.idle.setEffectiveWeight(1); c.act.walk.setEffectiveWeight(0); c.act.run.setEffectiveWeight(0);
      c.mixer.timeScale = 0;
      c.mixer.update(0);
    } else {
      const spd = p.spd ?? p.amp * 1.4;
      const wIdle = 1 - THREE.MathUtils.smoothstep(spd, 0.15, 0.8);
      const wRun = THREE.MathUtils.smoothstep(spd, 2.6, 4.2);
      const wWalk = Math.max(0, 1 - wIdle - wRun);
      c.act.idle.setEffectiveWeight(wIdle);
      c.act.walk.setEffectiveWeight(wWalk);
      c.act.run.setEffectiveWeight(wRun);
      c.act.walk.timeScale = THREE.MathUtils.clamp(spd / 1.45, 0.6, 1.8);
      c.act.run.timeScale = THREE.MathUtils.clamp(spd / 5.2, 0.7, 1.4);
      c.mixer.timeScale = 1;
      c.mixer.update(dt);
    }
    c.root.updateMatrixWorld(true);
    // gun in hand
    const kind = !down && p.gun ? p.gun : "";
    if (kind !== c.gunKind) {
      if (c.gun) { c.gun.removeFromParent(); c.gun = null; }
      if (kind && this.makeGun) { c.gun = this.makeGun(kind); this.scene.add(c.gun); }
      c.gunKind = kind;
    }
    if (!c.gun) return;
    const aimYaw = p.aimYaw ?? p.heading, aimPitch = p.aimPitch ?? 0;
    const dir = new THREE.Vector3(Math.cos(aimYaw) * Math.cos(aimPitch), -Math.sin(aimPitch), Math.sin(aimYaw) * Math.cos(aimPitch));
    const twoHand = kind !== "pistol" && kind !== "cop";
    if (p.aiming) {
      // lean the chest into the aim, then put the gun hand out along the line of fire
      c.b.spine2.getWorldPosition(_t);
      const sh = c.b.rArm.getWorldPosition(new THREE.Vector3());
      const reach = 0.62 * S;
      const tgt = sh.clone().addScaledVector(dir, reach);
      tgt.y -= 0.04 * S;
      const pole = sh.clone().add(new THREE.Vector3(0, -1, 0)).addScaledVector(dir, -0.3);
      twoBone(c.b.rArm, c.b.rFore, c.b.rHand, tgt, pole);
      if (twoHand) {
        const fg = c.b.rHand.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.3 * S);
        fg.y -= 0.03;
        const lp = c.b.lArm.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -1, 0));
        twoBone(c.b.lArm, c.b.lFore, c.b.lHand, fg, lp);
      }
      c.b.rHand.getWorldPosition(_t);
      c.gun.position.copy(_t);
      c.gun.lookAt(_t.clone().add(dir));
    } else {
      // carried at the side, barrel pointing down-forward
      c.b.rHand.getWorldPosition(_t);
      c.b.rFore.getWorldPosition(_b);
      const along = _c.copy(_t).sub(_b).normalize();
      const fwd = _e.set(Math.cos(p.heading), 0, Math.sin(p.heading));
      along.lerp(fwd, 0.55).normalize();
      c.gun.position.copy(_t);
      c.gun.lookAt(_t.clone().add(along));
    }
  }

  /** World position of the gun muzzle for a pose with a skinned body (else null). */
  muzzle(p: Pose, out: THREE.Vector3) {
    const c = this.live.get(p);
    if (!c?.gun) return null;
    const len = (c.gun.userData.len as number) ?? 0.3;
    c.gun.updateMatrixWorld();
    return out.set(0, 0.02, len).applyMatrix4(c.gun.matrixWorld);
  }
}
