import * as THREE from 'three/webgpu';
import type { TacticalAudio } from './audio';
import type { ArenaBuildResult } from './maps';
import type { ActiveEnemyGrenade, EnemyActor, HazardBarrelRuntime } from './engineTypes';
import type { GameModeId, RoundPhase } from './types';
import type { ExplosionKind } from './explosionMath';
import {
  ENEMY_GRENADE_BLAST_RADIUS,
  ENEMY_GRENADE_FUSE_SEC,
  ENEMY_GRENADE_MAX_DAMAGE,
  computeGrenadeBlastDamage,
  computeGrenadeLaunchVelocity,
} from './enemyGrenades';

export interface EnemyGrenadeContext {
  arena: ArenaBuildResult | null;
  scene: THREE.Scene;
  audio: TacticalAudio;
  mode?: GameModeId;
  roundPhase?: RoundPhase;
  enemyGrenades: ActiveEnemyGrenade[];
  enemies: EnemyActor[];
  hazardBarrels?: HazardBarrelRuntime[];
  px: number;
  py: number;
  pz: number;
  cameraTrauma: number;
  dynamicChromaticKick: number;
  blastPointLight: THREE.PointLight;
  collidesPoint(x: number, z: number, r: number, y?: number): boolean;
  hasLineOfSight?(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    distance: number,
    fromY?: number,
    toY?: number
  ): boolean;
  applyDamageToPlayer(amount: number, isExplosive?: boolean, attackerX?: number, attackerZ?: number): void;
  damageHazardBarrel?(id: string, dmg: number, hitPoint: THREE.Vector3): void;
  spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed?: number,
    sizeScale?: number
  ): void;
  spawnExplosion?(
    x: number,
    y: number,
    z: number,
    scale?: number,
    kind?: ExplosionKind
  ): void;
  disposeObject3D(root: THREE.Object3D): void;
}

const GRENADE_GRAVITY = 16.5;

/** Spawns a physical arcing enemy frag grenade with a blinking warning beacon. */
export function spawnEnemyGrenade(
  ctx: EnemyGrenadeContext,
  fromX: number,
  fromY: number,
  fromZ: number,
  targetX: number,
  targetY: number,
  targetZ: number
): void {
  const { vx, vy, vz } = computeGrenadeLaunchVelocity(
    fromX,
    fromY,
    fromZ,
    targetX,
    targetY + 0.15,
    targetZ,
    GRENADE_GRAVITY
  );

  const root = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.065, 0.16, 10),
    new THREE.MeshStandardMaterial({ color: 0x36413b, roughness: 0.55, metalness: 0.45 })
  );
  root.add(body);

  const beaconMat = new THREE.MeshBasicNodeMaterial({ color: 0xef4444 });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), beaconMat);
  beacon.position.y = 0.1;
  root.add(beacon);

  root.position.set(fromX, fromY, fromZ);
  ctx.scene.add(root);

  ctx.enemyGrenades.push({
    active: true,
    x: fromX,
    y: fromY,
    z: fromZ,
    vx,
    vy,
    vz,
    fuse: ENEMY_GRENADE_FUSE_SEC,
    beepAcc: 0,
    bounces: 0,
    mesh: root,
    beaconMat,
  });

  ctx.audio.playAbility(240, 420);
}

