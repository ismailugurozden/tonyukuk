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
  clamp,
  color,
  cos,
  dot,
  float,
  instancedBufferAttribute,
  mix,
  mod,
  sin,
  smoothstep,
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
  _color,
  _decalNormal,
  _decalSpin,
  _decalUp,
  _dir,
  _euler,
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
  // 1. Zero-GC Instanced Particle Pool (100 sparks/debris)
  const pGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  const pMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
  ctx.particleMesh = new THREE.InstancedMesh(pGeo, pMat, 100);
  ctx.particleMesh.frustumCulled = false;
  ctx.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 100; i++) {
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
      vel: new THREE.Vector3(),
      damage: 30,
      headshotMult: 2,
      life: 0,
      fromPlayer: true,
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

/** Activates up to `count` free particle slots as a coloured spark burst. */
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
        Math.random() * speed * 1.1 + 0.8,
        (Math.random() - 0.5) * speed * 2
      );
      p.life = 0.25 + Math.random() * 0.35;
      p.maxLife = p.life;
      p.size = (0.65 + Math.random() * 0.9) * sizeScale;
      ctx.particleMesh.setColorAt(i, _color);
      spawned++;
    }
  }
  if (ctx.particleMesh.instanceColor) {
    ctx.particleMesh.instanceColor.needsUpdate = true;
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

  // Pooled InstancedMesh particles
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
    const s = p.size * (p.life / p.maxLife);
    _scale.set(s, s, s);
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
    if (sh.pos.y < ctx.py + 0.015) {
      sh.pos.y = ctx.py + 0.015;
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
