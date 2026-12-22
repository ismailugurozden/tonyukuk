import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  exp,
  float,
  length,
  max,
  mix,
  normalLocal,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { EnemyArchetype, WeaponId, WeaponLoadout } from './types';
import type { MaterialLibrary } from './textures';
import type { WeaponSkinId } from './weaponSkins';
import type { WeaponSkinMaterialSet } from './skinMaterials';
import {
  createCombatBootGeometry,
  createFittedVestGeometry,
  createHumanCalfGeometry,
  createHumanFaceTexture,
  createHumanHeadGeometry,
  createHumanNeckGeometry,
  createHumanPelvisGeometry,
  createHumanThighGeometry,
  createHumanTorsoGeometry,
  createSculptedLimbSegment,
} from './humanAnatomy';

export interface VolumetricGodRayHandle {
  material: THREE.MeshBasicNodeMaterial;
  uTime: { value: number };
}

export interface RealisticOceanHandle {
  material: THREE.MeshBasicNodeMaterial;
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uDeepColor: { value: THREE.Color };
  uShallowColor: { value: THREE.Color };
  uSkyColor: { value: THREE.Color };
  uSunColor: { value: THREE.Color };
}

export interface VolumetricSmokeHandle {
  material: THREE.MeshBasicNodeMaterial;
  uTime: { value: number };
  uOpacity: { value: number };
  uCutoutStrength: { value: number };
}

export interface EmpRingHandle {
  material: THREE.MeshBasicNodeMaterial;
  uTime: { value: number };
}

/**
 * Builds a photorealistic anatomical tactical operator model (grounded at y = 0)
 * with MeshPhysicalNodeMaterial woven cloth sheen, TSL subsurface skin bridge under balaclava,
 * curved FAST ballistic helmet, clearcoated ballistic goggles, ceramic plate carrier,
 * and wind-reactive tactical scarf tail.
 * Tags head & body hit meshes with userData.hitPart for authentic 2.2x headshot detection.
 */
/**
 * Batches the operator model's static root-level meshes per material.
 *
 * Only three things on the model actually move or need individual identity:
 * `headMesh`/`bodyMesh` (the only raycast targets — see operatorAbilities/weaponsRuntime),
 * the two leg roots (rotated by the walk cycle) and `visor` (its emissive is animated by
 * hit flash / thermal). The weapon rides `weaponPivot`, so nothing under it is eligible.
 * Everything else parented to the root is cosmetic and rigid, so it is merged into one
 * mesh per material: ~21 root meshes collapse to ~9 draw calls without touching geometry.
 *
 * Meshes are bucketed by material rather than merged into a single geometry on purpose —
 * one geometry with material groups still costs one draw call per group, so batching by
 * material is the only shape that actually reduces draws.
 */
function batchStaticParts(root: THREE.Group, keep: ReadonlySet<THREE.Object3D>): void {
  const buckets = new Map<THREE.Material, THREE.Mesh[]>();

  for (const child of [...root.children]) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || keep.has(mesh)) continue;
    const material = mesh.material as THREE.Material;
    const list = buckets.get(material);
    if (list) list.push(mesh);
    else buckets.set(material, [mesh]);
  }

  for (const [material, meshes] of buckets) {
    // A lone mesh in its material bucket has nothing to batch against.
    if (meshes.length < 2) continue;

    const anyNonIndexed = meshes.some((m) => m.geometry.index === null);
    const anyIndexed = meshes.some((m) => m.geometry.index !== null);
    const forceNonIndexed = anyNonIndexed && anyIndexed;
    const keepUv = meshes.every((m) => Boolean(m.geometry.attributes.uv));

    const geos = meshes.map((mesh) => {
      mesh.updateMatrix();
      let g = mesh.geometry.clone();
      if (forceNonIndexed && g.index) {
        const nonIdx = g.toNonIndexed();
        g.dispose();
        g = nonIdx;
      }
      if (!g.attributes.normal) {
        g.computeVertexNormals();
      }
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && !(keepUv && attrName === 'uv')) {
          g.deleteAttribute(attrName);
        }
      }
      g.applyMatrix4(mesh.matrix);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    // Defensive: on any attribute mismatch keep the original parts rather than
    // silently deleting visual equipment from the silhouette.
    if (!merged) continue;

    for (const mesh of meshes) {
      root.remove(mesh);
      mesh.geometry.dispose();
    }
    const batched = new THREE.Mesh(merged, material);
    batched.castShadow = meshes.some((mesh) => mesh.castShadow);
    root.add(batched);
  }
}

export interface OperatorModelRig {
  root: THREE.Group;
  headMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  visorMat: THREE.MeshPhysicalNodeMaterial;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  upperBodyPivot: THREE.Group;
  headPivot: THREE.Group;
  weaponPivot: THREE.Group;
  weaponMuzzleFlash: THREE.Mesh;
  telegraphLaser: THREE.Mesh;
  heavyShieldMesh?: THREE.Group;
  heavyShieldHitMesh?: THREE.Mesh;
}

const faceTextureCache = new WeakMap<MaterialLibrary, Map<string, THREE.CanvasTexture>>();

function getCachedFaceTexture(
  mats: MaterialLibrary,
  variant: 'fedai' | 'hostile_light' | 'hostile_olive' | 'heavy'
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  let byVariant = faceTextureCache.get(mats);
  if (!byVariant) {
    byVariant = new Map();
    faceTextureCache.set(mats, byVariant);
  }
  let tex = byVariant.get(variant);
  if (!tex) {
    tex = createHumanFaceTexture(variant);
    byVariant.set(variant, tex);
    mats.sharedTextures?.add(tex);
  }
  return tex;
}

/**
 * Builds a realistic anatomical human tactical operator model (grounded flush at y = 0)
 * using organic asymmetric multi-ring anatomical lofts:
 * - Sculpted human head (jawline, cheekbones, nose, ears, hair, natural eyes & skin face texture)
 * - Natural human neck & sloped trapezius into V-taper pectoral/lat torso
 * - Contoured fitted plate carrier (zero boxy robot shells or floating sci-fi pauldrons)
 * - Anatomical quadriceps thighs, gastrocnemius calves, and grounded lace-up combat boots
 * - Connected deltoid/biceps/rolled-sleeve human skin forearms & 5-finger hands gripping weapon
 */
