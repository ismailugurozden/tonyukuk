import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  uniform,
  uv,
  vec3,
  normalWorld,
} from 'three/tsl';

export interface MaterialLibrary {
  sandstoneWall: THREE.MeshStandardNodeMaterial;
  sandstoneFloor: THREE.MeshStandardNodeMaterial;
  obsidianMetal: THREE.MeshPhysicalNodeMaterial;
  brushedBronze: THREE.MeshStandardNodeMaterial;
  steelGrating: THREE.MeshStandardNodeMaterial;
  woodCrate: THREE.MeshStandardNodeMaterial;
  snowSteppe: THREE.MeshStandardNodeMaterial;
  darkConcrete: THREE.MeshStandardNodeMaterial;
  turquoiseEmissive: THREE.MeshStandardNodeMaterial;
  bronzeEmissive: THREE.MeshStandardNodeMaterial;
  crimsonEmissive: THREE.MeshStandardNodeMaterial;
  glassTinted: THREE.MeshPhysicalNodeMaterial;
  waterSurface: THREE.MeshPhysicalNodeMaterial;
  contactShadow: THREE.MeshBasicNodeMaterial;
  gunBody: THREE.MeshPhysicalNodeMaterial;
  gunBarrel: THREE.MeshPhysicalNodeMaterial;
  gunPolymer: THREE.MeshStandardNodeMaterial;
  tacticalFabric: THREE.MeshPhysicalNodeMaterial;
  gloveLeather: THREE.MeshPhysicalNodeMaterial;
  skinSubsurface: THREE.MeshPhysicalNodeMaterial;
  sandbagCloth: THREE.MeshStandardNodeMaterial;
  brassMetal: THREE.MeshStandardNodeMaterial;
  opticLens: THREE.MeshPhysicalNodeMaterial;
  pineBark: THREE.MeshStandardNodeMaterial;
  pineNeedles: THREE.MeshStandardNodeMaterial;
  pineBough: THREE.MeshStandardNodeMaterial;
  pineBoughSnow: THREE.MeshStandardNodeMaterial;
  mountainRock: THREE.MeshStandardNodeMaterial;
  bannerCloth: THREE.MeshPhysicalNodeMaterial;
  canopyCloth: THREE.MeshPhysicalNodeMaterial;
  rockBoulder: THREE.MeshStandardNodeMaterial;
  rubberTire: THREE.MeshStandardNodeMaterial;
  ceilingLightEmissive: THREE.MeshStandardNodeMaterial;
  containerRust: THREE.MeshStandardNodeMaterial;
  containerNavy: THREE.MeshStandardNodeMaterial;
  windTimeUniform: { value: number };
  sharedMaterials: Set<THREE.Material>;
  disposeAll: () => void;
}

// Real photographic PBR sources are imported so Vite fingerprints them and emits them
// under `assets/` with the correct base path. Root-relative "/src/assets/..." URLs used
// to depend on a custom copy plugin that shipped them unhashed and therefore uncacheable.
import citadelStoneUrl from '../assets/images/tex_citadel_stone_1796981922349.jpg';
import courtyardFlagstoneUrl from '../assets/images/tex_courtyard_flagstone_1796981923365.jpg';
import steppeTundraUrl from '../assets/images/tex_steppe_tundra_1796981922922.jpg';
import industrialSteelUrl from '../assets/images/tex_industrial_steel_1796981924575.jpg';
import tacticalWoodUrl from '../assets/images/tex_tactical_wood_1796981926291.jpg';

const PHOTO_URLS = {
  citadelStone: citadelStoneUrl,
  courtyardFlagstone: courtyardFlagstoneUrl,
  steppeTundra: steppeTundraUrl,
  industrialSteel: industrialSteelUrl,
  tacticalWood: tacticalWoodUrl,
} as const;

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  maxAniso = 4,
  clampEdge = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an organic multi-needle conifer pine bough frond with alpha transparency
 * (eliminating blocky geometric cone trees).
 */
