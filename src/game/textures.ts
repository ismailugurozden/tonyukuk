import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  mix,
  normalize,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import { createWeaponSkinMaterialSet, type WeaponSkinMaterialSet } from './skinMaterials';
import type { WeaponSkinId } from './weaponSkins';
import { createHumanSkinTexture } from './humanAnatomy';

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
  warmLanternEmissive: THREE.MeshStandardNodeMaterial;
  glassTinted: THREE.MeshPhysicalNodeMaterial;
  waterSurface: THREE.MeshPhysicalNodeMaterial;
  contactShadow: THREE.MeshBasicNodeMaterial;
  gunBody: THREE.MeshPhysicalNodeMaterial;
  gunFde: THREE.MeshPhysicalNodeMaterial;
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
  steppeGrass: THREE.MeshStandardNodeMaterial;
  steppeGrassSnow: THREE.MeshStandardNodeMaterial;
  mountainRock: THREE.MeshStandardNodeMaterial;
  bannerCloth: THREE.MeshPhysicalNodeMaterial;
  canopyCloth: THREE.MeshPhysicalNodeMaterial;
  rockBoulder: THREE.MeshStandardNodeMaterial;
  rubberTire: THREE.MeshStandardNodeMaterial;
  ceilingLightEmissive: THREE.MeshStandardNodeMaterial;
  containerRust: THREE.MeshStandardNodeMaterial;
  containerNavy: THREE.MeshStandardNodeMaterial;
  fabricWeaveTex: THREE.CanvasTexture;
  polymerStippleBump: THREE.CanvasTexture;
  windTimeUniform: { value: number };
  getWeaponSkinMaterials?: (skinId: WeaponSkinId) => WeaponSkinMaterialSet;
  sharedMaterials: Set<THREE.Material>;
  sharedTextures?: Set<THREE.Texture>;
  disposeAll: () => void;
}

// Real photographic PBR sources (1024x1024 WebP, Vite-fingerprinted for caching)
import citadelStoneUrl from '../assets/images/tex_citadel_stone_1796981922349.webp';
import courtyardFlagstoneUrl from '../assets/images/tex_courtyard_flagstone_1796981923365.webp';
import steppeTundraUrl from '../assets/images/tex_steppe_tundra_1796981922922.webp';
import industrialSteelUrl from '../assets/images/tex_industrial_steel_1796981924575.webp';
import tacticalWoodUrl from '../assets/images/tex_tactical_wood_1796981926291.webp';
import corrugatedContainerUrl from '../assets/images/tex_corrugated_container_1797261119531.webp';
import bunkerConcreteUrl from '../assets/images/tex_bunker_concrete_1797261122306.webp';
import gunmetalTacticalUrl from '../assets/images/tex_gunmetal_tactical_1797261121342.webp';
import multicamBduUrl from '../assets/images/tex_multicam_bdu_1797261121355.webp';
import burlapSandbagUrl from '../assets/images/tex_burlap_sandbag_1797261152001.webp';
import coyoteFdeUrl from '../assets/images/tex_coyote_fde_1797261152132.webp';

const PHOTO_URLS = {
  citadelStone: citadelStoneUrl,
  courtyardFlagstone: courtyardFlagstoneUrl,
  steppeTundra: steppeTundraUrl,
  industrialSteel: industrialSteelUrl,
  tacticalWood: tacticalWoodUrl,
  corrugatedContainer: corrugatedContainerUrl,
  bunkerConcrete: bunkerConcreteUrl,
  gunmetalTactical: gunmetalTacticalUrl,
  multicamBdu: multicamBduUrl,
  burlapSandbag: burlapSandbagUrl,
  coyoteFde: coyoteFdeUrl,
} as const;

interface WeatheringProfile {
  dustTint: number;
  macroStrength: number;
  groundAoStrength: number;
  topDustStrength: number;
}

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  maxAniso = 8,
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
 * Generates an organic multi-needle conifer pine bough frond with alpha transparency.
 */