export function buildOperatorModel(
  archetype: EnemyArchetype,
  entityId: string,
  mats: MaterialLibrary,
  faction: 'hostile' | 'fedai' = 'hostile'
): OperatorModelRig {
  const root = new THREE.Group();
  const isFedai = faction === 'fedai';
  const isHeavy = archetype === 'heavy';
  const isMarksman = archetype === 'marksman';

  const scale = isHeavy ? 1.07 : isMarksman ? 0.98 : 1.0;
  const iffColor = isFedai
    ? 0x2dd4bf
    : isHeavy
    ? 0xf59e0b
    : isMarksman
    ? 0xef4444
    : 0xe11d48;

  // Authentic military uniform fabric tones (distinct silhouette & palette per faction/role)
  const shirtColor = isFedai
    ? 0x3b4952
    : isHeavy
    ? 0x525954
    : isMarksman
    ? 0x8f886e
    : 0x6f776a;
  const pantsColor = isFedai
    ? 0x2f3a42
    : isHeavy
    ? 0x454a46
    : isMarksman
    ? 0x7c755d
    : 0x5d6459;
  const gearColor = isFedai
    ? 0x222932
    : isHeavy
    ? 0x2c3238
    : isMarksman
    ? 0x4b4a3e
    : 0x323735;

  const uniformMat = new THREE.MeshPhysicalNodeMaterial({
    color: shirtColor,
    map: mats.fabricWeaveTex,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.015,
    roughness: 0.87,
    metalness: 0.02,
    sheen: 0.52,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color(isFedai ? 0x6d99a0 : 0xb5ab95),
  });

  const pantsMat = new THREE.MeshPhysicalNodeMaterial({
    color: pantsColor,
    map: mats.fabricWeaveTex,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.016,
    roughness: 0.9,
    metalness: 0.02,
    sheen: 0.42,
    sheenRoughness: 0.8,
  });

  const vestMat = new THREE.MeshPhysicalNodeMaterial({
    color: gearColor,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.018,
    roughness: 0.72,
    metalness: 0.08,
    sheen: 0.3,
    sheenRoughness: 0.72,
  });

  const helmetMat = new THREE.MeshPhysicalNodeMaterial({
    color: isFedai ? 0x2c343b : isHeavy ? 0x2d3236 : 0x524e3f,
    map: mats.fabricWeaveTex,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.015,
    roughness: 0.84,
    metalness: 0.04,
    sheen: 0.25,
    sheenRoughness: 0.82,
  });

  const collarMat = new THREE.MeshPhysicalNodeMaterial({
    color: isFedai ? 0x252d34 : isMarksman ? 0x4c4839 : 0x323832,
    map: mats.fabricWeaveTex,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.014,
    roughness: 0.88,
    metalness: 0.02,
    sheen: 0.35,
    sheenRoughness: 0.82,
  });

  const bootMat = new THREE.MeshPhysicalNodeMaterial({
    color: isFedai ? 0x24211e : 0x3b3329,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.02,
    roughness: 0.78,
    metalness: 0.04,
  });

  const eyewearLensMat = new THREE.MeshPhysicalNodeMaterial({
    color: 0x151b22,
    roughness: 0.12,
    metalness: 0.22,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
  });

  const faceVariant: 'fedai' | 'hostile_light' | 'hostile_olive' | 'heavy' = isFedai
    ? 'fedai'
    : isHeavy
    ? 'heavy'
    : isMarksman
    ? 'hostile_olive'
    : 'hostile_light';
  const faceTex = getCachedFaceTexture(mats, faceVariant);
  const headSkinMat = new THREE.MeshPhysicalNodeMaterial({
    color: faceTex ? 0xf5e5d8 : 0xb58565,
    map: faceTex ?? undefined,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.0035,
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.24,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color(0xd89372),
  });

  const noseEarSkinMat = new THREE.MeshPhysicalNodeMaterial({
    color:
      faceVariant === 'hostile_olive'
        ? 0xa47455
        : faceVariant === 'heavy'
        ? 0xaa7a5b
        : faceVariant === 'hostile_light'
        ? 0xb58667
        : 0xb08060,
    bumpMap: mats.polymerStippleBump,
    bumpScale: 0.0035,
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.24,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color(0xd89372),
  });

  // Subtle tactical IFF patch material (replaces giant glowing robot visor while preserving thermal/hit-flash API)
  const visorMat = new THREE.MeshPhysicalNodeMaterial({
    color: iffColor,
    emissive: iffColor,
    emissiveIntensity: isFedai ? 1.5 : 0.7,
    roughness: 0.28,
    metalness: 0.18,
    clearcoat: 0.4,
  });

  // Ground contact shadow disc (prevents floating)
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.56, 18), mats.contactShadow);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  // 1. Two-bone articulated anatomical human legs (hip y=0.78, knee y=-0.37, boot sole y=-0.41 => grounded at y=0.00)
  const thighGeo = createHumanThighGeometry(isHeavy);
  const calfGeo = createHumanCalfGeometry(isHeavy);
  const bootGeo = createCombatBootGeometry();

  const buildLeg = (side: number): { hip: THREE.Group; shin: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.115, 0.78, 0);

    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.castShadow = true;
    thigh.userData = { entityId, hitPart: 'body' };
    hip.add(thigh);

    // Subtle slim side cargo pocket / drop-leg holster strap on right thigh only
    if (side > 0) {
      const holster = new THREE.Mesh(createBeveledBox(0.036, 0.13, 0.085, 0.008), vestMat);
      holster.position.set(0.095, -0.16, 0.01);
      hip.add(holster);

      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.008, 6, 14), mats.gunPolymer);
      strap.rotation.x = Math.PI / 2;
      strap.position.set(0, -0.17, 0.004);
      hip.add(strap);
    }

    const shin = new THREE.Group();
    shin.position.set(0, -0.37, 0);
    hip.add(shin);

    const calf = new THREE.Mesh(calfGeo, pantsMat);
    calf.castShadow = true;
    calf.userData = { entityId, hitPart: 'body' };
    shin.add(calf);

    // Soft contoured low-profile knee pad (sits naturally over patella)
    const kneepad = new THREE.Mesh(
      new THREE.SphereGeometry(0.056, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      vestMat
    );
    kneepad.rotation.x = Math.PI / 2;
    kneepad.scale.set(0.92, 1.15, 0.52);
    kneepad.position.set(0, -0.01, 0.064);
    shin.add(kneepad);

    // Grounded anatomical lace-up combat boot + rugged rubber sole rim & ankle collar fold
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.castShadow = true;
    shin.add(boot);

    const soleRim = new THREE.Mesh(
      createBeveledBox(0.098, 0.022, 0.258, 0.006),
      mats.gunPolymer
    );
    soleRim.position.set(0, -0.398, 0.044);
    shin.add(soleRim);

    const ankleCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.052, 0.009, 6, 14),
      mats.gloveLeather
    );
    ankleCollar.rotation.x = Math.PI / 2;
    ankleCollar.position.set(0, -0.295, 0.004);
    shin.add(ankleCollar);

    return { hip, shin };
  };

  const leftLegRig = buildLeg(-1);
  const rightLegRig = buildLeg(1);
  root.add(leftLegRig.hip);
  root.add(rightLegRig.hip);

  // 2. Anatomical Human Pelvis & Fitted Tactical Duty Belt
  const pelvis = new THREE.Mesh(createHumanPelvisGeometry(isHeavy), pantsMat);
  pelvis.position.set(0, 0.78, 0);
  pelvis.castShadow = true;
  pelvis.userData = { entityId, hitPart: 'body' };
  root.add(pelvis);

  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(isHeavy ? 0.178 : 0.164, 0.022, 8, 20),
    mats.gloveLeather
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.06, 0.72, 1.0);
  belt.position.set(0, 0.87, 0.002);
  root.add(belt);

  const beltBuckle = new THREE.Mesh(
    createBeveledBox(0.062, 0.044, 0.022, 0.004),
    isFedai ? mats.brushedBronze : mats.obsidianMetal
  );
  beltBuckle.position.set(0, 0.87, isHeavy ? 0.132 : 0.122);
  root.add(beltBuckle);

  // 3. Articulated Upper-Body Pivot (waist y = 0.78 -> breathing, counter-twist, combat lean, flinch)
  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.position.set(0, 0.78, 0);
  root.add(upperBodyPivot);

  // Sculpted Athletic Human Torso (primary body hitbox — kept unbatched)
  const torso = new THREE.Mesh(createHumanTorsoGeometry(isHeavy), uniformMat);
  torso.castShadow = true;
  torso.userData = { entityId, hitPart: 'body' };
  upperBodyPivot.add(torso);

  // Organic contoured shoulder/deltoid caps blended tightly into upper chest/trapezius yoke
  for (const side of [-1, 1]) {
    const deltoid = new THREE.Mesh(
      new THREE.SphereGeometry(isHeavy ? 0.084 : 0.076, 14, 10),
      uniformMat
    );
    deltoid.scale.set(0.88, 1.04, 0.94);
    deltoid.position.set(side * (isHeavy ? 0.214 : 0.198), 0.482, -0.004);
    deltoid.castShadow = true;
    upperBodyPivot.add(deltoid);

    // Subtle stitched fabric Velcro unit patch sitting flush on upper sleeve
    const patch = new THREE.Mesh(
      createBeveledBox(0.008, 0.048, 0.062, 0.002),
      isFedai ? mats.brushedBronze : vestMat
    );
    patch.position.set(side * (isHeavy ? 0.278 : 0.258), 0.465, -0.004);
    patch.rotation.z = side * 0.22;
    upperBodyPivot.add(patch);
  }

  // Fitted Contoured Tactical Plate Carrier (hugs human chest silhouette organically)
  const carrier = new THREE.Mesh(createFittedVestGeometry(isHeavy), vestMat);
  carrier.castShadow = true;
  carrier.userData = { entityId, hitPart: 'body' };
  upperBodyPivot.add(carrier);

  // Padded shoulder straps linking front/back plate carrier over trapezius
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(createBeveledBox(0.068, 0.04, 0.20, 0.008), vestMat);
    strap.position.set(side * 0.125, 0.545, -0.004);
    strap.rotation.z = -side * 0.26;
    upperBodyPivot.add(strap);
  }

  // Plate carrier cummerbund side-rib straps hugging torso flanks
  for (const side of [-1, 1]) {
    for (let r = 0; r < 2; r++) {
      const cummerbund = new THREE.Mesh(
        createBeveledBox(0.022, 0.042, isHeavy ? 0.27 : 0.24, 0.006),
        vestMat
      );
      cummerbund.position.set(side * (isHeavy ? 0.172 : 0.156), 0.17 + r * 0.068, -0.004);
      upperBodyPivot.add(cummerbund);
    }
  }

  // 3 Slim MOLLE Rifle Mag Pouches + Retention Bungees + Compact Chest Radio + PTT Lead
  const chestZ = isHeavy ? 0.175 : 0.16;
  for (let i = -1; i <= 1; i++) {
    const pouch = new THREE.Mesh(
      createBeveledBox(0.068, 0.125, 0.044, 0.008),
      isMarksman && !isFedai ? mats.gunFde : vestMat
    );
    pouch.position.set(i * 0.082, 0.24, chestZ);
    pouch.userData = { entityId, hitPart: 'body' };
    upperBodyPivot.add(pouch);

    const bungee = new THREE.Mesh(
      new THREE.TorusGeometry(0.02, 0.0038, 5, 10, Math.PI),
      mats.gunPolymer
    );
    bungee.position.set(i * 0.082, 0.305, chestZ + 0.012);
    upperBodyPivot.add(bungee);
  }

  const chestRadio = new THREE.Mesh(createBeveledBox(0.052, 0.092, 0.036, 0.006), mats.obsidianMetal);
  chestRadio.position.set(-0.118, 0.42, chestZ - 0.004);
  upperBodyPivot.add(chestRadio);

  const pttCord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0045, 0.0045, 0.15, 6),
    mats.gunPolymer
  );
  pttCord.position.set(-0.122, 0.525, chestZ - 0.062);
  pttCord.rotation.x = -0.68;
  pttCord.rotation.z = -0.08;
  upperBodyPivot.add(pttCord);

  const chestPatch = new THREE.Mesh(
    createBeveledBox(0.084, 0.042, 0.012, 0.003),
    isFedai ? mats.brushedBronze : mats.gunFde
  );
  chestPatch.position.set(0.055, 0.43, chestZ - 0.002);
  upperBodyPivot.add(chestPatch);

  // Compact hydration / patrol pack sitting snugly on upper back (with subtle whip antenna)
  const pack = new THREE.Mesh(
    createBeveledBox(0.22, 0.31, 0.105, 0.028),
    vestMat
  );
  pack.position.set(0, 0.34, isHeavy ? -0.195 : -0.178);
  upperBodyPivot.add(pack);

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.0055, 0.36, 6),
    mats.gunBarrel
  );
  antenna.position.set(-0.095, 0.61, -0.20);
  antenna.rotation.x = -0.14;
  upperBodyPivot.add(antenna);

  // Soft matte woven tactical shirt collar / folded neck scarf around trapezius base
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.082, 0.021, 8, 18),
    collarMat
  );
  collar.rotation.x = Math.PI / 2 + 0.1;
  collar.position.set(0, 0.598, -0.002);
  upperBodyPivot.add(collar);

  // 4. Articulated Human Neck & Sculpted Human Head (y = 0.612 inside upperBodyPivot)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.612, 0);
  upperBodyPivot.add(headPivot);

  const neck = new THREE.Mesh(createHumanNeckGeometry(), noseEarSkinMat);
  neck.castShadow = true;
  headPivot.add(neck);

  // Anatomically sculpted human head with visible warm skin face texture (dedicated headshot hitbox — unbatched)
  const head = new THREE.Mesh(createHumanHeadGeometry(), headSkinMat);
  head.castShadow = true;
  head.userData = { entityId, hitPart: 'head' };
  headPivot.add(head);

  // Sculpted 3D Human Nose (color-matched to face tone for crisp natural profile silhouette)
  const noseGeo = new THREE.ConeGeometry(0.0155, 0.042, 6);
  noseGeo.rotateX(Math.PI * 0.42);
  const nose = new THREE.Mesh(noseGeo, noseEarSkinMat);
  nose.position.set(0, 0.136, 0.114);
  nose.scale.set(0.68, 1.0, 0.82);
  headPivot.add(nose);

  // Sculpted 3D Human Ears (organic helix profile on both sides, color-matched to face skin)
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.023, 10, 8), noseEarSkinMat);
    ear.scale.set(0.36, 1.24, 0.72);
    ear.position.set(side * 0.094, 0.152, -0.006);
    ear.rotation.y = -side * 0.25;
    headPivot.add(ear);
  }

  // Realistic Military Headgear (matte woven tactical helmet/cap seated naturally above eyebrows)
  if (isMarksman && !isFedai) {
    // Marksman: Fitted tactical field patrol cap + curved sun brim (100% visible human face)
    const capCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.49),
      helmetMat
    );
    capCrown.scale.set(0.99, 0.90, 1.13);
    capCrown.position.set(0, 0.194, -0.008);
    capCrown.rotation.x = -0.08;
    capCrown.castShadow = true;
    capCrown.userData = { entityId, hitPart: 'head' };
    headPivot.add(capCrown);

    const brimGeo = new THREE.CylinderGeometry(0.104, 0.108, 0.011, 14, 1, false, -Math.PI * 0.36, Math.PI * 0.72);
    const brim = new THREE.Mesh(brimGeo, helmetMat);
    brim.position.set(0, 0.200, 0.044);
    brim.rotation.x = 0.09;
    headPivot.add(brim);
  } else {
    // Low-profile matte Ops-Core FAST ballistic helmet seated snugly above brow & ears
    const helmetDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.112, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      helmetMat
    );
    helmetDome.scale.set(1.01, 0.94, 1.13);
    helmetDome.position.set(0, 0.190, -0.008);
    helmetDome.rotation.x = -0.08;
    helmetDome.castShadow = true;
    helmetDome.userData = { entityId, hitPart: 'head' };
    headPivot.add(helmetDome);

    // Front NVG mount shroud + side ARC accessory rails for crisp modern soldier silhouette
    const nvgMount = new THREE.Mesh(
      createBeveledBox(0.036, 0.040, 0.020, 0.004),
      isFedai ? mats.brushedBronze : mats.obsidianMetal
    );
    nvgMount.position.set(0, 0.228, 0.114);
    nvgMount.rotation.x = -0.18;
    headPivot.add(nvgMount);

    for (const side of [-1, 1]) {
      const arcRail = new THREE.Mesh(createBeveledBox(0.012, 0.022, 0.11, 0.003), mats.gunPolymer);
      arcRail.position.set(side * 0.108, 0.202, 0.005);
      headPivot.add(arcRail);
    }

    // Subtle fabric chinstrap hugging jawline
    const chinStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.087, 0.005, 6, 16, Math.PI),
      mats.gloveLeather
    );
    chinStrap.rotation.z = Math.PI;
    chinStrap.rotation.x = 0.26;
    chinStrap.position.set(0, 0.130, 0.016);
    headPivot.add(chinStrap);

    // Compact ballistic goggles resting UP on helmet brow (keeps human eyes & full face clearly visible!)
    const browGoggles = new THREE.Mesh(
      new THREE.CylinderGeometry(0.117, 0.117, 0.036, 14, 1, true, -Math.PI * 0.22, Math.PI * 0.44),
      eyewearLensMat
    );
    browGoggles.position.set(0, 0.232, 0.012);
    browGoggles.rotation.x = -0.22;
    headPivot.add(browGoggles);

    // Compact tactical Peltor comms ear-pro tucked below helmet ear-cut
    for (const side of [-1, 1]) {
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.030, 0.032, 0.022, 10),
        mats.gunPolymer
      );
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.104, 0.154, -0.006);
      headPivot.add(cup);
    }

    // Rear NVG counterweight battery pouch + top IR identification strobe pad
    const counterweight = new THREE.Mesh(
      createBeveledBox(0.092, 0.048, 0.034, 0.008),
      vestMat
    );
    counterweight.position.set(0, 0.194, -0.128);
    headPivot.add(counterweight);

    const irStrobe = new THREE.Mesh(
      createBeveledBox(0.036, 0.014, 0.052, 0.003),
      mats.gunPolymer
    );
    irStrobe.position.set(0, 0.295, -0.02);
    headPivot.add(irStrobe);
  }

  // Subtle helmet-side tactical IFF strobe badge (keeps visorMat live for hit-flash & thermal UAV without robot eyes)
  const visor = new THREE.Mesh(createBeveledBox(0.012, 0.020, 0.034, 0.003), visorMat);
  visor.position.set(0.114, 0.212, -0.018);
  visor.userData = { entityId, hitPart: 'head' };
  headPivot.add(visor);

  // 5. Articulated Weapon + Anatomical Human Arms Pivot (tucked elbows, rolled-sleeve human forearms gripping rifle)
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0, 0.42, 0.08);
  upperBodyPivot.add(weaponPivot);

  const rifleOffsetX = 0.145;
  const rifleOffsetY = -0.052;

  const upperArmProfile = [
    { t: 0.0, rx: 0.064, rz: 0.064 }, // Deltoid origin blended inside shoulder socket
    { t: 0.30, rx: 0.058, rz: 0.060 }, // Mid biceps/triceps
    { t: 0.72, rx: 0.052, rz: 0.053 }, // Lower biceps
    { t: 1.0, rx: 0.045, rz: 0.046 }, // Elbow joint
  ];
  const forearmSleeveProfile = [
    { t: 0.0, rx: 0.048, rz: 0.048 },
    { t: 0.60, rx: 0.046, rz: 0.046 },
    { t: 1.0, rx: 0.050, rz: 0.050 }, // Rolled-up BDU sleeve cuff
  ];
  const forearmSkinProfile = [
    { t: 0.0, rx: 0.042, rz: 0.041 }, // Upper bare forearm (brachioradialis)
    { t: 0.48, rx: 0.037, rz: 0.035 }, // Mid forearm taper
    { t: 1.0, rx: 0.029, rz: 0.025 }, // Anatomical slim human wrist
  ];

  const armSpecs = [
    {
      // Right trigger arm (elbow naturally tucked close to ribcage)
      shoulder: new THREE.Vector3(isHeavy ? 0.212 : 0.196, 0.064, -0.082),
      elbow: new THREE.Vector3(isHeavy ? 0.232 : 0.216, -0.152, 0.038),
      wrist: new THREE.Vector3(rifleOffsetX + 0.002, rifleOffsetY - 0.062, 0.225),
    },
    {
      // Left support arm cradling rifle handguard cleanly
      shoulder: new THREE.Vector3(isHeavy ? -0.212 : -0.196, 0.064, -0.082),
      elbow: new THREE.Vector3(isHeavy ? -0.168 : -0.154, -0.155, 0.135),
      wrist: new THREE.Vector3(rifleOffsetX - 0.022, rifleOffsetY - 0.028, 0.415),
    },
  ];

  for (const spec of armSpecs) {
    const upperArm = new THREE.Mesh(
      createSculptedLimbSegment(spec.shoulder, spec.elbow, upperArmProfile),
      uniformMat
    );
    upperArm.castShadow = true;
    upperArm.userData = { entityId, hitPart: 'body' };
    weaponPivot.add(upperArm);

    // Rolled combat sleeve cuff + dark shadow fold + realistic warm human forearm skin
    const cuffEnd = spec.elbow.clone().lerp(spec.wrist, 0.36);
    const sleeveCuff = new THREE.Mesh(
      createSculptedLimbSegment(spec.elbow, cuffEnd, forearmSleeveProfile),
      uniformMat
    );
    sleeveCuff.castShadow = true;
    weaponPivot.add(sleeveCuff);

    const forearmAxis = spec.wrist.clone().sub(spec.elbow).normalize();
    const cuffFold = new THREE.Mesh(
      new THREE.TorusGeometry(0.046, 0.0075, 6, 14),
      collarMat
    );
    cuffFold.position.copy(cuffEnd);
    cuffFold.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), forearmAxis);
    weaponPivot.add(cuffFold);

    const bareForearm = new THREE.Mesh(
      createSculptedLimbSegment(cuffEnd, spec.wrist, forearmSkinProfile),
      mats.skinSubsurface
    );
    bareForearm.castShadow = true;
    weaponPivot.add(bareForearm);

    // Sculpted human fingerless-gloved palm + curled fingers wrapping weapon grip/handguard
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), mats.gloveLeather);
    palm.scale.set(0.84, 0.72, 1.12);
    palm.position.copy(spec.wrist);
    weaponPivot.add(palm);

    const fingers = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.032, 4, 8), mats.skinSubsurface);
    fingers.rotation.z = Math.PI / 2;
    fingers.position.set(spec.wrist.x, spec.wrist.y - 0.010, spec.wrist.z + 0.020);
    weaponPivot.add(fingers);
  }

  // Detailed Operator Rifle mounted inside weaponPivot
  const rifleBody = new THREE.Mesh(
    createBeveledBox(0.058, 0.088, isMarksman ? 0.78 : 0.56, 0.008),
    isFedai ? mats.obsidianMetal : mats.gunBody
  );
  rifleBody.position.set(rifleOffsetX, rifleOffsetY, 0.34);
  weaponPivot.add(rifleBody);

  const rifleHandguard = new THREE.Mesh(
    createBeveledBox(0.048, 0.058, isMarksman ? 0.34 : 0.24, 0.006),
    isFedai ? mats.brushedBronze : mats.gunFde
  );
  rifleHandguard.position.set(rifleOffsetX, rifleOffsetY + 0.005, isMarksman ? 0.58 : 0.48);
  weaponPivot.add(rifleHandguard);

  const rifleOptic = new THREE.Mesh(
    new THREE.CylinderGeometry(0.021, 0.023, isMarksman ? 0.24 : 0.11, 10),
    mats.obsidianMetal
  );
  rifleOptic.rotation.x = Math.PI / 2;
  rifleOptic.position.set(rifleOffsetX, rifleOffsetY + 0.068, 0.3);
  weaponPivot.add(rifleOptic);

  const rifleMag = new THREE.Mesh(
    createBeveledBox(0.036, 0.15, 0.064, 0.005),
    isFedai ? mats.obsidianMetal : mats.gunFde
  );
  rifleMag.position.set(rifleOffsetX, rifleOffsetY - 0.095, 0.36);
  rifleMag.rotation.x = 0.22;
  weaponPivot.add(rifleMag);

  const barrelLen3p = isMarksman ? 0.52 : 0.3;
  const barrelPosZ = isMarksman ? 0.86 : 0.66;
  const rifleBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.018, barrelLen3p, 10),
    mats.gunBarrel
  );
  rifleBarrel.rotation.x = Math.PI / 2;
  rifleBarrel.position.set(rifleOffsetX, rifleOffsetY + 0.018, barrelPosZ);
  weaponPivot.add(rifleBarrel);

  // 3rd-Person Combat Muzzle Flash starburst
  const opFlashMat = new THREE.MeshBasicNodeMaterial({
    color: isFedai ? 0x5eead4 : 0xffb347,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const opFlashPlanes: THREE.BufferGeometry[] = [];
  for (let p = 0; p < 2; p++) {
    const g = new THREE.PlaneGeometry(0.24, 0.24);
    g.rotateZ((p * Math.PI) / 2);
    opFlashPlanes.push(g);
  }
  const opFlashGeo = mergeGeometries(opFlashPlanes, false) ?? new THREE.OctahedronGeometry(0.11, 0);
  opFlashPlanes.forEach((g) => g.dispose());
  const weaponMuzzleFlash = new THREE.Mesh(opFlashGeo, opFlashMat);
  weaponMuzzleFlash.position.set(rifleOffsetX, rifleOffsetY + 0.018, barrelPosZ + barrelLen3p * 0.5 + 0.08);
  weaponMuzzleFlash.visible = false;
  weaponPivot.add(weaponMuzzleFlash);

  // Attack Telegraph Laser Sight
  const laserGeo = new THREE.CylinderGeometry(0.008, 0.008, 18, 6);
  laserGeo.rotateX(Math.PI / 2);
  laserGeo.translate(0, 0, 9.4);
  const laserMat = new THREE.MeshBasicNodeMaterial({
    color: isMarksman ? 0xff2a44 : 0xf59e0b,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const telegraphLaser = new THREE.Mesh(laserGeo, laserMat);
  telegraphLaser.position.set(rifleOffsetX, rifleOffsetY + 0.018, 0.35);
  telegraphLaser.visible = false;
  weaponPivot.add(telegraphLaser);

  // Heavy Vanguard composite 3D frontal ballistic shield (breakable via sustained fire, bypassed by flanks/headshots)
  let heavyShieldMesh: THREE.Group | undefined;
  let heavyShieldHitMesh: THREE.Mesh | undefined;
  if (isHeavy && !isFedai) {
    heavyShieldMesh = new THREE.Group();
    heavyShieldMesh.position.set(-0.17, -0.05, 0.44);
    heavyShieldMesh.rotation.y = 0.14;

    const plateMat = new THREE.MeshPhysicalNodeMaterial({
      color: 0x1d232a,
      roughness: 0.42,
      metalness: 0.72,
      clearcoat: 0.35,
      clearcoatRoughness: 0.28,
    });
    const plate = new THREE.Mesh(createBeveledBox(0.54, 0.94, 0.044, 0.012), plateMat);
    plate.castShadow = true;
    plate.userData = { entityId, hitPart: 'body' };
    heavyShieldHitMesh = plate;
    heavyShieldMesh.add(plate);

    const trimFrame = new THREE.Mesh(
      createBeveledBox(0.56, 0.08, 0.052, 0.006),
      mats.brushedBronze
    );
    trimFrame.position.set(0, 0.38, 0.006);
    trimFrame.userData = { entityId, hitPart: 'body' };
    heavyShieldMesh.add(trimFrame);

    const viewportGlass = new THREE.Mesh(
      createBeveledBox(0.32, 0.13, 0.054, 0.005),
      eyewearLensMat
    );
    viewportGlass.position.set(0, 0.24, 0.008);
    viewportGlass.userData = { entityId, hitPart: 'body' };
    heavyShieldMesh.add(viewportGlass);

    const cautionStripMat = new THREE.MeshBasicNodeMaterial({
      color: 0xf59e0b,
    });
    const cautionStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.024, 0.052),
      cautionStripMat
    );
    cautionStrip.position.set(0, -0.28, 0.006);
    heavyShieldMesh.add(cautionStrip);

    // Structural reinforcement ribs + corner steel bolts framing ballistic viewport
    for (const ry of [0.12, -0.1]) {
      const rib = new THREE.Mesh(
        createBeveledBox(0.5, 0.026, 0.052, 0.004),
        mats.obsidianMetal
      );
      rib.position.set(0, ry, 0.005);
      heavyShieldMesh.add(rib);
    }
    for (const bx of [-0.21, 0.21]) {
      for (const by of [0.34, 0.15, -0.21, -0.38]) {
        const bolt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.009, 0.009, 0.058, 6),
          mats.brushedBronze
        );
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(bx, by, 0.008);
        heavyShieldMesh.add(bolt);
      }
    }

    weaponPivot.add(heavyShieldMesh);
  }

  root.scale.setScalar(scale);

  // Batch static sub-parts inside each articulated pivot so joints stay live while draw calls stay low
  batchStaticParts(upperBodyPivot, new Set<THREE.Object3D>([torso, headPivot, weaponPivot]));
  batchStaticParts(headPivot, new Set<THREE.Object3D>([head, visor]));
  const weaponKeep = new Set<THREE.Object3D>([weaponMuzzleFlash, telegraphLaser]);
  if (heavyShieldMesh) weaponKeep.add(heavyShieldMesh);
  batchStaticParts(weaponPivot, weaponKeep);

  return {
    root,
    headMesh: head,
    bodyMesh: torso,
    visorMat,
    leftLeg: leftLegRig.hip,
    rightLeg: rightLegRig.hip,
    leftShin: leftLegRig.shin,
    rightShin: rightLegRig.shin,
    upperBodyPivot,
    headPivot,
    weaponPivot,
    weaponMuzzleFlash,
    telegraphLaser,
    heavyShieldMesh,
    heavyShieldHitMesh,
  };
}

