import * as THREE from 'three/webgpu';

export interface AnatomicalLoftRing {
  y: number;
  /** Lateral half-width along +/-X */
  rx: number;
  /** Anterior depth along +Z (front) */
  rzFront: number;
  /** Posterior depth along -Z (back) */
  rzBack: number;
  /** Center shift along Z (e.g. spine S-curve, calf bulge, nose projection) */
  offsetZ?: number;
  /** Center shift along X (e.g. slight hip/foot asymmetry) */
  offsetX?: number;
  /** Optional subtle pectoral/sternum indent (0..0.22) on front center */
  chestSplit?: number;
  /** Optional subtle spine groove (0..0.18) on back center */
  spineGroove?: number;
  /** Optional squaring factor (0 = ellipse, 0.25 = softly athletic squared contour) */
  squareness?: number;
}

/**
 * Generates a smooth, water-tight anatomical BufferGeometry lofted through asymmetric
 * cross-section rings with welded smooth normals and clean cylindrical UVs.
 * Replaces robotic cylinders/boxes/capsules with real organic human contours.
 */
export function createAnatomicalLoft(
  rings: readonly AnatomicalLoftRing[],
  radialSegments = 20,
  capBottom = true,
  capTop = true
): THREE.BufferGeometry {
  if (rings.length < 2) {
    throw new Error('Anatomical loft requires at least 2 cross-section rings');
  }

  const segs = Math.max(8, Math.floor(radialSegments));
  const ringStride = segs + 1;

  // Compute cumulative arc-length along Y for undistorted V texture coordinates
  const vCoords: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < rings.length; i++) {
    const dy = rings[i].y - rings[i - 1].y;
    const dz = (rings[i].offsetZ ?? 0) - (rings[i - 1].offsetZ ?? 0);
    totalLen += Math.max(0.001, Math.hypot(dy, dz));
    vCoords.push(totalLen);
  }
  const invTotalLen = totalLen > 0 ? 1 / totalLen : 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const ox = ring.offsetX ?? 0;
    const oz = ring.offsetZ ?? 0;
    const chestSplit = ring.chestSplit ?? 0;
    const spineGroove = ring.spineGroove ?? 0;
    const squareness = ring.squareness ?? 0;
    const v = vCoords[r] * invTotalLen;

    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      // theta = 0 at +Z (front face/chest), +PI/2 at +X, PI at -Z (back), 3PI/2 at -X
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Asymmetric front vs back depth for realistic anatomical silhouettes
      let rz = cosT >= 0 ? ring.rzFront : ring.rzBack;
      let rx = ring.rx;

      // Subtle athletic contour squaring (softens cylinder roundness into natural human ribcage/pelvis)
      if (squareness > 0) {
        const diagBoost = 1 + squareness * Math.pow(Math.abs(sinT * cosT) * 2, 1.4);
        rx *= diagBoost;
        rz *= diagBoost;
      }

      // Subtle sternum valley between pectorals on front center (+Z)
      if (chestSplit > 0 && cosT > 0.35) {
        const frontCenter = Math.exp(-Math.pow(sinT / 0.28, 2));
        const pecLobes = Math.exp(-Math.pow((Math.abs(sinT) - 0.52) / 0.34, 2));
        rz *= 1 - chestSplit * 0.55 * frontCenter + chestSplit * 0.42 * pecLobes;
      }

      // Subtle dorsal spine crease on back center (-Z)
      if (spineGroove > 0 && cosT < -0.35) {
        const backCenter = Math.exp(-Math.pow(sinT / 0.24, 2));
        rz *= 1 - spineGroove * backCenter;
      }

      const x = ox + sinT * rx;
      const z = oz + cosT * rz;
      positions.push(x, ring.y, z);
      uvs.push(u, v);
    }
  }

  // Side surface quads (CCW outward winding for +Z at theta=0, +X at theta=PI/2)
  for (let r = 0; r < rings.length - 1; r++) {
    const rowA = r * ringStride;
    const rowB = (r + 1) * ringStride;
    for (let s = 0; s < segs; s++) {
      const a = rowA + s;
      const b = rowA + s + 1;
      const c = rowB + s + 1;
      const d = rowB + s;
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  if (capBottom && (rings[0].rx > 0.002 || rings[0].rzFront > 0.002)) {
    const centerIdx = positions.length / 3;
    positions.push(rings[0].offsetX ?? 0, rings[0].y, rings[0].offsetZ ?? 0);
    uvs.push(0.5, 0);
    for (let s = 0; s < segs; s++) {
      indices.push(centerIdx, s + 1, s);
    }
  }

  if (capTop) {
    const lastRing = rings[rings.length - 1];
    if (lastRing.rx > 0.002 || lastRing.rzFront > 0.002) {
      const topRow = (rings.length - 1) * ringStride;
      const centerIdx = positions.length / 3;
      positions.push(lastRing.offsetX ?? 0, lastRing.y, lastRing.offsetZ ?? 0);
      uvs.push(0.5, 1);
      for (let s = 0; s < segs; s++) {
        indices.push(centerIdx, topRow + s, topRow + s + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Natural human pelvis/hip section bridging legs cleanly to waist (centered around hip y=0.78 -> local y in [-0.10, +0.11]).
 */
export function createHumanPelvisGeometry(heavy = false): THREE.BufferGeometry {
  const b = heavy ? 1.09 : 1.0;
  return createAnatomicalLoft(
    [
      { y: -0.10, rx: 0.14 * b, rzFront: 0.095 * b, rzBack: 0.105 * b, offsetZ: -0.006 },
      { y: -0.04, rx: 0.185 * b, rzFront: 0.115 * b, rzBack: 0.145 * b, offsetZ: -0.01, spineGroove: 0.12 },
      { y: 0.02, rx: 0.195 * b, rzFront: 0.122 * b, rzBack: 0.148 * b, offsetZ: -0.008, spineGroove: 0.1 },
      { y: 0.08, rx: 0.178 * b, rzFront: 0.115 * b, rzBack: 0.122 * b, offsetZ: 0.0, squareness: 0.08 },
      { y: 0.12, rx: 0.165 * b, rzFront: 0.11 * b, rzBack: 0.112 * b, offsetZ: 0.004 },
    ],
    20
  );
}

/**
 * Athletic human torso from waist (y=0.02) through narrow obliques, lats, sculpted chest pectorals,
 * broad collarbone/deltoid shelf, and sloping trapezius muscles into the neck base (y=0.64).
 */
export function createHumanTorsoGeometry(heavy = false): THREE.BufferGeometry {
  const b = heavy ? 1.11 : 1.0;
  return createAnatomicalLoft(
    [
      { y: 0.01, rx: 0.166 * b, rzFront: 0.112 * b, rzBack: 0.114 * b, offsetZ: 0.002 },
      { y: 0.08, rx: 0.162 * b, rzFront: 0.114 * b, rzBack: 0.106 * b, offsetZ: 0.006, spineGroove: 0.1 },
      { y: 0.16, rx: 0.175 * b, rzFront: 0.122 * b, rzBack: 0.115 * b, offsetZ: 0.006, spineGroove: 0.12 },
      { y: 0.25, rx: 0.196 * b, rzFront: 0.136 * b, rzBack: 0.128 * b, offsetZ: 0.002, chestSplit: 0.08, spineGroove: 0.12, squareness: 0.08 },
      { y: 0.35, rx: 0.218 * b, rzFront: 0.150 * b, rzBack: 0.138 * b, offsetZ: 0.0, chestSplit: 0.16, spineGroove: 0.11, squareness: 0.12 },
      { y: 0.44, rx: 0.236 * b, rzFront: 0.146 * b, rzBack: 0.140 * b, offsetZ: -0.004, chestSplit: 0.13, spineGroove: 0.09, squareness: 0.13 },
      { y: 0.515, rx: 0.232 * b, rzFront: 0.124 * b, rzBack: 0.126 * b, offsetZ: -0.008, squareness: 0.08 },
      { y: 0.575, rx: 0.162 * b, rzFront: 0.096 * b, rzBack: 0.102 * b, offsetZ: -0.008 },
      { y: 0.625, rx: 0.086 * b, rzFront: 0.072 * b, rzBack: 0.080 * b, offsetZ: -0.006 },
    ],
    22
  );
}

/**
 * Contoured tactical plate-carrier vest shell that hugs the human ribcage/pectorals naturally
 * instead of sticking out as a flat cardboard rectangle.
 */
export function createFittedVestGeometry(heavy = false): THREE.BufferGeometry {
  const b = heavy ? 1.12 : 1.0;
  return createAnatomicalLoft(
    [
      { y: 0.13, rx: 0.184 * b, rzFront: 0.142 * b, rzBack: 0.134 * b, offsetZ: 0.004, squareness: 0.14 },
      { y: 0.22, rx: 0.196 * b, rzFront: 0.156 * b, rzBack: 0.144 * b, offsetZ: 0.004, squareness: 0.18 },
      { y: 0.33, rx: 0.205 * b, rzFront: 0.168 * b, rzBack: 0.154 * b, offsetZ: 0.002, squareness: 0.2 },
      { y: 0.43, rx: 0.192 * b, rzFront: 0.164 * b, rzBack: 0.152 * b, offsetZ: -0.002, squareness: 0.16 },
      { y: 0.51, rx: 0.152 * b, rzFront: 0.138 * b, rzBack: 0.138 * b, offsetZ: -0.006, squareness: 0.1 },
    ],
    20
  );
}

/**
 * Sculpted muscular human neck with natural sternocleidomastoid taper and trapezius base flare.
 */
export function createHumanNeckGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -0.025, rx: 0.080, rzFront: 0.072, rzBack: 0.078, offsetZ: -0.006 },
      { y: 0.015, rx: 0.068, rzFront: 0.065, rzBack: 0.069, offsetZ: -0.001 },
      { y: 0.062, rx: 0.064, rzFront: 0.062, rzBack: 0.065, offsetZ: 0.004 },
      { y: 0.105, rx: 0.067, rzFront: 0.067, rzBack: 0.068, offsetZ: 0.008 },
    ],
    16
  );
}

/**
 * Anatomically sculpted human head (local y=0.038 chin up to y=0.286 crown):
 * Distinct tapered chin & jawline, sculpted cheekbones, natural brow ridge,
 * full occiput cranium at back — zero bowling-ball or robot-helmet sphere!
 */
export function createHumanHeadGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: 0.038, rx: 0.036, rzFront: 0.056, rzBack: 0.024, offsetZ: 0.022 }, // Chin tip
      { y: 0.064, rx: 0.069, rzFront: 0.089, rzBack: 0.060, offsetZ: 0.014 }, // Lower jaw / mandible
      { y: 0.098, rx: 0.085, rzFront: 0.105, rzBack: 0.086, offsetZ: 0.010 }, // Mouth / jaw angle
      { y: 0.138, rx: 0.095, rzFront: 0.113, rzBack: 0.105, offsetZ: 0.006 }, // Cheekbones / nose base
      { y: 0.175, rx: 0.096, rzFront: 0.110, rzBack: 0.116, offsetZ: 0.002 }, // Eye socket / temples
      { y: 0.205, rx: 0.097, rzFront: 0.114, rzBack: 0.120, offsetZ: -0.002 }, // Brow ridge / occiput
      { y: 0.238, rx: 0.090, rzFront: 0.100, rzBack: 0.112, offsetZ: -0.006 }, // Forehead / upper cranium
      { y: 0.268, rx: 0.068, rzFront: 0.076, rzBack: 0.084, offsetZ: -0.008 }, // Upper crown
      { y: 0.286, rx: 0.028, rzFront: 0.032, rzBack: 0.034, offsetZ: -0.008 }, // Crown apex
    ],
    24
  );
}

