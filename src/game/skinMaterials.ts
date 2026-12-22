/**
 * Procedural Neo-Göktürk PBR + TSL weapon finish generator.
 * Produces 512x512 Orkhon tamga engraved metal albedo + bump maps and calibrated
 * MeshPhysicalNodeMaterials shared cleanly between the live FPS viewmodel and
 * the interactive 3D Gunsmith showcase (zero external image files, zero 404s).
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  color,
  dot,
  float,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  sin,
  uniform,
  uv,
} from 'three/tsl';
import { WEAPON_SKINS, type WeaponSkinId } from './weaponSkins';

const _floatUniformProto = () => uniform(0);
export type FloatUniformNode = ReturnType<typeof _floatUniformProto>;

export interface WeaponSkinMaterialSet {
  skinId: WeaponSkinId;
  body: THREE.MeshPhysicalNodeMaterial;
  furniture: THREE.MeshPhysicalNodeMaterial;
  trim: THREE.MeshPhysicalNodeMaterial;
  barrel: THREE.MeshPhysicalNodeMaterial;
  emissiveAccent: THREE.MeshStandardNodeMaterial;
  dispose: () => void;
}

/**
 * Draws crisp geometric Orkhon / Göktürk tamga motifs (stepped lozenges, wolf-crest chevrons,
 * and ancient runic border bands) onto a 512x512 canvas.
 */
function drawOrkhonTamgaPattern(
  ctx: CanvasRenderingContext2D,
  s: number,
  inkColor: string,
  glowColor: string,
  glowAlpha: number,
  isBump: boolean
): void {
  // Horizontal twin runic filigree bands
  const bandYs = [s * 0.24, s * 0.76];
  for (const by of bandYs) {
    ctx.strokeStyle = isBump ? '#dcdcdc' : inkColor;
    ctx.lineWidth = isBump ? 5 : 4;
    ctx.beginPath();
    ctx.moveTo(0, by - 26);
    ctx.lineTo(s, by - 26);
    ctx.moveTo(0, by + 26);
    ctx.lineTo(s, by + 26);
    ctx.stroke();

    // Recessed inner channel
    ctx.strokeStyle = isBump ? '#4a4a4a' : 'rgba(6, 10, 14, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, by - 21);
    ctx.lineTo(s, by - 21);
    ctx.moveTo(0, by + 21);
    ctx.lineTo(s, by + 21);
    ctx.stroke();

    // Repeating Orkhon chevron diamonds & stylized tamga glyphs
    const step = 64;
    for (let x = 0; x < s; x += step) {
      const cx = x + step * 0.5;
      // Outer diamond tamga frame
      ctx.strokeStyle = isBump ? '#e6e6e6' : inkColor;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx, by - 17);
      ctx.lineTo(cx + 18, by);
      ctx.lineTo(cx, by + 17);
      ctx.lineTo(cx - 18, by);
      ctx.closePath();
      ctx.stroke();

      // Inner Orkhon rune stroke (vertical spear + angular horns)
      ctx.beginPath();
      ctx.moveTo(cx, by - 12);
      ctx.lineTo(cx, by + 12);
      ctx.moveTo(cx - 8, by - 5);
      ctx.lineTo(cx, by - 10);
      ctx.lineTo(cx + 8, by - 5);
      ctx.moveTo(cx - 7, by + 6);
      ctx.lineTo(cx + 7, by + 6);
      ctx.stroke();

      // Side connecting chevron bridges
      ctx.beginPath();
      ctx.moveTo(x + 2, by);
      ctx.lineTo(cx - 21, by);
      ctx.moveTo(cx + 21, by);
      ctx.lineTo(x + step - 2, by);
      ctx.stroke();

      // Luminous turquoise / gold inlay dots at diamond vertices
      if (!isBump && glowAlpha > 0.05) {
        ctx.save();
        ctx.globalAlpha = glowAlpha;
        ctx.fillStyle = glowColor;
        ctx.beginPath();
        ctx.arc(cx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x + 5, by - 1.5, 6, 3);
        ctx.restore();
      }
    }
  }

  // Central stylized Göktürk Bozkurt / Spearhead medallion emblem
  const midY = s * 0.5;
  for (const cx of [s * 0.25, s * 0.75]) {
    ctx.strokeStyle = isBump ? '#eeeeee' : inkColor;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, midY - 30);
    ctx.lineTo(cx + 22, midY - 8);
    ctx.lineTo(cx + 12, midY + 26);
    ctx.lineTo(cx, midY + 14);
    ctx.lineTo(cx - 12, midY + 26);
    ctx.lineTo(cx - 22, midY - 8);
    ctx.closePath();
    ctx.stroke();

    if (!isBump && glowAlpha > 0.05) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, glowAlpha * 1.1);
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, midY - 18);
      ctx.lineTo(cx + 11, midY - 4);
      ctx.lineTo(cx, midY + 8);
      ctx.lineTo(cx - 11, midY - 4);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }
}