/**
 * Helper: builds a beveled chamfered prism via ExtrudeGeometry so firearm receivers,
 * optic hoods, and handguards catch realistic machined metallic edge specular highlights!
 */
function createBeveledBox(w: number, h: number, d: number, bevel = 0.005): THREE.ExtrudeGeometry {
  const hw = Math.max(0.002, w / 2 - bevel);
  const hh = Math.max(0.002, h / 2 - bevel);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, d - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * Scales planar world-unit ExtrudeGeometry UVs so small weapon parts & large hulls
 * display crisp photorealistic PBR micro-textures without stretching.
 */
function scaleGeometryUVs(geo: THREE.BufferGeometry, scale: number): void {
  const uvAttr = geo.attributes.uv;
  if (!uvAttr) return;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uvAttr.getX(i) * scale, uvAttr.getY(i) * scale);
  }
  uvAttr.needsUpdate = true;
}

export interface WeaponViewmodelRig {
  root: THREE.Group;
  muzzleFlash: THREE.Mesh;
  laserBeam: THREE.Mesh | null;
  boltMesh: THREE.Mesh | null;
  boltBaseZ: number;
  chargingHandle: THREE.Mesh | null;
  chargingBaseZ: number;
  barrelHeatUniform: { value: number } | null;
  magazineGroup: THREE.Group | null;
  magazineBasePos: THREE.Vector3;
  leftHandGroup: THREE.Group | null;
  leftHandBasePos: THREE.Vector3;
  rightHandGroup: THREE.Group | null;
  bladeGroup: THREE.Group | null;
}

export interface BuildWeaponViewmodelOptions {
  /** Include sculpted tactical hands & BDU sleeves (set false for Gunsmith 3D showcase). */
  includeHands?: boolean;
  /** Optional custom skin material set override (used by isolated 3D Gunsmith preview). */
  skinMats?: WeaponSkinMaterialSet;
}

/**
 * Builds a photorealistic First-Person Weapon Viewmodel with Neo-Göktürk damgalı metal
 * PBR+TSL finishes, engraved Orkhon tamga side-receiver inlays, articulated magazine and
 * support-hand sub-rigs for 4-stage mechanical reload, beveled physical glass-lensed optics,
 * and optional sculpted gloved hands + woven BDU sleeves.
 */
