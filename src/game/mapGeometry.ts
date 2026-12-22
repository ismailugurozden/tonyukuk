import * as THREE from 'three/webgpu';

/**
 * Scales BoxGeometry UVs proportionally to real-world dimensions in meters so long
 * fortress walls (e.g. 76m) and compact pillars (2m) display identical masonry scale
 * with zero texture stretching.
 *
 * Three.js BoxGeometry lays out 6 faces x 4 vertices in order:
 *   0: +X (depth d x height h)
 *   1: -X (depth d x height h)
 *   2: +Y (width w x depth d)
 *   3: -Y (width w x depth d)
 *   4: +Z (width w x height h)
 *   5: -Z (width w x height h)
 */
export function applyWorldBoxUVs(
  geo: THREE.BoxGeometry,
  w: number,
  h: number,
  d: number,
  tileMeters = 3.6
): THREE.BoxGeometry {
  const uv = geo.attributes.uv;
  if (!uv || uv.count < 24) return geo;

  const inv = 1 / Math.max(0.25, tileMeters);
  const faceScales: ReadonlyArray<[number, number]> = [
    [d * inv, h * inv], // +X
    [d * inv, h * inv], // -X
    [w * inv, d * inv], // +Y
    [w * inv, d * inv], // -Y
    [w * inv, h * inv], // +Z
    [w * inv, h * inv], // -Z
  ];

  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceScales[face];
    const base = face * 4;
    for (let v = 0; v < 4; v++) {
      const idx = base + v;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Deterministic seeded PRNG (Mulberry32) for repeatable architectural rubble,
 * steppe grass tufts, and visual micro-detail scatter across arena rebuilds.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