function makeEngravedMetalTextures(
  skinId: WeaponSkinId,
  maxAniso: number
): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const spec = WEAPON_SKINS[skinId];
  const size = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  // Forged brushed steel / obsidian base
  ctx.fillStyle = spec.bodyBaseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle Damascus wave grain
  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.09) * 0.5 + 0.5;
    const alpha = 0.03 + wave * 0.045;
    ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.25})`;
    ctx.fillRect(0, y, size, 1);
  }

  // Fine directional CNC micro-brushing & edge patina
  ctx.strokeStyle = spec.bodyHighlightHex;
  ctx.globalAlpha = 0.14;
  for (let i = 0; i < 140; i++) {
    const x = (i * 137 + 19) % size;
    const y = (i * 199 + 43) % size;
    const len = 14 + ((i * 29) % 44);
    ctx.lineWidth = i % 4 === 0 ? 1.4 : 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + ((i % 3) - 1) * 1.2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1.0;

  // Orkhon tamga engraved metal bands & inlaid glyphs
  drawOrkhonTamgaPattern(ctx, size, spec.tamgaInkHex, spec.tamgaGlowHex, spec.tamgaGlowAlpha, false);

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(1.6, 1.6);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = Math.min(8, Math.max(1, maxAniso));
  albedo.needsUpdate = true;

  // Matching relief bump map for grazing specular highlights along tamga engravings
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) {
    const v = 120 + ((y * 23) % 18);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, y, size, 1);
  }
  drawOrkhonTamgaPattern(bCtx, size, '#e8e8e8', '#ffffff', 0, true);

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(1.6, 1.6);
  bump.colorSpace = THREE.NoColorSpace;
  bump.anisotropy = Math.min(8, Math.max(1, maxAniso));
  bump.needsUpdate = true;

  return { albedo, bump };
}

/**
 * Builds the complete PBR + TSL material suite for a Neo-Göktürk weapon finish.
 * Safely works in both WebGPU and WebGL2 fallback renderers.
 */
export function createWeaponSkinMaterialSet(
  skinId: WeaponSkinId,
  maxAniso: number,
  windTimeUniform?: FloatUniformNode
): WeaponSkinMaterialSet {
  const spec = WEAPON_SKINS[skinId];
  const { albedo, bump } = makeEngravedMetalTextures(skinId, maxAniso);

  const body = new THREE.MeshPhysicalNodeMaterial({
    color: spec.bodyTint,
    map: albedo,
    bumpMap: bump,
    bumpScale: 0.022,
    metalness: spec.metalness,
    roughness: spec.roughness,
    clearcoat: spec.clearcoat,
    clearcoatRoughness: Math.max(0.12, spec.roughness * 0.72),
  });

  // TSL grazing-angle Neo-Göktürk Fresnel sheen + subtle runic energy shimmer
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const nDotV = clamp(dot(normalize(normalWorld), viewDir), 0.0, 1.0);
  const rim = pow(float(1.0).sub(nDotV), 2.8);
  if (windTimeUniform && (skinId === 'turquoise_tamga' || skinId === 'kultigin_gold')) {
    const sweep = sin(uv().x.mul(12.0).sub(windTimeUniform.mul(2.4))).mul(0.5).add(0.5);
    const glint = pow(sweep, 4.0).mul(skinId === 'turquoise_tamga' ? 0.24 : 0.16);
    body.emissiveNode = color(spec.edgeSheenHex).mul(rim.mul(spec.edgeSheenStrength).add(glint));
  } else {
    body.emissiveNode = color(spec.edgeSheenHex).mul(rim.mul(spec.edgeSheenStrength));
  }

  const furniture = new THREE.MeshPhysicalNodeMaterial({
    color: spec.furnitureTint,
    bumpMap: bump,
    bumpScale: 0.012,
    metalness: Math.min(0.65, spec.metalness * 0.42),
    roughness: Math.min(0.82, spec.roughness + 0.28),
    clearcoat: spec.clearcoat * 0.4,
    clearcoatRoughness: 0.45,
  });

  const trim = new THREE.MeshPhysicalNodeMaterial({
    color: spec.trimTint,
    bumpMap: bump,
    bumpScale: 0.014,
    metalness: 0.94,
    roughness: 0.18,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
  });
  trim.emissiveNode = color(spec.trimTint).mul(rim.mul(0.18));

  const barrel = new THREE.MeshPhysicalNodeMaterial({
    color: spec.barrelTint,
    bumpMap: bump,
    bumpScale: 0.01,
    metalness: 0.95,
    roughness: 0.2,
    clearcoat: 0.42,
    clearcoatRoughness: 0.18,
  });

  const emissiveAccent = new THREE.MeshStandardNodeMaterial({
    color: spec.emissiveAccentHex,
    emissive: spec.emissiveAccentHex,
    emissiveIntensity: spec.emissiveAccentIntensity,
    roughness: 0.16,
    metalness: 0.2,
  });

  return {
    skinId,
    body,
    furniture,
    trim,
    barrel,
    emissiveAccent,
    dispose: () => {
      albedo.dispose();
      bump.dispose();
      body.dispose();
      furniture.dispose();
      trim.dispose();
      barrel.dispose();
      emissiveAccent.dispose();
    },
  };
}