export function buildWeaponViewmodel(
  weaponId: WeaponId,
  loadout: WeaponLoadout,
  mats: MaterialLibrary,
  skinId: WeaponSkinId = 'otuken_steel',
  options?: BuildWeaponViewmodelOptions
): WeaponViewmodelRig {
  const root = new THREE.Group();
  const includeHands = options?.includeHands !== false;
  const skinMats =
    options?.skinMats ??
    (typeof mats.getWeaponSkinMaterials === 'function'
      ? mats.getWeaponSkinMaterials(skinId)
      : undefined);

  const skinBodyMat: THREE.Material = skinMats?.body ?? mats.gunBody;
  const skinFurnitureMat: THREE.Material = skinMats?.furniture ?? mats.gunFde;
  const skinTrimMat: THREE.Material = skinMats?.trim ?? mats.brushedBronze;
  const skinBarrelMat: THREE.Material = skinMats?.barrel ?? mats.gunBarrel;
  const skinEmissiveMat: THREE.Material = skinMats?.emissiveAccent ?? mats.turquoiseEmissive;

  // Sculpted anatomical tactical hand + lathe-tapered woven MultiCam BDU forearm (zero boxy cubes)
  const buildGlovedHandGroup = (
    handPos: [number, number, number],
    armStart: [number, number, number],
    armEnd: [number, number, number],
    isLeft: boolean
  ): THREE.Group => {
    const handGroup = new THREE.Group();

    // Organic contoured palm & back-of-hand
    const palmGeo = new THREE.SphereGeometry(0.036, 14, 12);
    palmGeo.scale(0.76, 0.64, 1.12);
    const palm = new THREE.Mesh(palmGeo, mats.gloveLeather);
    palm.position.set(handPos[0], handPos[1], handPos[2]);
    palm.rotation.z = isLeft ? -0.35 : 0.28;
    handGroup.add(palm);

    // Molded curved carbon-fiber knuckle bridge + Neo-Göktürk gold/bronze knuckle bar
    const knuckleGeo = new THREE.CapsuleGeometry(0.0085, 0.032, 5, 10);
    knuckleGeo.rotateZ(Math.PI / 2);
    const knuckles = new THREE.Mesh(knuckleGeo, mats.gunPolymer);
    knuckles.position.set(
      handPos[0] + (isLeft ? -0.006 : 0.006),
      handPos[1] + 0.02,
      handPos[2] - 0.015
    );
    knuckles.rotation.y = isLeft ? 0.2 : -0.18;
    handGroup.add(knuckles);

    // 4 anatomical half-gloved fingers: leather proximal phalanx + warm human skin distal fingertips
    for (let f = 0; f < 4; f++) {
      const fx = handPos[0] + (isLeft ? 0.022 : -0.02);
      const fy = handPos[1] + (isLeft ? 0.012 : -0.014 + f * 0.011);
      const fz = handPos[2] - 0.026 + f * 0.016;
      const fingerBase = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0076, 0.016, 5, 8),
        mats.gloveLeather
      );
      fingerBase.position.set(fx, fy, fz);
      fingerBase.rotation.z = isLeft ? -1.08 : 1.15;
      fingerBase.rotation.x = isLeft ? 0.14 : -0.1;
      handGroup.add(fingerBase);

      const fingerTip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0068, 0.015, 5, 8),
        mats.skinSubsurface
      );
      fingerTip.position.set(fx + (isLeft ? 0.012 : -0.012), fy + 0.005, fz - 0.002);
      fingerTip.rotation.z = isLeft ? -1.25 : 1.28;
      fingerTip.rotation.x = isLeft ? 0.14 : -0.1;
      handGroup.add(fingerTip);
    }

    // Natural C-clamp thumb with fingerless glove base + bare human thumb tip
    const thumbBase = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0084, 0.018, 5, 8),
      mats.gloveLeather
    );
    thumbBase.position.set(
      handPos[0] + (isLeft ? -0.014 : 0.018),
      handPos[1] + 0.024,
      handPos[2] - 0.014
    );
    thumbBase.rotation.x = Math.PI * 0.44;
    thumbBase.rotation.z = isLeft ? -0.22 : 0.2;
    handGroup.add(thumbBase);

    const thumbTip = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0074, 0.016, 5, 8),
      mats.skinSubsurface
    );
    thumbTip.position.set(
      handPos[0] + (isLeft ? -0.010 : 0.014),
      handPos[1] + 0.026,
      handPos[2] - 0.030
    );
    thumbTip.rotation.x = Math.PI * 0.48;
    thumbTip.rotation.z = isLeft ? -0.22 : 0.2;
    handGroup.add(thumbTip);

    // Rolled MultiCam BDU sleeve revealing anatomical warm human forearm skin into wrist & half-glove
    const pA = new THREE.Vector3(...armStart);
    const pB = new THREE.Vector3(...armEnd);
    const len = Math.max(0.08, pA.distanceTo(pB));
    const axisDir = pB.clone().sub(pA).normalize();
    const armQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      axisDir
    );

    // Rolled BDU sleeve covering upper 56% of visible forearm
    const sleeveEnd = pA.clone().lerp(pB, 0.56);
    const sleeveMid = pA.clone().lerp(sleeveEnd, 0.5);
    const sleeveHalfL = Math.max(0.03, pA.distanceTo(sleeveEnd) * 0.5);
    const sleevePts = [
      new THREE.Vector2(0.056, -sleeveHalfL),
      new THREE.Vector2(0.052, -sleeveHalfL * 0.25),
      new THREE.Vector2(0.049, sleeveHalfL * 0.45),
      new THREE.Vector2(0.053, sleeveHalfL * 0.85), // Folded rolled-up sleeve cuff bulge
      new THREE.Vector2(0.046, sleeveHalfL),
      new THREE.Vector2(0.001, sleeveHalfL),
    ];
    const sleeve = new THREE.Mesh(new THREE.LatheGeometry(sleevePts, 16), mats.tacticalFabric);
    sleeve.position.copy(sleeveMid);
    sleeve.quaternion.copy(armQuat);
    handGroup.add(sleeve);

    // Bare anatomical human forearm skin (from rolled sleeve cuff down to glove wrist strap)
    const skinStart = pA.clone().lerp(pB, 0.52);
    const skinEnd = pA.clone().lerp(pB, 0.86);
    const skinMid = skinStart.clone().lerp(skinEnd, 0.5);
    const skinHalfL = Math.max(0.025, skinStart.distanceTo(skinEnd) * 0.5);
    const skinPts = [
      new THREE.Vector2(0.044, -skinHalfL),
      new THREE.Vector2(0.041, -skinHalfL * 0.15),
      new THREE.Vector2(0.036, skinHalfL * 0.48),
      new THREE.Vector2(0.032, skinHalfL), // Slim human wrist
      new THREE.Vector2(0.001, skinHalfL),
    ];
    const bareForearm = new THREE.Mesh(new THREE.LatheGeometry(skinPts, 16), mats.skinSubsurface);
    bareForearm.position.copy(skinMid);
    bareForearm.quaternion.copy(armQuat);
    handGroup.add(bareForearm);

    // Folded inner cloth shadow ring where rolled BDU sleeve opens onto bare human forearm skin
    const sleeveFoldRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.047, 0.0055, 8, 16),
      mats.gloveLeather
    );
    sleeveFoldRing.position.copy(sleeveEnd);
    sleeveFoldRing.quaternion.copy(armQuat).multiply(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0))
    );
    handGroup.add(sleeveFoldRing);

    // Short tactical glove wrist cuff extending smoothly into palm
    const cuffLen = Math.max(0.048, len * 0.22);
    const cuffPts = [
      new THREE.Vector2(0.035, -cuffLen * 0.5),
      new THREE.Vector2(0.035, 0),
      new THREE.Vector2(0.030, cuffLen * 0.45),
      new THREE.Vector2(0.001, cuffLen * 0.52),
    ];
    const cuff = new THREE.Mesh(new THREE.LatheGeometry(cuffPts, 16), mats.gloveLeather);
    cuff.position.copy(pA).lerp(pB, 0.91);
    cuff.quaternion.copy(armQuat);
    handGroup.add(cuff);

    // Velcro glove wrist strap
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.035, 0.0032, 8, 16),
      mats.gunPolymer
    );
    strap.position.copy(pA).lerp(pB, 0.84);
    strap.quaternion.copy(armQuat).multiply(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0))
    );
    handGroup.add(strap);

    // Left-wrist rugged matte tactical field chronograph strapped snugly onto slim bare wrist
    if (isLeft) {
      const wristPos = pA.clone().lerp(pB, 0.78);
      const upNormal = new THREE.Vector3(0, 1, 0)
        .sub(axisDir.clone().multiplyScalar(axisDir.y))
        .normalize();
      const sideNormal = new THREE.Vector3().crossVectors(axisDir, upNormal).normalize();
      const wristRadius = 0.0365;
      const watchBand = new THREE.Mesh(
        new THREE.TorusGeometry(wristRadius, 0.0046, 10, 22),
        mats.gunPolymer
      );
      watchBand.scale.set(1, 1, 2.05);
      watchBand.position.copy(wristPos);
      watchBand.quaternion.copy(armQuat).multiply(
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0))
      );
      handGroup.add(watchBand);

      // Subtle watch keeper loop on inner forearm strap edge
      const chronoPos = wristPos.clone().addScaledVector(upNormal, wristRadius + 0.0028);
      const caseQuat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        upNormal
      );
      const lugs = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, 0.006, 0.036),
        mats.gunPolymer
      );
      lugs.position.copy(chronoPos).addScaledVector(upNormal, -0.0012);
      lugs.quaternion.copy(armQuat);
      handGroup.add(lugs);

      const bezel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0145, 0.016, 0.0072, 18),
        mats.obsidianMetal
      );
      bezel.position.copy(chronoPos);
      bezel.quaternion.copy(caseQuat);
      handGroup.add(bezel);

      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0026, 0.0026, 0.006, 10),
        mats.brushedBronze
      );
      crown.position.copy(chronoPos).addScaledVector(sideNormal, 0.0165);
      crown.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sideNormal);
      handGroup.add(crown);

      const dial = new THREE.Mesh(
        new THREE.CircleGeometry(0.0112, 18),
        mats.gunPolymer
      );
      dial.position.copy(chronoPos).addScaledVector(upNormal, 0.0038);
      dial.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), upNormal);
      handGroup.add(dial);

      const tick = new THREE.Mesh(
        new THREE.RingGeometry(0.0086, 0.0102, 18),
        mats.brushedBronze
      );
      tick.position.copy(chronoPos).addScaledVector(upNormal, 0.0041);
      tick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), upNormal);
      handGroup.add(tick);

      // Crisp turquoise tactical lume pip at 12 o'clock on the watch face
      const lumePip = new THREE.Mesh(
        new THREE.CircleGeometry(0.0018, 10),
        mats.turquoiseEmissive
      );
      lumePip.position
        .copy(chronoPos)
        .addScaledVector(upNormal, 0.0044)
        .addScaledVector(axisDir, 0.0068);
      lumePip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), upNormal);
      handGroup.add(lumePip);
    }

    batchStaticParts(handGroup, new Set<THREE.Object3D>());
    return handGroup;
  };

  // --- CEREMONIAL NEO-GÖKTÜRK KAMA DAGGER ---
  if (weaponId === 'kama') {
    const bladeGroup = new THREE.Group();
    root.add(bladeGroup);

    const handlePts = [
      new THREE.Vector2(0.015, -0.078),
      new THREE.Vector2(0.0195, -0.036),
      new THREE.Vector2(0.0165, 0.0),
      new THREE.Vector2(0.0195, 0.038),
      new THREE.Vector2(0.0165, 0.072),
    ];
    const handle = new THREE.Mesh(new THREE.LatheGeometry(handlePts, 18), skinFurnitureMat);
    handle.position.set(0, -0.06, 0);
    bladeGroup.add(handle);

    // Sculpted gold/bronze grip cord rings
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0185, 0.0022, 6, 16), skinTrimMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, -0.095 + r * 0.036, 0);
      bladeGroup.add(ring);
    }

    // Ceremonial wolf-head inspired faceted pommel with glowing turquoise inlay
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), skinTrimMat);
    pommel.scale.set(1, 0.72, 1.12);
    pommel.position.set(0, -0.144, 0);
    bladeGroup.add(pommel);

    const pommelGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.009, 0), skinEmissiveMat);
    pommelGem.position.set(0, -0.16, 0);
    bladeGroup.add(pommelGem);

    // Curved Neo-Göktürk crescent crossguard
    const guard = new THREE.Mesh(createBeveledBox(0.076, 0.015, 0.088, 0.004), skinTrimMat);
    guard.position.set(0, 0.016, 0);
    bladeGroup.add(guard);

    // Curved Damascus-engraved Kama blade + gold spine fuller + luminous Orkhon rune channel
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0);
    bladeShape.lineTo(0.048, 0.012);
    bladeShape.quadraticCurveTo(0.058, 0.19, 0.014, 0.34);
    bladeShape.lineTo(0, 0.27);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0026,
      bevelSize: 0.0026,
      bevelSegments: 2,
    });
    scaleGeometryUVs(bladeGeo, 5.2);
    const blade = new THREE.Mesh(bladeGeo, skinBodyMat);
    blade.position.set(-0.004, 0.02, -0.022);
    blade.rotation.y = Math.PI / 2;
    bladeGroup.add(blade);

    const spineRidge = new THREE.Mesh(createBeveledBox(0.013, 0.22, 0.009, 0.002), skinTrimMat);
    spineRidge.position.set(0, 0.14, -0.019);
    bladeGroup.add(spineRidge);

    const bladeRune = new THREE.Mesh(new THREE.BoxGeometry(0.0125, 0.14, 0.006), skinEmissiveMat);
    bladeRune.position.set(0, 0.125, -0.005);
    bladeGroup.add(bladeRune);

    let rightHandGroup: THREE.Group | null = null;
    if (includeHands) {
      rightHandGroup = buildGlovedHandGroup(
        [0.008, -0.06, 0.01],
        [0.16, -0.32, 0.26],
        [0.015, -0.09, 0.02],
        false
      );
      bladeGroup.add(rightHandGroup);
    }

    const dummyFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.01),
      new THREE.MeshBasicNodeMaterial({ visible: false })
    );
    root.add(dummyFlash);
    batchStaticParts(bladeGroup, new Set<THREE.Object3D>(rightHandGroup ? [rightHandGroup] : []));

    return {
      root,
      muzzleFlash: dummyFlash,
      laserBeam: null,
      boltMesh: null,
      boltBaseZ: 0,
      chargingHandle: null,
      chargingBaseZ: 0,
      barrelHeatUniform: null,
      magazineGroup: null,
      magazineBasePos: new THREE.Vector3(),
      leftHandGroup: null,
      leftHandBasePos: new THREE.Vector3(),
      rightHandGroup,
      bladeGroup,
    };
  }

  const isSniper = weaponId === 'bora338';
  const isSmg = weaponId === 'kirgiz9';
  const isPistol = weaponId === 'sarsilmaz9x';
  const isShotgun = weaponId === 'turan12';

  const bodyLen = isSniper ? 0.5 : isPistol ? 0.21 : isSmg ? 0.29 : 0.4;
  const barrelLen = isSniper ? 0.44 : isPistol ? 0.09 : isShotgun ? 0.35 : isSmg ? 0.17 : 0.26;
  const furnitureMat: THREE.Material =
    weaponId === 'ak38' && skinId === 'otuken_steel' ? mats.woodCrate : skinFurnitureMat;

  // 1. Sculpted Chamfered-Octagonal Upper Receiver (Neo-Göktürk engraved metal skin!)
  const upperProfile = new THREE.Shape();
  upperProfile.moveTo(-0.015, 0.036);
  upperProfile.lineTo(0.015, 0.036);
  upperProfile.lineTo(0.023, 0.024);
  upperProfile.lineTo(0.023, -0.004);
  upperProfile.lineTo(0.019, -0.008);
  upperProfile.lineTo(-0.019, -0.008);
  upperProfile.lineTo(-0.023, -0.004);
  upperProfile.lineTo(-0.023, 0.024);
  upperProfile.closePath();
  const upperGeo = new THREE.ExtrudeGeometry(upperProfile, {
    depth: bodyLen,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.0025,
    bevelSegments: 2,
  });
  upperGeo.translate(0, 0, -bodyLen * 0.74);
  scaleGeometryUVs(upperGeo, 4.2);
  const upperReceiver = new THREE.Mesh(upperGeo, skinBodyMat);
  root.add(upperReceiver);

  // Sculpted Neo-Göktürk Orkhon Tamga Side-Receiver Inlay Plaques (both flanks -> visible in Inspect [F] & 3D Gunsmith)
  const plaqueLen = isPistol ? 0.095 : bodyLen * 0.44;
  const plaqueZ = isPistol ? -0.055 : -bodyLen * 0.36;
  for (const side of [-1, 1]) {
    const plaque = new THREE.Mesh(
      createBeveledBox(0.004, 0.016, plaqueLen, 0.0012),
      skinTrimMat
    );
    plaque.position.set(side * 0.0242, 0.011, plaqueZ);
    root.add(plaque);

    // Subtle inlaid luminous Orkhon rune channel bisecting the filigree plaque
    const runeLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.0022, 0.0036, plaqueLen * 0.78),
      skinEmissiveMat
    );
    runeLine.position.set(side * 0.0258, 0.011, plaqueZ);
    root.add(runeLine);

    // Twin diamond tamga rivets framing the inlay
    for (const endSign of [-1, 1]) {
      const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.0042, 0), skinTrimMat);
      diamond.scale.set(0.45, 1, 1.1);
      diamond.position.set(side * 0.0252, 0.011, plaqueZ + endSign * (plaqueLen * 0.44));
      root.add(diamond);
    }
  }

  // Sculpted Contoured Side-Profile Lower Receiver
  const lowerShape = new THREE.Shape();
  const lFront = -bodyLen * 0.52;
  const lBack = bodyLen * 0.22;
  lowerShape.moveTo(lFront, -0.005);
  lowerShape.lineTo(lBack, -0.005);
  lowerShape.lineTo(lBack - 0.01, -0.038);
  lowerShape.lineTo(0.025, -0.042);
  lowerShape.lineTo(-0.065, -0.04);
  lowerShape.lineTo(-0.088, -0.056);
  lowerShape.lineTo(-0.172, -0.054);
  lowerShape.lineTo(lFront, -0.022);
  lowerShape.closePath();
  const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.0035,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  lowerGeo.rotateY(-Math.PI / 2);
  lowerGeo.translate(0.018, 0, 0);
  scaleGeometryUVs(lowerGeo, 4.5);
  const lowerReceiver = new THREE.Mesh(
    lowerGeo,
    isPistol || isShotgun ? skinBodyMat : furnitureMat
  );
  root.add(lowerReceiver);

  // Sculpted Brass Deflector Bump, Forward Assist, Selector & Takedown Pins
  if (!isPistol) {
    const deflector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0055, 0.009, 0.022, 10),
      skinBodyMat
    );
    deflector.rotation.z = -Math.PI * 0.42;
    deflector.position.set(0.024, 0.012, -0.012);
    root.add(deflector);

    const forwardAssist = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0055, 0.0075, 0.026, 10),
      skinBarrelMat
    );
    forwardAssist.rotation.x = Math.PI * 0.36;
    forwardAssist.rotation.z = -0.35;
    forwardAssist.position.set(0.026, 0.002, 0.024);
    root.add(forwardAssist);

    const fireSelector = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0035, 0.018, 4, 8),
      skinTrimMat
    );
    fireSelector.rotation.x = Math.PI * 0.34;
    fireSelector.position.set(-0.023, -0.022, 0.024);
    root.add(fireSelector);

    for (const pinZ of [-0.165, 0.036]) {
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.004, 0.044, 10),
        skinTrimMat
      );
      pin.rotation.z = Math.PI / 2;
      pin.position.set(0, -0.022, pinZ);
      root.add(pin);
    }

    // Flared tactical magwell collar framing reload magazine entry
    const magwellCollar = new THREE.Mesh(
      createBeveledBox(0.042, 0.014, 0.072, 0.003),
      mats.obsidianMetal
    );
    magwellCollar.position.set(0, -0.048, -0.128);
    root.add(magwellCollar);

    // Ambidextrous bolt catch paddle & mag release button
    const boltCatch = new THREE.Mesh(
      createBeveledBox(0.006, 0.02, 0.012, 0.0015),
      skinBarrelMat
    );
    boltCatch.position.set(-0.022, -0.014, -0.076);
    root.add(boltCatch);

    // Machined receiver castle nut ring anchoring buffer tube
    const castleNut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0195, 0.0195, 0.014, 12),
      skinTrimMat
    );
    castleNut.rotation.x = Math.PI / 2;
    castleNut.position.set(0, 0.01, bodyLen * 0.235);
    root.add(castleNut);
  } else {
    // Pistol slide front/rear grip serrations + accessory under-rail + tritium 3-dot rear sights
    for (const sz of [-0.01, -0.02, -0.03, -0.115, -0.125]) {
      const serration = new THREE.Mesh(
        new THREE.BoxGeometry(0.049, 0.022, 0.0032),
        mats.obsidianMetal
      );
      serration.position.set(0, 0.016, sz);
      root.add(serration);
    }
    const pistolRail = new THREE.Mesh(
      createBeveledBox(0.024, 0.012, 0.068, 0.002),
      mats.obsidianMetal
    );
    pistolRail.position.set(0, -0.018, -0.115);
    root.add(pistolRail);
    for (const rx of [-0.009, 0.009]) {
      const rearDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.0022, 8, 8),
        skinEmissiveMat
      );
      rearDot.position.set(rx, 0.048, 0.022);
      root.add(rearDot);
    }
  }

  // Brass Bolt Carrier & Recessed Ejection Port (animated blowback + mechanical reload rack)
  const ejectionPort = new THREE.Mesh(
    createBeveledBox(0.005, 0.016, 0.072, 0.0015),
    skinId === 'kultigin_gold' ? skinTrimMat : mats.brassMetal
  );
  ejectionPort.position.set(0.022, 0.013, -0.06);
  root.add(ejectionPort);

  const chargingHandle = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.0044, 0.02, 4, 8),
    skinTrimMat
  );
  chargingHandle.rotation.z = Math.PI / 2;
  chargingHandle.position.set(-0.025, 0.022, -0.01);
  root.add(chargingHandle);

  // 2. Authentic Low-Profile MIL-STD-1913 CNC Dovetail Picatinny Rail
  const railProfile = new THREE.Shape();
  railProfile.moveTo(-0.0085, 0.035);
  railProfile.lineTo(0.0085, 0.035);
  railProfile.lineTo(0.011, 0.039);
  railProfile.lineTo(0.0095, 0.0425);
  railProfile.lineTo(-0.0095, 0.0425);
  railProfile.lineTo(-0.011, 0.039);
  railProfile.closePath();
  const railGeo = new THREE.ExtrudeGeometry(railProfile, {
    depth: bodyLen * 0.94,
    bevelEnabled: false,
  });
  railGeo.translate(0, 0, -bodyLen * 0.71);
  const railBase = new THREE.Mesh(railGeo, mats.obsidianMetal);
  root.add(railBase);

  const railSlotCount = isPistol ? 6 : 16;
  for (let i = 0; i < railSlotCount; i++) {
    const lug = new THREE.Mesh(
      new THREE.BoxGeometry(0.021, 0.0024, 0.0055),
      skinBarrelMat
    );
    const tz = -bodyLen * 0.67 + (i / Math.max(1, railSlotCount - 1)) * (bodyLen * 0.86);
    lug.position.set(0, 0.0434, tz);
    root.add(lug);
  }

  // Side Shell Saddle on Turan-12 Tactical Shotgun (4 racked brass-capped shells)
  if (isShotgun) {
    for (let s = 0; s < 4; s++) {
      const shellHull = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0082, 0.0082, 0.048, 10),
        mats.crimsonEmissive
      );
      shellHull.position.set(-0.029, -0.004, -0.03 - s * 0.023);
      root.add(shellHull);
      const shellCap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0086, 0.0086, 0.013, 10),
        mats.brassMetal
      );
      shellCap.position.set(-0.029, 0.022, -0.03 - s * 0.023);
      root.add(shellCap);
    }
  }

  // 3. Slimmer Machined Octagonal Free-Float M-LOK Handguard + Neo-Göktürk Collar & Accent Bars
  if (!isPistol) {
    const deltaRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0238, 0.0252, 0.022, 16),
      skinTrimMat
    );
    deltaRing.rotation.x = Math.PI / 2;
    deltaRing.position.set(0, 0.012, -bodyLen * 0.735);
    root.add(deltaRing);

    const hgLen = barrelLen * 0.84;
    const hgProfile = new THREE.Shape();
    hgProfile.moveTo(-0.0115, 0.032);
    hgProfile.lineTo(0.0115, 0.032);
    hgProfile.lineTo(0.0185, 0.021);
    hgProfile.lineTo(0.0185, -0.001);
    hgProfile.lineTo(0.0115, -0.012);
    hgProfile.lineTo(-0.0115, -0.012);
    hgProfile.lineTo(-0.0185, -0.001);
    hgProfile.lineTo(-0.0185, 0.021);
    hgProfile.closePath();
    const hgGeo = new THREE.ExtrudeGeometry(hgProfile, {
      depth: hgLen,
      bevelEnabled: true,
      bevelThickness: 0.0028,
      bevelSize: 0.0018,
      bevelSegments: 2,
    });
    const hgFrontEnd = -bodyLen * 0.74 - hgLen;
    hgGeo.translate(0, 0, hgFrontEnd);
    scaleGeometryUVs(hgGeo, 4.5);
    const handguard = new THREE.Mesh(hgGeo, skinBodyMat);
    root.add(handguard);

    const hgCenterZ = hgFrontEnd + hgLen * 0.5;

    // Continuous sleek dovetail top rail extension along handguard
    const hgRailGeo = new THREE.ExtrudeGeometry(railProfile, {
      depth: hgLen * 0.96,
      bevelEnabled: false,
    });
    hgRailGeo.translate(0, -0.0035, hgFrontEnd + hgLen * 0.02);
    const hgTopRail = new THREE.Mesh(hgRailGeo, mats.obsidianMetal);
    root.add(hgTopRail);

    // Sleek Folded Backup Iron Sights (BUIS) on rear & front rail ends
    const rearBuis = new THREE.Mesh(createBeveledBox(0.022, 0.01, 0.024, 0.002), mats.obsidianMetal);
    rearBuis.position.set(0, 0.047, bodyLen * 0.16);
    root.add(rearBuis);
    const frontBuis = new THREE.Mesh(createBeveledBox(0.019, 0.012, 0.022, 0.002), mats.obsidianMetal);
    frontBuis.position.set(0, 0.044, hgFrontEnd + 0.024);
    root.add(frontBuis);

    // Recessed oval M-LOK ventilation cutouts along sides
    for (let s = 0; s < 4; s++) {
      const slotZ = hgFrontEnd + hgLen * 0.16 + s * (hgLen * 0.22);
      const slot = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0034, 0.016, 4, 8),
        mats.obsidianMetal
      );
      slot.rotation.x = Math.PI / 2;
      slot.scale.set(5.8, 1, 1);
      slot.position.set(0, 0.01, slotZ);
      root.add(slot);
    }

    // Exposed brushed-gold/bronze gas tube & contoured front gas block
    const gasTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0036, 0.0036, hgLen * 0.9, 10),
      skinTrimMat
    );
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, 0.023, hgCenterZ);
    root.add(gasTube);

    const gasBlock = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.015, 0.028, 12),
      skinBarrelMat
    );
    gasBlock.rotation.x = Math.PI / 2;
    gasBlock.position.set(0, 0.012, hgFrontEnd - 0.01);
    root.add(gasBlock);

    // Contoured M-LOK rail grip panels + glowing turquoise/gold seam strips
    for (const sx of [-0.0195, 0.0195]) {
      const panelGeo = new THREE.CapsuleGeometry(0.0056, hgLen * 0.46, 5, 10);
      panelGeo.rotateX(Math.PI / 2);
      panelGeo.scale(0.42, 1.32, 1);
      const sidePanel = new THREE.Mesh(panelGeo, furnitureMat);
      sidePanel.position.set(sx, 0.008, hgCenterZ + 0.012);
      root.add(sidePanel);

      const accentSeam = new THREE.Mesh(
        new THREE.BoxGeometry(0.0018, 0.0026, hgLen * 0.36),
        skinEmissiveMat
      );
      accentSeam.position.set(sx + Math.sign(sx) * 0.0016, 0.02, hgCenterZ);
      root.add(accentSeam);
    }
  }

  // 4. Cold-Hammer-Forged Stepped Barrel with Pure TSL Blackbody Thermal Glow
  const uBarrelHeat = uniform(0);
  const barrelHeatMat = new THREE.MeshPhysicalNodeMaterial({
    color: skinId === 'kultigin_gold' ? 0x615035 : skinId === 'bozkurt_obsidian' ? 0x1b212b : 0x3b434f,
    roughness: skinId === 'kultigin_gold' ? 0.24 : 0.28,
    metalness: 0.9,
    clearcoat: 0.34,
    clearcoatRoughness: 0.24,
  });
  const axialHeat = smoothstep(0.12, 0.88, uv().y);
  const heatCurve = pow(clamp(uBarrelHeat, 0.0, 1.0), 1.65);
  const thermalColor = mix(color(0xdc2626), color(0xff922b), heatCurve);
  barrelHeatMat.emissiveNode = thermalColor.mul(heatCurve.mul(axialHeat).mul(2.8));

  const barrelZ = -bodyLen * 0.72 - barrelLen * 0.5;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(isShotgun ? 0.0145 : 0.01, isShotgun ? 0.016 : 0.0125, barrelLen, 18),
    barrelHeatMat
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.012, barrelZ);
  root.add(barrel);

  if (isShotgun) {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, barrelLen * 0.9, 16),
      skinBodyMat
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.012, barrelZ + 0.015);
    root.add(tube);

    // Ribbed polymer tactical pump forend wrapped snugly around magazine tube
    const pumpCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0185, 0.0185, 0.135, 14),
      mats.gunPolymer
    );
    pumpCore.rotation.x = Math.PI / 2;
    pumpCore.position.set(0, -0.014, -bodyLen * 0.72 - 0.145);
    root.add(pumpCore);
    for (let r = 0; r < 5; r++) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(0.0195, 0.0022, 6, 14),
        skinTrimMat
      );
      rib.position.set(0, -0.014, -bodyLen * 0.72 - 0.095 - r * 0.025);
      root.add(rib);
    }
  }

  // Class-specific silhouette landmarks:
  // - Bora-338: heavy fluted barrel rings, oversized bolt knob & folded tactical bipod
  // - AK-38: iconic slanted front sight tower & lower cleaning rod
  // - Kırgız-9: CQB barrel shroud collar & front angled handstop
  if (isSniper) {
    for (let f = 0; f < 4; f++) {
      const fluteRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.0125, 0.0018, 6, 14),
        skinTrimMat
      );
      fluteRing.position.set(0, 0.012, -bodyLen * 0.76 - 0.08 - f * 0.085);
      root.add(fluteRing);
    }
    const boltStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0036, 0.0036, 0.042, 8),
      skinTrimMat
    );
    boltStem.rotation.z = -0.95;
    boltStem.position.set(0.036, 0.004, -0.01);
    root.add(boltStem);
    const boltKnob = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0072, 0.014, 5, 10),
      mats.obsidianMetal
    );
    boltKnob.rotation.z = -0.5;
    boltKnob.position.set(0.052, -0.009, -0.004);
    root.add(boltKnob);

    // Folded front bipod tucked cleanly beneath handguard
    const bipodMount = new THREE.Mesh(
      createBeveledBox(0.026, 0.016, 0.036, 0.003),
      mats.obsidianMetal
    );
    bipodMount.position.set(0, -0.022, -bodyLen * 0.74 - barrelLen * 0.74);
    root.add(bipodMount);
    for (const bs of [-1, 1]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0048, 0.0042, 0.17, 8),
        mats.obsidianMetal
      );
      leg.rotation.x = Math.PI / 2 - 0.08;
      leg.rotation.z = bs * 0.08;
      leg.position.set(bs * 0.024, -0.024, -bodyLen * 0.74 - barrelLen * 0.74 + 0.085);
      root.add(leg);
    }
  } else if (weaponId === 'ak38') {
    const cleaningRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0028, 0.0028, barrelLen * 0.92, 8),
      skinBarrelMat
    );
    cleaningRod.rotation.x = Math.PI / 2;
    cleaningRod.position.set(0, -0.009, barrelZ);
    root.add(cleaningRod);

    const sightTower = new THREE.Mesh(
      createBeveledBox(0.016, 0.036, 0.024, 0.002),
      mats.obsidianMetal
    );
    sightTower.position.set(0, 0.032, barrelZ - barrelLen * 0.34);
    sightTower.rotation.x = 0.24;
    root.add(sightTower);
  } else if (isSmg) {
    const handstop = new THREE.Mesh(
      createBeveledBox(0.018, 0.028, 0.022, 0.003),
      skinTrimMat
    );
    handstop.position.set(0, -0.024, -bodyLen * 0.74 - barrelLen * 0.72);
    handstop.rotation.x = -0.35;
    root.add(handstop);
  }

  // 5. Ergonomic Curved Pistol Grip
  const gripShape = new THREE.Shape();
  gripShape.moveTo(0.014, -0.034);
  gripShape.lineTo(0.056, -0.036);
  gripShape.quadraticCurveTo(0.078, -0.072, 0.088, -0.128);
  gripShape.lineTo(0.044, -0.136);
  gripShape.quadraticCurveTo(0.036, -0.095, 0.026, -0.068);
  gripShape.quadraticCurveTo(0.018, -0.052, 0.014, -0.034);
  gripShape.closePath();
  const gripGeo = new THREE.ExtrudeGeometry(gripShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  gripGeo.rotateY(-Math.PI / 2);
  gripGeo.translate(0.013, 0, 0);
  scaleGeometryUVs(gripGeo, 5.0);
  const grip = new THREE.Mesh(gripGeo, mats.gunPolymer);
  root.add(grip);

  // Curved Trigger Guard Arch + Curved Trigger Shoe
  const guardShape = new THREE.Shape();
  guardShape.moveTo(0.018, -0.038);
  guardShape.lineTo(0.018, -0.058);
  guardShape.quadraticCurveTo(-0.02, -0.066, -0.064, -0.054);
  guardShape.lineTo(-0.064, -0.048);
  guardShape.quadraticCurveTo(-0.02, -0.058, 0.012, -0.052);
  guardShape.lineTo(0.012, -0.038);
  guardShape.closePath();
  const guardGeo = new THREE.ExtrudeGeometry(guardShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.0015,
    bevelSize: 0.0015,
    bevelSegments: 1,
  });
  guardGeo.rotateY(-Math.PI / 2);
  guardGeo.translate(0.006, 0, 0);
  root.add(new THREE.Mesh(guardGeo, mats.obsidianMetal));

  const triggerBlade = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.0028, 0.018, 4, 8),
    skinTrimMat
  );
  triggerBlade.position.set(0, -0.045, -0.018);
  triggerBlade.rotation.x = 0.36;
  root.add(triggerBlade);

  // 6. Articulated Detachable Banana Magazine Sub-Rig (drops & seats live during mechanical [R] reload!)
  const magazineGroup = new THREE.Group();
  const isExtended = loadout.magazine === 'mag_extended';
  const isAp = loadout.magazine === 'mag_ap';
  const magH = isPistol ? 0.09 : isSniper ? 0.082 : isExtended ? 0.195 : 0.148;
  const magMat: THREE.Material = isAp ? skinTrimMat : isPistol ? mats.obsidianMetal : furnitureMat;
  const magW = isSmg ? 0.03 : 0.054;
  const magZ0 = isPistol ? 0.034 : -0.13;
  const magCurveX = isPistol ? 0.028 : -0.036;

  const magShape = new THREE.Shape();
  magShape.moveTo(magZ0 - magW * 0.5, -0.042);
  magShape.lineTo(magZ0 + magW * 0.5, -0.042);
  magShape.quadraticCurveTo(
    magZ0 + magW * 0.5 + magCurveX * 0.35,
    -0.042 - magH * 0.52,
    magZ0 + magW * 0.5 + magCurveX,
    -0.042 - magH
  );
  magShape.lineTo(magZ0 - magW * 0.5 + magCurveX * 1.06, -0.042 - magH - 0.008);
  magShape.quadraticCurveTo(
    magZ0 - magW * 0.5 + magCurveX * 0.38,
    -0.042 - magH * 0.52,
    magZ0 - magW * 0.5,
    -0.042
  );
  magShape.closePath();
  const magGeo = new THREE.ExtrudeGeometry(magShape, {
    depth: 0.023,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0025,
    bevelSegments: 2,
  });
  magGeo.rotateY(-Math.PI / 2);
  magGeo.translate(0.0115, 0, 0);
  scaleGeometryUVs(magGeo, 4.5);
  magazineGroup.add(new THREE.Mesh(magGeo, magMat));

  // Textured polymer mag floorplate + 3 molded PMAG ribs
  const magFloor = new THREE.Mesh(
    createBeveledBox(0.031, 0.011, magW + 0.008, 0.0025),
    skinTrimMat
  );
  magFloor.position.set(0, -0.044 - magH, magZ0 + magCurveX);
  magFloor.rotation.x = isPistol ? 0.25 : -0.24;
  magazineGroup.add(magFloor);

  if (!isPistol) {
    for (let r = 0; r < 3; r++) {
      const frac = 0.28 + r * 0.24;
      const rib = new THREE.Mesh(
        createBeveledBox(0.031, 0.005, magW + 0.004, 0.0012),
        mats.gunPolymer
      );
      rib.position.set(0, -0.042 - magH * frac, magZ0 + magCurveX * frac * frac * 0.95);
      rib.rotation.x = -0.18 * frac;
      magazineGroup.add(rib);
    }
  }
  batchStaticParts(magazineGroup, new Set<THREE.Object3D>());
  root.add(magazineGroup);

  // 7. Contoured Magpul-Style Tactical Crane Buttstock
  if (!isPistol) {
    const stockLen = loadout.stock === 'stk_heavy' ? 0.22 : loadout.stock === 'stk_folding' ? 0.14 : 0.18;
    const bufferTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0155, 0.0155, stockLen, 16),
      skinBarrelMat
    );
    bufferTube.rotation.x = Math.PI / 2;
    bufferTube.position.set(0, 0.01, bodyLen * 0.24 + stockLen * 0.45);
    root.add(bufferTube);

    const s0 = bodyLen * 0.28 + stockLen * 0.2;
    const s1 = s0 + stockLen * 0.78;
    const stockShape = new THREE.Shape();
    stockShape.moveTo(s0, 0.026);
    stockShape.lineTo(s1, 0.026);
    stockShape.lineTo(s1 + 0.012, -0.076);
    stockShape.lineTo(s1 - 0.016, -0.078);
    stockShape.quadraticCurveTo(s0 + stockLen * 0.28, -0.038, s0, -0.018);
    stockShape.closePath();
    const stockGeo = new THREE.ExtrudeGeometry(stockShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    stockGeo.rotateY(-Math.PI / 2);
    stockGeo.translate(0.016, 0, 0);
    scaleGeometryUVs(stockGeo, 4.5);
    root.add(
      new THREE.Mesh(
        stockGeo,
        loadout.stock === 'stk_heavy' ? skinBodyMat : furnitureMat
      )
    );

    // Molded ribbed rubber recoil buttpad + rear QD sling swivel loop
    const buttpad = new THREE.Mesh(
      createBeveledBox(0.036, 0.106, 0.018, 0.004),
      mats.gunPolymer
    );
    buttpad.position.set(0, -0.026, s1 + 0.012);
    buttpad.rotation.x = -0.11;
    root.add(buttpad);

    const qdRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.008, 0.0022, 6, 12),
      skinTrimMat
    );
    qdRing.rotation.y = Math.PI / 2;
    qdRing.position.set(-0.022, -0.004, s0 + stockLen * 0.34);
    root.add(qdRing);
  }

  // 8. Sculpted Optics: Curved-Arch EOTech EXPS3 Reflex Sight OR Lathe Variable-Zoom Scope
  if (loadout.optic !== 'opt_none' || isSniper) {
    const isAcog = loadout.optic === 'opt_acog' || isSniper;
    if (isAcog) {
      const mountBase = new THREE.Mesh(createBeveledBox(0.026, 0.018, 0.088, 0.003), skinBodyMat);
      mountBase.position.set(0, 0.052, -0.06);
      root.add(mountBase);

      const scopePts = [
        new THREE.Vector2(0.022, -0.095),
        new THREE.Vector2(0.021, -0.068),
        new THREE.Vector2(0.0155, -0.052),
        new THREE.Vector2(0.0155, 0.035),
        new THREE.Vector2(0.024, 0.068),
        new THREE.Vector2(0.025, 0.105),
      ];
      const scopeTube = new THREE.Mesh(new THREE.LatheGeometry(scopePts, 20), mats.obsidianMetal);
      scopeTube.rotation.x = -Math.PI / 2;
      scopeTube.position.set(0, 0.079, -0.06);
      root.add(scopeTube);

      for (const rz of [-0.092, -0.028]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.0175, 0.0032, 8, 18),
          skinTrimMat
        );
        ring.position.set(0, 0.079, rz);
        root.add(ring);
      }

      const rearLens = new THREE.Mesh(new THREE.CircleGeometry(0.0185, 20), mats.opticLens);
      rearLens.position.set(0, 0.079, 0.034);
      root.add(rearLens);

      const topTurret = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0075, 0.008, 0.014, 14),
        skinTrimMat
      );
      topTurret.position.set(0, 0.1, -0.06);
      root.add(topTurret);

      const sideTurret = new THREE.Mesh(
        new THREE.CylinderGeometry(0.007, 0.0075, 0.013, 14),
        skinTrimMat
      );
      sideTurret.rotation.z = Math.PI / 2;
      sideTurret.position.set(0.022, 0.079, -0.06);
      root.add(sideTurret);
    } else {
      const mountBase = new THREE.Mesh(
        createBeveledBox(0.034, 0.012, 0.072, 0.003),
        mats.obsidianMetal
      );
      mountBase.position.set(0, 0.049, -0.062);
      root.add(mountBase);

      const hoodOuter = new THREE.Shape();
      const hw = 0.022;
      const hh = 0.039;
      const rOut = 0.0085;
      hoodOuter.moveTo(-hw, 0);
      hoodOuter.lineTo(-hw, hh - rOut);
      hoodOuter.absarc(-hw + rOut, hh - rOut, rOut, Math.PI, Math.PI * 0.5, true);
      hoodOuter.lineTo(hw - rOut, hh);
      hoodOuter.absarc(hw - rOut, hh - rOut, rOut, Math.PI * 0.5, 0, true);
      hoodOuter.lineTo(hw, 0);
      hoodOuter.lineTo(hw - 0.004, 0);
      hoodOuter.lineTo(hw - 0.004, hh - rOut);
      hoodOuter.absarc(hw - rOut, hh - rOut, rOut - 0.004, 0, Math.PI * 0.5, false);
      hoodOuter.lineTo(-hw + rOut, hh - 0.004);
      hoodOuter.absarc(-hw + rOut, hh - rOut, rOut - 0.004, Math.PI * 0.5, Math.PI, false);
      hoodOuter.lineTo(-hw + 0.004, 0);
      hoodOuter.closePath();

      const hoodGeo = new THREE.ExtrudeGeometry(hoodOuter, {
        depth: 0.046,
        bevelEnabled: true,
        bevelThickness: 0.0014,
        bevelSize: 0.0012,
        bevelSegments: 2,
      });
      hoodGeo.translate(0, 0.055, -0.083);
      scaleGeometryUVs(hoodGeo, 6.0);
      root.add(new THREE.Mesh(hoodGeo, skinBodyMat));

      const batteryDrum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.028, 14),
        furnitureMat
      );
      batteryDrum.rotation.z = Math.PI / 2;
      batteryDrum.position.set(0.006, 0.06, -0.098);
      root.add(batteryDrum);

      const windageKnob = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0038, 0.0038, 0.007, 12),
        skinTrimMat
      );
      windageKnob.rotation.z = Math.PI / 2;
      windageKnob.position.set(0.023, 0.062, -0.056);
      root.add(windageKnob);

      const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.03), mats.opticLens);
      glassPane.position.set(0, 0.076, -0.06);
      root.add(glassPane);

      const reticleDot = new THREE.Mesh(
        new THREE.CircleGeometry(0.0014, 14),
        skinEmissiveMat
      );
      reticleDot.position.set(0, 0.076, -0.058);
      root.add(reticleDot);

      const reticleRing = new THREE.Mesh(
        new THREE.RingGeometry(0.0056, 0.0066, 24),
        skinEmissiveMat
      );
      reticleRing.position.set(0, 0.076, -0.0582);
      root.add(reticleRing);
    }
  } else {
    const frontWingL = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.02, 0.009), mats.obsidianMetal);
    frontWingL.position.set(-0.0075, 0.056, -bodyLen * 0.68);
    root.add(frontWingL);
    const frontWingR = frontWingL.clone();
    frontWingR.position.x = 0.0075;
    root.add(frontWingR);

    const fiberDot = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 10), skinEmissiveMat);
    fiberDot.position.set(0, 0.058, -bodyLen * 0.68);
    root.add(fiberDot);
  }

  // 9. Sculpted Muzzle Device (Lathed Suppressor / Ported Brake / Birdcage Flash Hider)
  const muzzleTipZ = barrelZ - barrelLen * 0.5;
  let flashZ = muzzleTipZ - 0.05;
  if (loadout.muzzle === 'muz_suppressor') {
    const supPts = [
      new THREE.Vector2(0.014, -0.095),
      new THREE.Vector2(0.0195, -0.082),
      new THREE.Vector2(0.0195, 0.085),
      new THREE.Vector2(0.016, 0.095),
    ];
    const sup = new THREE.Mesh(new THREE.LatheGeometry(supPts, 20), mats.obsidianMetal);
    sup.rotation.x = Math.PI / 2;
    sup.position.set(0, 0.012, muzzleTipZ - 0.095);
    root.add(sup);

    for (let b = 0; b < 3; b++) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.0198, 0.0018, 6, 18),
        skinTrimMat
      );
      band.position.set(0, 0.012, muzzleTipZ - 0.042 - b * 0.05);
      root.add(band);
    }
    flashZ = muzzleTipZ - 0.21;
  } else if (loadout.muzzle === 'muz_compensator') {
    const comp = new THREE.Mesh(createBeveledBox(0.024, 0.022, 0.064, 0.004), skinTrimMat);
    comp.position.set(0, 0.012, muzzleTipZ - 0.032);
    root.add(comp);
    // Recessed dark lateral baffle ports so brake reads as truly ported
    for (const pz of [-0.018, -0.044]) {
      const port = new THREE.Mesh(
        new THREE.BoxGeometry(0.027, 0.011, 0.012),
        mats.obsidianMetal
      );
      port.position.set(0, 0.012, muzzleTipZ + pz);
      root.add(port);
    }
    flashZ = muzzleTipZ - 0.086;
  } else {
    const fhPts = [
      new THREE.Vector2(0.012, -0.024),
      new THREE.Vector2(0.0145, -0.015),
      new THREE.Vector2(0.014, 0.016),
      new THREE.Vector2(0.012, 0.024),
    ];
    const flashHider = new THREE.Mesh(new THREE.LatheGeometry(fhPts, 14), mats.obsidianMetal);
    flashHider.rotation.x = Math.PI / 2;
    flashHider.position.set(0, 0.012, muzzleTipZ - 0.022);
    root.add(flashHider);

    const crownCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.0142, 0.0018, 6, 14),
      skinTrimMat
    );
    crownCollar.position.set(0, 0.012, muzzleTipZ - 0.008);
    root.add(crownCollar);
  }

  // 10. Underbarrel Slot (PEQ-15 Laser Box or Angled/Vertical Foregrip)
  let laserBeam: THREE.Mesh | null = null;
  const supportZ = -bodyLen * 0.72 - barrelLen * 0.24;
  if (!isPistol && loadout.underbarrel !== 'und_none') {
    if (loadout.underbarrel === 'und_laser') {
      const peq = new THREE.Mesh(createBeveledBox(0.022, 0.019, 0.068, 0.004), mats.obsidianMetal);
      peq.position.set(0.032, 0.006, supportZ);
      root.add(peq);

      if (includeHands) {
        const beamGeo = new THREE.CylinderGeometry(0.0022, 0.0022, 14, 6);
        beamGeo.rotateX(Math.PI / 2);
        beamGeo.translate(0, 0, -7);
        laserBeam = new THREE.Mesh(
          beamGeo,
          new THREE.MeshBasicNodeMaterial({
            color: 0x2dd4bf,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
          })
        );
        laserBeam.position.set(0.032, 0.006, supportZ - 0.034);
        root.add(laserBeam);
      }
    } else {
      const gripUnder = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0125, 0.068, 6, 12),
        mats.gunPolymer
      );
      gripUnder.position.set(0, -0.056, supportZ);
      gripUnder.rotation.x = loadout.underbarrel === 'und_angled' ? 0.62 : 0.06;
      root.add(gripUnder);
    }
  }

  // 11. Articulated Gloved Hands & MultiCam BDU Forearms (omitted when includeHands === false for Gunsmith 3D)
  let rightHandGroup: THREE.Group | null = null;
  let leftHandGroup: THREE.Group | null = null;
  if (includeHands) {
    rightHandGroup = buildGlovedHandGroup(
      [0.006, -0.078, 0.048],
      [0.19, -0.32, 0.36],
      [0.012, -0.088, 0.068],
      false
    );
    root.add(rightHandGroup);

    if (!isPistol) {
      leftHandGroup = buildGlovedHandGroup(
        [-0.014, -0.026, supportZ + 0.025],
        [-0.33, -0.34, 0.16],
        [-0.026, -0.042, supportZ + 0.042],
        true
      );
    } else {
      leftHandGroup = buildGlovedHandGroup(
        [-0.024, -0.08, 0.032],
        [-0.33, -0.3, 0.24],
        [-0.036, -0.09, 0.052],
        true
      );
    }
    root.add(leftHandGroup);
  }

  // Multi-plane Pure TSL Starburst Muzzle Flash
  const isSuppressed = loadout.muzzle === 'muz_suppressor';
  const flashMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const fUv = uv().sub(0.5);
  const fRad = length(fUv).mul(2.0);
  const fCore = float(1.0).sub(smoothstep(0.0, 0.55, fRad));
  const fHalo = float(1.0).sub(smoothstep(0.18, 1.0, fRad));
  flashMat.colorNode = mix(
    color(isSuppressed ? 0x38bdf8 : 0xff7b1a),
    color(isSuppressed ? 0xe0f7ff : 0xfff8dc),
    fCore
  ).mul(2.4);
  flashMat.opacityNode = clamp(fHalo.mul(0.92), 0.0, 1.0);

  const flashPlanes: THREE.BufferGeometry[] = [];
  const starScale = isSuppressed ? 0.14 : 0.24;
  for (let p = 0; p < 3; p++) {
    const g = new THREE.PlaneGeometry(starScale, starScale * 1.15);
    g.rotateZ((p * Math.PI) / 3);
    flashPlanes.push(g);
  }
  const axialFlame = new THREE.PlaneGeometry(starScale * 0.65, starScale * 1.35);
  axialFlame.rotateY(Math.PI / 2);
  axialFlame.translate(0, 0, -starScale * 0.35);
  flashPlanes.push(axialFlame);
  const mergedFlashGeo = mergeGeometries(flashPlanes, false) ?? new THREE.ConeGeometry(0.06, 0.21, 5);
  flashPlanes.forEach((g) => g.dispose());

  const muzzleFlash = new THREE.Mesh(mergedFlashGeo, flashMat);
  muzzleFlash.position.set(0, 0.012, flashZ);
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  // Batch rigid viewmodel parts per material while preserving animated bolt, charging handle,
  // thermal-glow barrel, muzzle flash, detachable magazine, and articulated hand sub-rigs.
  const keepViewmodel = new Set<THREE.Object3D>([
    muzzleFlash,
    ejectionPort,
    chargingHandle,
    barrel,
    magazineGroup,
  ]);
  if (laserBeam) keepViewmodel.add(laserBeam);
  if (leftHandGroup) keepViewmodel.add(leftHandGroup);
  if (rightHandGroup) keepViewmodel.add(rightHandGroup);
  batchStaticParts(root, keepViewmodel);

  return {
    root,
    muzzleFlash,
    laserBeam,
    boltMesh: ejectionPort,
    boltBaseZ: -0.06,
    chargingHandle,
    chargingBaseZ: -0.01,
    barrelHeatUniform: uBarrelHeat,
    magazineGroup,
    magazineBasePos: magazineGroup.position.clone(),
    leftHandGroup,
    leftHandBasePos: leftHandGroup ? leftHandGroup.position.clone() : new THREE.Vector3(),
    rightHandGroup,
    bladeGroup: null,
  };
}

