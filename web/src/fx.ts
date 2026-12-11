import * as THREE from "three";

/** Soft particle pool: tire smoke, engine smoke, dust, sparks, blood, fire. */
export class Particles {
  N = 2400;
  pos = new Float32Array(this.N * 3);
  vel = new Float32Array(this.N * 3);
  col = new Float32Array(this.N * 3);
  life = new Float32Array(this.N);
  max = new Float32Array(this.N);
  size = new Float32Array(this.N);
  grow = new Float32Array(this.N);
  alpha = new Float32Array(this.N);
  a0 = new Float32Array(this.N);
  glow = new Float32Array(this.N);
  grav = new Float32Array(this.N);
  geo = new THREE.BufferGeometry();
  points: THREE.Points;
  i = 0;
  constructor(scene: THREE.Scene) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1));
    this.geo.setAttribute("aCol", new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute("aGlow", new THREE.BufferAttribute(this.glow, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 600 }, uLight: { value: 1 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aCol; attribute float aGlow; varying float vA; varying vec3 vC; varying float vG; uniform float uScale;
        void main(){ vA = aAlpha; vC = aCol; vG = aGlow; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = aSize*uScale/max(0.5,-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC; varying float vG; uniform float uLight;
        void main(){ vec2 c = gl_PointCoord-0.5; float d = length(c); float a = smoothstep(0.5, mix(0.1, 0.0, vG), d)*vA; if (a < 0.01) discard;
          vec3 col = vC * mix(uLight, 6.0, vG);
          gl_FragColor = vec4(col, a); }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  /** shade: grey level for smoke; or pass a colour. glow 0..1 = self-lit (sparks, fire). */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, shade: number,
    o?: { r?: number; g?: number; b?: number; glow?: number; grav?: number; grow?: number; alpha?: number }) {
    const i = this.i++ % this.N;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = o?.r ?? shade; this.col[i * 3 + 1] = o?.g ?? shade; this.col[i * 3 + 2] = o?.b ?? shade;
    this.life[i] = life; this.max[i] = life; this.size[i] = size;
    this.glow[i] = o?.glow ?? 0; this.grav[i] = o?.grav ?? 0; this.grow[i] = o?.grow ?? 1.6; this.a0[i] = o?.alpha ?? 0.45;
  }
  update(dt: number, light: number) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const f = this.life[i] / this.max[i];
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02 && this.grav[i] > 0) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; this.vel[i * 3] *= 0.6; this.vel[i * 3 + 2] *= 0.6; }
      this.vel[i * 3] *= 0.97; this.vel[i * 3 + 2] *= 0.97;
      this.size[i] += dt * this.grow[i];
      this.alpha[i] = Math.max(0, f) * this.a0[i];
    }
    (this.points.material as THREE.ShaderMaterial).uniforms.uLight.value = light;
    for (const k of ["position", "aSize", "aAlpha", "aCol", "aGlow"]) (this.geo.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }
}