function createPineBoughTexture(snowDusted: boolean, maxAniso: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.strokeStyle = '#3c2b1e';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.96);
      ctx.quadraticCurveTo(s * 0.52, s * 0.5, s * 0.5, s * 0.06);
      ctx.stroke();

      for (let tier = 0; tier < 14; tier++) {
        const t = tier / 13;
        const y = s * (0.9 - t * 0.78);
        const spread = s * (0.44 * (1 - t * 0.78) + 0.05);

        for (const side of [-1, 1]) {
          ctx.strokeStyle = '#433022';
          ctx.lineWidth = Math.max(1.5, 4 * (1 - t * 0.6));
          ctx.beginPath();
          ctx.moveTo(s * 0.5, y);
          const tipX = s * 0.5 + side * spread;
          const tipY = y - spread * 0.32;
          ctx.lineTo(tipX, tipY);
          ctx.stroke();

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
 * Generates an alpha-tested feathered steppe grass & arid scrub tuft texture
 * for grounded micro-foliage clusters along walls, cover edges, and boulders.
 */
function createSteppeGrassTexture(snowDusted: boolean, maxAniso: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      const bladeCount = 34;
      for (let i = 0; i < bladeCount; i++) {
        const t = i / (bladeCount - 1);
        const baseX = s * (0.14 + t * 0.72 + (((i * 37) % 11) - 5) * 0.008);
        const height = s * (0.36 + ((i * 53) % 52) / 100);
        const lean = (t - 0.5) * s * 0.55 + (((i * 29) % 19) - 9) * 3.2;
        const tipX = baseX + lean;
        const tipY = s - height;
        const midX = baseX + lean * 0.42;
        const midY = s - height * 0.58;

        const grad = ctx.createLinearGradient(baseX, s, tipX, tipY);
        if (snowDusted) {
          grad.addColorStop(0, '#3a392f');
          grad.addColorStop(0.55, '#686b59');
          grad.addColorStop(1, i % 2 === 0 ? '#dce6ef' : '#9ca599');
        } else {
          grad.addColorStop(0, '#443a24');
          grad.addColorStop(0.5, i % 3 === 0 ? '#696c3f' : '#857347');
          grad.addColorStop(1, i % 2 === 0 ? '#c2ab74' : '#9c8a56');
        }

        ctx.strokeStyle = grad;
        ctx.lineWidth = 3.2 + (i % 3) * 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(baseX, s);
        ctx.quadraticCurveTo(midX, midY, tipX, tipY);
        ctx.stroke();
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
 * Generates a crisp 512x512 MultiCam / Anatolian Arid Digital Ripstop BDU fabric
 * albedo map so first-person sleeves and enemy uniforms match COD Mobile / PUBG Mobile quality.
 */
function createTacticalCamoTexture(maxAniso: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    (ctx, s) => {
      // Base arid olive-slate ripstop cloth
      ctx.fillStyle = '#474f44';
      ctx.fillRect(0, 0, s, s);

      // Multi-layer organic MultiCam blotches (khaki sand, deep sage, shadowed umber, steppe tan)
      const palettes = ['#5c5a45', '#323830', '#776c52', '#3c453a', '#8c7e62', '#262b26'];
      for (let i = 0; i < 115; i++) {
        const cx = ((i * 197 + 41) % s);
        const cy = ((i * 271 + 83) % s);
        const rx = 24 + ((i * 43) % 62);
        const ry = 14 + ((i * 29) % 38);
        const rot = ((i * 73) % 314) / 100;
        ctx.fillStyle = palettes[i % palettes.length];
        ctx.globalAlpha = 0.78;
        for (const ox of [-s, 0, s]) {
          for (const oy of [-s, 0, s]) {
            ctx.save();
            ctx.translate(cx + ox, cy + oy);
            ctx.rotate(rot);
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      ctx.globalAlpha = 1.0;

      // Ripstop micro-grid reinforcement threads every 8px + fine weave
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      for (let y = 0; y < s; y += 8) {
        ctx.fillRect(0, y, s, 1);
      }
      for (let x = 0; x < s; x += 8) {
        ctx.fillRect(x, 0, 1, s);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      for (let y = 2; y < s; y += 4) {
        ctx.fillRect(0, y, s, 1);
      }
      // Subtle stitched seam creases
      ctx.strokeStyle = 'rgba(20, 22, 18, 0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.25);
      ctx.lineTo(s, s * 0.25);
      ctx.moveTo(0, s * 0.75);
      ctx.lineTo(s, s * 0.75);
      ctx.stroke();
      ctx.setLineDash([]);
    },
    true,
    3,
    3,
    maxAniso
  );
}

/**
 * Generates a 512x512 machined Cerakote firearm metal albedo/patina texture
 * with directional CNC milling grain, subtle edge wear, and micro-scratches.
 */
function createWeaponCerakoteTexture(
  baseHex: string,
  highlightHex: string,
  scratchAlpha: number,
  maxAniso: number
): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);

      // Subtle mottled anodized/Cerakote oil patina
      for (let i = 0; i < 90; i++) {
        const x = (i * 173) % s;
        const y = (i * 229) % s;
        const r = 20 + ((i * 37) % 54);
        const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
        grad.addColorStop(0, i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }

      // Fine horizontal CNC brushed milling lines
      for (let y = 0; y < s; y += 2) {
        const alpha = 0.025 + ((y * 19) % 10) * 0.004;
        ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
        ctx.fillRect(0, y, s, 1);
      }

      // Micro-wear scratches & tactical edge scuffs
      ctx.strokeStyle = highlightHex;
      ctx.globalAlpha = scratchAlpha;
      for (let i = 0; i < 160; i++) {
        const x = (i * 131 + 17) % s;
        const y = (i * 193 + 31) % s;
        const len = 8 + ((i * 23) % 38);
        const ang = (((i * 17) % 20) - 10) * 0.04;
        ctx.lineWidth = i % 5 === 0 ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1.0;

      // Subtle machined panel groove & recessed fastener dimples
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(12, 12, s - 24, s - 24);
    },
    true,
    2,
    2,
    maxAniso
  );
}

/**
 * Computes a high-definition 512x512 tangent-space Sobel normal map and luminance-calibrated
 * roughness map from a loaded photographic WebP albedo image so sunlight catches mortar lines,
 * stone fissures, steel rivets, snow drifts, and wood grain crisply up close.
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
  const size = 512;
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

  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * size;
    const rowC = y * size;
    const rowP = yp * size;

    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = h[rowM + xm];
      const t = h[rowM + x];
      const tr = h[rowM + xp];
      const l = h[rowC + xm];
      const c = h[rowC + x];
      const r = h[rowC + xp];
      const bl = h[rowP + xm];
      const b = h[rowP + x];
      const br = h[rowP + xp];

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (rowC + x) * 4;
      normImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normImg.data[idx + 3] = 255;

      // Micro-cavity contrast keeps recessed seams matte while exposed faces catch crisp sunlight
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
 * Pure TSL node-based multi-frequency world-space macro weathering & ground-contact AO.
 * Breaks up tiled photographic textures across large floors and fortress walls while adding
 * natural dark crevice grounding near y = 0 on vertical architectural walls & props.
 */
function applyWorldWeatheringColorNode(
  baseColorNode: ReturnType<typeof color>,
  profile: WeatheringProfile
) {
  const wp = positionWorld;
  const macroA = sin(wp.x.mul(0.11).add(cos(wp.z.mul(0.095)).mul(1.35))).mul(
    cos(wp.z.mul(0.125).sub(wp.x.mul(0.075)))
  );
  const macroB = sin(wp.x.mul(0.31).sub(wp.z.mul(0.27)).add(wp.y.mul(0.38)));
  const macroNoise = clamp(macroA.mul(0.45).add(macroB.mul(0.22)).add(0.5), 0.0, 1.0);

  // Subtle brightness breakup (±11%) + warm dust / weathered patch tinting
  const shadeMod = float(0.89).add(macroNoise.mul(0.22));
  const dusted = mix(
    baseColorNode.mul(shadeMod),
    color(profile.dustTint).mul(shadeMod),
    macroNoise.mul(profile.macroStrength)
  );

  // Ground-contact ambient occlusion skirt on vertical faces near y = 0..0.75m
  const groundProx = float(1.0).sub(smoothstep(0.0, 0.75, wp.y));
  const verticalMask = clamp(float(1.0).sub(abs(normalWorld.y)), 0.0, 1.0);
  const aoFactor = float(1.0).sub(groundProx.mul(verticalMask).mul(profile.groundAoStrength));

  // Gentle top-surface sun-bleached dust catch on upward ledges
  const topMask = clamp(normalWorld.y, 0.0, 1.0);
  const weathered = mix(
    dusted.mul(aoFactor),
    dusted.mul(aoFactor).add(color(profile.dustTint).mul(0.08)),
    topMask.mul(profile.topDustStrength)
  );

  return weathered;
}

/**
 * Pure TSL subtle grazing-angle machined-metal edge highlight so dark weapons & armor
 * maintain crisp COD Mobile readability even in shadow without washing out.
 */
function applyTacticalEdgeSheen(
  mat: THREE.MeshPhysicalNodeMaterial,
  rimHex: number,
  strength: number
): void {
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const nDotV = clamp(dot(normalize(normalWorld), viewDir), 0.0, 1.0);
  const rim = pow(float(1.0).sub(nDotV), 3.1);
  mat.emissiveNode = color(rimHex).mul(rim.mul(strength));
}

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
  const sharedTextures = new Set<THREE.Texture>();
  const materials: THREE.Material[] = [];
  const windTimeUniform = uniform(0);

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    sharedTextures.add(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- High-Resolution Procedural Micro-Detail PBR Maps (512x512 & 256x256) ---
  const brushedMetalBump = trackTex(
    makeCanvasTexture(
      512,
      (ctx, s) => {
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y++) {
          const v = 112 + ((y * 37) % 32);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(0, y, s, 1);
        }
        for (let i = 0; i < 900; i++) {
          const x = (i * 83) % s;
          const y = (i * 149) % s;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.11)';
          ctx.fillRect(x, y, 36, 1);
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
      256,
      (ctx, s) => {
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 2) {
          for (let x = 0; x < s; x += 2) {
            const hash = ((x * 31 + y * 57) ^ (x * 13)) & 31;
            const v = 98 + hash * 1.85;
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

  const gunmetalAlbedoTex = trackTex(
    createWeaponCerakoteTexture('#272d36', '#7b8796', 0.22, maxAniso)
  );
  const gunFdeAlbedoTex = trackTex(
    createWeaponCerakoteTexture('#7c6648', '#b09976', 0.18, maxAniso)
  );
  const fabricWeaveTex = trackTex(createTacticalCamoTexture(maxAniso));

  const gloveLeatherTex = trackTex(
    makeCanvasTexture(
      256,
      (ctx, s) => {
        // Matte charcoal tactical Kevlar + micro-grain suede leather (zero blocky checker artifacts)
        ctx.fillStyle = '#24262b';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 3) {
          for (let x = 0; x < s; x += 3) {
            const h = ((x * 29 + y * 53) ^ (x * 11)) & 15;
            const v = 30 + h;
            ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
            ctx.fillRect(x, y, 2, 2);
          }
        }
        // Subtle micro-perforation vents & reinforced dark-tan palm stitching
        ctx.fillStyle = 'rgba(10, 12, 16, 0.45)';
        for (let y = 6; y < s; y += 12) {
          for (let x = 6; x < s; x += 12) {
            ctx.fillRect(x, y, 2, 2);
          }
        }
        ctx.strokeStyle = 'rgba(170, 152, 122, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        for (let y = 32; y < s; y += 64) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(s, y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      },
      true,
      2,
      2,
      maxAniso
    )
  );

  const sandbagTex = trackTex(
    makeCanvasTexture(
      256,
      (ctx, s) => {
        ctx.fillStyle = '#a49378';
        ctx.fillRect(0, 0, s, s);
        // Coarse woven hessian burlap threads
        for (let y = 0; y < s; y += 3) {
          ctx.fillStyle = y % 6 === 0 ? 'rgba(58,46,32,0.22)' : 'rgba(235,218,192,0.14)';
          ctx.fillRect(0, y, s, 1);
        }
        for (let x = 0; x < s; x += 3) {
          ctx.fillStyle = x % 6 === 0 ? 'rgba(58,46,32,0.18)' : 'rgba(235,218,192,0.10)';
          ctx.fillRect(x, 0, 1, s);
        }
        // Subtle dirt shading & folded seam shadow
        const grad = ctx.createLinearGradient(0, 0, 0, s);
        grad.addColorStop(0, 'rgba(38,28,18,0.24)');
        grad.addColorStop(0.5, 'rgba(255,244,225,0.06)');
        grad.addColorStop(1, 'rgba(38,28,18,0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, s, s);
      },
      true,
      3,
      2,
      maxAniso
    )
  );

  const pineBarkTex = trackTex(
    makeCanvasTexture(
      256,
      (ctx, s) => {
        ctx.fillStyle = '#3f2e22';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 110; i++) {
          const x = (i * 19) % s;
          const w = 3 + (i % 7);
          ctx.fillStyle = i % 2 === 0 ? '#281c14' : '#58402f';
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
        ctx.fillStyle = '#1b2b30';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 3) {
          ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.04)';
          ctx.fillRect(0, y, s, 1);
        }
        ctx.strokeStyle = '#b9833a';
        ctx.lineWidth = 10;
        ctx.strokeRect(16, 16, s - 32, s - 32);
        ctx.strokeStyle = '#37a99b';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(s / 2, 48);
        ctx.lineTo(s - 56, s / 2);
        ctx.lineTo(s / 2, s - 48);
        ctx.lineTo(56, s / 2);
        ctx.closePath();
        ctx.stroke();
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
  const steppeGrassTex = trackTex(createSteppeGrassTexture(false, maxAniso));
  const steppeGrassSnowTex = trackTex(createSteppeGrassTexture(true, maxAniso));

  const shadowTex = trackTex(
    makeCanvasTexture(
      128,
      (ctx, s) => {
        const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
        g.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
        g.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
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

  // --- Base Node Materials (upgraded asynchronously with 512px Sobel normals + TSL weathering) ---
  const sandstoneWall = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf7efe2,
      roughness: 0.88,
      metalness: 0.03,
    })
  );

  const sandstoneFloor = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf4e8d4,
      roughness: 0.84,
      metalness: 0.05,
    })
  );

  const snowSteppe = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.03,
    })
  );

  const steelGrating = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xaab4be,
      roughness: 0.68,
      metalness: 0.56,
    })
  );

  const woodCrate = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf6ead8,
      roughness: 0.82,
      metalness: 0.06,
    })
  );

  const darkConcrete = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xc2beb6,
      roughness: 0.88,
      metalness: 0.04,
    })
  );

  const rockBoulder = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x7a7975,
      roughness: 0.92,
      metalness: 0.04,
    })
  );

  const mountainRock = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    })
  );

  const obsidianMetal = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x38424f,
      map: gunmetalAlbedoTex,
      bumpMap: brushedMetalBump,
      bumpScale: 0.018,
      roughness: 0.36,
      metalness: 0.78,
      clearcoat: 0.28,
      clearcoatRoughness: 0.32,
    })
  );
  applyTacticalEdgeSheen(obsidianMetal, 0x8fb4d4, 0.1);

  const brushedBronze = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xc28c45,
      bumpMap: brushedMetalBump,
      bumpScale: 0.016,
      roughness: 0.32,
      metalness: 0.85,
    })
  );

  const brassMetal = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xddb458,
      bumpMap: brushedMetalBump,
      bumpScale: 0.012,
      roughness: 0.24,
      metalness: 0.92,
    })
  );

  const turquoiseEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x2dd4bf,
      emissive: 0x2dd4bf,
      emissiveIntensity: 1.65,
      roughness: 0.2,
      metalness: 0.15,
    })
  );

  const bronzeEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.45,
      roughness: 0.24,
      metalness: 0.2,
    })
  );

  const crimsonEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.24,
      metalness: 0.2,
    })
  );

  const warmLanternEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffe4ad,
      emissive: 0xffb347,
      emissiveIntensity: 2.35,
      roughness: 0.18,
      metalness: 0.05,
    })
  );

  const ceilingLightEmissive = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xf0f6ff,
      emissive: 0xdceeff,
      emissiveIntensity: 2.3,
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
      color: 0x64d6ea,
      emissive: 0x0b2530,
      emissiveIntensity: 0.14,
      roughness: 0.03,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.54,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
    })
  );

  const waterSurface = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x16394c,
      roughness: 0.08,
      metalness: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.333,
    })
  );
  applyWaterRippleNode(waterSurface, windTimeUniform);

  const contactShadow = trackMat(
    new THREE.MeshBasicNodeMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );

  // COD Mobile / PUBG Mobile Two-Tone Cerakote Weapon Node Materials (1024px Photo PBR)
  const gunBody = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xd0d8e0,
      map: gunmetalAlbedoTex,
      bumpMap: brushedMetalBump,
      bumpScale: 0.012,
      roughness: 0.42,
      metalness: 0.72,
      clearcoat: 0.24,
      clearcoatRoughness: 0.36,
    })
  );
  applyTacticalEdgeSheen(gunBody, 0x9ab8d4, 0.12);

  const gunFde = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xc2aa86,
      map: gunFdeAlbedoTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.014,
      roughness: 0.62,
      metalness: 0.14,
      clearcoat: 0.1,
      clearcoatRoughness: 0.54,
    })
  );
  applyTacticalEdgeSheen(gunFde, 0xe2c79d, 0.07);

  const gunBarrel = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x5c6776,
      bumpMap: brushedMetalBump,
      bumpScale: 0.008,
      roughness: 0.22,
      metalness: 0.94,
      clearcoat: 0.4,
      clearcoatRoughness: 0.18,
    })
  );
  applyTacticalEdgeSheen(gunBarrel, 0xc7d8ea, 0.16);

  const gunPolymer = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x262c34,
      bumpMap: polymerStippleBump,
      bumpScale: 0.016,
      roughness: 0.72,
      metalness: 0.16,
    })
  );

  // 512px MultiCam Ripstop BDU Cloth with Grazing Micro-Fiber Sheen
  const tacticalFabric = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xffffff,
      map: fabricWeaveTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.018,
      roughness: 0.84,
      metalness: 0.03,
      sheen: 0.62,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0xc2b698),
    })
  );

  const gloveLeather = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0xffffff,
      map: gloveLeatherTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.018,
      roughness: 0.62,
      metalness: 0.08,
      clearcoat: 0.18,
      clearcoatRoughness: 0.48,
      sheen: 0.26,
    })
  );

  const humanSkinTex =
    typeof document !== 'undefined' && typeof document.createElement === 'function'
      ? trackTex(createHumanSkinTexture())
      : undefined;

  // TSL Subsurface Scattering skin material (weathered olive-tan human skin with pores, tendons, and soft rim scatter)
  const skinSubsurface = trackMat(
    new THREE.MeshPhysicalNodeMaterial({
      color: humanSkinTex ? 0xd8b8a2 : 0xa67658,
      map: humanSkinTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.005,
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.2,
      sheenRoughness: 0.86,
      sheenColor: new THREE.Color(0xc98262),
    })
  );
  {
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const nDotV = clamp(dot(normalize(normalWorld), viewDir), 0.0, 1.0);
    const rimScatter = pow(float(1.0).sub(nDotV), 3.0);
    skinSubsurface.emissiveNode = color(0xd1643f).mul(rimScatter.mul(0.075));
  }

  const sandbagCloth = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xe6d8bf,
      map: sandbagTex,
      bumpMap: polymerStippleBump,
      bumpScale: 0.026,
      roughness: 0.92,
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

  const steppeGrass = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: steppeGrassTex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.02,
    })
  );
  applyFoliageWindNode(steppeGrass, windTimeUniform, 0.09);

  const steppeGrassSnow = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: steppeGrassSnowTex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.02,
    })
  );
  applyFoliageWindNode(steppeGrassSnow, windTimeUniform, 0.08);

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
      color: 0x1d2024,
      bumpMap: polymerStippleBump,
      bumpScale: 0.028,
      roughness: 0.86,
      metalness: 0.06,
    })
  );

  const containerRust = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0xe2d8cb,
      roughness: 0.62,
      metalness: 0.48,
    })
  );

  const containerNavy = trackMat(
    new THREE.MeshStandardNodeMaterial({
      color: 0x88a4bd,
      roughness: 0.58,
      metalness: 0.52,
    })
  );

  // --- Load the 11 Photographic WebP PBR Textures & Auto-Derive 512px Normals + TSL Weathering ---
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
      useVertexColor?: boolean;
      weathering?: WeatheringProfile;
    }>
  ) => {
    loader.load(
      url,
      (baseTex) => {
        const img = baseTex.image as HTMLImageElement;
        const derivedByProfile = new Map<
          string,
          ReturnType<typeof deriveNormalAndRoughnessMaps> | null
        >();
        const deriveFor = (cfg: (typeof targets)[number]) => {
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
          let albedoTex: THREE.Texture | null = null;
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
            albedoTex = albedo;
          }

          if (cfg.weathering && albedoTex) {
            const uvCoord =
              cfg.repeatX === 1 && cfg.repeatY === 1
                ? uv()
                : uv().mul(vec2(cfg.repeatX, cfg.repeatY));
            const baseCol = texture(albedoTex, uvCoord).mul(color(cfg.mat.color));
            const withVert = cfg.useVertexColor ? baseCol.mul(vertexColor()) : baseCol;
            cfg.mat.colorNode = applyWorldWeatheringColorNode(
              withVert as unknown as ReturnType<typeof color>,
              cfg.weathering
            );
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
            cfg.mat.bumpMap = null;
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
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.48,
      sobelStrength: 4.3,
      minRough: 0.66,
      maxRough: 0.96,
      weathering: {
        dustTint: 0x876a49,
        macroStrength: 0.26,
        groundAoStrength: 0.44,
        topDustStrength: 0.32,
      },
    },
    {
      mat: rockBoulder,
      repeatX: 1.5,
      repeatY: 1.5,
      normalScale: 1.45,
      sobelStrength: 4.2,
      minRough: 0.78,
      maxRough: 0.98,
      weathering: {
        dustTint: 0x625a4e,
        macroStrength: 0.25,
        groundAoStrength: 0.32,
        topDustStrength: 0.24,
      },
    },
    {
      mat: mountainRock,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.48,
      sobelStrength: 4.2,
      minRough: 0.82,
      maxRough: 0.98,
      useVertexColor: true,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.bunkerConcrete, [
    {
      mat: darkConcrete,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.18,
      sobelStrength: 3.4,
      minRough: 0.68,
      maxRough: 0.94,
      weathering: {
        dustTint: 0x4e5256,
        macroStrength: 0.2,
        groundAoStrength: 0.4,
        topDustStrength: 0.14,
      },
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.courtyardFlagstone, [
    {
      mat: sandstoneFloor,
      repeatX: 18,
      repeatY: 18,
      normalScale: 1.28,
      sobelStrength: 3.6,
      minRough: 0.72,
      maxRough: 0.96,
      weathering: {
        dustTint: 0x9c815f,
        macroStrength: 0.3,
        groundAoStrength: 0.0,
        topDustStrength: 0.14,
      },
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.steppeTundra, [
    {
      mat: snowSteppe,
      repeatX: 28,
      repeatY: 28,
      normalScale: 1.15,
      sobelStrength: 3.1,
      minRough: 0.56,
      maxRough: 0.94,
      weathering: {
        dustTint: 0x8ea3b5,
        macroStrength: 0.2,
        groundAoStrength: 0.0,
        topDustStrength: 0.12,
      },
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.industrialSteel, [
    {
      mat: steelGrating,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.12,
      sobelStrength: 3.4,
      minRough: 0.44,
      maxRough: 0.78,
      weathering: {
        dustTint: 0x45505c,
        macroStrength: 0.22,
        groundAoStrength: 0.28,
        topDustStrength: 0.1,
      },
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.corrugatedContainer, [
    {
      mat: containerRust,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.42,
      sobelStrength: 4.2,
      minRough: 0.48,
      maxRough: 0.88,
      weathering: {
        dustTint: 0x5c3a22,
        macroStrength: 0.22,
        groundAoStrength: 0.38,
        topDustStrength: 0.14,
      },
    },
    {
      mat: containerNavy,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.42,
      sobelStrength: 4.2,
      minRough: 0.46,
      maxRough: 0.86,
      weathering: {
        dustTint: 0x2a3b4c,
        macroStrength: 0.22,
        groundAoStrength: 0.38,
        topDustStrength: 0.14,
      },
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.tacticalWood, [
    {
      mat: woodCrate,
      repeatX: 1,
      repeatY: 1,
      normalScale: 1.18,
      sobelStrength: 3.5,
      minRough: 0.62,
      maxRough: 0.94,
      weathering: {
        dustTint: 0x6b543a,
        macroStrength: 0.16,
        groundAoStrength: 0.26,
        topDustStrength: 0.1,
      },
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.gunmetalTactical, [
    {
      mat: gunBody,
      repeatX: 1.5,
      repeatY: 1.5,
      normalScale: 1.08,
      sobelStrength: 3.2,
      minRough: 0.2,
      maxRough: 0.48,
    },
    {
      mat: obsidianMetal,
      repeatX: 1.5,
      repeatY: 1.5,
      normalScale: 0.86,
      sobelStrength: 2.6,
      minRough: 0.2,
      maxRough: 0.46,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.coyoteFde, [
    {
      mat: gunFde,
      repeatX: 2.2,
      repeatY: 2.2,
      normalScale: 1.05,
      sobelStrength: 3.1,
      minRough: 0.52,
      maxRough: 0.78,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.multicamBdu, [
    {
      mat: tacticalFabric,
      repeatX: 1.8,
      repeatY: 1.8,
      normalScale: 0.68,
      sobelStrength: 2.4,
      minRough: 0.76,
      maxRough: 0.96,
    },
  ]);

  bindPhotoPbr(PHOTO_URLS.burlapSandbag, [
    {
      mat: sandbagCloth,
      repeatX: 1.6,
      repeatY: 1.6,
      normalScale: 1.25,
      sobelStrength: 3.6,
      minRough: 0.82,
      maxRough: 0.98,
    },
  ]);

  const skinCache = new Map<WeaponSkinId, WeaponSkinMaterialSet>();
  const getWeaponSkinMaterials = (skinId: WeaponSkinId): WeaponSkinMaterialSet => {
    let set = skinCache.get(skinId);
    if (!set) {
      set = createWeaponSkinMaterialSet(skinId, maxAniso, windTimeUniform);
      skinCache.set(skinId, set);
      sharedMaterials.add(set.body);
      sharedMaterials.add(set.furniture);
      sharedMaterials.add(set.trim);
      sharedMaterials.add(set.barrel);
      sharedMaterials.add(set.emissiveAccent);
    }
    return set;
  };
  const sharedMaterials = new Set<THREE.Material>(materials);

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
    warmLanternEmissive,
    glassTinted,
    waterSurface,
    contactShadow,
    gunBody,
    gunFde,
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
    steppeGrass,
    steppeGrassSnow,
    mountainRock,
    bannerCloth,
    canopyCloth,
    rockBoulder,
    rubberTire,
    ceilingLightEmissive,
    containerRust,
    containerNavy,
    fabricWeaveTex,
    polymerStippleBump,
    windTimeUniform,
    getWeaponSkinMaterials,
    sharedMaterials,
    sharedTextures,
    disposeAll: () => {
      textures.forEach((t) => t.dispose());
      sharedTextures.clear();
      materials.forEach((m) => m.dispose());
      skinCache.forEach((set) => set.dispose());
      skinCache.clear();
    },
  };
}