/**
 * Builds Bilge's 200 HP Autonomous Suppression Turret (composite).
 */
export function buildTurretModel(mats: MaterialLibrary): {
  root: THREE.Group;
  headPivot: THREE.Group;
} {
  const root = new THREE.Group();

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.65, 16), mats.contactShadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 0.68, 8), mats.obsidianMetal);
    leg.position.set(Math.cos(angle) * 0.26, 0.3, Math.sin(angle) * 0.26);
    leg.rotation.z = Math.cos(angle) * 0.45;
    leg.rotation.x = -Math.sin(angle) * 0.45;
    root.add(leg);
  }

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.22, 12), mats.brushedBronze);
  pedestal.position.y = 0.62;
  root.add(pedestal);

  const headPivot = new THREE.Group();
  headPivot.position.y = 0.85;
  const housing = new THREE.Mesh(createBeveledBox(0.36, 0.24, 0.46, 0.025), mats.obsidianMetal);
  headPivot.add(housing);

  const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.06), mats.turquoiseEmissive);
  sensor.position.set(0, 0.06, 0.23);
  headPivot.add(sensor);

  const barrelL = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.46, 10), mats.gunBarrel);
  barrelL.rotation.x = Math.PI / 2;
  barrelL.position.set(-0.08, -0.02, 0.36);
  headPivot.add(barrelL);

  const barrelR = barrelL.clone();
  barrelR.position.x = 0.08;
  headPivot.add(barrelR);

  root.add(headPivot);
  return { root, headPivot };
}

