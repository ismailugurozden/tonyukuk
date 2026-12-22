/**
 * Pooled VFX runtime: instanced spark/debris particles, ballistic tracers, bullet-impact
 * decals, ejected brass casings, the ambient wind-driven dust stream and tumbling plank
 * debris.
 *
 * Extraction contract (refactor phase 1): the bodies below are line-for-line ports of the
 * original SentinelsEngine methods. Every `this.x` became `ctx.x`; nothing else changed.
 * All pools are pre-allocated in `initVfxPools()` and never grow at runtime — combat must
 * stay allocation-free to avoid GC hitches inside the 60Hz loop.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  cos,
  dot,
  float,
  instancedBufferAttribute,
  length,
  mix,
  mod,
  normalView,
  positionLocal,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { TacticalAudio } from './audio';
import type { ArenaBuildResult } from './maps';
import type { MaterialLibrary } from './textures';
import type { SurfaceMaterial, WallbangMaterial } from './types';
import type { ActiveProjectile, ActiveSmoke, DebrisPiece, ParticleSlot, ShellSlot } from './engineTypes';
import type { UniformNode } from 'three/webgpu';
import {
  EXPLOSION_CONFIGS,
  evaluateExplosionPhase,
  selectExplosionPoolIndex,
  type ExplosionKind,
} from './explosionMath';
import {
  _color,
  _decalNormal,
  _decalSpin,
  _decalUp,
  _dir,
  _euler,
  _forward,
  _mat4,
  _normalMat3,
  _quat,
  _right,
  _scale,
  _v1,
  _v3,
} from './engineScratch';

/** Tracer pool entry (line geometry + its CPU-side position scratch). */
export interface TracerSlot {
  line: THREE.Line;
  positions: Float32Array;
  mat: THREE.LineBasicNodeMaterial;
  active: boolean;
  life: number;
}

/** Pre-allocated layered 3D explosion rig reused across every detonation (zero-GC). */
interface ExplosionSmokePuff {
  mesh: THREE.Mesh;
  dirX: number;
  dirZ: number;
  riseSpeed: number;
  baseRadius: number;
  maxRadius: number;
  startY: number;
  spinSpeed: number;
  seed: number;
}

export interface ExplosionSlot {
  active: boolean;
  age: number;
  duration: number;
  scale: number;
  seed: number;
  group: THREE.Group;
  flashMesh: THREE.Mesh;
  flashMat: THREE.MeshBasicNodeMaterial;
  uFlashColor: UniformNode<'color'>;
  uFlashOpacity: UniformNode<'float'>;
  innerFireMesh: THREE.Mesh;
  innerFireMat: THREE.MeshBasicNodeMaterial;
  uInnerProgress: UniformNode<'float'>;
  uInnerOpacity: UniformNode<'float'>;
  uInnerTime: UniformNode<'float'>;
  uFireCoreColor: UniformNode<'color'>;
  uFireMidColor: UniformNode<'color'>;
  outerFireMesh: THREE.Mesh;
  outerFireMat: THREE.MeshBasicNodeMaterial;
  uOuterProgress: UniformNode<'float'>;
  uOuterOpacity: UniformNode<'float'>;
  uOuterTime: UniformNode<'float'>;
  uFireEdgeColor: UniformNode<'color'>;
  shockRingMesh: THREE.Mesh;
  shockRingMat: THREE.MeshBasicNodeMaterial;
  uRingColor: UniformNode<'color'>;
  uRingOpacity: UniformNode<'float'>;
  domeMesh: THREE.Mesh;
  domeMat: THREE.MeshBasicNodeMaterial;
  uDomeColor: UniformNode<'color'>;
  uDomeOpacity: UniformNode<'float'>;
  plumeGroup: THREE.Group;
  plumeMat: THREE.MeshBasicNodeMaterial;
  uPlumeOpacity: UniformNode<'float'>;
  uPlumeTime: UniformNode<'float'>;
  smokeMat: THREE.MeshBasicNodeMaterial;
  uSmokeBaseColor: UniformNode<'color'>;
  uSmokeHeatColor: UniformNode<'color'>;
  uSmokeHeatGlow: UniformNode<'float'>;
  uSmokeOpacity: UniformNode<'float'>;
  smokePuffs: ExplosionSmokePuff[];
}

export const PARTICLE_POOL_SIZE = 280;
export const EXPLOSION_POOL_SIZE = 8;
export const SCORCH_POOL_SIZE = 12;

/**
 * Structural view of the owning engine. Declared here (not imported from engine.ts) so
 * this module can never form a runtime or type import cycle with the engine facade.
 */
export interface VfxContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  mats: MaterialLibrary;
  audio: TacticalAudio;
  arena: ArenaBuildResult | null;

  particles: ParticleSlot[];
  particleMesh: THREE.InstancedMesh;
  explosionPool?: ExplosionSlot[];
  explosionSharedGeos?: THREE.BufferGeometry[];
  scorchMesh?: THREE.InstancedMesh;
  scorchCursor?: number;
  blastPointLight?: THREE.PointLight;
  projectiles: ActiveProjectile[];
  activeSmokes: ActiveSmoke[];
  debrisPieces: DebrisPiece[];
  shellPool: ShellSlot[];
  shellMesh: THREE.InstancedMesh;
  tracerPool: TracerSlot[];
  decalMesh: THREE.InstancedMesh;
  decalCursor: number;
  decalPoolSize: number;
  ambientDust: THREE.InstancedMesh;
  ambientDustMat: THREE.SpriteNodeMaterial;
  pingBeacon: THREE.Mesh;

  yaw: number;
  py: number;

  /** TSL scalar uniforms (uniform() results) driven by the main update loop. */
  ppWindTime: UniformNode<'float'>;
  ppPingHostile: UniformNode<'float'>;

  disposeObject3D(root: THREE.Object3D): void;
  getGroundSurfaceMaterial(): SurfaceMaterial;
}

/**
 * Builds every long-lived VFX pool. Called once from the engine constructor; each pool
 * allocates up front so the hot loop can reuse slots without touching the allocator.
 */