function createPineBoughTexture(snowDusted: boolean, maxAniso: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      // Central woody branch stem
      ctx.strokeStyle = '#3c2b1e';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.96);
      ctx.quadraticCurveTo(s * 0.52, s * 0.5, s * 0.5, s * 0.06);
      ctx.stroke();

      // Secondary lateral shoots + hundreds of feathery pine needles
      for (let tier = 0; tier < 14; tier++) {
        const t = tier / 13; // 0 = bottom wide, 1 = tip narrow
        const y = s * (0.9 - t * 0.78);
        const spread = s * (0.44 * (1 - t * 0.78) + 0.05);

        for (const side of [-1, 1]) {
          // Woody sub-twig
          ctx.strokeStyle = '#433022';
          ctx.lineWidth = Math.max(1.5, 4 * (1 - t * 0.6));
          ctx.beginPath();
          ctx.moveTo(s * 0.5, y);
          const tipX = s * 0.5 + side * spread;
          const tipY = y - spread * 0.32;
          ctx.lineTo(tipX, tipY);
          ctx.stroke();

          // Clustered evergreen needles radiating off each twig
          const needleCount = Math.round(14 + (1 - t) * 18);
          for (let n = 0; n < needleCount; n++) {
            const nt = n / needleCount;
            const bx = s * 0.5 + (tipX - s * 0.5) * nt;
            const by = y + (tipY - y) * nt;
            const angle =
              (side > 0 ? -0.35 : Math.PI + 0.35) +
              ((n % 2 === 0 ? 1 : -1) * (0.42 + ((n * 19 + tier * 7) % 35) / 100));
            const len = (14 + ((n * 13 + tier * 11) % 14)) * (1 - t * 0.35);

            const shade = ((n * 29 + tier * 17) % 24) - 12;
            const r = Math.max(18, 34 + shade);
            const g = Math.max(36, 62 + shade);
            const b = Math.max(24, 42 + shade);
            ctx.strokeStyle = `rgb(${r},${g},${b})`;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(angle) * len, by + Math.sin(angle) * len);
            ctx.stroke();

            // Natural alpine frost/snow flecks on outer needle tips
            if (snowDusted && (n + tier) % 3 === 0 && nt > 0.35) {
              ctx.strokeStyle = 'rgba(220, 232, 240, 0.72)';
              ctx.lineWidth = 2.0;
              ctx.beginPath();
              ctx.moveTo(bx + Math.cos(angle) * len * 0.55, by + Math.sin(angle) * len * 0.55);
              ctx.lineTo(bx + Math.cos(angle) * len, by + Math.sin(angle) * len);
              ctx.stroke();
            }
          }
        }
      }
    },
    true,
    1,
    1,
    maxAniso,
    true
  );
}

/**
 * Computes a real tangent-space Sobel normal map and luminance-calibrated roughness map
 * from a loaded photographic albedo image so directional sunlight catches mortar lines,
 * stone fissures, steel rivets, snow drifts, and wood grain naturally.
 */