/**
 * Anatomically sculpted human thigh (hip y=0 down to knee y=-0.39):
 * Full glute/upper-thigh origin, forward quadriceps fullness, gentle taper into knee joint.
 */
export function createHumanThighGeometry(heavy = false): THREE.BufferGeometry {
  const b = heavy ? 1.08 : 1.0;
  return createAnatomicalLoft(
    [
      { y: -0.39, rx: 0.066 * b, rzFront: 0.072 * b, rzBack: 0.066 * b, offsetZ: 0.004 }, // Knee
      { y: -0.30, rx: 0.076 * b, rzFront: 0.086 * b, rzBack: 0.078 * b, offsetZ: 0.006 }, // Lower quad
      { y: -0.19, rx: 0.092 * b, rzFront: 0.102 * b, rzBack: 0.094 * b, offsetZ: 0.004 }, // Mid thigh
      { y: -0.08, rx: 0.104 * b, rzFront: 0.108 * b, rzBack: 0.112 * b, offsetZ: -0.004 }, // Upper thigh / hamstring
      { y: 0.02, rx: 0.098 * b, rzFront: 0.098 * b, rzBack: 0.106 * b, offsetZ: -0.006 }, // Hip socket blend
    ],
    18
  );
}

/**
 * Anatomically sculpted human lower leg / calf (knee y=0 down to ankle y=-0.34):
 * Distinct patella knee cap, muscular posterior gastrocnemius calf curve, slim Achilles/ankle taper.
 */
