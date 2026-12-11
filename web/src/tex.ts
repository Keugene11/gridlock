import * as THREE from "three";

/** CC0 surface textures from Poly Haven (polyhaven.com), sampled in world space by the city shaders. */
const L = new THREE.TextureLoader();
function load(name: string, srgb = false) {
  const t = L.load(`/tex/${name}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const TEX = {
  asphD: load("asphalt_02_Diffuse"), asphN: load("asphalt_02_nor_gl"), asphR: load("asphalt_02_Rough"),
  concD: load("concrete_floor_worn_001_Diffuse"), concN: load("concrete_floor_worn_001_nor_gl"), concR: load("concrete_floor_worn_001_Rough"),
  brickD: load("red_brick_03_Diffuse"), brickN: load("red_brick_03_nor_gl"),
  wallD: load("concrete_wall_008_Diffuse"), wallN: load("concrete_wall_008_nor_gl"),
};

/** GLSL: a tangent frame from screen-space derivatives (for surfaces without tangents). */
export const COTANGENT = /* glsl */ `
mat3 cotFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  return mat3(T * invmax, B * invmax, N);
}`;