/**
 * Builds an authentic weathered stone Orkhon Inscription Monolith Stele landmark.
 */
export function buildMonolithModel(mats: MaterialLibrary, height = 7.5): THREE.Group {
  const g = new THREE.Group();

  const baseStep1 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.38, 2.5), mats.darkConcrete);
  baseStep1.position.y = 0.19;
  baseStep1.castShadow = true;
  baseStep1.receiveShadow = true;
  g.add(baseStep1);

  const baseStep2 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.38, 1.85), mats.sandstoneWall);
  baseStep2.position.y = 0.56;
  baseStep2.castShadow = true;
  baseStep2.receiveShadow = true;
  g.add(baseStep2);

  const bronzeCollar = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.24, 1.15), mats.brushedBronze);
  bronzeCollar.position.y = 0.86;
  g.add(bronzeCollar);

  const stele = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.88, height, 4),
    mats.sandstoneWall
  );
  stele.rotation.y = Math.PI / 4;
  stele.scale.set(1.25, 1, 0.65);
  stele.position.y = 0.95 + height / 2;
  stele.castShadow = true;
  stele.receiveShadow = true;
  g.add(stele);

  for (let i = 0; i < 3; i++) {
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.02 - i * 0.12, 0.14, 0.88 - i * 0.08),
      mats.brushedBronze
    );
    plaque.position.y = 2.0 + i * (height * 0.26);
    g.add(plaque);
  }

  const capstone = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.1, 4), mats.obsidianMetal);
  capstone.rotation.y = Math.PI / 4;
  capstone.scale.set(1.25, 1, 0.65);
  capstone.position.y = 0.95 + height + 0.52;
  g.add(capstone);

  const runeInlay = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, height * 0.62, 0.82),
    mats.turquoiseEmissive
  );
  runeInlay.position.y = 0.95 + height * 0.48;
  g.add(runeInlay);

  return g;
}