/** Integrates physics, floor/wall bounces, warning beeps, and blast detonation for enemy frags. */
export function updateEnemyGrenades(ctx: EnemyGrenadeContext, dt: number): void {
  if (!ctx.enemyGrenades || ctx.enemyGrenades.length === 0) return;
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) return;

  for (let i = ctx.enemyGrenades.length - 1; i >= 0; i--) {
    const g = ctx.enemyGrenades[i];
    if (!g.active) continue;

    g.fuse -= dt;
    g.vy -= GRENADE_GRAVITY * dt;

    const nx = g.x + g.vx * dt;
    const nz = g.z + g.vz * dt;
    let ny = g.y + g.vy * dt;

    // Wall bounce
    if (ctx.collidesPoint(nx, g.z, 0.18, g.y)) {
      g.vx = -g.vx * 0.42;
      g.vz *= 0.72;
    } else {
      g.x = nx;
    }
    if (ctx.collidesPoint(g.x, nz, 0.18, g.y)) {
      g.vz = -g.vz * 0.42;
      g.vx *= 0.72;
    } else {
      g.z = nz;
    }

    // Floor bounce
    if (ny <= 0.1) {
      ny = 0.1;
      if (Math.abs(g.vy) > 1.4) {
        g.vy = -g.vy * 0.36;
        g.vx *= 0.62;
        g.vz *= 0.62;
        g.bounces++;
        const distToPlayer = Math.hypot(g.x - ctx.px, g.z - ctx.pz);
        ctx.audio.playGrenadeBounce?.(distToPlayer);
      } else {
        g.vy = 0;
        g.vx *= 0.8;
        g.vz *= 0.8;
      }
    }
    g.y = ny;

    g.mesh.position.set(g.x, g.y, g.z);
    if (Math.hypot(g.vx, g.vz) > 0.3) {
      g.mesh.rotation.x += dt * 7.5;
      g.mesh.rotation.z += dt * 5.2;
    }

    // Blink beacon faster as fuse runs out
    const urgent = g.fuse <= 0.75;
    const blinkRate = urgent ? 18 : 8;
    const blinkOn = Math.sin(g.fuse * blinkRate * Math.PI) > 0;
    g.beaconMat.color.setHex(blinkOn ? 0xff3b30 : 0xf59e0b);

    // Audible warning ping when grenade is near the player
    g.beepAcc += dt;
    const beepInterval = urgent ? 0.22 : 0.48;
    if (g.beepAcc >= beepInterval) {
      g.beepAcc = 0;
      const dist = Math.hypot(g.x - ctx.px, g.z - ctx.pz);
      if (dist <= 9.5) {
        ctx.audio.playGrenadeWarningBeep?.(urgent);
      }
    }

    if (g.fuse <= 0) {
      g.active = false;
      ctx.scene.remove(g.mesh);
      ctx.disposeObject3D(g.mesh);
      ctx.enemyGrenades.splice(i, 1);

      const distToPlayer = Math.hypot(g.x - ctx.px, g.y - (ctx.py + 0.9), g.z - ctx.pz);
      const dmg = computeGrenadeBlastDamage(
        distToPlayer,
        ENEMY_GRENADE_BLAST_RADIUS,
        ENEMY_GRENADE_MAX_DAMAGE
      );
      const dist2d = Math.hypot(g.x - ctx.px, g.z - ctx.pz);
      if (
        dmg > 0 &&
        (!ctx.hasLineOfSight ||
          ctx.hasLineOfSight(g.x, g.z, ctx.px, ctx.pz, dist2d, Math.max(0.35, g.y + 0.25), ctx.py + 0.9))
      ) {
        ctx.applyDamageToPlayer(dmg, true, g.x, g.z);
      }

      // Chain-react nearby explosive barrels (respecting 3D vertical separation & solid wall LOS)
      if (ctx.hazardBarrels && ctx.damageHazardBarrel) {
        for (const b of ctx.hazardBarrels) {
          if (b.state.detonated) continue;
          const bd3d = Math.hypot(b.state.x - g.x, b.state.y - g.y, b.state.z - g.z);
          if (bd3d <= ENEMY_GRENADE_BLAST_RADIUS) {
            const bd2d = Math.hypot(b.state.x - g.x, b.state.z - g.z);
            const clearBarrelLos =
              !ctx.hasLineOfSight ||
              ctx.hasLineOfSight(
                g.x,
                g.z,
                b.state.x,
                b.state.z,
                bd2d,
                Math.max(0.35, g.y + 0.25),
                b.state.y + 0.4
              );
            if (clearBarrelLos) {
              ctx.damageHazardBarrel(
                b.state.id,
                60,
                new THREE.Vector3(b.state.x, b.state.y, b.state.z)
              );
            }
          }
        }
      }

      // Dramatic layered blast VFX + warm flash light + camera shockwave
      ctx.audio.playBarrelExplosion(distToPlayer);
      ctx.blastPointLight.color?.setHex(0xff7b29);
      ctx.blastPointLight.position.set(g.x, g.y + 1.25, g.z);
      ctx.blastPointLight.intensity = 125;
      if (ctx.spawnExplosion) {
        ctx.spawnExplosion(g.x, Math.max(0, g.y - 0.12), g.z, 0.96, 'grenade');
      } else {
        ctx.spawnParticles(g.x, g.y + 0.35, g.z, 26, 0xf97316, 9.5, 1.35);
        ctx.spawnParticles(g.x, g.y + 0.45, g.z, 14, 0x334155, 5.2, 1.8);
      }
      if (distToPlayer < 16) {
        const shakeScale = 1 - distToPlayer / 16;
        ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + 0.55 * shakeScale);
        ctx.dynamicChromaticKick = Math.min(0.18, ctx.dynamicChromaticKick + 0.1 * shakeScale);
      }
    }
  }
}

export function clearEnemyGrenades(ctx: Pick<EnemyGrenadeContext, 'enemyGrenades' | 'scene' | 'disposeObject3D'>): void {
  if (!ctx.enemyGrenades) return;
  for (const g of ctx.enemyGrenades) {
    g.active = false;
    ctx.scene.remove(g.mesh);
    ctx.disposeObject3D(g.mesh);
  }
  ctx.enemyGrenades.length = 0;
}