export function initVfxPools(ctx: VfxContext): void {
  // 1. Zero-GC Instanced Particle Pool (280 velocity-streaked sparks, embers & shrapnel)
  const pGeo = new THREE.BoxGeometry(0.055, 0.055, 0.26);
  const pMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
  ctx.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
  ctx.particleMesh.frustumCulled = false;
  ctx.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
    ctx.particles.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 0.4,
      size: 1,
    });
    _mat4.makeScale(0, 0, 0);
    ctx.particleMesh.setMatrixAt(i, _mat4);
    ctx.particleMesh.setColorAt(i, _color.setHex(0xf59e0b));
  }
  ctx.particleMesh.instanceMatrix.needsUpdate = true;
  ctx.scene.add(ctx.particleMesh);

  // 2. Pooled Gravity Ballistic Projectiles (for >35m long-range shots & enemy rounds)
  const bGeo = new THREE.SphereGeometry(0.055, 6, 6);
  const bMat = new THREE.MeshBasicNodeMaterial({ color: 0xfde68a });
  for (let i = 0; i < 20; i++) {
    const m = new THREE.Mesh(bGeo, bMat);
    m.visible = false;
    ctx.scene.add(m);
    ctx.projectiles.push({
      active: false,
      pos: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      damage: 30,
      headshotMult: 2,
      life: 0,
      fromPlayer: true,
      weaponId: 'mpt76x',
      remainingWallbangs: 0,
      mesh: m,
    });
  }

  // 3. Ghost of Tsushima Pure TSL Directional Wind-Driven Leaves / Snow / Embers Stream
  const dustCount = 130;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 90;
    dustPos[i * 3 + 1] = 0.6 + Math.random() * 14;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  const dustGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const dustPosAttr = new THREE.InstancedBufferAttribute(dustPos, 3);
  const dustMat = new THREE.SpriteNodeMaterial({
    color: 0xe6c79c,
    transparent: true,
    depthWrite: false,
  });
  const basePos = instancedBufferAttribute(dustPosAttr) as unknown as ReturnType<typeof vec3>;
  const wt = ctx.ppWindTime;
  // Continuous directional steppe gust wrap-around in [-45, +45] with organic curl & flutter
  const driftX = mod(basePos.x.add(wt.mul(3.4)).add(45.0), 90.0).sub(45.0);
  const driftZ = mod(basePos.z.add(wt.mul(1.85)).add(45.0), 90.0).sub(45.0);
  const swirlY = basePos.y.add(sin(wt.mul(1.7).add(basePos.x.mul(0.35))).mul(0.85));
  const swirlX = driftX.add(cos(wt.mul(1.3).add(basePos.z.mul(0.25))).mul(0.9));
  dustMat.positionNode = vec3(swirlX, swirlY, driftZ);
  const dCentered = uv().sub(0.5);
  const dRadial = clamp(float(1.0).sub(dot(dCentered, dCentered).mul(4.0)), 0.0, 1.0);
  dustMat.opacityNode = dRadial.mul(0.48);
  ctx.ambientDustMat = dustMat;
  ctx.ambientDust = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
  ctx.ambientDust.frustumCulled = false;
  _mat4.identity();
  for (let i = 0; i < dustCount; i++) {
    ctx.ambientDust.setMatrixAt(i, _mat4);
  }
  ctx.ambientDust.instanceMatrix.needsUpdate = true;
  ctx.scene.add(ctx.ambientDust);

  // 4. Pooled Ballistic Tracer Lines (24 reusable lines — zero per-shot allocations)
  for (let i = 0; i < 24; i++) {
    const positions = new Float32Array(6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicNodeMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.82,
    });
    const line = new THREE.Line(geo, mat);
    line.visible = false;
    line.frustumCulled = false;
    ctx.scene.add(line);
    ctx.tracerPool.push({ line, positions, mat, active: false, life: 0 });
  }

  // 5. Zero-GC Pooled Ejected Brass Shell Casings (48 metallic shells with gravity & floor bounce)
  const shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.044, 6);
  shellGeo.rotateZ(Math.PI * 0.5);
  ctx.shellMesh = new THREE.InstancedMesh(shellGeo, ctx.mats.brassMetal, 48);
  ctx.shellMesh.frustumCulled = false;
  ctx.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 48; i++) {
    ctx.shellPool.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      rotVel: new THREE.Vector3(),
      life: 0,
      bounced: false,
      floorY: 0,
    });
    _mat4.makeScale(0, 0, 0);
    ctx.shellMesh.setMatrixAt(i, _mat4);
  }
  ctx.shellMesh.instanceMatrix.needsUpdate = true;
  ctx.scene.add(ctx.shellMesh);

  // 6. Zero-GC Pooled Pure TSL Bullet Impact Decals (64 surface-aligned scorched craters)
  const decalGeo = new THREE.PlaneGeometry(0.18, 0.18);
  const decalMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const dUv = uv().sub(0.5);
  const dDistSq = dot(dUv, dUv);
  const coreMask = float(1.0).sub(smoothstep(0.012, 0.045, dDistSq));
  const scorchMask = float(1.0).sub(smoothstep(0.035, 0.22, dDistSq));
  decalMat.colorNode = mix(color(0x2b241d), color(0x090807), coreMask);
  decalMat.opacityNode = scorchMask.mul(0.88);
  ctx.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, ctx.decalPoolSize);
  ctx.decalMesh.frustumCulled = false;
  ctx.decalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  _mat4.makeScale(0, 0, 0);
  for (let i = 0; i < ctx.decalPoolSize; i++) {
    ctx.decalMesh.setMatrixAt(i, _mat4);
  }
  ctx.decalMesh.instanceMatrix.needsUpdate = true;
  ctx.scene.add(ctx.decalMesh);

  // 7. Pure TSL Animated Holographic 3D Tactical Ping Beacon (zero raw GLSL, 1 reusable mesh)
  const pingGeo = new THREE.CylinderGeometry(0.14, 0.26, 3.6, 12, 1, true);
  pingGeo.translate(0, 1.8, 0);
  const pingMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pingFadeY = float(1.0).sub(smoothstep(0.05, 0.95, uv().y));
  const pingScan = sin(uv().y.mul(18.0).sub(ctx.ppWindTime.mul(6.5)))
    .mul(0.25)
    .add(0.75);
  pingMat.colorNode = mix(color(0x2dd4bf), color(0xef4444), ctx.ppPingHostile);
  pingMat.opacityNode = pingFadeY.mul(pingScan).mul(0.46);
  ctx.pingBeacon = new THREE.Mesh(pingGeo, pingMat);
  ctx.pingBeacon.visible = false;
  ctx.scene.add(ctx.pingBeacon);

  // 8. Zero-GC Pooled Ground Scorch Crater Decals (12 large charred blast craters)
  const scorchGeo = new THREE.PlaneGeometry(1.0, 1.0);
  scorchGeo.rotateX(-Math.PI * 0.5);
  const scorchMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const sUv = uv().sub(0.5);
  const sRad = length(sUv).mul(2.0);
  const sAngle = sin(sUv.x.mul(22.0)).mul(cos(sUv.y.mul(22.0))).mul(0.14);
  const sStreaks = sin(sUv.x.mul(36.0).add(sUv.y.mul(18.0)))
    .mul(cos(sUv.y.mul(32.0).sub(sUv.x.mul(15.0))))
    .mul(0.12);
  const sDist = sRad.add(sAngle).add(sStreaks);
  const sCore = float(1.0).sub(smoothstep(0.08, 0.42, sDist));
  const sOuter = float(1.0).sub(smoothstep(0.32, 0.96, sDist));
  scorchMat.colorNode = mix(color(0x2a211b), color(0x070605), sCore);
  scorchMat.opacityNode = sOuter.mul(0.82);
  ctx.scorchMesh = new THREE.InstancedMesh(scorchGeo, scorchMat, SCORCH_POOL_SIZE);
  ctx.scorchMesh.frustumCulled = false;
  ctx.scorchMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  _mat4.makeScale(0, 0, 0);
  for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
    ctx.scorchMesh.setMatrixAt(i, _mat4);
  }
  ctx.scorchMesh.instanceMatrix.needsUpdate = true;
  ctx.scorchCursor = 0;
  ctx.scene.add(ctx.scorchMesh);

  // 9. Zero-GC Pooled Layered 3D Explosion Rigs (pure TSL — WebGPU + SwiftShader WebGL2 safe)
  const flashGeo = new THREE.IcosahedronGeometry(0.95, 2);
  const fireGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const ringGeo = new THREE.RingGeometry(0.62, 1.0, 36);
  ringGeo.rotateX(-Math.PI * 0.5);
  const domeGeo = new THREE.SphereGeometry(1.0, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const plumeGeo = new THREE.PlaneGeometry(1.65, 2.25);
  plumeGeo.translate(0, 0.95, 0);
  const puffGeo = new THREE.IcosahedronGeometry(1.0, 1);

  ctx.explosionSharedGeos = [flashGeo, fireGeo, ringGeo, domeGeo, plumeGeo, puffGeo];
  ctx.explosionPool = [];

  for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
    const group = new THREE.Group();
    group.visible = false;

    // Layer A: Incandescent white-hot flash core (triggers bloom & anamorphic streak)
    const uFlashColor = uniform(new THREE.Color(0xfff7d1));
    const uFlashOpacity = uniform(0.0);
    const flashMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flashFacing = clamp(abs(normalView.z), 0.0, 1.0);
    flashMat.colorNode = uFlashColor.mul(float(2.4).add(flashFacing.mul(1.8)));
    flashMat.opacityNode = uFlashOpacity.mul(smoothstep(0.05, 0.85, flashFacing));
    const flashMesh = new THREE.Mesh(flashGeo, flashMat);
    flashMesh.renderOrder = 14;
    group.add(flashMesh);

    // Layer B: Inner turbulent plasma fireball (Additive, jagged eroding noise licks)
    const uInnerProgress = uniform(0.0);
    const uInnerOpacity = uniform(0.0);
    const uInnerTime = uniform(0.0);
    const uFireCoreColor = uniform(new THREE.Color(0xffea8a));
    const uFireMidColor = uniform(new THREE.Color(0xff5a0c));
    const innerFireMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const iPos = positionLocal;
    const iNoise = sin(iPos.x.mul(6.4).add(uInnerTime.mul(7.5)))
      .mul(cos(iPos.y.mul(5.8).sub(uInnerTime.mul(6.8))))
      .add(sin(iPos.z.mul(7.2).add(uInnerTime.mul(6.0))))
      .mul(0.36)
      .add(0.46);
    const iFresnel = pow(float(1.0).sub(clamp(abs(normalView.z), 0.0, 1.0)), 1.4);
    const iErode = smoothstep(uInnerProgress.mul(0.92).sub(0.1), uInnerProgress.mul(0.92).add(0.28), iNoise);
    const iColor = mix(uFireCoreColor, uFireMidColor, clamp(uInnerProgress.mul(1.2).add(iFresnel.mul(0.5)), 0.0, 1.0));
    innerFireMat.colorNode = iColor.mul(float(2.2).add(iFresnel.mul(1.35)));
    innerFireMat.opacityNode = uInnerOpacity.mul(iErode);
    const innerFireMesh = new THREE.Mesh(fireGeo, innerFireMat);
    innerFireMesh.renderOrder = 12;
    group.add(innerFireMesh);

    // Layer C: Outer rolling fire-to-soot shell (NormalBlending so daylight sand never washes it out!)
    const uOuterProgress = uniform(0.0);
    const uOuterOpacity = uniform(0.0);
    const uOuterTime = uniform(0.0);
    const uFireEdgeColor = uniform(new THREE.Color(0x7c1505));
    const outerFireMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
    });
    const oPos = positionLocal;
    const oNoise = sin(oPos.x.mul(4.8).sub(uOuterTime.mul(4.8)))
      .mul(sin(oPos.y.mul(5.4).add(uOuterTime.mul(4.2))))
      .add(cos(oPos.z.mul(5.1).sub(uOuterTime.mul(3.6))))
      .mul(0.38)
      .add(0.48);
    const oHeatBand = clamp(
      oNoise.add(float(0.38)).sub(uOuterProgress.mul(1.15)),
      0.0,
      1.0
    );
    const oCol = mix(
      mix(color(0x1f130e), uFireEdgeColor, smoothstep(0.1, 0.45, oHeatBand)),
      mix(uFireMidColor, uFireCoreColor, smoothstep(0.66, 0.95, oHeatBand)),
      smoothstep(0.34, 0.78, oHeatBand)
    );
    const oErode = smoothstep(uOuterProgress.mul(0.95).sub(0.14), uOuterProgress.mul(0.95).add(0.24), oNoise);
    outerFireMat.colorNode = oCol.mul(float(1.15).add(oHeatBand.mul(1.45)));
    outerFireMat.opacityNode = uOuterOpacity.mul(oErode);
    const outerFireMesh = new THREE.Mesh(fireGeo, outerFireMat);
    outerFireMesh.renderOrder = 11;
    // Asymmetric side lobe child breaks up spherical silhouette cleanly
    const outerLobe = new THREE.Mesh(fireGeo, outerFireMat);
    outerLobe.position.set(0.34, 0.28, -0.22);
    outerLobe.scale.set(0.76, 1.08, 0.72);
    outerLobe.renderOrder = 11;
    outerFireMesh.add(outerLobe);
    const outerLobeB = new THREE.Mesh(fireGeo, outerFireMat);
    outerLobeB.position.set(-0.32, 0.14, 0.28);
    outerLobeB.scale.set(0.68, 0.85, 0.82);
    outerLobeB.renderOrder = 11;
    outerFireMesh.add(outerLobeB);
    group.add(outerFireMesh);

    // Layer D: Flat ground shockwave ring (crisper thicker compression edge)
    const uRingColor = uniform(new THREE.Color(0xffbd59));
    const uRingOpacity = uniform(0.0);
    const shockRingMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const rRad = length(uv().sub(0.5)).mul(2.0);
    const rEdge = smoothstep(0.5, 0.84, rRad).mul(float(1.0).sub(smoothstep(0.92, 1.0, rRad)));
    shockRingMat.colorNode = uRingColor.mul(2.6);
    shockRingMat.opacityNode = uRingOpacity.mul(rEdge);
    const shockRingMesh = new THREE.Mesh(ringGeo, shockRingMat);
    shockRingMesh.position.y = 0.14;
    shockRingMesh.renderOrder = 10;
    group.add(shockRingMesh);

    // Layer E: Vertical translucent blast pressure dome (Fresnel rim halo)
    const uDomeColor = uniform(new THREE.Color(0xffc978));
    const uDomeOpacity = uniform(0.0);
    const domeMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const dFresnel = pow(float(1.0).sub(clamp(abs(normalView.z), 0.0, 1.0)), 2.6);
    domeMat.colorNode = uDomeColor.mul(1.9);
    domeMat.opacityNode = uDomeOpacity.mul(dFresnel);
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    domeMesh.renderOrder = 13;
    group.add(domeMesh);

    // Layer F: Jagged multi-tongue flame plume cross (non-triangular organic licks)
    const uPlumeOpacity = uniform(0.0);
    const uPlumeTime = uniform(0.0);
    const plumeMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pUv = uv();
    const pCenterX = abs(pUv.x.sub(0.5)).mul(2.0);
    const pWarp = sin(pUv.y.mul(14.0).sub(uPlumeTime.mul(14.0)))
      .mul(0.24)
      .add(cos(pUv.x.mul(18.0).add(uPlumeTime.mul(9.0))).mul(0.22));
    const pFingers = abs(sin(pUv.x.mul(9.4).add(uPlumeTime.mul(3.5)))).mul(0.42);
    const pEnv = float(1.0).sub(smoothstep(0.0, 1.0, pUv.y)).add(pFingers.mul(pUv.y));
    const pShape = smoothstep(pEnv.add(pWarp).add(0.05), pEnv.add(pWarp).sub(0.26), pCenterX.mul(1.18))
      .mul(smoothstep(0.0, 0.12, pUv.y))
      .mul(float(1.0).sub(smoothstep(0.68, 0.98, pUv.y)));
    const pCol = mix(
      mix(uFireCoreColor, uFireMidColor, smoothstep(0.06, 0.48, pUv.y)),
      uFireEdgeColor,
      smoothstep(0.4, 0.88, pUv.y)
    );
    plumeMat.colorNode = pCol.mul(float(2.0).sub(pUv.y.mul(0.9)));
    plumeMat.opacityNode = uPlumeOpacity.mul(pShape);
    const plumeGroup = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const plane = new THREE.Mesh(plumeGeo, plumeMat);
      plane.rotation.y = (k * Math.PI) / 3;
      plane.renderOrder = 11;
      plumeGroup.add(plane);
    }
    group.add(plumeGroup);

    // Layer G: 8 billowing rising dark soot/smoke mushroom puffs (lit warm inside early!)
    const uSmokeBaseColor = uniform(new THREE.Color(0x26211d));
    const uSmokeHeatColor = uniform(new THREE.Color(0xff6b1a));
    const uSmokeHeatGlow = uniform(0.0);
    const uSmokeOpacity = uniform(0.0);
    const smokeMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
    });
    const smFacing = clamp(abs(normalView.z), 0.0, 1.0);
    const smBottom = clamp(float(0.65).sub(positionLocal.y.mul(0.58)), 0.0, 1.0);
    const smRim = pow(float(1.0).sub(smFacing), 1.35);
    const smNoise = sin(positionLocal.x.mul(3.4).add(positionLocal.z.mul(2.9)))
      .mul(cos(positionLocal.y.mul(3.1).sub(positionLocal.x.mul(2.2))))
      .mul(0.28)
      .add(0.84);
    const smShaded = mix(uSmokeBaseColor.mul(0.6), uSmokeBaseColor.mul(1.42), clamp(positionLocal.y.mul(0.45).add(0.45), 0.0, 1.0));
    const smLit = mix(smShaded, uSmokeHeatColor.mul(1.55), uSmokeHeatGlow.mul(smBottom.mul(0.8).add(smRim.mul(0.42))));
    smokeMat.colorNode = smLit;
    smokeMat.opacityNode = uSmokeOpacity.mul(smoothstep(0.08, 0.72, smFacing.mul(smNoise)));

    const smokePuffs: ExplosionSmokePuff[] = [];
    for (let p = 0; p < 8; p++) {
      const puffMesh = new THREE.Mesh(puffGeo, smokeMat);
      puffMesh.renderOrder = 9;
      group.add(puffMesh);
      const isCrown = p >= 2;
      const ang = ((p - 2) / 6) * Math.PI * 2 + (i % 3) * 0.45;
      smokePuffs.push({
        mesh: puffMesh,
        dirX: isCrown ? Math.cos(ang) * (0.68 + (p % 2) * 0.42) : (p === 0 ? 0.08 : -0.14),
        dirZ: isCrown ? Math.sin(ang) * (0.68 + (p % 2) * 0.42) : (p === 0 ? -0.1 : 0.12),
        riseSpeed: p === 0 ? 3.4 : p === 1 ? 2.1 : 1.65 + (p % 3) * 0.68,
        baseRadius: p === 0 ? 0.92 : p === 1 ? 0.78 : 0.68 + (p % 2) * 0.24,
        maxRadius: p === 0 ? 3.15 : p === 1 ? 2.35 : 2.15 + (p % 3) * 0.52,
        startY: p === 0 ? 1.15 : p === 1 ? 0.55 : 0.48 + (p % 2) * 0.36,
        spinSpeed: (p % 2 === 0 ? 1 : -1) * (0.42 + p * 0.07),
        seed: i * 13.7 + p * 4.3,
      });
    }

    ctx.scene.add(group);
    ctx.explosionPool.push({
      active: false,
      age: 0,
      duration: 3.4,
      scale: 1,
      seed: i * 7.1,
      group,
      flashMesh,
      flashMat,
      uFlashColor,
      uFlashOpacity,
      innerFireMesh,
      innerFireMat,
      uInnerProgress,
      uInnerOpacity,
      uInnerTime,
      uFireCoreColor,
      uFireMidColor,
      outerFireMesh,
      outerFireMat,
      uOuterProgress,
      uOuterOpacity,
      uOuterTime,
      uFireEdgeColor,
      shockRingMesh,
      shockRingMat,
      uRingColor,
      uRingOpacity,
      domeMesh,
      domeMat,
      uDomeColor,
      uDomeOpacity,
      plumeGroup,
      plumeMat,
      uPlumeOpacity,
      uPlumeTime,
      smokeMat,
      uSmokeBaseColor,
      uSmokeHeatColor,
      uSmokeHeatGlow,
      uSmokeOpacity,
      smokePuffs,
    });
  }
}