/**
 * Builds a sculpted 4x4 Armored Tactical MRAP / Reconnaissance Vehicle (sloped armored hull,
 * flared fenders, deep-tread offroad tires, steel bull-bar, roof cupola; grounded at y = 0).
 */
export function buildBuggyModel(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(2.75, 24), mats.contactShadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  g.add(shadow);

  // Continuous Sloped Armored Hull Side Silhouette (ExtrudeGeometry — zero stacked Minecraft boxes!)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.15, 0.54); // rear lower skid
  hullShape.lineTo(2.12, 0.56); // front skid base
  hullShape.lineTo(2.26, 0.88); // angled armored radiator grille
  hullShape.lineTo(2.08, 1.24); // sloped nose hood front
  hullShape.lineTo(1.06, 1.38); // sloped armored hood cowl
  hullShape.lineTo(0.68, 1.98); // raked armored windshield pillar
  hullShape.lineTo(-1.35, 2.0); // armored cabin roof
  hullShape.lineTo(-1.92, 1.48); // fastback rear engine hatch
  hullShape.lineTo(-2.22, 1.15); // rear tailgate
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.92,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 2,
  });
  hullGeo.rotateY(-Math.PI / 2);
  hullGeo.translate(0.96, 0, 0);
  scaleGeometryUVs(hullGeo, 0.48);
  const hull = new THREE.Mesh(hullGeo, mats.tacticalFabric);
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);

  // Lower armored V-hull undercarriage & dark side rocker skirts
  const underHull = new THREE.Mesh(createBeveledBox(1.86, 0.34, 4.18, 0.06), mats.obsidianMetal);
  underHull.position.set(0, 0.54, 0.0);
  g.add(underHull);

  // Raked Armored Ballistic Windshield + Side Armored Cabin Windows
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.58, 0.06), mats.glassTinted);
  windshield.position.set(0, 1.66, 0.91);
  windshield.rotation.x = -0.56;
  g.add(windshield);

  for (const sx of [-1.04, 1.04]) {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 1.42), mats.glassTinted);
    sideWin.position.set(sx, 1.68, -0.26);
    g.add(sideWin);

    // Flared wheel-arch fenders over front & rear axles
    for (const wz of [-1.38, 1.36]) {
      const fender = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.62, 0.42, 14, 1, false, 0, Math.PI),
        mats.obsidianMetal
      );
      fender.rotation.z = Math.PI / 2;
      fender.position.set(sx * 1.04, 0.58, wz);
      g.add(fender);
    }
  }

  // Tubular Steel Front Bull-Bar Brush Guard & Tow Shackles
  const bullBar = new THREE.Mesh(createBeveledBox(2.14, 0.22, 0.2, 0.04), mats.obsidianMetal);
  bullBar.position.set(0, 0.72, 2.28);
  g.add(bullBar);

  for (const bx of [-0.55, 0.55]) {
    const upright = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.54, 10),
      mats.gunBarrel
    );
    upright.position.set(bx, 0.98, 2.28);
    upright.rotation.x = -0.24;
    g.add(upright);
  }
  const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.24, 10), mats.gunBarrel);
  topBar.rotation.z = Math.PI / 2;
  topBar.position.set(0, 1.2, 2.22);
  g.add(topBar);

  // Heavy Off-Road Tires with Rounded Sidewall Torus + Recessed Steel Beadlock Rims
  const tireRimGeo = new THREE.TorusGeometry(0.36, 0.16, 10, 20);
  tireRimGeo.rotateY(Math.PI / 2);
  const tireCoreGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.34, 18);
  tireCoreGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.24, 0.25, 0.38, 12);
  hubGeo.rotateZ(Math.PI / 2);

  const wheelPositions: Array<[number, number]> = [
    [-1.12, 1.36],
    [1.12, 1.36],
    [-1.12, -1.38],
    [1.12, -1.38],
  ];
  for (const [wx, wz] of wheelPositions) {
    const tireCore = new THREE.Mesh(tireCoreGeo, mats.rubberTire);
    tireCore.position.set(wx, 0.52, wz);
    tireCore.castShadow = true;
    g.add(tireCore);

    const sidewall = new THREE.Mesh(tireRimGeo, mats.rubberTire);
    sidewall.position.set(wx, 0.52, wz);
    g.add(sidewall);

    const hub = new THREE.Mesh(hubGeo, mats.gunBarrel);
    hub.position.set(wx, 0.52, wz);
    g.add(hub);
  }

  // Rear Mounted Spare Tire + Jerry Can
  const spare = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.13, 8, 16), mats.rubberTire);
  spare.position.set(-0.34, 1.18, -2.26);
  g.add(spare);

  const jerryCan = new THREE.Mesh(createBeveledBox(0.32, 0.46, 0.18, 0.03), mats.gunFde);
  jerryCan.position.set(0.48, 1.16, -2.2);
  g.add(jerryCan);

  // Recessed Round Tactical LED Headlights & Crimson Taillights
  for (const hx of [-0.72, 0.72]) {
    const headlamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.12, 0.08, 14),
      mats.warmLanternEmissive
    );
    headlamp.rotation.x = Math.PI / 2;
    headlamp.position.set(hx, 1.02, 2.2);
    g.add(headlamp);

    const taillamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.1, 0.06),
      mats.crimsonEmissive
    );
    taillamp.position.set(hx, 1.06, -2.2);
    g.add(taillamp);
  }

  // Armored Roof Turret Cupola Ring + Whip Radio Antenna
  const cupolaBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.48, 0.16, 18),
    mats.obsidianMetal
  );
  cupolaBase.position.set(0, 2.08, -0.32);
  g.add(cupolaBase);

  const roofRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 8, 18), mats.gunBarrel);
  roofRing.rotation.x = Math.PI / 2;
  roofRing.position.set(0, 2.18, -0.32);
  g.add(roofRing);

  const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 1.65, 6), mats.gunBarrel);
  whip.position.set(-0.78, 2.68, -1.22);
  whip.rotation.x = -0.14;
  g.add(whip);

  return g;
}

