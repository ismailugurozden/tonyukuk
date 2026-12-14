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
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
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
      uvAttr.setXY(i, uvAttr.getX(i) * 0.2, uvAttr.getY(i) * 0.2);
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
      new THREE.BoxGeometry(halfOuter * 2 + 0.45, 0.28, archDepth + 0.35),
      mats.darkConcrete
    );
    cornice.position.set(0, topY + 0.12, 0);
    cornice.castShadow = true;
    archGroup.add(cornice);

    const merlonCount = 5;
    for (let m = 0; m < merlonCount; m++) {
      const mx = -halfOuter + 0.75 + (m / (merlonCount - 1)) * (halfOuter * 2 - 1.5);
      const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.62, 0.55), mats.sandstoneWall);
      merlon.position.set(mx, topY + 0.52, 0);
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
      }
    }

    group.add(archGroup);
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
    const radialSegs = 128;
    const ringSegs = 12;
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
      const envelope = Math.sin(Math.pow(t, 0.78) * Math.PI * 0.92);

      for (let a = 0; a <= radialSegs; a++) {
        const angle = (a / radialSegs) * Math.PI * 2;
        const x = Math.cos(angle) * rad;
        const z = Math.sin(angle) * rad;

        const n = ridgedNoise2D(x, z);
        const y = r === 0 ? -0.35 : Math.max(-0.2, (n * maxHeight * (0.35 + 0.9 * t) - 2.2) * envelope);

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
    for (let row = 0; row < 4; row++) {
      const offset = (row % 2) * 0.25;
      for (let c = 0; c < cols; c++) {
        const bx = -width / 2 + 0.36 + c * 0.7 + offset * 0.5;
        if (Math.abs(bx) > width / 2 + 0.15) continue;
        dummy.position.set(bx, 0.16 + row * 0.28, row % 2 === 0 ? 0.03 : -0.03);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 0.78, 1.15);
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

    // Corner Fortress Watchtowers
    for (const [tx, tz] of [
      [-37.5, -37.5],
      [37.5, -37.5],
      [-37.5, 37.5],
      [37.5, 37.5],
    ]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(6.2, 10.5, 6.2), mats.sandstoneWall);
      tower.position.set(tx, 5.25, tz);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.55, 6.8), mats.darkConcrete);
      cap.position.set(tx, 10.6, tz);
      group.add(cap);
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

    // 3-Lane Stone Courtyard Dividers + Weathered Ground Plinth Moldings
    addBox(-13, 0, -6, 2.2, 4.5, 22, mats.sandstoneWall);
    addBox(-13, 0, 17, 2.2, 4.5, 14, mats.sandstoneWall);
    addBox(13, 0, -6, 2.2, 4.5, 22, mats.sandstoneWall);
    addBox(13, 0, 17, 2.2, 4.5, 14, mats.sandstoneWall);

    for (const lx of [-13, 13]) {
      const baseMolding = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.28, 38), mats.darkConcrete);
      baseMolding.position.set(lx, 0.14, 4);
      group.add(baseMolding);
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
    addGodRayShaft(-1.2, 4.6, 11.2, 1.8, 4.2, 12.5, 0.24, -0.46, 0xffd596, 0.14);
    addGodRayShaft(-1.4, 4.8, -8.5, 1.9, 4.4, 13.0, 0.24, -0.46, 0xffd596, 0.13);
    addGodRayShaft(-24.5, 4.2, -16.5, 1.5, 3.6, 11.5, 0.24, -0.46, 0xffd596, 0.12);

    // Mid Tactical Cover: Sandbags + Destructible Military Timber Crates + Concrete Barriers
    addSandbagWall(-5.4, 14, 2.8, 0);
    addSandbagWall(5.4, 14, 2.8, 0);
    addBox(-4.8, 0, -14, 2.1, 1.25, 1.55, mats.woodCrate, 'wood', true);
    addBox(4.8, 0, -14, 2.1, 1.25, 1.55, mats.woodCrate, 'wood', true);
    addJerseyBarrier(-7.2, 2.5, 3.2, Math.PI / 2);
    addJerseyBarrier(7.2, 2.5, 3.2, Math.PI / 2);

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
      skyColor: 0x9fb8cf,
      fogColor: 0xbfa98e,
      fogDensity: 0.0044,
      skyConfig: {
        useSky: true,
        elevation: 15,
        azimuth: 112,
        turbidity: 4.8,
        rayleigh: 2.15,
        mieCoefficient: 0.0045,
        mieDirectionalG: 0.82,
        sunColor: 0xffd59e,
        sunIntensity: 2.15,
        hemiSkyColor: 0x78a9db,
        hemiGroundColor: 0x5c4732,
        hemiIntensity: 0.62,
        exposure: 0.8,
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

    const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(68, 1.2, 68), mats.steelGrating);
    mainDeck.position.y = -0.6;
    mainDeck.receiveShadow = true;
    group.add(mainDeck);

    for (const px of [-30, 30]) {
      for (const pz of [-30, 30]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.7, 18, 16), mats.darkConcrete);
        pylon.position.set(px, -3, pz);
        group.add(pylon);
      }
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

    // Realistic Weathered Offshore Shipping Containers
    const addShippingContainer = (x: number, z: number, w: number, d: number, mat: THREE.Material) => {
      addBox(x, 0, z, w, 2.7, d, mat, 'metal', false);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.16, d + 0.08), mats.obsidianMetal);
      topRail.position.set(x, 2.66, z);
      group.add(topRail);
      const botRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), mats.obsidianMetal);
      botRail.position.set(x, 0.07, z);
      group.add(botRail);
    };

    addShippingContainer(-16, 12, 6.5, 2.6, mats.containerRust);
    addShippingContainer(16, -12, 6.5, 2.6, mats.containerNavy);
    addShippingContainer(-18, -14, 2.6, 6.5, mats.containerNavy);
    addShippingContainer(18, 14, 2.6, 6.5, mats.containerRust);
    addBox(-7, 0, 16, 2.2, 1.25, 1.5, mats.woodCrate, 'wood', true);
    addBox(7, 0, -16, 2.2, 1.25, 1.5, mats.woodCrate, 'wood', true);
    addJerseyBarrier(-12, 0, 3.4, Math.PI / 2);
    addJerseyBarrier(12, 0, 3.4, Math.PI / 2);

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
      const outerRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.95, catwalkLen),
        mats.brushedBronze
      );
      outerRail.position.set(cx + side * (catwalkW * 0.5 - 0.08), catwalkH + 0.48, 0);
      group.add(outerRail);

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
        sunColor: 0xffd8ab,
        sunIntensity: 2.15,
        hemiSkyColor: 0x8cb8db,
        hemiGroundColor: 0x2a4559,
        hemiIntensity: 0.84,
        exposure: 0.88,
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

    // Altai Radar Outpost with True Parabolic LatheGeometry Satellite Dish + Feed Horn!
    addBox(-28, 0, -10, 7.2, 4.6, 7.2, mats.darkConcrete, 'stone', false);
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
      const box = addBox(cx, 0, cz, 1.6, 1.15, 1.6, mats.woodCrate, 'wood', true);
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
        mesh: box,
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

    const empRingMat = createEmpRingMaterial();
    const empRingMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 28, 48, 1, true),
      empRingMat.material
    );
    empRingMesh.position.set(0, 14, 0);
    empRingMesh.scale.set(56, 1, 56);
    group.add(empRingMesh);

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
        sunIntensity: 2.05,
        hemiSkyColor: 0x8fbce6,
        hemiGroundColor: 0x53606b,
        hemiIntensity: 0.66,
        exposure: 0.82,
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
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(76, 76), mats.darkConcrete);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(76, 76), mats.darkConcrete);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 8.4;
  group.add(ceiling);

  for (let z = -24; z <= 24; z += 12) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(68, 0.55, 0.45), mats.obsidianMetal);
    beam.position.set(0, 8.1, z);
    group.add(beam);
  }

  addBox(0, 0, -34, 70, 8.4, 2, mats.darkConcrete);
  addBox(0, 0, 34, 70, 8.4, 2, mats.darkConcrete);
  addBox(-34, 0, 0, 2, 8.4, 70, mats.darkConcrete);
  addBox(34, 0, 0, 2, 8.4, 70, mats.darkConcrete);

  addBox(-12, 0, -6, 2.2, 8.4, 2.2, mats.darkConcrete);
  addBox(12, 0, -6, 2.2, 8.4, 2.2, mats.darkConcrete);
  addBox(-12, 0, 10, 2.2, 8.4, 2.2, mats.darkConcrete);
  addBox(12, 0, 10, 2.2, 8.4, 2.2, mats.darkConcrete);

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
      const rack = addBox(side * 30.8, 0, sz, 1.5, 2.8, 2.4, mats.obsidianMetal, 'metal', false);
      rack.castShadow = true;
      const statusBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.14, 1.9),
        mats.turquoiseEmissive
      );
      statusBar.position.set(side * 29.95, 2.25, sz);
      group.add(statusBar);
    }
  }

  // Vault Data Cache Loot Crates (Extraction bonus armor, ammo & score)
  const vaultCaches: Array<[number, number]> = [
    [-22, 16],
    [22, -14],
    [22, 16],
  ];
  vaultCaches.forEach(([vx, vz], idx) => {
    const cacheBox = addBox(vx, 0, vz, 1.5, 1.05, 1.5, mats.obsidianMetal, 'metal', true);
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
      mesh: cacheBox,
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