/** Stamps one surface-aligned scorch decal at the raycast hit and advances the ring cursor. */
export function stampBulletDecal(
  ctx: VfxContext,
  hit: THREE.Intersection,
  wallMat?: WallbangMaterial
): void {
  if (!hit.face || !ctx.decalMesh) return;
  _normalMat3.getNormalMatrix(hit.object.matrixWorld);
  _decalNormal.copy(hit.face.normal).applyMatrix3(_normalMat3).normalize();
  if (_decalNormal.lengthSq() < 0.01) return;

  _quat.setFromUnitVectors(_decalUp, _decalNormal);
  _decalSpin.setFromAxisAngle(_decalUp, Math.random() * Math.PI * 2);
  _quat.multiply(_decalSpin);

  _v3.copy(hit.point).addScaledVector(_decalNormal, 0.018);
  const sc =
    (wallMat === 'metal' ? 0.78 : wallMat === 'wood' ? 1.15 : 1.0) * (0.85 + Math.random() * 0.3);
  _scale.set(sc, sc, sc);
  _mat4.compose(_v3, _quat, _scale);

  ctx.decalMesh.setMatrixAt(ctx.decalCursor, _mat4);
  ctx.decalMesh.instanceMatrix.needsUpdate = true;
  ctx.decalCursor = (ctx.decalCursor + 1) % ctx.decalPoolSize;
}