export function createHumanCalfGeometry(heavy = false): THREE.BufferGeometry {
  const b = heavy ? 1.07 : 1.0;
  return createAnatomicalLoft(
    [
      { y: -0.34, rx: 0.048 * b, rzFront: 0.056 * b, rzBack: 0.052 * b, offsetZ: 0.004 }, // Ankle cuff
      { y: -0.25, rx: 0.054 * b, rzFront: 0.058 * b, rzBack: 0.064 * b, offsetZ: -0.004 }, // Lower Achilles
      { y: -0.15, rx: 0.068 * b, rzFront: 0.064 * b, rzBack: 0.088 * b, offsetZ: -0.010 }, // Gastrocnemius peak
      { y: -0.06, rx: 0.067 * b, rzFront: 0.068 * b, rzBack: 0.074 * b, offsetZ: -0.002 }, // Upper shin
      { y: 0.02, rx: 0.066 * b, rzFront: 0.074 * b, rzBack: 0.064 * b, offsetZ: 0.006 }, // Knee patella
    ],
    18
  );
}

/**
 * Grounded realistic tactical lace-up combat boot (local y=-0.41 sole flush on floor up to y=-0.27 ankle collar).
 */
export function createCombatBootGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -0.41, rx: 0.062, rzFront: 0.168, rzBack: 0.074, offsetZ: 0.018, squareness: 0.16 }, // Lugged rubber outsole
      { y: -0.385, rx: 0.064, rzFront: 0.172, rzBack: 0.076, offsetZ: 0.018, squareness: 0.14 }, // Midsole welt
      { y: -0.355, rx: 0.058, rzFront: 0.148, rzBack: 0.072, offsetZ: 0.012 }, // Vamp & toe cap
      { y: -0.325, rx: 0.054, rzFront: 0.095, rzBack: 0.068, offsetZ: 0.004 }, // Instep & laces
      { y: -0.275, rx: 0.055, rzFront: 0.064, rzBack: 0.062, offsetZ: 0.0 }, // Padded boot collar
    ],
    16
  );
}