function deriveNormalAndRoughnessMaps(
  img: HTMLImageElement,
  strength: number,
  minRough: number,
  maxRough: number,
  repeatX: number,
  repeatY: number,
  maxAniso: number
): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = size;
  srcCanvas.height = size;
  const srcCtx = srcCanvas.getContext('2d')!;
  srcCtx.drawImage(img, 0, 0, size, size);
  const srcData = srcCtx.getImageData(0, 0, size, size).data;

  const h = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const r = srcData[i * 4];
    const g = srcData[i * 4 + 1];
    const b = srcData[i * 4 + 2];
    h[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  const normCanvas = document.createElement('canvas');
  normCanvas.width = size;
  normCanvas.height = size;
  const normCtx = normCanvas.getContext('2d')!;
  const normImg = normCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return h[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const c = sample(x, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      normImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normImg.data[idx + 3] = 255;

      const roughVal = Math.round((maxRough - c * (maxRough - minRough)) * 255);
      roughImg.data[idx] = roughVal;
      roughImg.data[idx + 1] = roughVal;
      roughImg.data[idx + 2] = roughVal;
      roughImg.data[idx + 3] = 255;
    }
  }

  normCtx.putImageData(normImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(normCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repeatX, repeatY);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = Math.min(8, maxAniso);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = Math.min(8, maxAniso);
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Pure TSL node-based multi-frequency 3D wind cloth displacement
 * so banners and bazaar canopies ripple organically in both WebGPU & WebGL2 fallback
 * while staying pinned along their top rod (uv.y == 1.0).
 */
const _floatUniformProto = (v = 0) => uniform(v);
type FloatUniformNode = ReturnType<typeof _floatUniformProto>;

function applyWindClothNode(
  mat: THREE.MeshPhysicalNodeMaterial,
  windTime: FloatUniformNode,
  amplitude: number
): void {
  const pinWeight = clamp(float(1.0).sub(uv().y), 0.0, 1.0);
  const pinSq = pinWeight.mul(pinWeight);
  const w1 = sin(
    positionLocal.y.mul(2.6).add(positionLocal.x.mul(1.9)).add(windTime.mul(2.6))
  ).mul(amplitude);
  const w2 = cos(
    positionLocal.y.mul(5.2).sub(windTime.mul(4.1)).add(positionLocal.x.mul(3.1))
  ).mul(amplitude * 0.42);
  const dx = sin(positionLocal.y.mul(1.8).add(windTime.mul(1.9)))
    .mul(amplitude * 0.35)
    .mul(pinWeight);
  const dz = w1.add(w2).mul(pinSq);
  mat.positionNode = positionLocal.add(vec3(dx, float(0.0), dz));
}

/**
 * Pure TSL node-based foliage wind gust displacement for conifer pine boughs
 * (Ghost of Tsushima atmospheric wind waves sweeping across tree canopies).
 */
function applyFoliageWindNode(
  mat: THREE.MeshStandardNodeMaterial,
  windTime: FloatUniformNode,
  amplitude: number
): void {
  const tipWeight = clamp(uv().y, 0.0, 1.0);
  const gustPhase = positionWorld.x
    .mul(0.14)
    .add(positionWorld.z.mul(0.11))
    .add(windTime.mul(1.9));
  const swayX = sin(gustPhase)
    .add(cos(gustPhase.mul(2.15).add(positionLocal.y.mul(3.2))).mul(0.38))
    .mul(amplitude)
    .mul(tipWeight);
  const swayZ = cos(gustPhase.mul(0.85).add(0.6))
    .mul(amplitude * 0.65)
    .mul(tipWeight);
  mat.positionNode = positionLocal.add(vec3(swayX, float(0.0), swayZ));
}

/**
 * Pure TSL animated water ripple & Fresnel sky sheen for courtyard basins and pools.
 */
function applyWaterRippleNode(
  mat: THREE.MeshPhysicalNodeMaterial,
  windTime: FloatUniformNode
): void {
  const wA = sin(positionWorld.x.mul(1.8).add(windTime.mul(2.4))).mul(0.025);
  const wB = cos(positionWorld.z.mul(2.3).sub(windTime.mul(1.95))).mul(0.022);
  const wC = sin(positionWorld.x.add(positionWorld.z).mul(3.1).add(windTime.mul(3.2))).mul(0.014);
  const waveY = wA.add(wB).add(wC);
  mat.positionNode = positionLocal.add(vec3(float(0.0), waveY, float(0.0)));

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const nDotV = clamp(dot(normalize(normalWorld), viewDir), 0.0, 1.0);
  const fresnel = pow(float(1.0).sub(nDotV), 3.0);
  const shimmer = clamp(waveY.mul(14.0).add(0.5), 0.0, 1.0);
  mat.emissiveNode = color(0x4b8aa6).mul(fresnel.mul(0.32).add(shimmer.mul(0.06)));
}

export function createMaterialLibrary(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  onAssetReady?: () => void
): MaterialLibrary {
  const maxAniso = isSoftwareGl ? 1 : Math.max(1, Math.min(8, maxAnisotropy));
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const windTimeUniform = uniform(0);

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- Micro-detail procedural maps for weapons, woven cloth, banners, bark, pine fronds ---
  const brushedMetalBump = trackTex(
    makeCanvasTexture(
      256,
      (ctx, s) => {
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y++) {
          const v = 114 + ((y * 37) % 28);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(0, y, s, 1);
        }
        for (let i = 0; i < 420; i++) {
          const x = (i * 83) % s;
          const y = (i * 149) % s;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.09)';
          ctx.fillRect(x, y, 24, 1);
        }
      },
      false,
      2,
      2,
      maxAniso
    )
  );

  const polymerStippleBump = trackTex(
    makeCanvasTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 2) {
          for (let x = 0; x < s; x += 2) {
            const hash = ((x * 31 + y * 57) ^ (x * 13)) & 31;
            const v = 104 + hash * 1.5;
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(x, y, 2, 2);
          }
        }
      },
      false,
      4,
      4,
      maxAniso
    )
  );

  const fabricWeaveTex = trackTex(
    makeCanvasTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#393f38';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 4) {
          for (let x = 0; x < s; x += 4) {
            const alt = ((x + y) / 4) % 2 === 0;
            ctx.fillStyle = alt ? '#434a41' : '#313731';
            ctx.fillRect(x, y, 3, 3);
          }
        }
      },
      true,
      6,
      6,
      maxAniso
    )
  );

  const sandbagTex = trackTex(
    makeCanvasTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#9c8c72';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 3) {
          ctx.fillStyle = y % 6 === 0 ? 'rgba(65,55,40,0.18)' : 'rgba(225,210,185,0.12)';
          ctx.fillRect(0, y, s, 1);
        }
        for (let x = 0; x < s; x += 3) {
          ctx.fillStyle = x % 6 === 0 ? 'rgba(65,55,40,0.14)' : 'rgba(225,210,185,0.08)';
          ctx.fillRect(x, 0, 1, s);
        }
      },
      true,
      3,
      2,
      maxAniso
    )
  );

  const pineBarkTex = trackTex(
    makeCanvasTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#3f2e22';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 65; i++) {
          const x = (i * 19) % s;
          const w = 3 + (i % 6);
          ctx.fillStyle = i % 2 === 0 ? '#2b1e16' : '#533d2e';
          ctx.fillRect(x, 0, w, s);
        }
      },
      true,
      1,
      3,
      maxAniso
    )
  );

  const bannerTex = trackTex(
    makeCanvasTexture(
      256,
      (ctx, s) => {
        // Weathered Anatolian/Göktürk deep teal-obsidian & burnished bronze war-banner tapestry
        ctx.fillStyle = '#1b2b30';
        ctx.fillRect(0, 0, s, s);
        // Woven cloth horizontal grain
        for (let y = 0; y < s; y += 3) {
          ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.04)';
          ctx.fillRect(0, y, s, 1);
        }
        // Burnished gold-bronze geometric border
        ctx.strokeStyle = '#b9833a';
        ctx.lineWidth = 10;
        ctx.strokeRect(16, 16, s - 32, s - 32);
        // Inner Göktürk diamond emblem
        ctx.strokeStyle = '#37a99b';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(s / 2, 48);
        ctx.lineTo(s - 56, s / 2);
        ctx.lineTo(s / 2, s - 48);
        ctx.lineTo(56, s / 2);
        ctx.closePath();
        ctx.stroke();
        // Central spear motif
        ctx.fillStyle = '#c99346';
        ctx.fillRect(s / 2 - 5, 68, 10, s - 136);
      },
      true,
      1,
      1,
      maxAniso,
      true
    )
  );

  const canopyTex = trackTex(
    makeCanvasTexture(
      256,
      (ctx, s) => {
        ctx.fillStyle = '#a48d6d';
        ctx.fillRect(0, 0, s, s);
        // Sun-bleached woven bazaar awning stripes
        for (let x = 0; x < s; x += 32) {
          ctx.fillStyle = (x / 32) % 2 === 0 ? '#8c442d' : '#b8a182';
          ctx.fillRect(x, 0, 32, s);
        }
        for (let y = 0; y < s; y += 4) {
          ctx.fillStyle = 'rgba(20,14,10,0.08)';
          ctx.fillRect(0, y, s, 1);
        }
      },
      true,
      2,
      1,
      maxAniso
    )
  );

  const pineBoughTex = trackTex(createPineBoughTexture(false, maxAniso));
  const pineBoughSnowTex = trackTex(createPineBoughTexture(true, maxAniso));

  const shadowTex = trackTex(
    makeCanvasTexture(
      128,
      (ctx, s) => {
        const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
        g.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
        g.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      },
      true,
      1,
      1,
      1
    )
  );

  // --- Base Node Materials (upgraded asynchronously with loaded photorealistic maps) ---
  const sandstoneWall = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.03,
    })
  );

  const sandstoneFloor = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.04,
    })
  );

  const snowSteppe = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.03,
    })
  );

  const steelGrating = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.72,
    })
  );

  const woodCrate = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.06,
    })
  );

  const darkConcrete = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x7b838c,
      roughness: 0.88,
      metalness: 0.08,
    })
  );

  const rockBoulder = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x6f7375,
      roughness: 0.94,
      metalness: 0.04,
    })
  );

  // Stratified photogrammetric mountain rock (blends geological vertex colors with real stone normal/roughness)
  const mountainRock = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    })
  );

  // Physical anodized obsidian armor/structural metal
  const obsidianMetal = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x2b333d,
      bumpMap: brushedMetalBump,
      bumpScale: 0.02,
      roughness: 0.4,
      metalness: 0.78,
      clearcoat: 0.22,
      clearcoatRoughness: 0.36,
    })
  );

  const brushedBronze = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xb6813c,
      bumpMap: brushedMetalBump,
      bumpScale: 0.015,
      roughness: 0.34,
      metalness: 0.84,
    })
  );

  const brassMetal = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xd4ad52,
      bumpMap: brushedMetalBump,
      bumpScale: 0.01,
      roughness: 0.28,
      metalness: 0.9,
    })
  );

  const turquoiseEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x2dd4bf,
      emissive: 0x2dd4bf,
      emissiveIntensity: 1.5,
      roughness: 0.22,
      metalness: 0.15,
    })
  );

  const bronzeEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
      roughness: 0.25,
      metalness: 0.2,
    })
  );

  const crimsonEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.55,
      roughness: 0.25,
      metalness: 0.2,
    })
  );

  const ceilingLightEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf0f6ff,
      emissive: 0xdceeff,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.05,
    })
  );

  const glassTinted = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x2a4556,
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.52,
      transparent: true,
      opacity: 0.48,
    })
  );

  const opticLens = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x3b8ea5,
      emissive: 0x0b2530,
      emissiveIntensity: 0.35,
      roughness: 0.04,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.54,
      transparent: true,
      opacity: 0.34,
    })
  );

  const waterSurface = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x16394c,
      roughness: 0.09,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.333,
    })
  );
  applyWaterRippleNode(waterSurface, windTimeUniform);

  const contactShadow = trackMat(
    new THREE.MeshBasicNodeMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    })
  );

  // Physical firearm node materials (machined gunmetal clearcoat, cold-forged barrel, stippled polymer)
  const gunBody = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x242a32,
      bumpMap: brushedMetalBump,
      bumpScale: 0.008,
      roughness: 0.36,
      metalness: 0.82,
      clearcoat: 0.28,
      clearcoatRoughness: 0.34,
    })
  );

  const gunBarrel = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x3e4754,
      bumpMap: brushedMetalBump,
      bumpScale: 0.006,
      roughness: 0.24,
      metalness: 0.92,
      clearcoat: 0.32,
      clearcoatRoughness: 0.22,
    })
  );

  const gunPolymer = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x181c21,
      bumpMap: polymerStippleBump,
      bumpScale: 0.012,
      roughness: 0.78,
      metalness: 0.12,
    })
  );

  // Physical woven BDU cloth with realistic grazing-angle micro-fiber sheen
  const tacticalFabric = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x4b534a,
      map: fabricWeaveTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.014,
      roughness: 0.88,
      metalness: 0.02,
      sheen: 0.55,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0x98a496),
    })
  );

  const gloveLeather = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x242220,
      bumpMap: polymerStippleBump,
      bumpScale: 0.015,
      roughness: 0.68,
      metalness: 0.06,
      clearcoat: 0.14,
      clearcoatRoughness: 0.52,
      sheen: 0.22,
    })
  );

  // TSL Subsurface Scattering skin material for exposed operator face bridge/neck
  const skinSubsurface = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xb98d70,
      roughness: 0.62,
      metalness: 0.0,
      sheen: 0.55,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color(0xff9a76),
    })
  );
  {
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const nDotV = clamp(dot(normalize(normalWorld), viewDir), 0.0, 1.0);
    const rimScatter = pow(float(1.0).sub(nDotV), 2.4);
    skinSubsurface.emissiveNode = color(0xd96b4a).mul(rimScatter.mul(0.28));
  }

  const sandbagCloth = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xd9cbb4,
      map: sandbagTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.022,
      roughness: 0.94,
      metalness: 0.02,
    })
  );

  const pineBark = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: pineBarkTex,
      roughness: 0.94,
      metalness: 0.02,
    })
  );

  const pineNeedles = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x263b2b,
      bumpMap: polymerStippleBump,
      bumpScale: 0.03,
      roughness: 0.92,
      metalness: 0.02,
    })
  );

  const pineBough = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: pineBoughTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.02,
    })
  );
  applyFoliageWindNode(pineBough, windTimeUniform, 0.14);

  const pineBoughSnow = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: pineBoughSnowTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.02,
    })
  );
  applyFoliageWindNode(pineBoughSnow, windTimeUniform, 0.12);

  // Real-Time TSL Wind-Simulated Banner & Bazaar Canopy Cloths
  const bannerCloth = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xffffff,
      map: bannerTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.012,
      roughness: 0.86,
      metalness: 0.04,
      sheen: 0.72,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color(0xdcb47c),
      side: THREE.DoubleSide,
    })
  );
  applyWindClothNode(bannerCloth, windTimeUniform, 0.24);

  const canopyCloth = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xffffff,
      map: canopyTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.015,
      roughness: 0.9,
      metalness: 0.02,
      sheen: 0.65,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color(0xe6cfb0),
      side: THREE.DoubleSide,
    })
  );
  applyWindClothNode(canopyCloth, windTimeUniform, 0.14);

  const rubberTire = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x191b1e,
      bumpMap: polymerStippleBump,
      bumpScale: 0.025,
      roughness: 0.88,
      metalness: 0.06,
    })
  );

  const containerRust = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xb36c3e,
      roughness: 0.62,
      metalness: 0.52,
    })
  );

  const containerNavy = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x455a6e,
      roughness: 0.56,
      metalness: 0.58,
    })
  );

  // --- Load the 5 Photorealistic PBR Albedo Textures & Auto-Derive Sobel Normals + Roughness ---
  const manager = new THREE.LoadingManager(() => {
    onAssetReady?.();
  });
  const loader = new THREE.TextureLoader(manager);

  const bindPhotoPbr = (
    url: string,
    targets: Array<{
      mat: THREE.MeshStandardNodeMaterial;
      repeatX: number;
      repeatY: number;
      normalScale: number;
      sobelStrength: number;
      minRough: number;
      maxRough: number;
      skipAlbedo?: boolean;
    }>
  ) => {
    loader.load(
      url,
      (baseTex) => {
        const img = baseTex.image as HTMLImageElement;
        // Derive Sobel normal/roughness once per distinct tuning profile rather than once
        // per image. Every target used to receive targets[0]'s parameters, so the stone,
        // boulder and mountain profiles below were silently ignored. Grouping by profile
        // keeps the "avoid redundant 256x256 pixel passes" intent while honouring each
        // material's own sobelStrength/minRough/maxRough.
        const derivedByProfile = new Map<
          string,
          ReturnType<typeof deriveNormalAndRoughnessMaps> | null
        >();
        const deriveFor = (cfg: (typeof targets)[number]) => {
          // Tiling is applied per material via `repeat.set` afterwards, so it must not take
        // part in the cache key - that would rerun the pixel pass for identical tuning.
        const key = `${cfg.sobelStrength}|${cfg.minRough}|${cfg.maxRough}`;
          if (!derivedByProfile.has(key)) {
            derivedByProfile.set(
              key,
              img && img.width > 0
                ? deriveNormalAndRoughnessMaps(
                    img,
                    cfg.sobelStrength,
                    cfg.minRough,
                    cfg.maxRough,
                    cfg.repeatX,
                    cfg.repeatY,
                    maxAniso
                  )
                : null
            );
          }
          return derivedByProfile.get(key) ?? null;
        };

        targets.forEach((cfg, idx) => {
          const derivedBase = deriveFor(cfg);
          if (!cfg.skipAlbedo) {
            const albedo = idx === 0 ? baseTex : baseTex.clone();
            albedo.wrapS = THREE.RepeatWrapping;
            albedo.wrapT = THREE.RepeatWrapping;
            albedo.repeat.set(cfg.repeatX, cfg.repeatY);
            albedo.colorSpace = THREE.SRGBColorSpace;
            albedo.anisotropy = Math.min(8, maxAniso);
            albedo.needsUpdate = true;
            trackTex(albedo);
            cfg.mat.map = albedo;
          }

          if (derivedBase) {
            const normalMap = idx === 0 ? derivedBase.normalMap : derivedBase.normalMap.clone();
            normalMap.wrapS = THREE.RepeatWrapping;
            normalMap.wrapT = THREE.RepeatWrapping;
            normalMap.repeat.set(cfg.repeatX, cfg.repeatY);
            normalMap.colorSpace = THREE.NoColorSpace;
            normalMap.anisotropy = Math.min(8, maxAniso);
            normalMap.needsUpdate = true;

            const roughnessMap =
              idx === 0 ? derivedBase.roughnessMap : derivedBase.roughnessMap.clone();
            roughnessMap.wrapS = THREE.RepeatWrapping;
            roughnessMap.wrapT = THREE.RepeatWrapping;
            roughnessMap.repeat.set(cfg.repeatX, cfg.repeatY);
            roughnessMap.colorSpace = THREE.NoColorSpace;
            roughnessMap.anisotropy = Math.min(8, maxAniso);
            roughnessMap.needsUpdate = true;

            trackTex(normalMap);
            trackTex(roughnessMap);
            cfg.mat.normalMap = normalMap;
            cfg.mat.normalScale = new THREE.Vector2(cfg.normalScale, cfg.normalScale);
            cfg.mat.roughnessMap = roughnessMap;
            cfg.mat.roughness = 1.0;
          }
          cfg.mat.needsUpdate = true;
        });
        onAssetReady?.();
      },
      undefined,
      () => {
        // Keep base colors cleanly if an image fails to load
      }
    );
  };

  bindPhotoPbr(PHOTO_URLS.citadelStone, [
    {
      mat: sandstoneWall,
      repeatX: 2,
      repeatY: 1.5,
      normalScale: 1.15,
      sobelStrength: 3.4,
      minRough: 0.72,
      maxRough: 0.96,
    },
    {
      mat: darkConcrete,
      repeatX: 3,
      repeatY: 2,
      normalScale: 0.85,
      sobelStrength: 2.6,
      minRough: 0.76,
      maxRough: 0.95,
    },
    {
      mat: rockBoulder,
      repeatX: 1.5,
      repeatY: 1.5,
      normalScale: 1.35,
      sobelStrength: 4.0,
      minRough: 0.8,
      maxRough: 0.98,
    },
    {
      mat: mountainRock,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.45,
      sobelStrength: 4.2,
      minRough: 0.82,
      maxRough: 0.98,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.courtyardFlagstone, [
    {
      mat: sandstoneFloor,
      repeatX: 16,
      repeatY: 16,
      normalScale: 1.1,
      sobelStrength: 3.2,
      minRough: 0.68,
      maxRough: 0.95,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.steppeTundra, [
    {
      mat: snowSteppe,
      repeatX: 28,
      repeatY: 28,
      normalScale: 1.0,
      sobelStrength: 2.8,
      minRough: 0.62,
      maxRough: 0.95,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.industrialSteel, [
    {
      mat: steelGrating,
      repeatX: 14,
      repeatY: 14,
      normalScale: 0.95,
      sobelStrength: 3.0,
      minRough: 0.34,
      maxRough: 0.72,
    },
    {
      mat: containerRust,
      repeatX: 2.5,
      repeatY: 1.2,
      normalScale: 1.15,
      sobelStrength: 3.4,
      minRough: 0.52,
      maxRough: 0.88,
    },
    {
      mat: containerNavy,
      repeatX: 2.5,
      repeatY: 1.2,
      normalScale: 1.15,
      sobelStrength: 3.4,
      minRough: 0.48,
      maxRough: 0.84,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.tacticalWood, [
    {
      mat: woodCrate,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.05,
      sobelStrength: 3.2,
      minRough: 0.66,
      maxRough: 0.94,
    },
  ]);

  return {
    sandstoneWall,
    sandstoneFloor,
    obsidianMetal,
    brushedBronze,
    steelGrating,
    woodCrate,
    snowSteppe,
    darkConcrete,
    turquoiseEmissive,
    bronzeEmissive,
    crimsonEmissive,
    glassTinted,
    waterSurface,
    contactShadow,
    gunBody,
    gunBarrel,
    gunPolymer,
    tacticalFabric,
    gloveLeather,
    skinSubsurface,
    sandbagCloth,
    brassMetal,
    opticLens,
    pineBark,
    pineNeedles,
    pineBough,
    pineBoughSnow,
    mountainRock,
    bannerCloth,
    canopyCloth,
    rockBoulder,
    rubberTire,
    ceilingLightEmissive,
    containerRust,
    containerNavy,
    windTimeUniform,
    sharedMaterials: new Set<THREE.Material>(materials),
    disposeAll: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
