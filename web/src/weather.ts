import * as THREE from "three";

/** Rain: thousands of streaks animated entirely in the vertex shader in a box that follows the camera. */
export class Rain {
  mesh: THREE.LineSegments;
  mat: THREE.ShaderMaterial;
  amount = 0; // 0..1, eased
  wet = 0; // how soaked the streets are, lags the rain
  constructor(scene: THREE.Scene, n = 9000) {
    const pos = new Float32Array(n * 2 * 3), seed = new Float32Array(n * 2);
    const BX = 70, BY = 34;
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * BX, y = Math.random() * BY, z = (Math.random() - 0.5) * BX, s = Math.random();
      pos.set([x, y, z, x, y, z], i * 6);
      seed[i * 2] = s; seed[i * 2 + 1] = s + 10.0; // second vertex is the streak's tail
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uAmt: { value: 0 }, uLight: { value: 1 } },
      vertexShader: `attribute float aSeed; uniform float uTime; uniform vec3 uCam; uniform float uAmt; varying float vA;
        void main(){
          float tail = step(5.0, aSeed); float s = aSeed - tail*10.0;
          vec3 p = position;
          float sp = 11.0 + s*4.0;
          p.y = mod(p.y - uTime*sp, 34.0) - 8.0;
          p.x = mod(p.x - uCam.x + 35.0 + uTime*1.2, 70.0) - 35.0 + uCam.x;
          p.z = mod(p.z - uCam.z + 35.0, 70.0) - 35.0 + uCam.z;
          p.y += uCam.y * 0.6;
          p += tail * vec3(-0.06, 0.55, 0.0);   // streak length
          vA = step(s, uAmt) * (0.6 - tail*0.45);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying float vA; uniform float uLight; void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(vec3(0.62,0.66,0.72)*uLight, vA*0.35); }`,
    });
    this.mesh = new THREE.LineSegments(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(dt: number, cam: THREE.Vector3, target: number, t: number, light: number) {
    this.amount += (target - this.amount) * Math.min(1, dt * 0.25);
    if (Math.abs(target - this.amount) < 0.002) this.amount = target;
    // streets soak up fast once it rains and dry slowly
    this.wet += ((this.amount > 0.2 ? 1 : 0) - this.wet) * Math.min(1, dt * (this.amount > 0.2 ? 0.08 : 0.02));
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uCam.value.copy(cam);
    this.mat.uniforms.uAmt.value = this.amount;
    this.mat.uniforms.uLight.value = light;
    this.mesh.visible = this.amount > 0.01;
  }
}