/**
 * Anatomically sculpted human arm segment lofted cleanly between any two 3D joints
 * (e.g. shoulder->elbow with deltoid/biceps contour, or elbow->wrist with brachioradialis taper).
 */
export function createSculptedLimbSegment(
  start: THREE.Vector3,
  end: THREE.Vector3,
  profile: ReadonlyArray<{ t: number; rx: number; rz: number }>
): THREE.BufferGeometry {
  const dir = end.clone().sub(start);
  const length = Math.max(0.05, dir.length());
  const rings: AnatomicalLoftRing[] = profile.map((p) => ({
    y: p.t * length,
    rx: p.rx,
    rzFront: p.rz,
    rzBack: p.rz,
  }));

  const geo = createAnatomicalLoft(rings, 14, true, true);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  const mat = new THREE.Matrix4().compose(start, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Generates a realistic 512x512 weathered warm human skin texture for bare forearms, hands, neck, and ears.
 * Includes natural olive-tan melanin variation, longitudinal forearm tendon/muscle shading, subtle veins,
 * fine skin pores, and light forearm hair strokes so skin never looks like flat pale plastic.
 */
export function createHumanSkinTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich sunlit Mediterranean/Eurasian tanned skin base (avoids pale blowout under studio FPP lighting)
  const baseGrad = ctx.createLinearGradient(0, 0, size, 0);
  baseGrad.addColorStop(0.0, '#a67352');
  baseGrad.addColorStop(0.25, '#b68260');
  baseGrad.addColorStop(0.5, '#9d6b4b'); // Underside forearm flexor shadow
  baseGrad.addColorStop(0.75, '#b98664');
  baseGrad.addColorStop(1.0, '#a67352');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle longitudinal forearm brachioradialis/tendon contour shading
  for (let i = 0; i < 6; i++) {
    const x = (i / 6) * size + 24;
    const g = ctx.createLinearGradient(x - 28, 0, x + 28, 0);
    g.addColorStop(0, 'rgba(72, 40, 24, 0)');
    g.addColorStop(0.5, i % 2 === 0 ? 'rgba(72, 40, 24, 0.14)' : 'rgba(232, 186, 152, 0.12)');
    g.addColorStop(1, 'rgba(72, 40, 24, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 28, 0, 56, size);
  }

  // Subtle dermal vein undertones
  ctx.strokeStyle = 'rgba(76, 98, 94, 0.14)';
  ctx.lineWidth = 3.2;
  for (let v = 0; v < 5; v++) {
    const vx = 54 + v * 96;
    ctx.beginPath();
    ctx.moveTo(vx, 0);
    ctx.bezierCurveTo(vx + 16, size * 0.35, vx - 14, size * 0.7, vx + 8, size);
    ctx.stroke();
  }

  // Natural skin micro-mottling, warm freckles, and fine pores (deterministic pseudo-random)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 2400; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 0.8 + rand() * 2.2;
    ctx.fillStyle =
      rand() > 0.45
        ? `rgba(88, 52, 34, ${0.06 + rand() * 0.11})`
        : `rgba(225, 178, 146, ${0.05 + rand() * 0.08})`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Light natural forearm hair micro-strokes
  ctx.strokeStyle = 'rgba(42, 28, 20, 0.16)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 420; i++) {
    const hx = rand() * size;
    const hy = rand() * size;
    const len = 6 + rand() * 10;
    const slant = (rand() - 0.35) * 4;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + slant, hy + len);
    ctx.stroke();
  }

  // Subtle wrist crease shading near top/bottom edges
  const creaseGrad = ctx.createLinearGradient(0, 0, 0, 48);
  creaseGrad.addColorStop(0, 'rgba(64, 36, 22, 0.24)');
  creaseGrad.addColorStop(1, 'rgba(64, 36, 22, 0)');
  ctx.fillStyle = creaseGrad;
  ctx.fillRect(0, 0, size, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic 512x512 human face CanvasTexture mapped to our sculpted head loft
 * (where u=0 / u=1 is front center +Z, u=0.5 is back of head -Z, v=0 is chin, v=1 is crown).
 * Features weathered Eurasian skin tones, strong orbital shading, realistic eyes, brows,
 * cheekbones, nasal contour, stubble/short beard, natural lips, and cropped military haircut.
 */
export function createHumanFaceTexture(
  variant: 'fedai' | 'hostile_light' | 'hostile_olive' | 'heavy'
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const palettes = {
    fedai: {
      skinBase: '#b88666',
      skinShadow: '#87593e',
      skinHighlight: '#d2a282',
      hair: '#1a1715',
      stubble: 'rgba(34, 26, 22, 0.30)',
      iris: '#3b281c',
      fullBeard: false,
    },
    hostile_light: {
      skinBase: '#bd8d6e',
      skinShadow: '#8a5d42',
      skinHighlight: '#d6a88a',
      hair: '#241e18',
      stubble: 'rgba(38, 30, 24, 0.36)',
      iris: '#3a463c',
      fullBeard: false,
    },
    hostile_olive: {
      skinBase: '#ab7a5a',
      skinShadow: '#7b4f36',
      skinHighlight: '#c69574',
      hair: '#171514',
      stubble: 'rgba(28, 22, 18, 0.38)',
      iris: '#2a1e16',
      fullBeard: true,
    },
    heavy: {
      skinBase: '#b18061',
      skinShadow: '#7f533a',
      skinHighlight: '#ca9a7b',
      hair: '#221d19',
      stubble: 'rgba(30, 24, 20, 0.44)',
      iris: '#2f2720',
      fullBeard: true,
    },
  };
  const pal = palettes[variant];

  // Base warm weathered human skin fill
  ctx.fillStyle = pal.skinBase;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic skin pore & tone variation across whole head
  let seed = variant.length * 911 + 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1200; i++) {
    const px = rand() * size;
    const py = rand() * size;
    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(82, 46, 28, ${0.05 + rand() * 0.08})`
        : `rgba(226, 178, 146, ${0.04 + rand() * 0.07})`;
    ctx.fillRect(px, py, 2.5, 2.5);
  }

  // Helper to paint mirrored across u=0 / u=1 seam (front of face is near x=0 and x=size!)
  const drawFrontSymmetric = (fn: (cx: number) => void) => {
    fn(0);
    fn(size);
  };

  // Ambient occlusion under jawline & chin (canvas bottom -> v=0)
  const jawGrad = ctx.createLinearGradient(0, size * 0.72, 0, size);
  jawGrad.addColorStop(0, 'rgba(0,0,0,0)');
  jawGrad.addColorStop(1, 'rgba(46, 24, 14, 0.48)');
  ctx.fillStyle = jawGrad;
  ctx.fillRect(0, size * 0.72, size, size * 0.28);

  // Forehead helmet shadow rim
  const browShadow = ctx.createLinearGradient(0, size * 0.22, 0, size * 0.37);
  browShadow.addColorStop(0, 'rgba(32, 18, 12, 0.45)');
  browShadow.addColorStop(1, 'rgba(32, 18, 12, 0)');
  ctx.fillStyle = browShadow;
  ctx.fillRect(0, size * 0.22, size, size * 0.15);

  drawFrontSymmetric((cx) => {
    // Sculpted cheekbone highlight + warm dermal blush + lower cheek hollow
    for (const side of [-1, 1]) {
      const cheek = ctx.createRadialGradient(
        cx + side * 52,
        size * 0.54,
        6,
        cx + side * 52,
        size * 0.54,
        44
      );
      cheek.addColorStop(0, 'rgba(224, 168, 136, 0.34)');
      cheek.addColorStop(0.6, 'rgba(176, 108, 82, 0.18)');
      cheek.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cheek;
      ctx.fillRect(cx + side * 52 - 48, size * 0.45, 96, 92);

      // Subtle cheekbone hollow shadow below zygomatic arch
      ctx.fillStyle = 'rgba(72, 40, 26, 0.18)';
      ctx.beginPath();
      ctx.ellipse(cx + side * 64, size * 0.64, 24, 14, side * 0.35, 0, Math.PI * 2);
      ctx.fill();

      // Nasolabial fold line
      ctx.strokeStyle = 'rgba(76, 44, 28, 0.26)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + side * 16, size * 0.57);
      ctx.quadraticCurveTo(cx + side * 28, size * 0.64, cx + side * 26, size * 0.72);
      ctx.stroke();
    }

    // Realistic military stubble / trimmed tactical beard with soft feathered edges (no hard mask border)
    const stubbleR = pal.fullBeard ? 96 : 84;
    const stubbleGrad = ctx.createRadialGradient(cx, size * 0.80, 14, cx, size * 0.80, stubbleR);
    stubbleGrad.addColorStop(0.0, pal.fullBeard ? 'rgba(28, 22, 18, 0.48)' : pal.stubble);
    stubbleGrad.addColorStop(0.55, pal.fullBeard ? 'rgba(32, 24, 20, 0.34)' : 'rgba(38, 30, 24, 0.20)');
    stubbleGrad.addColorStop(0.85, 'rgba(38, 30, 24, 0.08)');
    stubbleGrad.addColorStop(1.0, 'rgba(38, 30, 24, 0)');
    ctx.fillStyle = stubbleGrad;
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.80, stubbleR, pal.fullBeard ? 70 : 58, 0, 0, Math.PI * 2);
    ctx.fill();
    if (pal.fullBeard) {
      const stacheGrad = ctx.createRadialGradient(cx, size * 0.652, 4, cx, size * 0.652, 30);
      stacheGrad.addColorStop(0, 'rgba(26, 20, 16, 0.42)');
      stacheGrad.addColorStop(0.7, 'rgba(26, 20, 16, 0.18)');
      stacheGrad.addColorStop(1, 'rgba(26, 20, 16, 0)');
      ctx.fillStyle = stacheGrad;
      ctx.beginPath();
      ctx.ellipse(cx, size * 0.652, 30, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine stubble follicle dots concentrated around chin & jaw
    ctx.fillStyle = 'rgba(22, 16, 13, 0.20)';
    for (let d = 0; d < 220; d++) {
      const angle = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * 0.9;
      const dx = cx + Math.cos(angle) * rad * 76;
      const dy = size * 0.80 + Math.sin(angle) * rad * 48;
      ctx.fillRect(dx, dy, 1.6, 1.6);
    }

    // Nose bridge specular highlight + deep side shading + realistic tip shadow
    ctx.fillStyle = 'rgba(238, 198, 168, 0.34)';
    ctx.fillRect(cx - 5, size * 0.42, 10, size * 0.145);
    ctx.fillStyle = 'rgba(78, 44, 28, 0.34)';
    ctx.fillRect(cx - 16, size * 0.44, 9, size * 0.14);
    ctx.fillRect(cx + 7, size * 0.44, 9, size * 0.14);

    // Nose underside shadow + nostrils + philtrum
    ctx.fillStyle = 'rgba(62, 34, 22, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.59, 15, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(38, 18, 12, 0.68)';
    ctx.beginPath();
    ctx.ellipse(cx - 8, size * 0.592, 4.8, 3.0, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 8, size * 0.592, 4.8, 3.0, 0, 0, Math.PI * 2);
    ctx.fill();

    // Natural determined human lips (upper lip darker, lower lip warm with subtle highlight + shadow beneath)
    ctx.fillStyle = '#824b3f';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.675, 25, 5.2, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9e6253';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.680, 24, 6.4, 0, 0, Math.PI);
    ctx.fill();
    // Mouth parting crease
    ctx.strokeStyle = 'rgba(42, 18, 14, 0.80)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 25, size * 0.678);
    ctx.lineTo(cx + 25, size * 0.678);
    ctx.stroke();
    // Under-lip chin shadow
    ctx.fillStyle = 'rgba(56, 30, 18, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.706, 16, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Realistic deep-set human eyes (spaced naturally at ±42px = ±29.5° across front face)
    for (const side of [-1, 1]) {
      const ex = cx + side * 42;
      const ey = size * 0.455;

      // Deep orbital eye-socket shading (creates strong 3D depth under brow)
      const orb = ctx.createRadialGradient(ex, ey - 3, 6, ex, ey - 2, 26);
      orb.addColorStop(0, 'rgba(54, 28, 18, 0.54)');
      orb.addColorStop(0.65, 'rgba(72, 40, 26, 0.32)');
      orb.addColorStop(1, 'rgba(72, 40, 26, 0)');
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.ellipse(ex, ey - 2, 27, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Natural warm sclera (slightly almond-shaped human eye)
      ctx.fillStyle = '#e7dfd6';
      ctx.beginPath();
      ctx.ellipse(ex, ey, 16.5, 6.8, side * -0.06, 0, Math.PI * 2);
      ctx.fill();

      // Detailed iris with darker limbal ring
      ctx.fillStyle = '#1d1510';
      ctx.beginPath();
      ctx.arc(ex, ey, 6.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.iris;
      ctx.beginPath();
      ctx.arc(ex, ey, 5.6, 0, Math.PI * 2);
      ctx.fill();

      // Pupil + subtle corneal catchlight
      ctx.fillStyle = '#090808';
      ctx.beginPath();
      ctx.arc(ex, ey, 3.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.beginPath();
      ctx.arc(ex + 2.0, ey - 1.8, 1.4, 0, Math.PI * 2);
      ctx.fill();

      // Thick dark upper lash line & eyelid crease
      ctx.strokeStyle = 'rgba(24, 14, 10, 0.92)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(ex, ey - 0.8, 17, 7.0, side * -0.06, Math.PI * 1.06, Math.PI * 1.94);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(64, 34, 22, 0.52)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(ex, ey - 4.5, 16.5, 6.2, side * -0.06, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();

      // Subtle lower lash line
      ctx.strokeStyle = 'rgba(72, 42, 30, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(ex, ey + 1.0, 15, 6.0, side * -0.06, Math.PI * 0.14, Math.PI * 0.86);
      ctx.stroke();

      // Sculpted focused military eyebrows
      ctx.strokeStyle = pal.hair;
      ctx.lineWidth = 6.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 17, ey - 12.5);
      ctx.quadraticCurveTo(ex + side * 2, ey - 18.5, ex + side * 19, ey - 14.5);
      ctx.stroke();
    }

    // Glabella (subtle focused furrow between eyebrows)
    ctx.strokeStyle = 'rgba(68, 38, 24, 0.42)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx - 5, size * 0.405);
    ctx.lineTo(cx - 4, size * 0.435);
    ctx.moveTo(cx + 5, size * 0.405);
    ctx.lineTo(cx + 4, size * 0.435);
    ctx.stroke();
  });

  // Cropped military haircut across crown, sideburns, temples, and nape
  ctx.fillStyle = pal.hair;
  ctx.fillRect(0, 0, size, size * 0.27);
  ctx.beginPath();
  ctx.moveTo(size * 0.175, size * 0.25);
  ctx.lineTo(size * 0.825, size * 0.25);
  ctx.lineTo(size * 0.825, size * 0.72);
  ctx.quadraticCurveTo(size * 0.5, size * 0.80, size * 0.175, size * 0.72);
  ctx.closePath();
  ctx.fill();

  // Subtle hair strand highlights
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 72; i++) {
    const hx = (i / 72) * size;
    ctx.beginPath();
    ctx.moveTo(hx, 0);
    ctx.lineTo(hx + ((i % 3) - 1) * 4, size * 0.29);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pure proportion helper for unit testing anatomical realism metrics.
 */
export function measureGeometryBounds(geo: THREE.BufferGeometry): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
} {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  return {
    minX: bb.min.x,
    maxX: bb.max.x,
    minY: bb.min.y,
    maxY: bb.max.y,
    minZ: bb.min.z,
    maxZ: bb.max.z,
    width: bb.max.x - bb.min.x,
    height: bb.max.y - bb.min.y,
    depth: bb.max.z - bb.min.z,
  };
}