/** Fires one brass casing out of the ejection port (recycles the oldest slot when full). */
export function ejectBrassShell(ctx: VfxContext): void {
  let slot = ctx.shellPool.find((s) => !s.active);
  if (!slot) {
    slot = ctx.shellPool.reduce((a, b) => (a.life < b.life ? a : b));
  }
  ctx.camera.getWorldPosition(_v1);
  ctx.camera.getWorldDirection(_dir);
  _right.set(Math.cos(ctx.yaw), 0, -Math.sin(ctx.yaw));

  slot.active = true;
  slot.bounced = false;
  slot.life = 2.6;
  slot.floorY = ctx.py;
  slot.pos.copy(_v1).addScaledVector(_dir, 0.42).addScaledVector(_right, 0.24);
  slot.pos.y -= 0.14;

  slot.vel
    .set(0, 1.55 + Math.random() * 0.65, 0)
    .addScaledVector(_right, 1.9 + Math.random() * 0.9)
    .addScaledVector(_dir, -0.35 + (Math.random() - 0.5) * 0.4);
  slot.rot.set(Math.random() * Math.PI, ctx.yaw, Math.random() * Math.PI);
  slot.rotVel.set(
    (Math.random() - 0.5) * 26,
    (Math.random() - 0.5) * 22,
    (Math.random() - 0.5) * 26
  );
}

