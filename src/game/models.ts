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

    const geos = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    // Defensive: on any attribute mismatch keep the original parts rather than
    // silently deleting visual equipment from the enemy silhouette.
    if (!merged) continue;

    for (const mesh of meshes) root.remove(mesh);
    const batched = new THREE.Mesh(merged, material);
    batched.castShadow = meshes.some((mesh) => mesh.castShadow);
    root.add(batched);
  }
}

export function buildOperatorModel(
  archetype: EnemyArchetype,
  entityId: string,
  mats: MaterialLibrary
): {
  root: THREE.Group;
  headMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  visorMat: THREE.MeshPhysicalNodeMaterial;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  weaponPivot: THREE.Group;
  telegraphLaser: THREE.Mesh;
} {
  const root = new THREE.Group();

  const scale = archetype === 'heavy' ? 1.12 : archetype === 'marksman' ? 0.97 : 1.0;
  const trimColor =
    archetype === 'heavy' ? 0xf59e0b : archetype === 'marksman' ? 0xef4444 : 0xe11d48;

  const uniformColor =
    archetype === 'heavy' ? 0x2c3230 : archetype === 'marksman' ? 0x3b4239 : 0x313834;
  const armorColor =
    archetype === 'heavy' ? 0x22262b : archetype === 'marksman' ? 0x2b3130 : 0x1d2227;

  // Physical woven BDU uniform with grazing-angle cloth sheen
  const uniformMat = new THREE.MeshPhysicalNodeMaterial({
    color: uniformColor,
    roughness: 0.88,
    metalness: 0.03,
    sheen: 0.55,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0x95a092),
  });
  const armorMat = new THREE.MeshPhysicalNodeMaterial({
    color: armorColor,
    roughness: 0.42,
    metalness: 0.52,
    clearcoat: 0.24,
    clearcoatRoughness: 0.38,
  });
  const skinBalaclavaMat = new THREE.MeshPhysicalNodeMaterial({
    color: 0x1b1d20,
    roughness: 0.9,
    metalness: 0.02,
    sheen: 0.4,
    sheenRoughness: 0.8,
  });
  const visorMat = new THREE.MeshPhysicalNodeMaterial({
    color: trimColor,
    emissive: trimColor,
    emissiveIntensity: 1.25,
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });

  // Ground contact shadow disc (prevents floating)
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.62, 18), mats.contactShadow);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  // Articulated anatomical legs (Capsule legs + kneepads + tactical combat boots)
  const buildLeg = (side: number): THREE.Mesh => {
    const legRoot = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.088, 0.48, 5, 10),
      uniformMat
    );
    legRoot.position.set(side * 0.135, 0.41, 0);
    legRoot.castShadow = true;
    legRoot.userData = { entityId, hitPart: 'body' };

    const kneepad = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.052, 0.06, 4, 8),
      mats.gunPolymer
    );
    kneepad.position.set(0, -0.02, 0.072);
    legRoot.add(kneepad);

    const boot = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.13, 0.24),
      mats.gloveLeather
    );
    boot.position.set(0, -0.34, 0.045);
    legRoot.add(boot);

    return legRoot;
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  root.add(leftLeg);
  root.add(rightLeg);

  // Pelvis / Tactical Duty Belt
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.22, 0.14, 12),
    mats.gunPolymer
  );
  belt.position.set(0, 0.78, 0);
  belt.scale.set(1.12, 1, 0.72);
  belt.userData = { entityId, hitPart: 'body' };
  root.add(belt);

  // Tapered Upper Torso Jacket (primary body hitbox)
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.2, 0.56, 12),
    uniformMat
  );
  torso.position.set(0, 1.09, 0);
  torso.scale.set(1.16, 1, 0.74);
  torso.castShadow = true;
  torso.userData = { entityId, hitPart: 'body' };
  root.add(torso);

  // Ceramic Ballistic Plate Carrier (angled front & rear armor plates)
  const carrier = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.44, 0.28),
    armorMat
  );
  carrier.position.set(0, 1.13, 0.01);
  carrier.castShadow = true;
  carrier.userData = { entityId, hitPart: 'body' };
  root.add(carrier);

  // 3 Front Tactical Rifle Mag Pouches
  for (let i = -1; i <= 1; i++) {
    const pouch = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.14, 0.065),
      mats.gunPolymer
    );
    pouch.position.set(i * 0.105, 1.01, 0.16);
    pouch.userData = { entityId, hitPart: 'body' };
    root.add(pouch);
  }

  // Flowing Wind-Reactive Tactical Shemagh / Scarf Tail on shoulders
  const scarfGeo = new THREE.PlaneGeometry(0.22, 0.46, 3, 6);
  const scarf = new THREE.Mesh(scarfGeo, mats.canopyCloth);
  scarf.position.set(-0.08, 1.18, -0.27);
  scarf.rotation.x = 0.16;
  root.add(scarf);

  // Anatomical Arms
  for (const side of [-1, 1]) {
    const upperArm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.068, 0.24, 4, 8),
      uniformMat
    );
    upperArm.position.set(side * 0.31, 1.22, 0.05);
    upperArm.rotation.z = side * 0.26;
    upperArm.rotation.x = -0.35;
    upperArm.castShadow = true;
    upperArm.userData = { entityId, hitPart: 'body' };
    root.add(upperArm);

    const forearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.056, 0.22, 4, 8),
      uniformMat
    );
    forearm.position.set(side * 0.25, 1.07, 0.22);
    forearm.rotation.x = Math.PI * 0.42;
    forearm.rotation.z = -side * 0.3;
    root.add(forearm);

    const shoulderArmor = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65),
      archetype === 'heavy' ? mats.brushedBronze : armorMat
    );
    shoulderArmor.position.set(side * 0.32, 1.32, 0.0);
    shoulderArmor.rotation.z = -side * 0.45;
    root.add(shoulderArmor);
  }

  // Tactical Hydration / Comms Pack + Whip Antenna
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.4, 0.14),
    mats.gunPolymer
  );
  pack.position.set(0, 1.13, -0.2);
  root.add(pack);

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.008, 0.46, 6),
    mats.gunBarrel
  );
  antenna.position.set(-0.12, 1.48, -0.22);
  antenna.rotation.x = -0.15;
  root.add(antenna);

  // Subsurface Skin Neck + Exposed Eye-Bridge beneath Balaclava
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.074, 0.086, 0.13, 10),
    mats.skinSubsurface
  );
  neck.position.set(0, 1.41, 0);
  root.add(neck);

  // Head / FAST Ballistic Helmet (dedicated headshot hitbox)
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 16, 14),
    skinBalaclavaMat
  );
  head.position.set(0, 1.56, 0);
  head.scale.set(0.95, 1.08, 1.02);
  head.castShadow = true;
  head.userData = { entityId, hitPart: 'head' };
  root.add(head);

  // Subsurface Skin Bridge around eyes behind clearcoated ballistic goggles
  const skinBridge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.075, 12, 1, true, -Math.PI * 0.35, Math.PI * 0.7),
    mats.skinSubsurface
  );
  skinBridge.position.set(0, 1.57, 0.012);
  root.add(skinBridge);

  // Curved Ballistic Helmet Shell
  const helmetDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.164, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
    armorMat
  );
  helmetDome.position.set(0, 1.585, -0.008);
  helmetDome.rotation.x = -0.14;
  helmetDome.castShadow = true;
  helmetDome.userData = { entityId, hitPart: 'head' };
  root.add(helmetDome);

  // NVG Shroud & Tactical Comms Ear-Pro Cups
  const nvgShroud = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.065, 0.05),
    mats.obsidianMetal
  );
  nvgShroud.position.set(0, 1.65, 0.145);
  nvgShroud.userData = { entityId, hitPart: 'head' };
  root.add(nvgShroud);

  for (const side of [-1, 1]) {
    const earCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, 0.04, 10),
      mats.gunPolymer
    );
    earCup.rotation.z = Math.PI / 2;
    earCup.position.set(side * 0.15, 1.55, 0);
    root.add(earCup);
  }

  // Curved Clearcoated Ballistic Tactical Goggles / Visor
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.149, 0.149, 0.058, 14, 1, true, -Math.PI * 0.32, Math.PI * 0.64),
    visorMat
  );
  visor.position.set(0, 1.57, 0.022);
  visor.userData = { entityId, hitPart: 'head' };
  root.add(visor);

  // Weapon Pivot & Detailed Enemy Rifle
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.22, 1.11, 0.24);
  const rifleBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.1, archetype === 'marksman' ? 0.78 : 0.54),
    mats.gunBody
  );
  rifleBody.position.set(0, 0, 0.2);
  weaponPivot.add(rifleBody);

  const rifleMag = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.15, 0.07),
    mats.gunPolymer
  );
  rifleMag.position.set(0, -0.1, 0.24);
  rifleMag.rotation.x = 0.22;
  weaponPivot.add(rifleMag);

  const rifleBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.019, archetype === 'marksman' ? 0.52 : 0.3, 10),
    mats.gunBarrel
  );
  rifleBarrel.rotation.x = Math.PI / 2;
  rifleBarrel.position.set(0, 0.018, archetype === 'marksman' ? 0.72 : 0.52);
  weaponPivot.add(rifleBarrel);

  // Attack Telegraph Laser Sight
  const laserGeo = new THREE.CylinderGeometry(0.008, 0.008, 18, 6);
  laserGeo.rotateX(Math.PI / 2);
  laserGeo.translate(0, 0, 9.4);
  const laserMat = new THREE.MeshBasicNodeMaterial({
    color: archetype === 'marksman' ? 0xff2a44 : 0xf59e0b,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const telegraphLaser = new THREE.Mesh(laserGeo, laserMat);
  telegraphLaser.visible = false;
  weaponPivot.add(telegraphLaser);

  root.add(weaponPivot);
  root.scale.setScalar(scale);

  // Collapse the rigid cosmetic parts into one mesh per material (see batchStaticParts).
  // Raycast targets, walk-cycle legs and the animated visor stay as individual meshes.
  batchStaticParts(root, new Set<THREE.Object3D>([head, torso, leftLeg, rightLeg, visor, weaponPivot]));

  return {
    root,
    headMesh: head,
    bodyMesh: torso,
    visorMat,
    leftLeg,
    rightLeg,
    weaponPivot,
    telegraphLaser,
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
 * Builds a photorealistic First-Person Weapon Viewmodel with chamfered machined steel
 * receiver, brass ejection bolt, picatinny rails, ventilated octagonal handguard,
 * beveled physical glass-lensed optics, articulated gloved fingers, and woven BDU sleeves.
 */
export function buildWeaponViewmodel(
  weaponId: WeaponId,
  loadout: WeaponLoadout,
  mats: MaterialLibrary
): {
  root: THREE.Group;
  muzzleFlash: THREE.Mesh;
  laserBeam: THREE.Mesh | null;
  boltMesh: THREE.Mesh | null;
  boltBaseZ: number;
  chargingHandle: THREE.Mesh | null;
  chargingBaseZ: number;
  barrelHeatUniform: { value: number } | null;
} {
  const root = new THREE.Group();

  // Realistic tactical gloved hand with articulated fingers + tapered woven BDU forearm sleeve
  const addGlovedHand = (
    handPos: [number, number, number],
    armStart: [number, number, number],
    armEnd: [number, number, number],
    isLeft: boolean
  ) => {
    const palm = new THREE.Mesh(createBeveledBox(0.066, 0.068, 0.084, 0.012), mats.gloveLeather);
    palm.position.set(handPos[0], handPos[1], handPos[2]);
    root.add(palm);

    // Molded carbon knuckle protector + 4 articulated fingers gripping the rifle
    const knuckles = new THREE.Mesh(
      createBeveledBox(0.068, 0.02, 0.042, 0.006),
      mats.gunPolymer
    );
    knuckles.position.set(handPos[0], handPos[1] + 0.026, handPos[2] - 0.014);
    root.add(knuckles);

    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0085, 0.036, 4, 8),
        mats.gloveLeather
      );
      finger.position.set(
        handPos[0] + (isLeft ? 0.026 : -0.024),
        handPos[1] + (isLeft ? 0.012 : -0.015 + f * 0.012),
        handPos[2] - 0.025 + f * 0.018
      );
      finger.rotation.z = isLeft ? -0.95 : 1.1;
      root.add(finger);
    }

    // Thumb resting along receiver/handguard
    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0095, 0.038, 4, 8),
      mats.gloveLeather
    );
    thumb.position.set(
      handPos[0] + (isLeft ? -0.022 : 0.022),
      handPos[1] + 0.032,
      handPos[2] - 0.018
    );
    thumb.rotation.x = Math.PI * 0.42;
    root.add(thumb);

    // Tapered woven BDU forearm sleeve with subtle wrist cuff strap
    const pA = new THREE.Vector3(...armStart);
    const pB = new THREE.Vector3(...armEnd);
    const len = pA.distanceTo(pB);
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.058, Math.max(0.08, len), 14),
      mats.tacticalFabric
    );
    sleeve.position.copy(pA).add(pB).multiplyScalar(0.5);
    sleeve.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      pB.clone().sub(pA).normalize()
    );
    root.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.044, 0.038, 12), mats.gloveLeather);
    cuff.position.copy(pB);
    cuff.quaternion.copy(sleeve.quaternion);
    root.add(cuff);
  };

  if (weaponId === 'kama') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.14, 12), mats.gunPolymer);
    handle.position.set(0, -0.06, 0);
    root.add(handle);

    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.018, 0.025, 12), mats.brushedBronze);
    pommel.position.set(0, -0.14, 0);
    root.add(pommel);

    const guard = new THREE.Mesh(createBeveledBox(0.062, 0.016, 0.078, 0.003), mats.brushedBronze);
    guard.position.set(0, 0.016, 0);
    root.add(guard);

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0);
    bladeShape.lineTo(0.044, 0.01);
    bladeShape.quadraticCurveTo(0.052, 0.18, 0.012, 0.31);
    bladeShape.lineTo(0, 0.25);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
    });
    const blade = new THREE.Mesh(bladeGeo, mats.gunBarrel);
    blade.position.set(-0.004, 0.02, -0.02);
    blade.rotation.y = Math.PI / 2;
    root.add(blade);

    addGlovedHand([0.008, -0.06, 0.01], [0.16, -0.32, 0.26], [0.015, -0.09, 0.02], false);

    const dummyFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.01),
      new THREE.MeshBasicNodeMaterial({ visible: false })
    );
    root.add(dummyFlash);
    return {
      root,
      muzzleFlash: dummyFlash,
      laserBeam: null,
      boltMesh: null,
      boltBaseZ: 0,
      chargingHandle: null,
      chargingBaseZ: 0,
      barrelHeatUniform: null,
    };
  }

  const isSniper = weaponId === 'bora338';
  const isSmg = weaponId === 'kirgiz9';
  const isPistol = weaponId === 'sarsilmaz9x';
  const isShotgun = weaponId === 'turan12';

  const bodyLen = isSniper ? 0.5 : isPistol ? 0.21 : isSmg ? 0.29 : 0.4;
  const barrelLen = isSniper ? 0.44 : isPistol ? 0.09 : isShotgun ? 0.35 : isSmg ? 0.17 : 0.26;

  // 1. Chamfered Machined Upper & Lower Receiver (catches realistic edge highlights!)
  const upperReceiver = new THREE.Mesh(
    createBeveledBox(0.048, 0.046, bodyLen, 0.006),
    mats.gunBody
  );
  upperReceiver.position.set(0, 0.014, -bodyLen * 0.24);
  root.add(upperReceiver);

  const lowerReceiver = new THREE.Mesh(
    createBeveledBox(0.044, 0.036, bodyLen * 0.72, 0.005),
    mats.obsidianMetal
  );
  lowerReceiver.position.set(0, -0.022, -bodyLen * 0.14);
  root.add(lowerReceiver);

  // Brass Bolt Carrier & Recessed Ejection Port
  const ejectionPort = new THREE.Mesh(
    createBeveledBox(0.006, 0.018, 0.074, 0.0015),
    mats.brassMetal
  );
  ejectionPort.position.set(0.023, 0.016, -0.06);
  root.add(ejectionPort);

  const chargingHandle = new THREE.Mesh(
    createBeveledBox(0.024, 0.01, 0.014, 0.002),
    mats.gunBarrel
  );
  chargingHandle.position.set(-0.026, 0.022, -0.01);
  root.add(chargingHandle);

  // 2. Top Picatinny Rail with Machined Cross-Slot Teeth
  const railBase = new THREE.Mesh(
    createBeveledBox(0.026, 0.01, bodyLen * 0.9, 0.002),
    mats.obsidianMetal
  );
  railBase.position.set(0, 0.041, -bodyLen * 0.24);
  root.add(railBase);

  const railTeethCount = isPistol ? 4 : 9;
  for (let i = 0; i < railTeethCount; i++) {
    const tooth = new THREE.Mesh(
      createBeveledBox(0.028, 0.005, 0.012, 0.001),
      mats.gunBarrel
    );
    const tz = -bodyLen * 0.62 + (i / Math.max(1, railTeethCount - 1)) * (bodyLen * 0.78);
    tooth.position.set(0, 0.047, tz);
    root.add(tooth);
  }

  // Engraved Bronze/Steel Serial Plate
  const serialPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.049, 0.009, 0.065),
    weaponId === 'ak38' || weaponId === 'turan12' ? mats.brushedBronze : mats.gunBarrel
  );
  serialPlate.position.set(0, -0.018, -0.08);
  root.add(serialPlate);

  // 3. Ventilated Octagonal M-LOK Handguard
  if (!isPistol) {
    const hgLen = barrelLen * 0.76;
    const hgZ = -bodyLen * 0.72 - hgLen * 0.45;
    const handguard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.029, 0.031, hgLen, 8),
      weaponId === 'ak38' ? mats.woodCrate : mats.gunPolymer
    );
    handguard.rotation.x = Math.PI / 2;
    handguard.rotation.z = Math.PI / 8;
    handguard.position.set(0, 0.004, hgZ);
    root.add(handguard);

    for (let s = 0; s < 3; s++) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.01, 0.028), mats.obsidianMetal);
      slot.position.set(0, 0.006, hgZ - hgLen * 0.28 + s * (hgLen * 0.28));
      root.add(slot);
    }

    const gasBlock = new THREE.Mesh(createBeveledBox(0.032, 0.038, 0.035, 0.004), mats.gunBarrel);
    gasBlock.position.set(0, 0.018, hgZ - hgLen * 0.52);
    root.add(gasBlock);
  }

  // 4. Cold-Hammer-Forged Cylindrical Barrel with Pure TSL Blackbody Thermal Glow
  const uBarrelHeat = uniform(0);
  const barrelHeatMat = new THREE.MeshPhysicalNodeMaterial({
    color: 0x2c323a,
    roughness: 0.34,
    metalness: 0.88,
    clearcoat: 0.25,
    clearcoatRoughness: 0.32,
  });
  const axialHeat = smoothstep(0.12, 0.88, uv().y);
  const heatCurve = pow(clamp(uBarrelHeat, 0.0, 1.0), 1.65);
  const thermalColor = mix(color(0xdc2626), color(0xff922b), heatCurve);
  barrelHeatMat.emissiveNode = thermalColor.mul(heatCurve.mul(axialHeat).mul(2.8));

  const barrelZ = -bodyLen * 0.72 - barrelLen * 0.5;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(isShotgun ? 0.016 : 0.011, isShotgun ? 0.017 : 0.013, barrelLen, 16),
    barrelHeatMat
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.012, barrelZ);
  root.add(barrel);

  if (isShotgun) {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, barrelLen * 0.9, 14),
      mats.gunBody
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.014, barrelZ + 0.015);
    root.add(tube);
  }

  // 5. Ergonomic Beveled Pistol Grip + Trigger Guard
  const grip = new THREE.Mesh(createBeveledBox(0.035, 0.11, 0.048, 0.006), mats.gunPolymer);
  grip.position.set(0, -0.082, 0.036);
  grip.rotation.x = 0.28;
  root.add(grip);

  const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.007, 0.065), mats.obsidianMetal);
  triggerGuard.position.set(0, -0.056, -0.025);
  root.add(triggerGuard);

  // 6. Ribbed Magazine
  const isExtended = loadout.magazine === 'mag_extended';
  const isAp = loadout.magazine === 'mag_ap';
  const magH = isPistol ? 0.088 : isSniper ? 0.08 : isExtended ? 0.195 : 0.14;
  const mag = new THREE.Mesh(
    createBeveledBox(0.03, magH, isSmg ? 0.032 : 0.054, 0.004),
    isAp ? mats.brushedBronze : mats.gunPolymer
  );
  mag.position.set(0, -0.045 - magH * 0.44, isPistol ? 0.034 : -0.13);
  mag.rotation.x = isPistol ? 0.28 : -0.18;
  root.add(mag);

  const magFloor = new THREE.Mesh(
    createBeveledBox(0.034, 0.012, isSmg ? 0.038 : 0.06, 0.002),
    mats.obsidianMetal
  );
  magFloor.position.set(0, -0.045 - magH * 0.9, isPistol ? 0.05 : -0.155);
  magFloor.rotation.x = mag.rotation.x;
  root.add(magFloor);

  // 7. Adjustable Buttstock + Buffer Tube
  if (!isPistol) {
    const stockLen = loadout.stock === 'stk_heavy' ? 0.22 : loadout.stock === 'stk_folding' ? 0.14 : 0.18;
    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, stockLen, 12), mats.gunBarrel);
    bufferTube.rotation.x = Math.PI / 2;
    bufferTube.position.set(0, 0.01, bodyLen * 0.26 + stockLen * 0.45);
    root.add(bufferTube);

    const stockBody = new THREE.Mesh(
      createBeveledBox(0.038, 0.072, stockLen * 0.72, 0.006),
      loadout.stock === 'stk_heavy' ? mats.obsidianMetal : mats.gunPolymer
    );
    stockBody.position.set(0, -0.016, bodyLen * 0.28 + stockLen * 0.58);
    root.add(stockBody);
  }

  // 8. Optic Slot (Beveled Hollow Holo-Sight with Physical Glass OR Multi-Stage Combat Scope)
  if (loadout.optic !== 'opt_none' || isSniper) {
    const isAcog = loadout.optic === 'opt_acog' || isSniper;
    if (isAcog) {
      const scopeTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.018, 0.16, 16),
        mats.obsidianMetal
      );
      scopeTube.rotation.x = Math.PI / 2;
      scopeTube.position.set(0, 0.078, -0.06);
      root.add(scopeTube);

      const frontBell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.021, 0.055, 16),
        mats.obsidianMetal
      );
      frontBell.rotation.x = Math.PI / 2;
      frontBell.position.set(0, 0.078, -0.155);
      root.add(frontBell);

      const rearLens = new THREE.Mesh(new THREE.CircleGeometry(0.016, 16), mats.opticLens);
      rearLens.position.set(0, 0.078, 0.022);
      root.add(rearLens);

      const topTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 12), mats.gunBarrel);
      topTurret.position.set(0, 0.102, -0.06);
      root.add(topTurret);
    } else {
      const base = new THREE.Mesh(createBeveledBox(0.044, 0.014, 0.072, 0.0025), mats.obsidianMetal);
      base.position.set(0, 0.054, -0.06);
      root.add(base);

      const hoodL = new THREE.Mesh(createBeveledBox(0.006, 0.036, 0.052, 0.0015), mats.obsidianMetal);
      hoodL.position.set(-0.02, 0.076, -0.06);
      root.add(hoodL);

      const hoodR = hoodL.clone();
      hoodR.position.x = 0.02;
      root.add(hoodR);

      const hoodTop = new THREE.Mesh(createBeveledBox(0.046, 0.006, 0.052, 0.0015), mats.obsidianMetal);
      hoodTop.position.set(0, 0.094, -0.06);
      root.add(hoodTop);

      const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.03), mats.opticLens);
      glassPane.position.set(0, 0.076, -0.06);
      root.add(glassPane);

      const reticleDot = new THREE.Mesh(
        new THREE.CircleGeometry(0.0024, 12),
        mats.turquoiseEmissive
      );
      reticleDot.position.set(0, 0.076, -0.058);
      root.add(reticleDot);
    }
  } else {
    const frontWingL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.01), mats.obsidianMetal);
    frontWingL.position.set(-0.008, 0.056, -bodyLen * 0.68);
    root.add(frontWingL);
    const frontWingR = frontWingL.clone();
    frontWingR.position.x = 0.008;
    root.add(frontWingR);

    const fiberDot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 8), mats.turquoiseEmissive);
    fiberDot.position.set(0, 0.058, -bodyLen * 0.68);
    root.add(fiberDot);
  }

  // 9. Muzzle Slot
  const muzzleTipZ = barrelZ - barrelLen * 0.5;
  let flashZ = muzzleTipZ - 0.05;
  if (loadout.muzzle === 'muz_suppressor') {
    const sup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.19, 16),
      mats.obsidianMetal
    );
    sup.rotation.x = Math.PI / 2;
    sup.position.set(0, 0.012, muzzleTipZ - 0.09);
    root.add(sup);

    for (let b = 0; b < 3; b++) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.0205, 0.0022, 6, 16),
        mats.gunBarrel
      );
      band.position.set(0, 0.012, muzzleTipZ - 0.04 - b * 0.05);
      root.add(band);
    }
    flashZ = muzzleTipZ - 0.21;
  } else if (loadout.muzzle === 'muz_compensator') {
    const comp = new THREE.Mesh(createBeveledBox(0.028, 0.026, 0.068, 0.003), mats.brushedBronze);
    comp.position.set(0, 0.012, muzzleTipZ - 0.034);
    root.add(comp);
    flashZ = muzzleTipZ - 0.088;
  } else {
    const flashHider = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.013, 0.045, 12),
      mats.obsidianMetal
    );
    flashHider.rotation.x = Math.PI / 2;
    flashHider.position.set(0, 0.012, muzzleTipZ - 0.022);
    root.add(flashHider);
  }

  // 10. Underbarrel Slot
  let laserBeam: THREE.Mesh | null = null;
  const supportZ = -bodyLen * 0.72 - barrelLen * 0.24;
  if (!isPistol && loadout.underbarrel !== 'und_none') {
    if (loadout.underbarrel === 'und_laser') {
      const peq = new THREE.Mesh(createBeveledBox(0.024, 0.022, 0.07, 0.003), mats.obsidianMetal);
      peq.position.set(0.036, 0.004, supportZ);
      root.add(peq);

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
      laserBeam.position.set(0.036, 0.004, supportZ - 0.035);
      root.add(laserBeam);
    } else {
      const gripUnder = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.014, 0.085, 12),
        mats.gunPolymer
      );
      gripUnder.position.set(0, -0.062, supportZ);
      gripUnder.rotation.x = loadout.underbarrel === 'und_angled' ? 0.55 : 0.06;
      root.add(gripUnder);
    }
  }

  // 11. Articulated Tactical Gloved Hands & Tapered Woven BDU Forearms
  addGlovedHand(
    [0.006, -0.075, 0.04],
    [0.19, -0.32, 0.36],
    [0.024, -0.105, 0.085],
    false
  );
  if (!isPistol) {
    addGlovedHand(
      [-0.018, -0.056, supportZ + 0.04],
      [-0.4, -0.34, 0.06],
      [-0.052, -0.092, supportZ + 0.08],
      true
    );
  } else {
    addGlovedHand(
      [-0.028, -0.082, 0.03],
      [-0.34, -0.3, 0.24],
      [-0.065, -0.11, 0.07],
      true
    );
  }

  // Star-shaped Muzzle Flash
  const flashMat = new THREE.MeshBasicNodeMaterial({
    color: loadout.muzzle === 'muz_suppressor' ? 0x67e8f9 : 0xffd080,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const muzzleFlash = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.21, 5), flashMat);
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0.012, flashZ);
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return {
    root,
    muzzleFlash,
    laserBeam,
    boltMesh: ejectionPort,
    boltBaseZ: -0.06,
    chargingHandle,
    chargingBaseZ: -0.01,
    barrelHeatUniform: uBarrelHeat,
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
 * Builds a realistic 4x4 Armored Steppe Reconnaissance Buggy (multi-part composite, grounded at y = 0).
 */
export function buildBuggyModel(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(2.55, 20), mats.contactShadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  g.add(shadow);

  const chassis = new THREE.Mesh(createBeveledBox(2.08, 0.64, 4.15, 0.06), mats.obsidianMetal);
  chassis.position.y = 0.84;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  g.add(chassis);

  const hood = new THREE.Mesh(createBeveledBox(1.75, 0.22, 1.35, 0.04), mats.tacticalFabric);
  hood.position.set(0, 1.22, 1.25);
  hood.rotation.x = 0.12;
  hood.castShadow = true;
  g.add(hood);

  const cabin = new THREE.Mesh(createBeveledBox(1.86, 0.78, 1.85, 0.06), mats.darkConcrete);
  cabin.position.set(0, 1.5, -0.22);
  cabin.castShadow = true;
  g.add(cabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.56, 0.08), mats.glassTinted);
  windshield.position.set(0, 1.5, 0.78);
  windshield.rotation.x = -0.34;
  g.add(windshield);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.24, 0.22), mats.gunBarrel);
  bumper.position.set(0, 0.68, 2.15);
  g.add(bumper);

  const tireGeo = new THREE.CylinderGeometry(0.47, 0.47, 0.36, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.38, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const wheelPositions: Array<[number, number]> = [
    [-1.12, 1.34],
    [1.12, 1.34],
    [-1.12, -1.34],
    [1.12, -1.34],
  ];
  for (const [wx, wz] of wheelPositions) {
    const tire = new THREE.Mesh(tireGeo, mats.rubberTire);
    tire.position.set(wx, 0.47, wz);
    tire.castShadow = true;
    g.add(tire);

    const hub = new THREE.Mesh(hubGeo, mats.gunBarrel);
    hub.position.set(wx, 0.47, wz);
    g.add(hub);
  }

  const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 14), mats.rubberTire);
  spare.rotation.x = Math.PI / 2;
  spare.position.set(0, 1.12, -2.14);
  g.add(spare);

  for (const hx of [-0.68, 0.68]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.1), mats.ceilingLightEmissive);
    light.position.set(hx, 0.94, 2.08);
    g.add(light);
  }

  const roofRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 16), mats.gunBarrel);
  roofRing.rotation.x = Math.PI / 2;
  roofRing.position.set(0, 1.94, -0.25);
  g.add(roofRing);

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