/**
 * Pure TSL Volumetric Sun God-Ray / Light Shaft Node Material
 * with soft grazing Fresnel fade, height attenuation, and animated atmospheric dust shimmer.
 */
export function createVolumetricGodRayMaterial(
  colorHex: number,
  opacity = 0.14
): VolumetricGodRayHandle {
  const uTime = uniform(0);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const nDotV = abs(dot(normalize(normalWorld), viewDir));
  const edgeSoft = pow(nDotV, 1.85);
  const vUv = uv();
  const vertFade = smoothstep(0.0, 0.22, vUv.y).mul(smoothstep(1.0, 0.35, vUv.y));
  const dust = float(0.8).add(
    sin(vUv.x.mul(18.0).add(uTime.mul(0.4)))
      .mul(cos(vUv.y.mul(12.0).sub(uTime.mul(0.55))))
      .mul(0.2)
  );

  material.colorNode = color(colorHex);
  material.opacityNode = clamp(edgeSoft.mul(vertFade).mul(dust).mul(opacity), 0.0, 1.0);

  return { material, uTime };
}

/**
 * Pure TSL Realistic Animated Caspian Sea Water Node Material
 * with Gerstner-style wave swells, subsurface emerald wave scattering,
 * dynamic foam whitecaps, Fresnel sky reflections, and golden sun glint.
 */
export function createRealisticOceanMaterial(): RealisticOceanHandle {
  const uTime = uniform(0);
  const uSunDir = uniform(new THREE.Vector3(0.4, 0.3, -0.85).normalize());
  const uDeepColor = uniform(new THREE.Color(0x0b2434));
  const uShallowColor = uniform(new THREE.Color(0x1f4b5e));
  const uSkyColor = uniform(new THREE.Color(0x7ba0be));
  const uSunColor = uniform(new THREE.Color(0xffdfa8));

  const material = new THREE.MeshBasicNodeMaterial();

  // Vertex wave displacement (plane rotated -PI/2 on X => local +Z maps to world +Y)
  const localPos = positionLocal;
  const swell1 = sin(localPos.x.mul(0.14).add(uTime.mul(1.15)))
    .mul(cos(localPos.y.mul(0.12).add(uTime.mul(0.85))))
    .mul(0.34);
  const swell2 = sin(localPos.x.mul(0.28).add(localPos.y.mul(0.22)).add(uTime.mul(1.8))).mul(0.15);
  const vertWave = swell1.add(swell2);
  material.positionNode = localPos.add(vec3(float(0.0), float(0.0), vertWave));

  // Fragment procedural multi-octave wave normal, Fresnel reflection, subsurface scatter & whitecaps
  const wp = positionWorld;
  const px = wp.x;
  const pz = wp.z;

  const fragWave = sin(px.mul(0.14).add(uTime.mul(1.15)))
    .mul(cos(pz.mul(0.12).add(uTime.mul(0.85))))
    .mul(0.34)
    .add(sin(px.mul(0.28).sub(pz.mul(0.22)).add(uTime.mul(1.8))).mul(0.15));

  const wx = cos(px.mul(0.24).add(uTime.mul(1.35)))
    .mul(0.14)
    .add(cos(px.mul(0.65).sub(pz.mul(0.42)).add(uTime.mul(2.1))).mul(0.08))
    .add(sin(px.mul(1.45).add(pz.mul(1.12)).sub(uTime.mul(2.8))).mul(0.04));

  const wz = sin(pz.mul(0.22).add(uTime.mul(1.1)))
    .mul(0.14)
    .add(sin(px.mul(0.52).add(pz.mul(0.72)).sub(uTime.mul(1.9))).mul(0.08))
    .add(cos(px.mul(1.25).sub(pz.mul(1.55)).add(uTime.mul(2.6))).mul(0.04));

  const N = normalize(vec3(wx.negate(), float(1.0), wz.negate()));
  const V = normalize(cameraPosition.sub(wp));
  const nDotV = clamp(dot(N, V), 0.0, 1.0);
  const fresnel = float(0.04).add(pow(float(1.0).sub(nDotV), 4.0).mul(0.96));

  // Subsurface emerald wave-crest translucency
  const sssDir = uSunDir.negate().add(N.mul(0.5));
  const sss = pow(clamp(dot(V, sssDir), 0.0, 1.0), 3.0).mul(smoothstep(0.0, 0.38, fragWave));

  const baseCol = mix(uDeepColor, uShallowColor, clamp(N.y.mul(0.5).add(0.35), 0.0, 1.0)).add(
    vec3(0.08, 0.36, 0.38).mul(sss.mul(0.65))
  );

  let waterCol = mix(baseCol, uSkyColor, fresnel.mul(0.78));

  // Dynamic whitecap sea foam on steep crests
  const foamNoise = float(0.5).add(
    sin(px.mul(1.7).add(uTime.mul(1.6)))
      .mul(cos(pz.mul(1.9).sub(uTime.mul(1.4))))
      .mul(0.5)
  );
  const foam = smoothstep(0.32, 0.46, fragWave.add(foamNoise.mul(0.08)));
  waterCol = mix(waterCol, vec3(0.86, 0.91, 0.94), foam.mul(0.52));

  // Crisp golden sun specular glint across waves
  const H = normalize(uSunDir.add(V));
  const nDotH = max(dot(N, H), 0.0);
  const spec = pow(nDotH, 120.0).mul(1.75).add(pow(nDotH, 18.0).mul(0.22));
  waterCol = waterCol.add(uSunColor.mul(spec));

  // Atmospheric horizon fog blend
  const dist = length(cameraPosition.sub(wp));
  const fogFactor = dist.mul(0.0052);
  const fogAmt = clamp(float(1.0).sub(exp(fogFactor.mul(fogFactor).negate())), 0.0, 0.92);
  material.colorNode = mix(waterCol, uSkyColor.mul(0.88), fogAmt);

  return {
    material,
    uTime,
    uSunDir,
    uDeepColor,
    uShallowColor,
    uSkyColor,
    uSunColor,
  };
}

/**
 * Pure TSL Volumetric 3D Smoke Node Material with radial blast cutout parameter (2.5s clearing).
 */
export function createVolumetricSmokeMaterial(): VolumetricSmokeHandle {
  const uTime = uniform(0);
  const uOpacity = uniform(0.84);
  const uCutoutStrength = uniform(0.0);

  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Billowing vertex displacement along surface normals
  const lp = positionLocal;
  const wave = sin(lp.x.mul(2.4).add(uTime.mul(1.4)))
    .mul(cos(lp.y.mul(2.2).sub(uTime.mul(1.1))))
    .mul(0.16);
  material.positionNode = lp.add(normalLocal.mul(wave));

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const nDotV = abs(dot(normalize(normalWorld), viewDir));
  const edgeFade = pow(nDotV, 1.95);

  const swirl = float(0.5).add(
    sin(lp.x.mul(3.1).add(uTime.mul(0.9)))
      .mul(cos(lp.z.mul(2.9).sub(uTime.mul(0.7))))
      .mul(0.5)
  );
  const baseCol = color(0x9ca5ab);
  const highlightCol = color(0xd8ccb8);
  const shaded = mix(baseCol.mul(0.76), baseCol.mul(1.1), swirl);
  material.colorNode = mix(shaded, highlightCol, float(1.0).sub(nDotV).mul(0.2));

  const centerDist = length(lp.xz).div(2.2);
  const cutoutMask = smoothstep(0.25, 0.85, centerDist);
  const alpha = edgeFade.mul(uOpacity).mul(mix(float(1.0), cutoutMask.mul(0.25), uCutoutStrength));
  material.opacityNode = clamp(alpha, 0.0, 0.86);

  return { material, uTime, uOpacity, uCutoutStrength };
}

/**
 * Pure TSL Towering Turquoise EMP Ring Node Material for Steppe Siege BR.
 */
export function createEmpRingMaterial(): EmpRingHandle {
  const uTime = uniform(0);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const vUv = uv();
  const scan = float(0.5).add(sin(vUv.y.mul(42.0).sub(uTime.mul(4.5))).mul(0.5));
  const hex = float(0.5).add(
    sin(vUv.x.mul(80.0).add(uTime.mul(1.2)))
      .mul(cos(vUv.y.mul(28.0)))
      .mul(0.5)
  );
  const vFade = smoothstep(1.0, 0.15, vUv.y);
  const alpha = float(0.14).add(scan.mul(0.14)).add(hex.mul(0.08)).mul(vFade);

  material.colorNode = color(0x2dd4bf).mul(float(0.9).add(scan.mul(0.4)));
  material.opacityNode = clamp(alpha, 0.0, 1.0);

  return { material, uTime };
}