/** Activates up to `count` free particle slots as a coloured spark/shrapnel burst. */
export function spawnParticles(
  ctx: VfxContext,
  x: number,
  y: number,
  z: number,
  count: number,
  colorHex: number,
  speed = 5.5,
  sizeScale = 1.0
): void {
  let spawned = 0;
  _color.setHex(colorHex);
  for (let i = 0; i < ctx.particles.length && spawned < count; i++) {
    const p = ctx.particles[i];
    if (!p.active) {
      p.active = true;
      p.pos.set(x, y, z);
      p.vel.set(
        (Math.random() - 0.5) * speed * 2,
        Math.random() * speed * 1.15 + 1.1,
        (Math.random() - 0.5) * speed * 2
      );
      p.life = 0.34 + Math.random() * 0.52;
      p.maxLife = p.life;
      p.size = (0.72 + Math.random() * 0.95) * sizeScale;
      ctx.particleMesh.setColorAt(i, _color);
      spawned++;
    }
  }
  if (ctx.particleMesh.instanceColor) {
    ctx.particleMesh.instanceColor.needsUpdate = true;
  }
}

/**
 * Triggers a dramatic, layered, zero-GC 3D explosion at `(x, y, z)`:
 * white-hot flash core, dual rolling fireballs, flat ground shockwave ring,
 * translucent pressure dome, jagged flame plume cross, rising smoke mushroom,
 * persistent ground scorch crater, warm blast point light, and streaked sparks/debris.
 */
