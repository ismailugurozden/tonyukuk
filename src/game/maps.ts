import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LocalizationKey } from '../localization/locales';
import type { MapId, SurfaceMaterial, WallbangMaterial } from './types';
import type { MaterialLibrary } from './textures';
import {
  buildBuggyModel,
  buildMonolithModel,
  createEmpRingMaterial,
  createRealisticOceanMaterial,
  createVolumetricGodRayMaterial,
  type EmpRingHandle,
  type RealisticOceanHandle,
  type VolumetricGodRayHandle,
} from './models';
import { applyWorldBoxUVs, createSeededRng } from './mapGeometry';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  vaultable: boolean;
  wallbang: WallbangMaterial;
  disabled?: boolean;
}

export interface DestructibleProp {
  id: string;
  mesh: THREE.Mesh;
  collider: ColliderBox;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  baseY: number;
  shakeTimer: number;
}

export interface InteractablePoint {
  id: string;
  type: 'site_a' | 'site_b' | 'breaker' | 'zipline_a' | 'zipline_b' | 'extract' | 'loot';
  x: number;
  y: number;
  z: number;
  radius: number;
  targetX?: number;
  targetY?: number;
  targetZ?: number;
  used?: boolean;
  mesh?: THREE.Object3D;
}

export interface ArenaSkyConfig {
  useSky: boolean;
  elevation: number;
  azimuth: number;
  turbidity: number;
  rayleigh: number;
  mieCoefficient: number;
  mieDirectionalG: number;
  sunColor: number;
  sunIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  exposure: number;
}

export interface RampSurface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yStart: number;
  yEnd: number;
  axis: 'x' | 'z';
}

export interface SurfaceZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  material: SurfaceMaterial;
}

export interface ArenaBuildResult {
  mapId?: MapId;
  group: THREE.Group;
  colliders: ColliderBox[];
  ramps: RampSurface[];
  surfaceZones: SurfaceZone[];
  destructibles: DestructibleProp[];
  shootableMeshes: THREE.Object3D[];
  playerSpawn: { x: number; y: number; z: number; yaw: number };
  enemySpawns: Array<{ x: number; y: number; z: number }>;
  interactables: InteractablePoint[];
  surfaceMaterial: SurfaceMaterial;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  skyConfig: ArenaSkyConfig;
  calloutZones: Array<{ nameKey: LocalizationKey; x: number; z: number; r: number }>;
  empRingMesh: THREE.Mesh | null;
  empRingMat: EmpRingHandle | null;
  oceanMat: RealisticOceanHandle | null;
  godRayGroup: THREE.Group;
  godRayMats: VolumetricGodRayHandle[];
  damGateMesh: THREE.Mesh | null;
  damGateCollider: ColliderBox | null;
  vaultLights: THREE.PointLight[];
  flyoverCenter: THREE.Vector3;
  flyoverRadius: number;
  arenaBound: number;
}

function ridgedNoise2D(x: number, z: number): number {
  const n1 = Math.sin(x * 0.032 + Math.cos(z * 0.027) * 1.4) * Math.cos(z * 0.031 - x * 0.015);
  const n2 = Math.sin(x * 0.071 - z * 0.063 + 1.2) * Math.cos(x * 0.054 + z * 0.082);
  const n3 = Math.sin(x * 0.145 + z * 0.132) * 0.5;
  const r1 = 1.0 - Math.abs(n1);
  const r2 = 1.0 - Math.abs(n2);
  return r1 * r1 * 0.62 + r2 * r2 * 0.28 + (n3 * 0.5 + 0.5) * 0.1;
}

/**
 * Builds a realistic multi-card radial pine bough cluster geometry (replaces blocky cones!).
 */
function createConiferCanopyGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const layers = [
    { y: 2.6, rad: 2.35, h: 2.5, cards: 5, tilt: 0.42 },
    { y: 4.3, rad: 1.9, h: 2.35, cards: 5, tilt: 0.38 },
    { y: 5.9, rad: 1.35, h: 2.15, cards: 4, tilt: 0.3 },
    { y: 7.2, rad: 0.78, h: 1.75, cards: 3, tilt: 0.18 },
  ];

  let vOffset = 0;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();

  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    for (let c = 0; c < L.cards; c++) {
      const yaw = (c / L.cards) * Math.PI * 2 + li * 0.65;
      euler.set(L.tilt, yaw, 0, 'YXZ');
      q.setFromEuler(euler);

      const hw = L.rad * 0.72;
      const quadVerts: Array<[number, number, number, number, number]> = [
        [-hw, 0, 0, 0, 0],
        [hw, 0, 0, 1, 0],
        [hw, L.h, 0, 1, 1],
        [-hw, L.h, 0, 0, 1],
      ];

      n.set(0, 0.35, 0.94).applyQuaternion(q).normalize();

      for (const [qx, qy, qz, u, uvY] of quadVerts) {
        v.set(qx, qy, qz).applyQuaternion(q);
        // Push outward slightly from trunk so boughs fan organically
        v.x += Math.sin(yaw) * (L.rad * 0.22);
        v.z += Math.cos(yaw) * (L.rad * 0.22);
        v.y += L.y;
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(u, uvY);
      }

      indices.push(vOffset, vOffset + 1, vOffset + 2);
      indices.push(vOffset, vOffset + 2, vOffset + 3);
      vOffset += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Collapses rigid static arena meshes into one merged BufferGeometry per
 * (material, shadow flags, wallbang, shootable, vertex-attribute signature) bucket.
 *
 * Keeps destructibles, interactables, animated wind cloth, InstancedMeshes,
 * god-ray shafts, ocean water, EMP ring, and dynamic gates untouched so gameplay,
 * raycast wallbang tags, and local-space TSL shaders behave identically.
 */
export function batchStaticArenaMeshes(
  root: THREE.Group,
  shootableMeshes: THREE.Object3D[],
  keepMeshes: ReadonlySet<THREE.Object3D>,
  keepMaterials: ReadonlySet<THREE.Material>
): number {
  root.updateMatrixWorld(true);
  const shootableSet = new Set<THREE.Object3D>(shootableMeshes);

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    isShootable: boolean;
    wallbang: string;
    meshes: THREE.Mesh[];
  }
  const buckets = new Map<string, Bucket>();
  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;

  const isUnderKept = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== root) {
      if (keepMeshes.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean };
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh) return;
    if (isUnderKept(mesh)) return;
    if (Array.isArray(mesh.material) || !mesh.material) return;
    if (keepMaterials.has(mesh.material)) return;
    if (!mesh.geometry || !mesh.geometry.attributes.position) return;

    let matId = matIds.get(mesh.material);
    if (matId === undefined) {
      matId = nextMatId++;
      matIds.set(mesh.material, matId);
    }

    const isShootable = shootableSet.has(mesh);
    const wallbang = String((mesh.userData as { wallbang?: string } | undefined)?.wallbang ?? '');
    const hasColor = Boolean(mesh.geometry.attributes.color);
    const hasUv = Boolean(mesh.geometry.attributes.uv);
    const key = `${matId}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}|${
      isShootable ? 1 : 0
    }|${wallbang}|${hasColor ? 1 : 0}|${hasUv ? 1 : 0}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mesh.material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        isShootable,
        wallbang,
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(mesh);
  });

  let savedDraws = 0;
  const removedShootables = new Set<THREE.Object3D>();
  const addedShootables: THREE.Object3D[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    const anyNonIndexed = bucket.meshes.some((m) => m.geometry.index === null);
    const anyIndexed = bucket.meshes.some((m) => m.geometry.index !== null);
    const forceNonIndexed = anyNonIndexed && anyIndexed;
    const keepColor = bucket.meshes.every((m) => Boolean(m.geometry.attributes.color));
    const keepUv = bucket.meshes.every((m) => Boolean(m.geometry.attributes.uv));

    const geos: THREE.BufferGeometry[] = [];
    for (const mesh of bucket.meshes) {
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
        if (
          attrName !== 'position' &&
          attrName !== 'normal' &&
          !(keepUv && attrName === 'uv') &&
          !(keepColor && attrName === 'color')
        ) {
          g.deleteAttribute(attrName);
        }
      }
      g.applyMatrix4(mesh.matrixWorld);
      geos.push(g);
    }

    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;

    merged.computeBoundingSphere();
    merged.computeBoundingBox();

    for (const mesh of bucket.meshes) {
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
      if (bucket.isShootable) removedShootables.add(mesh);
    }

    const batched = new THREE.Mesh(merged, bucket.material);
    batched.castShadow = bucket.castShadow;
    batched.receiveShadow = bucket.receiveShadow;
    if (bucket.wallbang) {
      batched.userData = { wallbang: bucket.wallbang, isWorld: true };
    }
    root.add(batched);
    if (bucket.isShootable) addedShootables.push(batched);
    savedDraws += bucket.meshes.length - 1;
  }

  if (removedShootables.size > 0) {
    const kept = shootableMeshes.filter((m) => !removedShootables.has(m));
    shootableMeshes.length = 0;
    shootableMeshes.push(...kept, ...addedShootables);
  }

  return savedDraws;
}

export function buildArena(mapId: MapId, mats: MaterialLibrary): ArenaBuildResult {
  const group = new THREE.Group();
  const godRayGroup = new THREE.Group();
  group.add(godRayGroup);
  const godRayMats: VolumetricGodRayHandle[] = [];
  const colliders: ColliderBox[] = [];
  const ramps: RampSurface[] = [];
  const surfaceZones: SurfaceZone[] = [];
  const destructibles: DestructibleProp[] = [];
  const shootableMeshes: THREE.Object3D[] = [];
  const interactables: InteractablePoint[] = [];
  const vaultLights: THREE.PointLight[] = [];

  const finalizeStaticBatches = (
    extraKeepMeshes: Array<THREE.Object3D | null> = [],
    extraKeepMats: Array<THREE.Material | null> = []
  ) => {
    const keepMeshes = new Set<THREE.Object3D>([godRayGroup]);
    for (const d of destructibles) keepMeshes.add(d.mesh);
    for (const inter of interactables) {
      if (inter.mesh) keepMeshes.add(inter.mesh);
    }
    for (const m of extraKeepMeshes) {
      if (m) keepMeshes.add(m);
    }
    const keepMaterials = new Set<THREE.Material>([
      mats.bannerCloth,
      mats.canopyCloth,
      mats.waterSurface,
    ]);
    for (const mat of extraKeepMats) {
      if (mat) keepMaterials.add(mat);
    }
    batchStaticArenaMeshes(group, shootableMeshes, keepMeshes, keepMaterials);
  };

  let destructibleSeq = 1;

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    wallbang: WallbangMaterial = 'stone',
    vaultable = false,
    receiveShadow = true
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (
      mat === mats.sandstoneWall ||
      mat === mats.darkConcrete ||
      mat === mats.steelGrating ||
      mat === mats.containerRust ||
      mat === mats.containerNavy
    ) {
      const tileMeters =
        mat === mats.steelGrating
          ? 3.2
          : mat === mats.containerRust || mat === mats.containerNavy
            ? 2.8
            : 3.8;
      applyWorldBoxUVs(geo, w, h, d, tileMeters);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = h > 0.4;
    mesh.receiveShadow = receiveShadow;
    const collider: ColliderBox = {
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: y,
      maxY: y + h,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      vaultable,
      wallbang,
    };

    if (wallbang === 'wood' && h <= 2.1) {
      const destructId = `crate_${destructibleSeq++}`;
      mesh.userData = { wallbang, isWorld: true, destructibleId: destructId };
      destructibles.push({
        id: destructId,
        mesh,
        collider,
        hp: 90,
        maxHp: 90,
        destroyed: false,
        x,
        y: y + h / 2,
        z,
        w,
        h,
        d,
        baseY: y + h / 2,
        shakeTimer: 0,
      });
    } else {
      mesh.userData = { wallbang, isWorld: true };
    }

    group.add(mesh);
    if (y === 0 && h > 0.35 && h <= 2.4 && w <= 4.5 && d <= 4.5) {
      const shadowGeo = new THREE.PlaneGeometry(w * 1.24, d * 1.24);
      const shadowMesh = new THREE.Mesh(shadowGeo, mats.contactShadow);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.set(x, 0.016, z);
      group.add(shadowMesh);
    }
    shootableMeshes.push(mesh);
    colliders.push(collider);
    return mesh;
  };

  /**
   * Adds a volumetric sunbeam / god-ray cone aligned diagonally with the arena's sun vector.
   */
  const addGodRayShaft = (
    x: number,
    y: number,
    z: number,
    topRadius: number,
    bottomRadius: number,
    length: number,
    tiltX: number,
    tiltZ: number,
    colorHex: number,
    opacity: number
  ) => {
    const handle = createVolumetricGodRayMaterial(colorHex, opacity);
    godRayMats.push(handle);
    const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, length, 16, 1, true);
    const mesh = new THREE.Mesh(geo, handle.material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(tiltX, 0, tiltZ);
    godRayGroup.add(mesh);
  };

  /**
   * Adds a hanging wind-simulated Neo-Göktürk cloth banner anchored at top rod.
   */
  const addWindBanner = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY = 0,
    useCanopy = false
  ) => {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, w + 0.35, 8), mats.obsidianMetal);
    rod.rotation.z = Math.PI / 2;
    rod.rotation.y = rotY;
    rod.position.set(x, y, z);
    group.add(rod);

    const clothGeo = new THREE.PlaneGeometry(w, h, 8, 12);
    const cloth = new THREE.Mesh(clothGeo, useCanopy ? mats.canopyCloth : mats.bannerCloth);
    cloth.position.set(x, y - h / 2, z);
    cloth.rotation.y = rotY;
    group.add(cloth);
  };

  /**
   * Builds a curved semicircular Anatolian Caravanserai Stone Archway
   * using ExtrudeGeometry with real arch cutout, beveled pilasters, timber tie-beam,
   * weathered stone cornice, battlement merlons, and hanging wind-simulated war banners.
   */
  const addArchway = (
    x: number,
    z: number,
    width: number,
    height: number,
    rotY = 0,
    withBanners = false
  ) => {
    const archGroup = new THREE.Group();
    archGroup.position.set(x, 0, z);
    archGroup.rotation.y = rotY;

    const halfOuter = width / 2 + 1.05;
    const halfInner = width / 2 - 0.1;
    const springY = height - halfInner * 0.68;
    const topY = height + 1.35;
    const archDepth = 1.45;

    const shape = new THREE.Shape();
    shape.moveTo(-halfOuter, 0);
    shape.lineTo(-halfInner, 0);
    shape.lineTo(-halfInner, springY);
    shape.absarc(0, springY, halfInner, Math.PI, 0, true);
    shape.lineTo(halfInner, 0);
    shape.lineTo(halfOuter, 0);
    shape.lineTo(halfOuter, topY);
    shape.lineTo(-halfOuter, topY);
    shape.closePath();

    const archGeo = new THREE.ExtrudeGeometry(shape, {
      depth: archDepth,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.08,
      bevelSegments: 2,
      curveSegments: 18,
    });
    archGeo.translate(0, 0, -archDepth / 2);

    const uvAttr = archGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * 0.27, uvAttr.getY(i) * 0.27);
    }

    const archMesh = new THREE.Mesh(archGeo, mats.sandstoneWall);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    archMesh.userData = { wallbang: 'stone', isWorld: true };
    archGroup.add(archMesh);
    shootableMeshes.push(archMesh);

    // Solid pillar colliders for both archway piers (allows walking cleanly through the arch opening)
    const pillarCenterLocal = (halfInner + halfOuter) * 0.5;
    const pillarHalfW = (halfOuter - halfInner) * 0.5 + 0.08;
    const pillarHalfD = archDepth * 0.5 + 0.1;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const aabbHalfX = Math.abs(cosY) * pillarHalfW + Math.abs(sinY) * pillarHalfD;
    const aabbHalfZ = Math.abs(sinY) * pillarHalfW + Math.abs(cosY) * pillarHalfD;
    for (const side of [-1, 1]) {
      const lx = side * pillarCenterLocal;
      const wx = x + lx * cosY;
      const wz = z - lx * sinY;
      colliders.push({
        minX: wx - aabbHalfX,
        maxX: wx + aabbHalfX,
        minY: 0,
        maxY: topY,
        minZ: wz - aabbHalfZ,
        maxZ: wz + aabbHalfZ,
        vaultable: false,
        wallbang: 'stone',
      });
    }

    // Grounded carved stone plinths at base of both arch pillars
    for (const side of [-1, 1]) {
      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(1.38, 0.32, archDepth + 0.34),
        mats.darkConcrete
      );
      plinth.position.set(side * (halfInner + 0.58), 0.16, 0);
      archGroup.add(plinth);
    }

    const cornice = new THREE.Mesh(
      applyWorldBoxUVs(
        new THREE.BoxGeometry(halfOuter * 2 + 0.45, 0.24, archDepth + 0.35),
        halfOuter * 2 + 0.45,
        0.24,
        archDepth + 0.35,
        3.2
      ),
      mats.darkConcrete
    );
    cornice.position.set(0, topY + 0.1, 0);
    cornice.castShadow = true;
    archGroup.add(cornice);

    // Sculpted chamfered Anatolian Seljuk battlements (replaces blocky Lego merlon cubes)
    const merlonCount = 5;
    const merlonShape = new THREE.Shape();
    merlonShape.moveTo(-0.44, 0);
    merlonShape.lineTo(0.44, 0);
    merlonShape.lineTo(0.38, 0.42);
    merlonShape.lineTo(0.18, 0.64);
    merlonShape.lineTo(-0.18, 0.64);
    merlonShape.lineTo(-0.38, 0.42);
    merlonShape.closePath();
    const merlonGeo = new THREE.ExtrudeGeometry(merlonShape, {
      depth: 0.48,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 2,
    });
    merlonGeo.translate(0, 0, -0.24);
    for (let m = 0; m < merlonCount; m++) {
      const mx = -halfOuter + 0.75 + (m / (merlonCount - 1)) * (halfOuter * 2 - 1.5);
      const merlon = new THREE.Mesh(merlonGeo, mats.sandstoneWall);
      merlon.position.set(mx, topY + 0.22, 0);
      merlon.castShadow = true;
      archGroup.add(merlon);
    }

    // Wind-simulated Neo-Göktürk cloth banners mounted cleanly outside front stone pilasters
    if (withBanners) {
      const bannerZ = archDepth * 0.5 + 0.34;
      const bannerW = 0.88;
      const bannerH = 2.45;
      for (const side of [-1, 1]) {
        const bx = side * (halfInner + 0.58);
        const by = topY - 0.25;
        // Forged iron mounting bracket extending out from stone face
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.12, 0.38),
          mats.obsidianMetal
        );
        bracket.position.set(bx, by, archDepth * 0.5 + 0.16);
        archGroup.add(bracket);

        const rod = new THREE.Mesh(
          new THREE.CylinderGeometry(0.038, 0.038, bannerW + 0.28, 8),
          mats.brushedBronze
        );
        rod.rotation.z = Math.PI / 2;
        rod.position.set(bx, by, bannerZ);
        archGroup.add(rod);

        const clothGeo = new THREE.PlaneGeometry(bannerW, bannerH, 8, 12);
        const cloth = new THREE.Mesh(clothGeo, mats.bannerCloth);
        cloth.position.set(bx, by - bannerH / 2 - 0.04, bannerZ);
        archGroup.add(cloth);

        // Warm wrought-iron courtyard lantern sconce mounted on inner archway pier
        const lanternX = side * (halfInner - 0.22);
        const lanternY = springY + 0.15;
        const lanternArm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.06), mats.obsidianMetal);
        lanternArm.position.set(lanternX + side * 0.14, lanternY + 0.22, archDepth * 0.48);
        archGroup.add(lanternArm);

        const lanternCap = new THREE.Mesh(
          new THREE.ConeGeometry(0.16, 0.14, 6),
          mats.obsidianMetal
        );
        lanternCap.position.set(lanternX, lanternY + 0.12, archDepth * 0.48);
        archGroup.add(lanternCap);

        const lanternGlow = new THREE.Mesh(
          new THREE.CylinderGeometry(0.1, 0.08, 0.24, 6),
          mats.warmLanternEmissive
        );
        lanternGlow.position.set(lanternX, lanternY - 0.05, archDepth * 0.48);
        archGroup.add(lanternGlow);
      }
    }

    group.add(archGroup);
  };

  /**
   * Instanced crossed-card steppe grass & arid scrub tufts (1 draw call per arena).
   */
  const addGrassClusterField = (
    spots: Array<{ x: number; z: number; scale: number }>,
    snowDusted: boolean
  ) => {
    if (spots.length === 0) return;
    const p1 = new THREE.PlaneGeometry(0.85, 0.62);
    p1.translate(0, 0.31, 0);
    const p2 = new THREE.PlaneGeometry(0.85, 0.62);
    p2.rotateY(Math.PI * 0.5);
    p2.translate(0, 0.31, 0);
    const p3 = new THREE.PlaneGeometry(0.75, 0.52);
    p3.rotateY(Math.PI * 0.25);
    p3.translate(0, 0.26, 0);
    const tuftGeo = mergeGeometries([p1, p2, p3], false);
    p1.dispose();
    p2.dispose();
    p3.dispose();
    if (!tuftGeo) return;

    const inst = new THREE.InstancedMesh(
      tuftGeo,
      snowDusted ? mats.steppeGrassSnow : mats.steppeGrass,
      spots.length
    );
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    spots.forEach((sp, i) => {
      dummy.position.set(sp.x, 0, sp.z);
      dummy.rotation.set(0, (i * 2.39996) % (Math.PI * 2), 0);
      dummy.scale.set(sp.scale, sp.scale * (0.85 + ((i * 19) % 35) / 100), sp.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const v = 0.84 + ((i * 31) % 30) / 100;
      tint.setRGB(v, v * 0.98, v * 0.92);
      inst.setColorAt(i, tint);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };

  /**
   * Instanced low-profile weathered rubble & stone debris tucked along wall bases (1 draw call).
   */
  const addRubbleScatter = (
    spots: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotY: number }>,
    mat: THREE.Material
  ) => {
    if (spots.length === 0) return;
    const rockGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const inst = new THREE.InstancedMesh(rockGeo, mat, spots.length);
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    spots.forEach((sp, i) => {
      dummy.position.set(sp.x, sp.sy * 0.14, sp.z);
      dummy.rotation.set((i % 5) * 0.25, sp.rotY, ((i * 3) % 7) * 0.18);
      dummy.scale.set(sp.sx, sp.sy, sp.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };

  /**
   * Overhead drooping catenary cable with warm hanging courtyard lanterns (batched automatically).
   */
  const addHangingLanternLine = (
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    sag: number,
    lanternCount: number
  ) => {
    const mid = new THREE.Vector3((x1 + x2) * 0.5, (y1 + y2) * 0.5 - sag, (z1 + z2) * 0.5);
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x1, y1, z1),
      mid,
      new THREE.Vector3(x2, y2, z2)
    );
    const cable = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 14, 0.025, 6, false),
      mats.obsidianMetal
    );
    group.add(cable);

    for (let i = 1; i <= lanternCount; i++) {
      const t = i / (lanternCount + 1);
      const pt = curve.getPoint(t);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.12, 6), mats.obsidianMetal);
      cap.position.set(pt.x, pt.y - 0.12, pt.z);
      group.add(cap);

      const globe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.095, 0.075, 0.24, 6),
        mats.warmLanternEmissive
      );
      globe.position.set(pt.x, pt.y - 0.28, pt.z);
      group.add(globe);
    }
  };

  /**
   * Builds a continuous FBM-sculpted 3D mountain range horizon surrounding outdoor arenas
   * with planar-radial UVs mapped to real photogrammetric rock normal/roughness + elevation vertex colors!
   */
  const addMountainHorizonRange = (
    innerRadius: number,
    outerRadius: number,
    maxHeight: number,
    biome: 'anatolian' | 'altai'
  ) => {
    const radialSegs = 144;
    const ringSegs = 18;
    const vertsPerRing = radialSegs + 1;
    const vertCount = (ringSegs + 1) * vertsPerRing;

    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    const cLow = new THREE.Color(biome === 'anatolian' ? 0x5c4c3b : 0x3b444c);
    const cMid = new THREE.Color(biome === 'anatolian' ? 0x7a654f : 0x566470);
    const cHigh = new THREE.Color(biome === 'anatolian' ? 0xa38e73 : 0xe4edf5);
    const cTemp = new THREE.Color();

    let vi = 0;
    for (let r = 0; r <= ringSegs; r++) {
      const t = r / ringSegs;
      const rad = innerRadius + t * (outerRadius - innerRadius);
      const envelope = Math.sin(Math.pow(t, 0.82) * Math.PI * 0.94);

      for (let a = 0; a <= radialSegs; a++) {
        const angle = (a / radialSegs) * Math.PI * 2;
        const x = Math.cos(angle) * rad;
        const z = Math.sin(angle) * rad;

        const nRaw = ridgedNoise2D(x, z);
        const rolling = 0.5 + 0.35 * Math.sin(angle * 4.0 + t * 2.2) + 0.15 * Math.cos(angle * 9.0 - t * 3.1);
        const n = Math.pow(Math.max(0, nRaw), 1.12) * 0.72 + rolling * 0.28;
        const y = r === 0 ? -0.35 : Math.max(-0.2, (n * maxHeight * (0.34 + 0.86 * t) - 2.0) * envelope);

        positions[vi * 3] = x;
        positions[vi * 3 + 1] = y;
        positions[vi * 3 + 2] = z;

        // Tiled rock cliff UVs so Sobel normal/roughness detail renders craggy strata across every ridge!
        uvs[vi * 2] = (a / radialSegs) * 32;
        uvs[vi * 2 + 1] = t * 6;

        const elevNorm = THREE.MathUtils.clamp(y / (maxHeight * 0.72), 0, 1);
        if (elevNorm < 0.45) {
          cTemp.copy(cLow).lerp(cMid, elevNorm / 0.45);
        } else {
          cTemp.copy(cMid).lerp(cHigh, (elevNorm - 0.45) / 0.55);
        }
        const shade = 0.88 + 0.2 * Math.sin(x * 0.09 + z * 0.07);
        colors[vi * 3] = Math.min(1, cTemp.r * shade);
        colors[vi * 3 + 1] = Math.min(1, cTemp.g * shade);
        colors[vi * 3 + 2] = Math.min(1, cTemp.b * shade);
        vi++;
      }
    }

    for (let r = 0; r < ringSegs; r++) {
      for (let a = 0; a < radialSegs; a++) {
        const i0 = r * vertsPerRing + a;
        const i1 = i0 + 1;
        const i2 = (r + 1) * vertsPerRing + a;
        const i3 = i2 + 1;
        indices.push(i0, i1, i2);
        indices.push(i1, i3, i2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mats.mountainRock);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  /**
   * Instanced Multi-Branch Feathered Evergreen Conifer Forest (2 draw calls total, zero low-poly cones!).
   */
  const addPineGrove = (trees: Array<{ x: number; z: number; scale: number }>, snowDusted: boolean) => {
    if (trees.length === 0) return;
    const count = trees.length;
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.34, 5.4, 8);
    const canopyGeo = createConiferCanopyGeometry();
    const canopyMat = snowDusted ? mats.pineBoughSnow : mats.pineBough;

    const trunks = new THREE.InstancedMesh(trunkGeo, mats.pineBark, count);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, count);

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    trees.forEach((tr, i) => {
      const s = tr.scale;
      const rotY = (i * 2.39996) % (Math.PI * 2);

      dummy.position.set(tr.x, 2.7 * s, tr.z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, 0, tr.z);
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);

      const v = 0.86 + ((i * 37) % 28) / 100;
      tint.setRGB(v, v * 1.03, v * 0.97);
      canopies.setColorAt(i, tint);
    });

    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;

    group.add(trunks, canopies);
  };

  /**
   * Realistic Military Sandbag Emplacement Wall.
   *
   * Static cover that shares one material, so the whole wall is baked into a single
   * merged geometry: 5 walls x 4 rows x ~4-5 columns used to cost ~88 draw calls per
   * arena and now costs one per wall. Collider bounds are unchanged.
   */
  const addSandbagWall = (x: number, z: number, width: number, rotY = 0) => {
    const wall = new THREE.Group();
    wall.position.set(x, 0, z);
    wall.rotation.y = rotY;
    const cols = Math.max(2, Math.round(width / 0.72));
    const bagGeo = new THREE.CapsuleGeometry(0.18, 0.42, 5, 10);
    bagGeo.rotateZ(Math.PI / 2);

    const bagMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const bagRng = createSeededRng(Math.abs(Math.round(x * 73 + z * 131 + width * 19)) + 401);
    for (let row = 0; row < 4; row++) {
      const offset = (row % 2) * 0.28;
      for (let c = 0; c < cols; c++) {
        const bx = -width / 2 + 0.36 + c * 0.7 + offset * 0.5 + (bagRng() - 0.5) * 0.05;
        if (Math.abs(bx) > width / 2 + 0.16) continue;
        // Organic hand-stacked burlap jitter (slight slump, yaw, pitch, and plumpness variation)
        dummy.position.set(
          bx,
          0.155 + row * 0.272 + (bagRng() - 0.5) * 0.022,
          (row % 2 === 0 ? 0.04 : -0.04) + (bagRng() - 0.5) * 0.055
        );
        dummy.rotation.set(
          (bagRng() - 0.5) * 0.1,
          (bagRng() - 0.5) * 0.18,
          (bagRng() - 0.5) * 0.09
        );
        dummy.scale.set(
          0.95 + bagRng() * 0.12,
          0.74 + bagRng() * 0.1,
          1.12 + bagRng() * 0.16
        );
        dummy.updateMatrix();
        bagMatrices.push(dummy.matrix.clone());
      }
    }

    const parts = bagMatrices.map((m) => {
      const g = bagGeo.clone();
      g.applyMatrix4(m);
      return g;
    });
    const wallGeo = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());

    if (wallGeo) {
      bagGeo.dispose();
      const wallMesh = new THREE.Mesh(wallGeo, mats.sandbagCloth);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      wall.add(wallMesh);
    } else {
      // Defensive: identical indexed capsules always merge, but never drop visual cover.
      bagMatrices.forEach((m) => {
        const bag = new THREE.Mesh(bagGeo, mats.sandbagCloth);
        bag.applyMatrix4(m);
        bag.castShadow = true;
        bag.receiveShadow = true;
        wall.add(bag);
      });
    }
    group.add(wall);
    const bagShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(width + 0.72, 1.38),
      mats.contactShadow
    );
    bagShadow.rotation.x = -Math.PI / 2;
    bagShadow.rotation.z = -rotY;
    bagShadow.position.set(x, 0.016, z);
    group.add(bagShadow);

    const halfW = rotY === 0 ? width / 2 : 0.45;
    const halfD = rotY === 0 ? 0.45 : width / 2;
    colliders.push({
      minX: x - halfW,
      maxX: x + halfW,
      minY: 0,
      maxY: 1.15,
      minZ: z - halfD,
      maxZ: z + halfD,
      vaultable: true,
      wallbang: 'stone',
    });
  };

  /**
   * Realistic Sloped Concrete Jersey Highway Barrier.
   */
  const addJerseyBarrier = (x: number, z: number, length: number, rotY = 0) => {
    const profile = new THREE.Shape();
    profile.moveTo(-0.38, 0);
    profile.lineTo(0.38, 0);
    profile.lineTo(0.34, 0.24);
    profile.lineTo(0.16, 0.48);
    profile.lineTo(0.12, 1.08);
    profile.lineTo(-0.12, 1.08);
    profile.lineTo(-0.16, 0.48);
    profile.lineTo(-0.34, 0.24);
    profile.closePath();

    const geo = new THREE.ExtrudeGeometry(profile, {
      depth: length,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -length / 2);

    const mesh = new THREE.Mesh(geo, mats.darkConcrete);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { wallbang: 'stone', isWorld: true };
    group.add(mesh);
    const barrierShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.36, length + 0.65),
      mats.contactShadow
    );
    barrierShadow.rotation.x = -Math.PI / 2;
    barrierShadow.rotation.z = -rotY;
    barrierShadow.position.set(x, 0.016, z);
    group.add(barrierShadow);
    shootableMeshes.push(mesh);

    const cos = Math.abs(Math.cos(rotY));
    const sin = Math.abs(Math.sin(rotY));
    const halfX = cos * 0.42 + sin * (length / 2);
    const halfZ = sin * 0.42 + cos * (length / 2);
    colliders.push({
      minX: x - halfX,
      maxX: x + halfX,
      minY: 0,
      maxY: 1.1,
      minZ: z - halfZ,
      maxZ: z + halfZ,
      vaultable: true,
      wallbang: 'stone',
    });
  };

  const addObjectivePad = (x: number, y: number, z: number, colorMat: THREE.Material) => {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.58, 0.08, 24), mats.obsidianMetal);
    pad.position.set(x, y + 0.04, z);
    pad.receiveShadow = true;
    group.add(pad);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.055, 8, 32), colorMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y + 0.095, z);
    group.add(ring);
    return pad;
  };

  if (mapId === 'silk_citadel') {
    // =========================================================================
    // 1. İPEK KALESİ (SILK CITADEL — GOLDEN-HOUR ANATOLIAN CARAVANSERAI 5v5)
    // =========================================================================
    const outerGround = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), mats.sandstoneFloor);
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.02;
    outerGround.receiveShadow = true;
    group.add(outerGround);

    const courtFloor = new THREE.Mesh(new THREE.PlaneGeometry(82, 82), mats.sandstoneFloor);
    courtFloor.rotation.x = -Math.PI / 2;
    courtFloor.receiveShadow = true;
    group.add(courtFloor);

    // Outer Battlement Perimeter Fortress Walls + Grounded Stone Plinth Trim
    addBox(0, 0, -38, 76, 5.8, 2.2, mats.sandstoneWall);
    addBox(0, 0, 38, 76, 5.8, 2.2, mats.sandstoneWall);
    addBox(-38, 0, 0, 2.2, 5.8, 78, mats.sandstoneWall);
    addBox(38, 0, 0, 2.2, 5.8, 78, mats.sandstoneWall);

    // Corner Fortress Watchtowers crowned with Curved Seljuk Stone Domes & Bronze Finials!
    for (const [tx, tz] of [
      [-37.5, -37.5],
      [37.5, -37.5],
      [-37.5, 37.5],
      [37.5, 37.5],
    ]) {
      const towerGeo = applyWorldBoxUVs(new THREE.BoxGeometry(6.2, 10.5, 6.2), 6.2, 10.5, 6.2, 3.8);
      const tower = new THREE.Mesh(towerGeo, mats.sandstoneWall);
      tower.position.set(tx, 5.25, tz);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);

      const capGeo = applyWorldBoxUVs(new THREE.BoxGeometry(6.7, 0.48, 6.7), 6.7, 0.48, 6.7, 3.8);
      const cap = new THREE.Mesh(capGeo, mats.darkConcrete);
      cap.position.set(tx, 10.55, tz);
      group.add(cap);

      // Octagonal sandstone dome drum + graceful Anatolian cupola + bronze alem spire
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(2.65, 2.85, 1.25, 8),
        mats.sandstoneWall
      );
      drum.position.set(tx, 11.4, tz);
      drum.castShadow = true;
      group.add(drum);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(2.62, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
        mats.darkConcrete
      );
      dome.scale.set(1, 1.12, 1);
      dome.position.set(tx, 11.95, tz);
      dome.castShadow = true;
      group.add(dome);

      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.14, 1.85, 10),
        mats.brushedBronze
      );
      spire.position.set(tx, 15.6, tz);
      group.add(spire);

      const finialOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        mats.brushedBronze
      );
      finialOrb.position.set(tx, 15.35, tz);
      group.add(finialOrb);
    }

    // Stratified Photogrammetric Anatolian Mountain Ridges + Feathered Pine Groves
    addMountainHorizonRange(48, 220, 48, 'anatolian');
    const citadelPines: Array<{ x: number; z: number; scale: number }> = [];
    for (let i = 0; i < 42; i++) {
      const ang = (i / 42) * Math.PI * 2;
      const dist = 47 + ((i * 13) % 24);
      citadelPines.push({
        x: Math.cos(ang) * dist,
        z: Math.sin(ang) * dist,
        scale: 0.9 + ((i * 17) % 50) / 100,
      });
    }
    addPineGrove(citadelPines, false);

    // 3-Lane Stone Courtyard Dividers + Rhythmic Buttresses + Cornice Caps + Base Plinths
    addBox(-13, 0, -6, 2.2, 4.5, 22, mats.sandstoneWall);
    addBox(-13, 0, 17, 2.2, 4.5, 14, mats.sandstoneWall);
    addBox(13, 0, -6, 2.2, 4.5, 22, mats.sandstoneWall);
    addBox(13, 0, 17, 2.2, 4.5, 14, mats.sandstoneWall);

    for (const lx of [-13, 13]) {
      const baseGeo = applyWorldBoxUVs(new THREE.BoxGeometry(2.62, 0.34, 38), 2.62, 0.34, 38, 3.6);
      const baseMolding = new THREE.Mesh(baseGeo, mats.darkConcrete);
      baseMolding.position.set(lx, 0.17, 4);
      baseMolding.receiveShadow = true;
      group.add(baseMolding);

      const corniceGeo = applyWorldBoxUVs(new THREE.BoxGeometry(2.58, 0.28, 38), 2.58, 0.28, 38, 3.6);
      const topCornice = new THREE.Mesh(corniceGeo, mats.darkConcrete);
      topCornice.position.set(lx, 4.62, 4);
      topCornice.castShadow = true;
      group.add(topCornice);

      // Rhythmic architectural stone pilasters along both courtyard divider walls
      for (const bz of [-15, -7, 1, 12, 18, 23]) {
        const pilGeo = applyWorldBoxUVs(new THREE.BoxGeometry(2.95, 4.5, 1.05), 2.95, 4.5, 1.05, 3.8);
        const pilaster = new THREE.Mesh(pilGeo, mats.sandstoneWall);
        pilaster.position.set(lx, 2.25, bz);
        pilaster.castShadow = true;
        pilaster.receiveShadow = true;
        group.add(pilaster);
      }
    }

    // Stepped stone cornice + buttresses on outer perimeter walls for strong sunlight/shadow rhythm
    for (const wx of [-24, -12, 0, 12, 24]) {
      for (const wz of [-36.6, 36.6]) {
        const butGeo = applyWorldBoxUVs(new THREE.BoxGeometry(1.3, 5.8, 1.1), 1.3, 5.8, 1.1, 3.8);
        const but = new THREE.Mesh(butGeo, mats.sandstoneWall);
        but.position.set(wx, 2.9, wz);
        but.castShadow = true;
        group.add(but);
      }
    }

    // Octagonal Courtyard Medallion Plaza & Stone Curbs (organic Anatolian masonry instead of plain strip)
    for (const rx of [-5.8, 5.8]) {
      const curbGeo = applyWorldBoxUVs(new THREE.BoxGeometry(0.55, 0.06, 44), 0.55, 0.06, 44, 3.4);
      const curb = new THREE.Mesh(curbGeo, mats.darkConcrete);
      curb.position.set(rx, 0.03, 6);
      curb.receiveShadow = true;
      group.add(curb);
    }
    const plazaRingGeo = new THREE.CylinderGeometry(4.4, 4.65, 0.05, 8);
    {
      const pPos = plazaRingGeo.attributes.position;
      const pUv = plazaRingGeo.attributes.uv;
      for (let i = 0; i < pPos.count; i++) {
        pUv.setXY(i, pPos.getX(i) / 3.4, pPos.getZ(i) / 3.4);
      }
      pUv.needsUpdate = true;
    }
    const plazaRing = new THREE.Mesh(plazaRingGeo, mats.darkConcrete);
    plazaRing.position.set(0, 0.025, 20.5);
    plazaRing.receiveShadow = true;
    group.add(plazaRing);

    const plazaInnerGeo = new THREE.CylinderGeometry(3.4, 3.4, 0.065, 8);
    {
      const iPos = plazaInnerGeo.attributes.position;
      const iUv = plazaInnerGeo.attributes.uv;
      for (let i = 0; i < iPos.count; i++) {
        // sandstoneFloor photo PBR repeats 18x across 82m (~0.22 repeat/m), so divide by 82 for matching masonry scale!
        iUv.setXY(i, iPos.getX(i) / 82, iPos.getZ(i) / 82);
      }
      iUv.needsUpdate = true;
    }
    const plazaInner = new THREE.Mesh(plazaInnerGeo, mats.sandstoneFloor);
    plazaInner.position.set(0, 0.032, 20.5);
    plazaInner.receiveShadow = true;
    group.add(plazaInner);

    // Subtle inlaid bronze octagonal rim separating inner flagstone medallion & stone curb
    const plazaBronzeTrim = new THREE.Mesh(
      new THREE.RingGeometry(3.38, 3.52, 8),
      mats.brushedBronze
    );
    plazaBronzeTrim.rotation.x = -Math.PI / 2;
    plazaBronzeTrim.rotation.z = Math.PI / 8;
    plazaBronzeTrim.position.set(0, 0.068, 20.5);
    group.add(plazaBronzeTrim);

    // Overhead Caravanserai Catenary Lantern Cables spanning Mid-Courtyard (vertical sightline depth)
    addHangingLanternLine(-12, 4.75, 19.5, 12, 4.75, 19.5, 0.85, 5);
    addHangingLanternLine(-12, 4.75, 2.0, 12, 4.75, 2.0, 0.78, 5);

    // Draped Anatolian Bazaar Awning & Timber Posts tucked along east spawn flank (organic silhouette)
    for (const [px, pz] of [
      [8.4, 18.8],
      [8.4, 24.4],
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.4, 10), mats.woodCrate);
      post.position.set(px, 1.7, pz);
      post.castShadow = true;
      group.add(post);
    }
    const flankCanopy = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 6.2, 8, 8), mats.canopyCloth);
    flankCanopy.rotation.x = Math.PI / 2;
    flankCanopy.rotation.y = 0.18;
    flankCanopy.position.set(10.1, 3.55, 21.6);
    group.add(flankCanopy);

    // Low Wooden Supply Pallets & Ribbed Clay Amphorae tucked cleanly against side courtyard wall plinths
    for (const [px, pz] of [
      [-10.9, 21.5],
      [10.9, 21.5],
      [-10.9, 5.5],
      [10.9, 5.5],
    ]) {
      const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 1.3), mats.woodCrate);
      pallet.position.set(px, 0.08, pz);
      pallet.castShadow = true;
      pallet.receiveShadow = true;
      group.add(pallet);

      const jarPts = [
        new THREE.Vector2(0.16, 0),
        new THREE.Vector2(0.27, 0.28),
        new THREE.Vector2(0.29, 0.56),
        new THREE.Vector2(0.14, 0.84),
        new THREE.Vector2(0.17, 0.96),
      ];
      const amphora = new THREE.Mesh(new THREE.LatheGeometry(jarPts, 14), mats.sandstoneWall);
      amphora.position.set(px + (px < 0 ? 0.35 : -0.35), 0.16, pz - 0.32);
      amphora.castShadow = true;
      group.add(amphora);
    }

    // Real Curved Caravanserai Stone Archways with Wind-Simulated Banners + Monumental Stele
    addArchway(0, 10, 9.2, 4.9, 0, true);
    addArchway(0, -10, 9.2, 4.9, 0, true);
    const monolith = buildMonolithModel(mats, 8.0);
    monolith.position.set(0, 0, -2);
    group.add(monolith);
    colliders.push({
      minX: -1.45,
      maxX: 1.45,
      minY: 0,
      maxY: 8.6,
      minZ: -3.2,
      maxZ: -0.8,
      vaultable: false,
      wallbang: 'stone',
    });

    // Diagonal Volumetric Golden-Hour Sun Light Shafts streaming through the Curved Archways!
    addGodRayShaft(-1.2, 4.6, 11.2, 1.9, 4.4, 13.0, 0.24, -0.46, 0xffd088, 0.22);
    addGodRayShaft(-1.4, 4.8, -8.5, 2.0, 4.6, 13.5, 0.24, -0.46, 0xffc97a, 0.20);
    addGodRayShaft(-24.5, 4.2, -16.5, 1.6, 3.8, 12.0, 0.24, -0.46, 0xffd088, 0.16);
    addGodRayShaft(1.6, 4.4, 2.5, 1.4, 3.2, 11.5, 0.22, -0.48, 0xffe2a8, 0.14);

    // Mid Tactical Cover: Sandbags + Destructible Military Timber Crates + Concrete Barriers
    addSandbagWall(-5.4, 14, 2.8, 0);
    addSandbagWall(5.4, 14, 2.8, 0);
    addBox(-4.8, 0, -14, 2.1, 1.25, 1.55, mats.woodCrate, 'wood', true);
    addBox(4.8, 0, -14, 2.1, 1.25, 1.55, mats.woodCrate, 'wood', true);
    addJerseyBarrier(-7.2, 2.5, 3.2, Math.PI / 2);
    addJerseyBarrier(7.2, 2.5, 3.2, Math.PI / 2);

    // Instanced Dry Anatolian Steppe Grass Tufts & Sandstone Rubble along Wall Plinths (2 draw calls)
    {
      const rng = createSeededRng(1071);
      const grassSpots: Array<{ x: number; z: number; scale: number }> = [];
      const rubbleSpots: Array<{
        x: number;
        z: number;
        sx: number;
        sy: number;
        sz: number;
        rotY: number;
      }> = [];
      // Along inner courtyard divider bases & spawn flanks
      for (let i = 0; i < 36; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const gz = -22 + rng() * 52;
        const gx = side * (11.2 + rng() * 0.9);
        grassSpots.push({ x: gx, z: gz, scale: 0.72 + rng() * 0.52 });
        if (i % 2 === 0) {
          rubbleSpots.push({
            x: side * (11.35 + rng() * 0.65),
            z: gz + (rng() - 0.5) * 1.4,
            sx: 0.65 + rng() * 0.95,
            sy: 0.35 + rng() * 0.45,
            sz: 0.65 + rng() * 0.9,
            rotY: rng() * Math.PI * 2,
          });
        }
      }
      // Around archway piers, sandbags, and outer flanks
      const anchorClusters: Array<[number, number]> = [
        [-6.4, 14.5],
        [6.4, 14.5],
        [-5.2, 10.6],
        [5.2, 10.6],
        [-5.2, -9.4],
        [5.2, -9.4],
        [-31, -20],
        [-21, -24],
        [29, -14],
        [-26, 5],
        [26, 5],
        [-10, 28],
        [10, 28],
      ];
      for (const [ax, az] of anchorClusters) {
        for (let k = 0; k < 2; k++) {
          grassSpots.push({
            x: ax + (rng() - 0.5) * 2.2,
            z: az + (rng() - 0.5) * 2.2,
            scale: 0.65 + rng() * 0.55,
          });
          rubbleSpots.push({
            x: ax + (rng() - 0.5) * 2.4,
            z: az + (rng() - 0.5) * 2.4,
            sx: 0.55 + rng() * 0.85,
            sy: 0.3 + rng() * 0.42,
            sz: 0.55 + rng() * 0.85,
            rotY: rng() * Math.PI * 2,
          });
        }
      }
      addGrassClusterField(grassSpots, false);
      addRubbleScatter(rubbleSpots, mats.rockBoulder);
    }

    // SITE A: Caravanserai Courtyard with Timber Pergola + Rippling Wind Bazaar Canopy
    addObjectivePad(-26, 0, -18, mats.bronzeEmissive);
    addBox(-24, 0, -11, 2.1, 1.38, 2.1, mats.woodCrate, 'wood', true);
    addSandbagWall(-31, -22, 3.2, 0);
    addBox(-21, 0, -26, 1.8, 2.8, 1.8, mats.sandstoneWall, 'stone', false);
    addArchway(-25, 4, 8.2, 4.4, 0, false);

    for (let b = 0; b < 4; b++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.22, 0.22), mats.woodCrate);
      beam.position.set(-28, 4.25, -14 - b * 3.2);
      beam.castShadow = true;
      group.add(beam);
    }
    // Wind-rippled woven sun awning draped across Site A pergola
    const awning = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 9.8, 10, 10), mats.canopyCloth);
    awning.rotation.x = Math.PI / 2;
    awning.position.set(-28, 4.42, -18.8);
    group.add(awning);

    interactables.push({
      id: 'site_a',
      type: 'site_a',
      x: -26,
      y: 0,
      z: -18,
      radius: 3.4,
    });

    // SITE B: Fortified Server Vault
    addObjectivePad(26, 0, -18, mats.turquoiseEmissive);
    for (let i = 0; i < 3; i++) {
      const rx = 21 + i * 5.2;
      addBox(rx, 0, -27, 1.3, 2.6, 1.8, mats.obsidianMetal, 'metal', false);
      const led = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 1.84), mats.turquoiseEmissive);
      led.position.set(rx, 2.1, -27);
      group.add(led);
    }
    addBox(23, 0, -10, 2.1, 1.32, 1.5, mats.woodCrate, 'wood', true);
    addJerseyBarrier(31, -14, 3.2, 0);
    addArchway(25, 4, 8.2, 4.4, 0, false);
    interactables.push({
      id: 'site_b',
      type: 'site_b',
      x: 26,
      y: 0,
      z: -18,
      radius: 3.4,
    });

    finalizeStaticBatches();

    return {
      group,
      colliders,
      ramps,
      surfaceZones,
      destructibles,
      shootableMeshes,
      playerSpawn: { x: 0, y: 0, z: 29, yaw: 0 },
      enemySpawns: [
        { x: -24, y: 0, z: -20 },
        { x: 24, y: 0, z: -20 },
        { x: 0, y: 0, z: -26 },
        { x: -18, y: 0, z: -6 },
        { x: 18, y: 0, z: -6 },
      ],
      interactables,
      surfaceMaterial: 'stone',
      skyColor: 0x7da4cf,
      fogColor: 0xd1b38f,
      fogDensity: 0.0052,
      skyConfig: {
        useSky: true,
        elevation: 18,
        azimuth: 132,
        turbidity: 3.4,
        rayleigh: 2.35,
        mieCoefficient: 0.0046,
        mieDirectionalG: 0.84,
        sunColor: 0xffd296,
        sunIntensity: 2.35,
        hemiSkyColor: 0x67a0de,
        hemiGroundColor: 0x6d5034,
        hemiIntensity: 0.62,
        exposure: 0.88,
      },
      calloutZones: [
        { nameKey: 'CALLOUT_SITE_A', x: -26, z: -18, r: 16 },
        { nameKey: 'CALLOUT_SITE_B', x: 26, z: -18, r: 16 },
        { nameKey: 'CALLOUT_MID', x: 0, z: 0, r: 22 },
      ],
      empRingMesh: null,
      empRingMat: null,
      oceanMat: null,
      godRayGroup,
      godRayMats,
      damGateMesh: null,
      damGateCollider: null,
      vaultLights,
      flyoverCenter: new THREE.Vector3(0, 4.2, -4),
      flyoverRadius: 34,
      arenaBound: 36,
    };
  }

  if (mapId === 'caspian_rig') {
    // =========================================================================
    // 2. HAZAR PLATFORMU (CASPIAN RIG — MARITIME OFFSHORE OIL/DEFENSE RIG 6v6)
    // =========================================================================
    const oceanMat = createRealisticOceanMaterial();
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(760, 760, 64, 64), oceanMat.material);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -4.2;
    group.add(sea);

    const mainDeckGeo = applyWorldBoxUVs(new THREE.BoxGeometry(68, 1.2, 68), 68, 1.2, 68, 3.4);
    const mainDeck = new THREE.Mesh(mainDeckGeo, mats.steelGrating);
    mainDeck.position.y = -0.6;
    mainDeck.receiveShadow = true;
    group.add(mainDeck);

    // Offshore Corner Floodlight Masts & Deck Safety Conduit Pipes
    for (const px of [-30, 30]) {
      for (const pz of [-30, 30]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.7, 18, 16), mats.darkConcrete);
        pylon.position.set(px, -3, pz);
        group.add(pylon);

        const lightMast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 8.2, 8), mats.obsidianMetal);
        lightMast.position.set(px * 1.04, 4.1, pz * 1.04);
        group.add(lightMast);

        const lampHead = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.32, 0.38), mats.warmLanternEmissive);
        lampHead.position.set(px * 1.02, 8.15, pz * 1.02);
        group.add(lampHead);
      }
    }
    for (const side of [-1, 1]) {
      const deckPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 60, 10),
        mats.brushedBronze
      );
      deckPipe.rotation.x = Math.PI / 2;
      deckPipe.position.set(side * 32.1, 0.24, 0);
      group.add(deckPipe);
    }

    addBox(0, 0, -33.5, 67, 1.25, 0.7, mats.obsidianMetal, 'metal', false);
    addBox(0, 0, 33.5, 67, 1.25, 0.7, mats.obsidianMetal, 'metal', false);
    addBox(-33.5, 0, 0, 0.7, 1.25, 67, mats.obsidianMetal, 'metal', false);
    addBox(33.5, 0, 0, 0.7, 1.25, 67, mats.obsidianMetal, 'metal', false);

    // Central Steel Drilling Derrick Tower with Textured Base, Truss Legs, Braces & Wind Pennant
    addBox(0, 0, 0, 6.4, 3.6, 6.4, mats.containerNavy, 'metal', false);
    const derrickFrameTop = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.25, 6.6), mats.obsidianMetal);
    derrickFrameTop.position.set(0, 3.62, 0);
    group.add(derrickFrameTop);

    for (const [lx, lz] of [
      [-2.2, -2.2],
      [2.2, -2.2],
      [-2.2, 2.2],
      [2.2, 2.2],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 17, 10), mats.brushedBronze);
      leg.position.set(lx * 0.7, 11.8, lz * 0.7);
      leg.rotation.z = lx > 0 ? 0.08 : -0.08;
      leg.rotation.x = lz > 0 ? -0.08 : 0.08;
      leg.castShadow = true;
      group.add(leg);
    }
    for (let ringY = 7.2; ringY <= 17.2; ringY += 3.3) {
      const span = 3.2 - ((ringY - 6) / 14) * 1.4;
      const brace1 = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.16), mats.obsidianMetal);
      brace1.position.set(0, ringY, span * 0.5);
      group.add(brace1);
      const brace2 = brace1.clone();
      brace2.position.z = -span * 0.5;
      group.add(brace2);
      const brace3 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, span), mats.obsidianMetal);
      brace3.position.set(span * 0.5, ringY, 0);
      group.add(brace3);
      const brace4 = brace3.clone();
      brace4.position.x = -span * 0.5;
      group.add(brace4);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 12), mats.crimsonEmissive);
    beacon.position.set(0, 20.4, 0);
    group.add(beacon);

    // Wind-rippled maritime signal banners on derrick base
    addWindBanner(-3.1, 3.4, 3.35, 1.2, 2.3, 0);
    addWindBanner(3.1, 3.4, 3.35, 1.2, 2.3, 0);

    // Diagonal Maritime Sunbeams grazing the Derrick Tower
    addGodRayShaft(-4.5, 7.2, 3.5, 2.2, 5.2, 16.5, -0.35, 0.38, 0xffd2a0, 0.11);

    // Detailed ISO Intermodal Offshore Shipping Containers (corner castings + vertical door locking rods)
    const addShippingContainer = (x: number, z: number, w: number, d: number, mat: THREE.Material) => {
      addBox(x, 0, z, w, 2.7, d, mat, 'metal', false);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.16, d + 0.08), mats.obsidianMetal);
      topRail.position.set(x, 2.66, z);
      group.add(topRail);
      const botRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), mats.obsidianMetal);
      botRail.position.set(x, 0.07, z);
      group.add(botRail);

      // Heavy steel ISO corner posts & corner casting blocks
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.72, 0.18), mats.obsidianMetal);
          post.position.set(x + sx * (w * 0.5), 1.36, z + sz * (d * 0.5));
          group.add(post);
        }
      }
      // Twin vertical galvanized steel door locking bars on cargo end-faces
      const wideOnX = w > d;
      for (const endSign of [-1, 1]) {
        for (const barOff of [-0.36, 0.36]) {
          const rod = new THREE.Mesh(
            new THREE.CylinderGeometry(0.028, 0.028, 2.38, 8),
            mats.gunBarrel
          );
          if (wideOnX) {
            rod.position.set(x + endSign * (w * 0.5 + 0.045), 1.36, z + barOff);
          } else {
            rod.position.set(x + barOff, 1.36, z + endSign * (d * 0.5 + 0.045));
          }
          group.add(rod);
        }
      }
    };

    addShippingContainer(-16, 12, 6.5, 2.6, mats.containerRust);
    addShippingContainer(16, -12, 6.5, 2.6, mats.containerNavy);
    addShippingContainer(-18, -14, 2.6, 6.5, mats.containerNavy);
    addShippingContainer(18, 14, 2.6, 6.5, mats.containerRust);
    addBox(-7, 0, 16, 2.2, 1.25, 1.5, mats.woodCrate, 'wood', true);
    addBox(7, 0, -16, 2.2, 1.25, 1.5, mats.woodCrate, 'wood', true);
    addJerseyBarrier(-12, 0, 3.4, Math.PI / 2);
    addJerseyBarrier(12, 0, 3.4, Math.PI / 2);

    // Pressurized Horizontal Offshore Fuel Storage Tanks on Steel Cradles + Deck Helipad Marking
    for (const [tx, tz, rotY] of [
      [-28, -26, 0],
      [28, 26, Math.PI],
    ]) {
      const tank = new THREE.Mesh(
        new THREE.CapsuleGeometry(1.05, 3.6, 8, 18),
        mats.gunFde
      );
      tank.rotation.z = Math.PI / 2;
      tank.rotation.y = rotY;
      tank.position.set(tx, 1.38, tz);
      tank.castShadow = true;
      tank.receiveShadow = true;
      group.add(tank);

      for (const sx of [-1.4, 1.4]) {
        const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.85, 2.15), mats.obsidianMetal);
        cradle.position.set(tx + sx, 0.42, tz);
        group.add(cradle);
      }
      const valve = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 16), mats.crimsonEmissive);
      valve.rotation.x = Math.PI / 2;
      valve.position.set(tx, 2.52, tz);
      group.add(valve);
    }

    // Offshore Deck Helipad Circle Marking in South Approach Courtyard
    const heliRing = new THREE.Mesh(new THREE.RingGeometry(4.4, 4.78, 36), mats.brushedBronze);
    heliRing.rotation.x = -Math.PI / 2;
    heliRing.position.set(0, 0.025, 20);
    group.add(heliRing);

    // Angled Offshore Industrial Crane Boom on NW Rig Pylon (distinctive non-boxy skyline!)
    const craneBase = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 3.2, 14), mats.containerRust);
    craneBase.position.set(-29, 1.6, -29);
    group.add(craneBase);
    const craneBoom = new THREE.Group();
    craneBoom.position.set(-29, 3.2, -29);
    craneBoom.rotation.y = -Math.PI * 0.28;
    craneBoom.rotation.x = -0.46;
    for (const [bx, by] of [
      [-0.45, -0.45],
      [0.45, -0.45],
      [-0.45, 0.45],
      [0.45, 0.45],
    ]) {
      const chord = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 18.5, 8), mats.brushedBronze);
      chord.rotation.x = Math.PI / 2;
      chord.position.set(bx, by, 9.2);
      craneBoom.add(chord);
    }
    // Lattice cross-brace collars tying the 4 crane chords into a real offshore truss
    for (let zc = 1.6; zc <= 17.6; zc += 2.2) {
      const hBarT = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.06, 0.06), mats.obsidianMetal);
      hBarT.position.set(0, 0.45, zc);
      craneBoom.add(hBarT);
      const hBarB = hBarT.clone();
      hBarB.position.y = -0.45;
      craneBoom.add(hBarB);
      const vBarL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.96, 0.06), mats.obsidianMetal);
      vBarL.position.set(-0.45, 0, zc);
      craneBoom.add(vBarL);
      const vBarR = vBarL.clone();
      vBarR.position.x = 0.45;
      craneBoom.add(vBarR);
    }
    group.add(craneBoom);

    const zipA = { x: -24, y: 0, z: 22 };
    const zipB = { x: 24, y: 0, z: -22 };
    addObjectivePad(zipA.x, 0, zipA.z, mats.turquoiseEmissive);
    addObjectivePad(zipB.x, 0, zipB.z, mats.turquoiseEmissive);

    const poleA = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.2, 10), mats.brushedBronze);
    poleA.position.set(zipA.x, 2.6, zipA.z);
    group.add(poleA);
    const poleB = poleA.clone();
    poleB.position.set(zipB.x, 2.6, zipB.z);
    group.add(poleB);

    const cableCurve = new THREE.LineCurve3(
      new THREE.Vector3(zipA.x, 4.9, zipA.z),
      new THREE.Vector3(zipB.x, 4.9, zipB.z)
    );
    const cable = new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 12, 0.055, 6, false), mats.gunBarrel);
    group.add(cable);

    interactables.push(
      {
        id: 'zipline_a',
        type: 'zipline_a',
        x: zipA.x,
        y: 0,
        z: zipA.z,
        radius: 3.0,
        targetX: zipB.x,
        targetY: 0,
        targetZ: zipB.z,
      },
      {
        id: 'zipline_b',
        type: 'zipline_b',
        x: zipB.x,
        y: 0,
        z: zipB.z,
        radius: 3.0,
        targetX: zipA.x,
        targetY: 0,
        targetZ: zipA.z,
      }
    );

    // 2nd-Story Elevated Steel Catwalk Decks (West & East Flanks) with Walkable Sloped Ramps
    const catwalkH = 3.2;
    const catwalkW = 4.4;
    const catwalkLen = 18;
    const rampLen = 8.4;
    const rampHyp = Math.hypot(rampLen, catwalkH);
    const rampPitch = Math.atan2(catwalkH, rampLen);

    for (const side of [-1, 1]) {
      const cx = side * 26.5;
      // Elevated catwalk floor slab
      addBox(cx, catwalkH - 0.24, 0, catwalkW, 0.24, catwalkLen, mats.steelGrating, 'metal', false);

      // Steel support columns underneath catwalk
      for (const pz of [-8.2, 0, 8.2]) {
        const col = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.22, catwalkH - 0.24, 8),
          mats.obsidianMetal
        );
        col.position.set(cx + side * 1.8, (catwalkH - 0.24) * 0.5, pz);
        col.castShadow = true;
        group.add(col);
      }

      // Inner waist-high tactical cover shield & outer safety guard rail
      addBox(
        cx - side * (catwalkW * 0.5 - 0.14),
        catwalkH,
        0,
        0.24,
        1.05,
        7.5,
        mats.obsidianMetal,
        'metal',
        true
      );
      // Open Tubular Industrial Steel Catwalk Guardrails (replaces solid bronze wall slab!)
      const railX = cx + side * (catwalkW * 0.5 - 0.08);
      for (const railH of [0.5, 0.96]) {
        const pipe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, catwalkLen, 8),
          mats.brushedBronze
        );
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(railX, catwalkH + railH, 0);
        group.add(pipe);
      }
      for (let st = -8.5; st <= 8.51; st += 2.83) {
        const stanchion = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.036, 1.0, 8),
          mats.obsidianMetal
        );
        stanchion.position.set(railX, catwalkH + 0.5, st);
        group.add(stanchion);
      }

      // Destructible cover crate on the elevated deck
      addBox(cx - side * 0.4, catwalkH, side * -4.2, 1.5, 1.15, 1.5, mats.woodCrate, 'wood', true);

      // South Ramp (z = 9 .. 17.4, climbs from y=0 at z=17.4 to y=3.2 at z=9)
      const southRampMesh = new THREE.Mesh(
        new THREE.BoxGeometry(catwalkW * 0.86, 0.18, rampHyp),
        mats.steelGrating
      );
      southRampMesh.position.set(cx, catwalkH * 0.5 - 0.08, 9 + rampLen * 0.5);
      southRampMesh.rotation.x = rampPitch;
      southRampMesh.receiveShadow = true;
      southRampMesh.castShadow = true;
      group.add(southRampMesh);
      ramps.push({
        minX: cx - catwalkW * 0.46,
        maxX: cx + catwalkW * 0.46,
        minZ: 9,
        maxZ: 9 + rampLen,
        yStart: catwalkH,
        yEnd: 0,
        axis: 'z',
      });

      // North Ramp (z = -17.4 .. -9, climbs from y=0 at z=-17.4 to y=3.2 at z=-9)
      const northRampMesh = new THREE.Mesh(
        new THREE.BoxGeometry(catwalkW * 0.86, 0.18, rampHyp),
        mats.steelGrating
      );
      northRampMesh.position.set(cx, catwalkH * 0.5 - 0.08, -9 - rampLen * 0.5);
      northRampMesh.rotation.x = -rampPitch;
      northRampMesh.receiveShadow = true;
      northRampMesh.castShadow = true;
      group.add(northRampMesh);
      ramps.push({
        minX: cx - catwalkW * 0.46,
        maxX: cx + catwalkW * 0.46,
        minZ: -9 - rampLen,
        maxZ: -9,
        yStart: 0,
        yEnd: catwalkH,
        axis: 'z',
      });
    }

    finalizeStaticBatches([], [oceanMat.material]);

    return {
      group,
      colliders,
      ramps,
      surfaceZones,
      destructibles,
      shootableMeshes,
      playerSpawn: { x: 0, y: 0, z: 26, yaw: 0 },
      enemySpawns: [
        { x: -22, y: 0, z: -22 },
        { x: 22, y: 0, z: -22 },
        { x: 0, y: 0, z: -26 },
        { x: -26.5, y: 3.2, z: -2 },
        { x: 26.5, y: 3.2, z: 2 },
        { x: 14, y: 0, z: -18 },
      ],
      interactables,
      surfaceMaterial: 'metal',
      skyColor: 0x627a8e,
      fogColor: 0x6e8394,
      fogDensity: 0.0048,
      skyConfig: {
        useSky: true,
        elevation: 18,
        azimuth: 145,
        turbidity: 6.2,
        rayleigh: 2.1,
        mieCoefficient: 0.0055,
        mieDirectionalG: 0.82,
        sunColor: 0xffe0b8,
        sunIntensity: 2.45,
        hemiSkyColor: 0x8cb8db,
        hemiGroundColor: 0x355066,
        hemiIntensity: 0.86,
        exposure: 0.95,
      },
      calloutZones: [{ nameKey: 'MAP_CASPIAN_RIG_NAME', x: 0, z: 0, r: 40 }],
      empRingMesh: null,
      empRingMat: null,
      oceanMat,
      godRayGroup,
      godRayMats,
      damGateMesh: null,
      damGateCollider: null,
      vaultLights,
      flyoverCenter: new THREE.Vector3(0, 6, 0),
      flyoverRadius: 36,
      arenaBound: 32,
    };
  }

  if (mapId === 'orkhon_valley') {
    // =========================================================================
    // 3. ORHUN VADİSİ (ORKHON VALLEY — REALISTIC ALTAI ALPINE STEPPE BR)
    // =========================================================================
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), mats.snowSteppe);
    terrain.rotation.x = -Math.PI / 2;
    terrain.receiveShadow = true;
    group.add(terrain);

    // Towering Snow-Capped Stratified Altai Mountains + Realistic Frost-Dusted Conifer Forest!
    addMountainHorizonRange(58, 250, 64, 'altai');

    const alpinePines: Array<{ x: number; z: number; scale: number }> = [];
    for (let i = 0; i < 72; i++) {
      const ang = (i / 72) * Math.PI * 2 + (i % 3) * 0.04;
      const dist = 50 + ((i * 19) % 34);
      const px = Math.cos(ang) * dist;
      const pz = Math.sin(ang) * dist;
      if (pz < -36 && Math.abs(px) < 28) continue;
      alpinePines.push({
        x: px,
        z: pz,
        scale: 0.95 + ((i * 23) % 65) / 100,
      });
    }
    alpinePines.push(
      { x: -34, z: 22, scale: 1.15 },
      { x: -38, z: 17, scale: 0.95 },
      { x: 35, z: 20, scale: 1.2 },
      { x: 38, z: 13, scale: 0.9 },
      { x: 34, z: -18, scale: 1.1 },
      { x: -36, z: -26, scale: 1.25 }
    );
    addPineGrove(alpinePines, true);

    // Reinforced Concrete Orkhon Hydroelectric Dam + Movable Floodgate
    addBox(-18, 0, -44, 22, 9.5, 4.6, mats.darkConcrete, 'stone', false);
    addBox(18, 0, -44, 22, 9.5, 4.6, mats.darkConcrete, 'stone', false);
    const damGateMesh = new THREE.Mesh(new THREE.BoxGeometry(14, 7.6, 2.2), mats.obsidianMetal);
    damGateMesh.position.set(0, 3.8, -44);
    damGateMesh.castShadow = true;
    damGateMesh.userData = { wallbang: 'metal', isWorld: true };
    group.add(damGateMesh);
    shootableMeshes.push(damGateMesh);
    const damGateCollider: ColliderBox = {
      minX: -7,
      maxX: 7,
      minY: 0,
      maxY: 7.6,
      minZ: -45.1,
      maxZ: -42.9,
      vaultable: false,
      wallbang: 'metal',
    };
    colliders.push(damGateCollider);

    const oceanMat = createRealisticOceanMaterial();
    oceanMat.uDeepColor.value.setHex(0x102d3e);
    oceanMat.uShallowColor.value.setHex(0x235268);
    oceanMat.uSkyColor.value.setHex(0xa8c3d8);
    const damWater = new THREE.Mesh(new THREE.PlaneGeometry(56, 20, 16, 8), oceanMat.material);
    damWater.rotation.x = -Math.PI / 2;
    damWater.position.set(0, 0.08, -33);
    group.add(damWater);
    surfaceZones.push({
      minX: -28,
      maxX: 28,
      minZ: -43,
      maxZ: -23,
      material: 'water',
    });

    // Altai Radar Outpost Bunker (cantilevered concrete overhang + blast door + generator cylinder)
    addBox(-28, 0, -10, 7.2, 4.6, 7.2, mats.darkConcrete, 'stone', false);
    const roofOverhang = new THREE.Mesh(
      applyWorldBoxUVs(new THREE.BoxGeometry(8.2, 0.44, 8.2), 8.2, 0.44, 8.2, 3.4),
      mats.obsidianMetal
    );
    roofOverhang.position.set(-28, 4.72, -10);
    roofOverhang.castShadow = true;
    group.add(roofOverhang);

    // Armored blast door frame & warning beacon on east bunker facade
    const blastFrame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.55, 1.75), mats.obsidianMetal);
    blastFrame.position.set(-24.3, 1.28, -10);
    group.add(blastFrame);
    const blastLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 8),
      mats.bronzeEmissive
    );
    blastLight.position.set(-24.12, 2.75, -10);
    group.add(blastLight);

    // Cylindrical diesel backup generator unit + vertical exhaust stack beside radar outpost
    const genTank = new THREE.Mesh(new THREE.CapsuleGeometry(0.68, 1.85, 8, 14), mats.containerNavy);
    genTank.rotation.x = Math.PI / 2;
    genTank.position.set(-28, 0.82, -5.4);
    genTank.castShadow = true;
    group.add(genTank);
    const genStack = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.9, 10), mats.gunBarrel);
    genStack.position.set(-28.7, 2.1, -5.6);
    group.add(genStack);

    const radarMast = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 8.2, 12), mats.obsidianMetal);
    radarMast.position.set(-28, 8.6, -10);
    group.add(radarMast);

    // Solid double-walled Parabolic LatheGeometry Satellite Dish (visible from all angles)
    const dishPoints: THREE.Vector2[] = [];
    const dishSteps = 10;
    const dishRadius = 3.5;
    for (let i = 0; i <= dishSteps; i++) {
      const r = Math.max(0.02, (i / dishSteps) * dishRadius);
      dishPoints.push(new THREE.Vector2(r, r * r * 0.14));
    }
    for (let i = dishSteps; i >= 0; i--) {
      const r = Math.max(0.02, (i / dishSteps) * (dishRadius - 0.08));
      dishPoints.push(new THREE.Vector2(r, r * r * 0.14 + 0.18));
    }
    const dishGeo = new THREE.LatheGeometry(dishPoints, 28);
    const radarDish = new THREE.Mesh(dishGeo, mats.steelGrating);
    radarDish.position.set(-28, 12.6, -10);
    radarDish.rotation.x = Math.PI * 0.36;
    radarDish.rotation.z = -0.25;
    radarDish.castShadow = true;
    for (let s = 0; s < 3; s++) {
      const sa = (s / 3) * Math.PI * 2;
      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 3.1, 6),
        mats.obsidianMetal
      );
      strut.position.set(Math.cos(sa) * 1.4, 1.8, Math.sin(sa) * 1.4);
      strut.rotation.z = Math.cos(sa) * 0.54;
      strut.rotation.x = -Math.sin(sa) * 0.54;
      radarDish.add(strut);
    }
    const feedHorn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.24, 1.05, 10),
      mats.obsidianMetal
    );
    feedHorn.position.set(0, 2.55, 0);
    radarDish.add(feedHorn);
    const hornTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      mats.bronzeEmissive
    );
    hornTip.position.set(0, 3.12, 0);
    radarDish.add(hornTip);
    group.add(radarDish);

    addWindBanner(-24.05, 4.4, -10, 1.1, 2.6, Math.PI / 2);

    // Monumental Orkhon Inscription Stele Plateau + Alpine Sun Shaft
    const stele = buildMonolithModel(mats, 9.4);
    stele.position.set(0, 0, -6);
    group.add(stele);
    addGodRayShaft(-2.5, 7.0, -5.0, 2.6, 5.8, 17.0, 0.22, -0.38, 0xfff0d6, 0.11);
    colliders.push({
      minX: -1.5,
      maxX: 1.5,
      minY: 0,
      maxY: 9.5,
      minZ: -7.2,
      maxZ: -4.8,
      vaultable: false,
      wallbang: 'stone',
    });

    // Armored 4x4 Steppe Buggies
    const buggy1 = buildBuggyModel(mats);
    buggy1.position.set(16, 0, 12);
    buggy1.rotation.y = -0.5;
    group.add(buggy1);
    colliders.push({
      minX: 14.3,
      maxX: 17.7,
      minY: 0,
      maxY: 1.8,
      minZ: 9.8,
      maxZ: 14.2,
      vaultable: true,
      wallbang: 'metal',
    });

    const buggy2 = buildBuggyModel(mats);
    buggy2.position.set(-18, 0, 16);
    buggy2.rotation.y = 0.7;
    group.add(buggy2);
    colliders.push({
      minX: -19.7,
      maxX: -16.3,
      minY: 0,
      maxY: 1.8,
      minZ: 13.8,
      maxZ: 18.2,
      vaultable: true,
      wallbang: 'metal',
    });

    // Destructible Military Supply Crates & Sandbag Outpost Positions
    const crateCoords: Array<[number, number]> = [
      [-10, 8],
      [11, -14],
      [-20, -24],
      [24, -4],
      [0, 18],
    ];
    crateCoords.forEach(([cx, cz], idx) => {
      addBox(cx, 0, cz, 1.6, 1.15, 1.6, mats.woodCrate, 'wood', true);
      const beaconStrip = new THREE.Mesh(
        new THREE.BoxGeometry(1.66, 0.12, 1.66),
        idx % 2 === 0 ? mats.bronzeEmissive : mats.turquoiseEmissive
      );
      beaconStrip.position.set(cx, 1.05, cz);
      group.add(beaconStrip);
      interactables.push({
        id: `loot_${idx}`,
        type: 'loot',
        x: cx,
        y: 0,
        z: cz,
        radius: 2.8,
        mesh: beaconStrip,
      });
    });

    addSandbagWall(-6, 22, 3.4, 0.25);
    addSandbagWall(7, 22, 3.4, -0.25);

    const boulders: Array<[number, number, number]> = [
      [-12, -16, 2.3],
      [18, -22, 2.7],
      [-28, 12, 2.1],
      [28, 16, 2.5],
      [8, 6, 1.7],
    ];
    for (const [bx, bz, bs] of boulders) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(bs * 0.9, 1), mats.rockBoulder);
      rock.position.set(bx, bs * 0.42, bz);
      rock.scale.set(1.25, 0.72, 1.1);
      rock.rotation.set(bx * 0.3, bz * 0.5, 0.2);
      rock.castShadow = true;
      rock.receiveShadow = true;
      rock.userData = { wallbang: 'stone', isWorld: true };
      group.add(rock);
      shootableMeshes.push(rock);
      colliders.push({
        minX: bx - bs * 0.95,
        maxX: bx + bs * 0.95,
        minY: 0,
        maxY: bs * 0.95,
        minZ: bz - bs * 0.85,
        maxZ: bz + bs * 0.85,
        vaultable: bs < 2.1,
        wallbang: 'stone',
      });
    }

    // Sloped Trapezoidal Reinforced Concrete Dam Buttress Piers + Crest Safety Railing
    const pierShape = new THREE.Shape();
    pierShape.moveTo(0, 0);
    pierShape.lineTo(3.2, 0);
    pierShape.lineTo(0.95, 9.4);
    pierShape.lineTo(0, 9.4);
    pierShape.closePath();
    const pierGeo = new THREE.ExtrudeGeometry(pierShape, {
      depth: 1.45,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    pierGeo.rotateY(-Math.PI / 2);
    pierGeo.translate(0.725, 0, 0);
    for (const dx of [-24, -14, 14, 24]) {
      const rib = new THREE.Mesh(pierGeo, mats.darkConcrete);
      rib.position.set(dx, 0, -41.7);
      rib.castShadow = true;
      rib.receiveShadow = true;
      group.add(rib);
    }
    const damCrestRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 56, 8),
      mats.gunBarrel
    );
    damCrestRail.rotation.z = Math.PI / 2;
    damCrestRail.position.set(0, 10.25, -41.9);
    group.add(damCrestRail);
    {
      const rng = createSeededRng(2038);
      const alpineGrass: Array<{ x: number; z: number; scale: number }> = [];
      const alpineScree: Array<{
        x: number;
        z: number;
        sx: number;
        sy: number;
        sz: number;
        rotY: number;
      }> = [];
      for (let i = 0; i < 68; i++) {
        const ang = rng() * Math.PI * 2;
        const rad = 8 + rng() * 34;
        const gx = Math.cos(ang) * rad;
        const gz = Math.sin(ang) * rad;
        if (gz < -22 && Math.abs(gx) < 28) continue; // keep out of dam reservoir water
        alpineGrass.push({ x: gx, z: gz, scale: 0.72 + rng() * 0.62 });
        if (i % 2 === 0) {
          alpineScree.push({
            x: gx + (rng() - 0.5) * 2.2,
            z: gz + (rng() - 0.5) * 2.2,
            sx: 0.55 + rng() * 1.0,
            sy: 0.28 + rng() * 0.44,
            sz: 0.55 + rng() * 1.0,
            rotY: rng() * Math.PI * 2,
          });
        }
      }
      addGrassClusterField(alpineGrass, true);
      addRubbleScatter(alpineScree, mats.rockBoulder);
    }

    const empRingMat = createEmpRingMaterial();
    const empRingMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 28, 48, 1, true),
      empRingMat.material
    );
    empRingMesh.position.set(0, 14, 0);
    empRingMesh.scale.set(56, 1, 56);
    group.add(empRingMesh);

    finalizeStaticBatches([damGateMesh, empRingMesh], [oceanMat.material, empRingMat.material]);

    return {
      group,
      colliders,
      ramps,
      surfaceZones,
      destructibles,
      shootableMeshes,
      playerSpawn: { x: 0, y: 0, z: 34, yaw: 0 },
      enemySpawns: [
        { x: -24, y: 0, z: -24 },
        { x: 24, y: 0, z: -24 },
        { x: -30, y: 0, z: 6 },
        { x: 30, y: 0, z: 6 },
        { x: 0, y: 0, z: -28 },
        { x: -14, y: 0, z: -12 },
        { x: 16, y: 0, z: -10 },
      ],
      interactables,
      surfaceMaterial: 'snow',
      skyColor: 0x8da7be,
      fogColor: 0xa2b6c8,
      fogDensity: 0.004,
      skyConfig: {
        useSky: true,
        elevation: 24,
        azimuth: 115,
        turbidity: 3.4,
        rayleigh: 1.65,
        mieCoefficient: 0.004,
        mieDirectionalG: 0.78,
        sunColor: 0xfff0d8,
        sunIntensity: 2.35,
        hemiSkyColor: 0x8fbce6,
        hemiGroundColor: 0x5c6a76,
        hemiIntensity: 0.72,
        exposure: 0.9,
      },
      calloutZones: [
        { nameKey: 'CALLOUT_DAM', x: 0, z: -38, r: 18 },
        { nameKey: 'CALLOUT_RADAR', x: -28, z: -10, r: 16 },
        { nameKey: 'MAP_ORKHON_VALLEY_NAME', x: 0, z: 0, r: 60 },
      ],
      empRingMesh,
      empRingMat,
      oceanMat,
      godRayGroup,
      godRayMats,
      damGateMesh,
      damGateCollider,
      vaultLights,
      flyoverCenter: new THREE.Vector3(0, 5, -6),
      flyoverRadius: 46,
      arenaBound: 54,
    };
  }

  // =========================================================================
  // 4. ALTAY SIĞINAĞI (ALTAI VAULT — UNDERGROUND REINFORCED BUNKER)
  // =========================================================================
  const floorGeo = new THREE.PlaneGeometry(76, 76);
  const fUv = floorGeo.attributes.uv;
  for (let i = 0; i < fUv.count; i++) {
    fUv.setXY(i, fUv.getX(i) * 18, fUv.getY(i) * 18);
  }
  const floor = new THREE.Mesh(floorGeo, mats.darkConcrete);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const ceilingGeo = new THREE.PlaneGeometry(76, 76);
  const cUv = ceilingGeo.attributes.uv;
  for (let i = 0; i < cUv.count; i++) {
    cUv.setXY(i, cUv.getX(i) * 16, cUv.getY(i) * 16);
  }
  const ceiling = new THREE.Mesh(ceilingGeo, mats.darkConcrete);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 8.4;
  group.add(ceiling);

  // Recessed steel cable trench grates running down central bunker spine
  for (const tx of [-4.2, 4.2]) {
    const grateGeo = applyWorldBoxUVs(new THREE.BoxGeometry(1.1, 0.04, 54), 1.1, 0.04, 54, 2.2);
    const grate = new THREE.Mesh(grateGeo, mats.steelGrating);
    grate.position.set(tx, 0.02, 0);
    grate.receiveShadow = true;
    group.add(grate);
  }

  for (let z = -24; z <= 24; z += 12) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(68, 0.55, 0.45), mats.obsidianMetal);
    beam.position.set(0, 8.1, z);
    group.add(beam);

    // Wall-to-Wall Vaulted Industrial Steel Arch Ribs anchored cleanly into side bunker walls (ZERO floating ends!)
    const vaultRib = new THREE.Mesh(
      new THREE.TorusGeometry(33.2, 0.34, 8, 36, Math.PI),
      mats.obsidianMetal
    );
    vaultRib.scale.set(1, 0.11, 1);
    vaultRib.position.set(0, 4.65, z);
    group.add(vaultRib);
  }

  addBox(0, 0, -34, 70, 8.4, 2, mats.darkConcrete);
  addBox(0, 0, 34, 70, 8.4, 2, mats.darkConcrete);
  addBox(-34, 0, 0, 2, 8.4, 70, mats.darkConcrete);
  addBox(34, 0, 0, 2, 8.4, 70, mats.darkConcrete);

  const vaultPillars: Array<[number, number]> = [
    [-12, -6],
    [12, -6],
    [-12, 10],
    [12, 10],
  ];
  for (const [px, pz] of vaultPillars) {
    addBox(px, 0, pz, 2.2, 8.4, 2.2, mats.darkConcrete);

    // Chamfered reinforced concrete plinth base + industrial steel collar & diagonal haunch struts
    const basePlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.58, 1.76, 0.45, 8),
      mats.obsidianMetal
    );
    basePlinth.rotation.y = Math.PI / 8;
    basePlinth.position.set(px, 0.225, pz);
    group.add(basePlinth);

    const hazardBand = new THREE.Mesh(
      new THREE.BoxGeometry(2.34, 0.16, 2.34),
      mats.brushedBronze
    );
    hazardBand.position.set(px, 1.28, pz);
    group.add(hazardBand);

    const capital = new THREE.Mesh(
      new THREE.CylinderGeometry(1.88, 1.56, 0.55, 8),
      mats.obsidianMetal
    );
    capital.rotation.y = Math.PI / 8;
    capital.position.set(px, 7.92, pz);
    group.add(capital);

    // Angled steel ceiling haunch braces pointing toward central bunker spine
    const inward = px < 0 ? 1 : -1;
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 3.2, 8),
      mats.gunBarrel
    );
    strut.position.set(px + inward * 1.95, 6.85, pz);
    strut.rotation.z = inward * 0.78;
    group.add(strut);
  }

  // Overhead industrial bunker light fixtures + Volumetric Light Shaft Cones!
  const lightCoords: Array<[number, number]> = [
    [0, 0],
    [-18, -16],
    [18, -16],
    [0, 18],
  ];
  for (const [lx, lz] of lightCoords) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 0.75), mats.obsidianMetal);
    housing.position.set(lx, 7.85, lz);
    group.add(housing);

    const tube = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.08, 0.5), mats.ceilingLightEmissive);
    tube.position.set(lx, 7.75, lz);
    group.add(tube);

    addGodRayShaft(lx, 4.1, lz, 1.3, 3.6, 7.4, 0, 0, 0xd8ecff, 0.1);

    const pt = new THREE.PointLight(0xe0efff, 34, 38, 1.45);
    pt.position.set(lx, 7.2, lz);
    group.add(pt);
    vaultLights.push(pt);
  }

  for (let z = -24; z <= 24; z += 12) {
    const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 6), mats.crimsonEmissive);
    stripL.position.set(-32.8, 0.4, z);
    group.add(stripL);
    const stripR = stripL.clone();
    stripR.position.x = 32.8;
    group.add(stripR);
  }

  const vaultCore = buildMonolithModel(mats, 5.8);
  vaultCore.position.set(0, 0, -2);
  group.add(vaultCore);
  colliders.push({
    minX: -1.45,
    maxX: 1.45,
    minY: 0,
    maxY: 6.2,
    minZ: -3.2,
    maxZ: -0.8,
    vaultable: false,
    wallbang: 'metal',
  });

  addBox(-6, 0, 14, 2.2, 1.25, 1.5, mats.woodCrate, 'wood', true);
  addBox(6, 0, 14, 2.2, 1.25, 1.5, mats.woodCrate, 'wood', true);
  addJerseyBarrier(-18, 2, 3.2, 0);
  addJerseyBarrier(18, 2, 3.2, 0);

  addBox(-24, 0, -8, 1.8, 2.4, 1.2, mats.obsidianMetal, 'metal', false);
  const switchPanel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 1.35), mats.bronzeEmissive);
  switchPanel.position.set(-24, 1.5, -8);
  group.add(switchPanel);
  interactables.push({
    id: 'breaker',
    type: 'breaker',
    x: -24,
    y: 0,
    z: -6.5,
    radius: 3.2,
  });

  // Industrial coolant conduits & tactical server alcoves along bunker perimeter walls
  for (const side of [-1, 1]) {
    const pipeX = side * 32.3;
    for (let p = 0; p < 2; p++) {
      const pipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 62, 10),
        p === 0 ? mats.brushedBronze : mats.obsidianMetal
      );
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(pipeX, 5.2 + p * 0.75, 0);
      group.add(pipe);
    }
    for (const sz of [-18, 0, 18]) {
      const rack = addBox(side * 30.8, 0, sz, 1.5, 2.8, 2.4, mats.gunBody, 'metal', false);
      rack.castShadow = true;
      const statusBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.12, 1.9),
        mats.turquoiseEmissive
      );
      statusBar.position.set(side * 29.98, 2.32, sz);
      group.add(statusBar);

      const rackBezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 1.65, 2.0),
        mats.steelGrating
      );
      rackBezel.position.set(side * 30.02, 1.18, sz);
      group.add(rackBezel);

      const amberLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.08, 0.65),
        mats.bronzeEmissive
      );
      amberLed.position.set(side * 29.98, 2.08, sz - 0.55);
      group.add(amberLed);
    }
  }

  // Vault Data Cache Loot Crates (Extraction bonus armor, ammo & score)
  const vaultCaches: Array<[number, number]> = [
    [-22, 16],
    [22, -14],
    [22, 16],
  ];
  vaultCaches.forEach(([vx, vz], idx) => {
    addBox(vx, 0, vz, 1.5, 1.05, 1.5, mats.obsidianMetal, 'metal', true);
    const cacheTrim = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.12, 1.56),
      idx === 1 ? mats.turquoiseEmissive : mats.bronzeEmissive
    );
    cacheTrim.position.set(vx, 0.96, vz);
    group.add(cacheTrim);
    interactables.push({
      id: `vault_loot_${idx}`,
      type: 'loot',
      x: vx,
      y: 0,
      z: vz,
      radius: 2.8,
      mesh: cacheTrim,
    });
  });

  addObjectivePad(0, 0, -25, mats.turquoiseEmissive);
  interactables.push({
    id: 'extract',
    type: 'extract',
    x: 0,
    y: 0,
    z: -25,
    radius: 3.8,
  });

  finalizeStaticBatches();

  return {
    group,
    colliders,
    ramps,
    surfaceZones,
    destructibles,
    shootableMeshes,
    playerSpawn: { x: 0, y: 0, z: 26, yaw: 0 },
    enemySpawns: [
      { x: -18, y: 0, z: -18 },
      { x: 18, y: 0, z: -18 },
      { x: 0, y: 0, z: -22 },
      { x: -22, y: 0, z: 4 },
      { x: 22, y: 0, z: 4 },
    ],
    interactables,
    surfaceMaterial: 'metal',
    skyColor: 0x10161e,
    fogColor: 0x10161e,
    fogDensity: 0.014,
    skyConfig: {
      useSky: false,
      elevation: 45,
      azimuth: 180,
      turbidity: 4,
      rayleigh: 1,
      mieCoefficient: 0.005,
      mieDirectionalG: 0.8,
      sunColor: 0xcbe2ff,
      sunIntensity: 0.55,
      hemiSkyColor: 0x5c7591,
      hemiGroundColor: 0x1d232b,
      hemiIntensity: 0.65,
      exposure: 1.08,
    },
    calloutZones: [
      { nameKey: 'CALLOUT_EXTRACT', x: 0, z: -25, r: 12 },
      { nameKey: 'MAP_ALTAI_VAULT_NAME', x: 0, z: 0, r: 40 },
    ],
    empRingMesh: null,
    empRingMat: null,
    oceanMat: null,
    godRayGroup,
    godRayMats,
    damGateMesh: null,
    damGateCollider: null,
    vaultLights,
    flyoverCenter: new THREE.Vector3(0, 3.2, -2),
    flyoverRadius: 24,
    arenaBound: 32,
  };
}