export function spawnExplosion(
  ctx: VfxContext,
  x: number,
  y: number,
  z: number,
  scale = 1.0,
  kind: ExplosionKind = 'barrel'
): void {
  const cfg = EXPLOSION_CONFIGS[kind];

  // 1. Activate pooled layered explosion rig (recycles oldest active slot when full)
  if (ctx.explosionPool && ctx.explosionPool.length > 0) {
    const idx = selectExplosionPoolIndex(ctx.explosionPool);
    const slot = ctx.explosionPool[idx];
    slot.active = true;
    slot.age = 0;
    slot.duration = cfg.durationSec;
    slot.scale = Math.max(0.3, scale);
    slot.seed = Math.random() * 50;
    slot.group.position.set(x, y, z);
    slot.group.rotation.y = Math.random() * Math.PI * 2;
    slot.group.visible = true;

    slot.uFlashColor.value.setHex(cfg.flashColor);
    slot.uFireCoreColor.value.setHex(cfg.fireCoreColor);
    slot.uFireMidColor.value.setHex(cfg.fireMidColor);
    slot.uFireEdgeColor.value.setHex(cfg.fireEdgeColor);
    slot.uRingColor.value.setHex(cfg.ringColor);
    slot.uDomeColor.value.setHex(cfg.ringColor);
    slot.uSmokeBaseColor.value.setHex(cfg.smokeBaseColor);
    slot.uSmokeHeatColor.value.setHex(cfg.fireMidColor);

    // Immediately evaluate t=0 so the very first rendered frame pops hard
    const s0 = evaluateExplosionPhase(0.016, slot.duration, slot.scale);
    applyExplosionSlotSample(slot, s0);
  }

  // 2. Stamp persistent charred scorch crater decal when blast is close to the ground
  if (ctx.scorchMesh && y <= 2.6) {
    const cursor = ctx.scorchCursor ?? 0;
    const rad = cfg.scorchRadius * scale * (0.9 + Math.random() * 0.22);
    _v3.set(x, Math.max(0.04, y + 0.045), z);
    _euler.set(0, Math.random() * Math.PI * 2, 0);
    _quat.setFromEuler(_euler);
    _scale.set(rad * 2.0, 1.0, rad * 2.0);
    _mat4.compose(_v3, _quat, _scale);
    ctx.scorchMesh.setMatrixAt(cursor, _mat4);
    ctx.scorchMesh.instanceMatrix.needsUpdate = true;
    ctx.scorchCursor = (cursor + 1) % SCORCH_POOL_SIZE;
  }

  // 3. Drive transient blast flash light (colored to match fuel/frag vs EMP/turret)
  if (ctx.blastPointLight) {
    ctx.blastPointLight.color?.setHex(cfg.lightColor);
    ctx.blastPointLight.position.set(x, y + 1.35 * scale, z);
    ctx.blastPointLight.intensity = Math.max(ctx.blastPointLight.intensity, cfg.lightIntensity);
  }

  // 4. Three-tier flying spark streaks, glowing embers, and dark tumbling debris chunks
  spawnParticles(ctx, x, y + 0.65 * scale, z, cfg.sparkCount, cfg.sparkPrimaryColor, 15.5 * Math.min(1.35, scale), 0.72 * scale);
  spawnParticles(ctx, x, y + 0.55 * scale, z, cfg.emberCount, cfg.sparkSecondaryColor, 11.2 * Math.min(1.35, scale), 1.35 * scale);
  spawnParticles(ctx, x, y + 0.75 * scale, z, cfg.debrisCount, cfg.debrisColor, 8.2 * Math.min(1.3, scale), 1.65 * scale);
}

function applyExplosionSlotSample(
  slot: ExplosionSlot,
  sample: ReturnType<typeof evaluateExplosionPhase>
): void {
  // Flash core
  slot.flashMesh.visible = sample.flashOpacity > 0.005;
  if (slot.flashMesh.visible) {
    slot.flashMesh.position.y = 0.7 * slot.scale;
    slot.flashMesh.scale.setScalar(sample.flashScale);
    slot.uFlashOpacity.value = sample.flashOpacity;
  }

  // Inner plasma fireball
  slot.innerFireMesh.visible = sample.innerFireOpacity > 0.005;
  if (slot.innerFireMesh.visible) {
    slot.innerFireMesh.position.y = 0.72 * slot.scale + sample.outerFireRise * 0.45;
    slot.innerFireMesh.scale.set(
      sample.innerFireScale * 1.08,
      sample.innerFireScale * 0.96,
      sample.innerFireScale * 1.05
    );
    slot.innerFireMesh.rotation.y = slot.seed + slot.age * 1.4;
    slot.uInnerProgress.value = sample.innerFireProgress;
    slot.uInnerOpacity.value = sample.innerFireOpacity;
    slot.uInnerTime.value = slot.age + slot.seed;
  }

  // Outer rolling fire-to-soot shell
  slot.outerFireMesh.visible = sample.outerFireOpacity > 0.005;
  if (slot.outerFireMesh.visible) {
    slot.outerFireMesh.position.y = 0.52 * slot.scale + sample.outerFireRise;
    slot.outerFireMesh.scale.set(
      sample.outerFireScale * 1.12,
      sample.outerFireScale * 1.04,
      sample.outerFireScale * 1.08
    );
    slot.outerFireMesh.rotation.set(slot.age * 0.55, slot.seed - slot.age * 0.9, slot.age * 0.35);
    slot.uOuterProgress.value = sample.outerFireProgress;
    slot.uOuterOpacity.value = sample.outerFireOpacity;
    slot.uOuterTime.value = slot.age + slot.seed;
  }

  // Flat ground shockwave ring
  slot.shockRingMesh.visible = sample.shockRingOpacity > 0.005;
  if (slot.shockRingMesh.visible) {
    slot.shockRingMesh.scale.setScalar(sample.shockRingScale);
    slot.uRingOpacity.value = sample.shockRingOpacity;
  }

  // Vertical pressure dome
  slot.domeMesh.visible = sample.domeOpacity > 0.005;
  if (slot.domeMesh.visible) {
    slot.domeMesh.scale.setScalar(sample.domeScale);
    slot.uDomeOpacity.value = sample.domeOpacity;
  }

  // Jagged flame-tongue plume cross
  slot.plumeGroup.visible = sample.plumeOpacity > 0.005;
  if (slot.plumeGroup.visible) {
    slot.plumeGroup.scale.set(sample.plumeScaleXZ, sample.plumeScaleY, sample.plumeScaleXZ);
    slot.uPlumeOpacity.value = sample.plumeOpacity;
    slot.uPlumeTime.value = slot.age + slot.seed;
  }

  // Billowing rising dark smoke mushroom puffs
  const smokeVisible = sample.smokeEnvelope > 0.008;
  slot.uSmokeOpacity.value = sample.smokeEnvelope * 0.92;
  slot.uSmokeHeatGlow.value = sample.smokeHeatGlow;
  for (const puff of slot.smokePuffs) {
    puff.mesh.visible = smokeVisible;
    if (!smokeVisible) continue;
    const t = sample.progress;
    const grow = Math.pow(t, 0.58);
    const rad = (puff.baseRadius + (puff.maxRadius - puff.baseRadius) * grow) * slot.scale;
    const lateral = (0.35 + 2.15 * Math.pow(t, 0.68)) * slot.scale;
    puff.mesh.position.set(
      puff.dirX * lateral,
      (puff.startY + puff.riseSpeed * slot.age * (1.0 - 0.12 * t)) * slot.scale,
      puff.dirZ * lateral
    );
    puff.mesh.scale.set(rad * 1.12, rad * 0.92, rad * 1.06);
    puff.mesh.rotation.set(puff.seed + slot.age * puff.spinSpeed, puff.seed * 0.5 + slot.age * 0.35, 0);
  }
}

/** Hides all active explosions and clears ground scorch craters (called on round/match reset). */
export function clearExplosionEffects(ctx: Pick<VfxContext, 'explosionPool' | 'scorchMesh' | 'scorchCursor'>): void {
  if (ctx.explosionPool) {
    for (const slot of ctx.explosionPool) {
      slot.active = false;
      slot.age = 0;
      slot.group.visible = false;
    }
  }
  if (ctx.scorchMesh) {
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
      ctx.scorchMesh.setMatrixAt(i, _mat4);
    }
    ctx.scorchMesh.instanceMatrix.needsUpdate = true;
    ctx.scorchCursor = 0;
  }
}

/** Disposes shared geometries, materials, and scene nodes belonging to explosion & scorch pools. */
export function disposeExplosionEffects(
  ctx: Pick<VfxContext, 'scene' | 'explosionPool' | 'explosionSharedGeos' | 'scorchMesh'>
): void {
  if (ctx.explosionPool) {
    for (const slot of ctx.explosionPool) {
      ctx.scene.remove(slot.group);
      slot.flashMat.dispose();
      slot.innerFireMat.dispose();
      slot.outerFireMat.dispose();
      slot.shockRingMat.dispose();
      slot.domeMat.dispose();
      slot.plumeMat.dispose();
      slot.smokeMat.dispose();
    }
    ctx.explosionPool.length = 0;
  }
  if (ctx.explosionSharedGeos) {
    for (const geo of ctx.explosionSharedGeos) {
      geo.dispose();
    }
    ctx.explosionSharedGeos.length = 0;
  }
  if (ctx.scorchMesh) {
    ctx.scene.remove(ctx.scorchMesh);
    ctx.scorchMesh.geometry.dispose();
    (ctx.scorchMesh.material as THREE.Material).dispose();
  }
}

/** Snaps the nearest free tracer line between two world points for 85ms. */
export function spawnTracer(
  ctx: VfxContext,
  from: THREE.Vector3,
  to: THREE.Vector3,
  colorHex = 0x2dd4bf
): void {
  let slot = ctx.tracerPool.find((t) => !t.active);
  if (!slot) {
    // Recycle oldest tracer when all 24 slots are busy
    slot = ctx.tracerPool.reduce((a, b) => (a.life < b.life ? a : b));
  }
  slot.positions[0] = from.x;
  slot.positions[1] = from.y;
  slot.positions[2] = from.z;
  slot.positions[3] = to.x;
  slot.positions[4] = to.y;
  slot.positions[5] = to.z;
  const posAttr = slot.line.geometry.getAttribute('position') as THREE.BufferAttribute;
  posAttr.needsUpdate = true;
  slot.mat.color.setHex(colorHex);
  slot.active = true;
  slot.life = 0.085;
  slot.line.visible = true;
}

/**
 * Advances every pooled VFX system by one frame: volumetric smoke lifetime + blast
 * cutout, spark particles, tracer decay, destructible crate shake, tumbling debris and
 * brass-casing physics (with a surface-aware clink on first bounce).
 */
export function updateSmokesAndParticles(ctx: VfxContext, dt: number): void {
  // Volumetric 3D Smoke update + 2.5s radial blast cutout
  for (let i = ctx.activeSmokes.length - 1; i >= 0; i--) {
    const s = ctx.activeSmokes[i];
    s.life -= dt;
    s.mat.uTime.value += dt;
    if (s.cutoutTimer > 0) {
      s.cutoutTimer = Math.max(0, s.cutoutTimer - dt);
      s.mat.uCutoutStrength.value = Math.min(1, s.cutoutTimer / 0.4);
    } else {
      s.mat.uCutoutStrength.value = 0;
    }
    s.mat.uOpacity.value = Math.min(0.84, s.life * 0.45);
    if (s.life <= 0) {
      ctx.scene.remove(s.group);
      ctx.disposeObject3D(s.group);
      ctx.activeSmokes.splice(i, 1);
    }
  }

  // Layered 3D explosion rigs (flash, dual fireballs, shockwave, dome, plume, lit rising smoke)
  if (ctx.explosionPool) {
    for (const slot of ctx.explosionPool) {
      if (!slot.active) continue;
      slot.age += dt;
      const sample = evaluateExplosionPhase(slot.age, slot.duration, slot.scale);
      if (sample.done) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
      applyExplosionSlotSample(slot, sample);
    }
  }

  // Pooled InstancedMesh particles (stretched along velocity vector for razor-sharp spark streaks)
  let dirty = false;
  for (let i = 0; i < ctx.particles.length; i++) {
    const p = ctx.particles[i];
    if (!p.active) continue;
    dirty = true;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      _mat4.makeScale(0, 0, 0);
      ctx.particleMesh.setMatrixAt(i, _mat4);
      continue;
    }
    p.vel.y -= 14 * dt;
    p.pos.addScaledVector(p.vel, dt);
    const ratio = p.life / p.maxLife;
    const s = p.size * (0.28 + 0.72 * ratio);
    const speedLen = p.vel.length();
    if (speedLen > 0.35) {
      _forward.copy(p.vel).divideScalar(speedLen);
      _quat.setFromUnitVectors(_decalUp, _forward);
    } else {
      _quat.identity();
    }
    const streak = Math.min(3.4, 0.9 + speedLen * 0.14);
    _scale.set(s, s, s * streak);
    _mat4.compose(p.pos, _quat, _scale);
    ctx.particleMesh.setMatrixAt(i, _mat4);
  }
  if (dirty) {
    ctx.particleMesh.instanceMatrix.needsUpdate = true;
  }

  // Pooled tracer line decay (zero allocations / disposals during combat)
  for (const tr of ctx.tracerPool) {
    if (!tr.active) continue;
    tr.life -= dt;
    if (tr.life <= 0) {
      tr.active = false;
      tr.line.visible = false;
    }
  }

  // Destructible crate impact shake
  if (ctx.arena) {
    for (const prop of ctx.arena.destructibles) {
      if (!prop.destroyed && prop.shakeTimer > 0) {
        prop.shakeTimer = Math.max(0, prop.shakeTimer - dt);
        const mag = prop.shakeTimer * 0.45;
        prop.mesh.position.set(
          prop.x + (Math.random() - 0.5) * mag,
          prop.baseY,
          prop.z + (Math.random() - 0.5) * mag
        );
        if (prop.shakeTimer <= 0) {
          prop.mesh.position.set(prop.x, prop.baseY, prop.z);
        }
      }
    }
  }

  // Physical tumbling plank debris (gravity + floor bounce)
  for (let i = ctx.debrisPieces.length - 1; i >= 0; i--) {
    const d = ctx.debrisPieces[i];
    d.life -= dt;
    if (d.life <= 0) {
      ctx.scene.remove(d.mesh);
      ctx.debrisPieces.splice(i, 1);
      continue;
    }
    d.vel.y -= 16.5 * dt;
    d.mesh.position.addScaledVector(d.vel, dt);
    d.mesh.rotation.x += d.rotVel.x * dt;
    d.mesh.rotation.y += d.rotVel.y * dt;
    d.mesh.rotation.z += d.rotVel.z * dt;
    if (d.mesh.position.y < 0.04) {
      d.mesh.position.y = 0.04;
      d.vel.y = Math.abs(d.vel.y) * 0.32;
      d.vel.x *= 0.76;
      d.vel.z *= 0.76;
      d.rotVel.multiplyScalar(0.65);
    }
    if (d.life < 0.6) {
      const s = Math.max(0.01, d.life / 0.6);
      d.mesh.scale.setScalar(s);
    }
  }

  // Pooled spinning brass shell casings physics (gravity + floor bounce + clink)
  let shellsDirty = false;
  for (let i = 0; i < ctx.shellPool.length; i++) {
    const sh = ctx.shellPool[i];
    if (!sh.active) continue;
    shellsDirty = true;
    sh.life -= dt;
    if (sh.life <= 0) {
      sh.active = false;
      _mat4.makeScale(0, 0, 0);
      ctx.shellMesh.setMatrixAt(i, _mat4);
      continue;
    }
    sh.vel.y -= 13.8 * dt;
    sh.pos.addScaledVector(sh.vel, dt);
    sh.rot.x += sh.rotVel.x * dt;
    sh.rot.y += sh.rotVel.y * dt;
    sh.rot.z += sh.rotVel.z * dt;
    if (sh.pos.y < sh.floorY + 0.015) {
      sh.pos.y = sh.floorY + 0.015;
      if (!sh.bounced) {
        sh.bounced = true;
        ctx.audio.playShellClink(ctx.getGroundSurfaceMaterial());
      }
      sh.vel.y = Math.abs(sh.vel.y) * 0.36;
      sh.vel.x *= 0.62;
      sh.vel.z *= 0.62;
      sh.rotVel.multiplyScalar(0.5);
    }
    const scaleFade = sh.life < 0.4 ? sh.life / 0.4 : 1;
    _euler.copy(sh.rot);
    _quat.setFromEuler(_euler);
    _scale.set(scaleFade, scaleFade, scaleFade);
    _mat4.compose(sh.pos, _quat, _scale);
    ctx.shellMesh.setMatrixAt(i, _mat4);
  }
  if (shellsDirty) {
    ctx.shellMesh.instanceMatrix.needsUpdate = true;
  }
}
