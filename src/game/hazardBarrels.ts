/**
 * Explosive hazard barrel runtime: placement, damage accumulation, chain-reaction
 * detonation and the leaking-fuse spark effect.
 *
 * Extraction contract (refactor phase 4a): line-for-line port of the five barrel methods
 * from SentinelsEngine. Barrel state lives entirely in `ctx.hazardBarrels`, making this
 * the lowest-coupling group in the engine — it only reaches out for VFX, audio, damage
 * application and the blast light.
 */
import * as THREE from 'three/webgpu';
import { color, float, fract, mix, smoothstep, uniform, uv } from 'three/tsl';
import type { TacticalAudio } from './audio';
import type { ArenaBuildResult } from './maps';
import type { MaterialLibrary } from './textures';
import { computeBlastFalloff, evaluateBarrelDamage } from './tacticalEnvironment';
import type { SoundStimulusInput } from './tacticalAi';
import type { HazardBarrelRuntime } from './engineTypes';
import type { EnemyActor } from './engineTypes';
import type { ExplosionKind } from './explosionMath';
import type { GameModeId, WallbangMaterial, WeaponId } from './types';

export interface HazardBarrelContext {
  arena: ArenaBuildResult | null;
  scene: THREE.Scene;
  mats: MaterialLibrary;
  audio: TacticalAudio;
  isSoftwareGl: boolean;

  mode: GameModeId;
  roundPhase?: string;

  hazardBarrels: HazardBarrelRuntime[];
  enemies: EnemyActor[];
  blastPointLight: THREE.PointLight;

  px: number;
  py?: number;
  pz: number;
  matchElapsed: number;
  cameraTrauma: number;
  suppression: number;
  dynamicChromaticKick: number;

  hitmarkerType: 'none' | 'body' | 'head' | 'kill';
  hitmarkerTimer: number;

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
  notifyEnemiesOfSound(x: number, z: number, kind: SoundStimulusInput['kind']): void;
  applyDamageToEnemy(
    enemy: EnemyActor,
    damage: number,
    headshot: boolean,
    weaponId: WeaponId,
    countAsShotHit?: boolean,
    opts?: { isExplosive?: boolean; isFinisher?: boolean }
  ): void;
  applyDamageToPlayer(damage: number, isExplosive: boolean, srcX: number, srcZ: number): void;
  hasLineOfSight?(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    distance: number,
    fromY?: number,
    toY?: number
  ): boolean;
  getActiveWeaponId(): WeaponId;
}

/** Per-mode barrel placements, all tuned to sit beside the main engagement lanes. */
const SPOTS_BY_MODE: Record<GameModeId, Array<[number, number]>> = {
  otuken_5v5: [
    [-3.2, 14.3],
    [3.2, 14.3],
    [-4.8, -6.5],
    [4.8, -6.5],
  ],
  raid_6v6: [
    [-6.5, 9.0],
    [6.5, 9.0],
    [-8.0, -9.5],
    [8.0, -9.5],
  ],
  steppe_br: [
    [-10.5, 11.0],
    [10.5, 11.0],
    [-12.0, -14.0],
    [12.0, -14.0],
  ],
  caravan_extraction: [
    [-5.8, 12.0],
    [5.8, 12.0],
    [-7.5, -10.5],
    [7.5, -10.5],
  ],
};

/** Builds one hazard drum per mode spot and registers it as a shootable surface. */
export function spawnHazardBarrels(ctx: HazardBarrelContext): void {
  if (!ctx.arena) return;
  const arena = ctx.arena;
  const spots = SPOTS_BY_MODE[ctx.mode];
  // Authentic LatheGeometry 55-gallon stamped military fuel drum with rolled rims & rolling swage hoops
  const drumPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.355, 0.0),
    new THREE.Vector2(0.372, 0.025), // bottom chine lip
    new THREE.Vector2(0.355, 0.055),
    new THREE.Vector2(0.355, 0.34),
    new THREE.Vector2(0.382, 0.365), // lower rolling hoop rib
    new THREE.Vector2(0.355, 0.39),
    new THREE.Vector2(0.355, 0.69),
    new THREE.Vector2(0.382, 0.715), // upper rolling hoop rib
    new THREE.Vector2(0.355, 0.74),
    new THREE.Vector2(0.355, 1.03),
    new THREE.Vector2(0.372, 1.06), // top chine rim
    new THREE.Vector2(0.35, 1.08),
    new THREE.Vector2(0.335, 1.045), // recessed top head
    new THREE.Vector2(0.0, 1.045),
  ];
  const drumGeo = new THREE.LatheGeometry(drumPts, 20);
  const bungGeo = new THREE.CylinderGeometry(0.036, 0.038, 0.035, 10);

  spots.forEach(([bx, bz], idx) => {
    const id = `hazard_barrel_${idx}`;
    const uHeat = uniform(0);
    const drumMat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.52,
      metalness: 0.48,
    });
    // Pure TSL weathered military fuel drum (chipped crimson paint + grime skirt + chevron band)
    const bandMask = smoothstep(0.36, 0.39, uv().y).mul(
      float(1.0).sub(smoothstep(0.61, 0.64, uv().y))
    );
    const stripeWave = smoothstep(0.46, 0.54, fract(uv().x.mul(7.0).add(uv().y.mul(3.2))));
    const hazardBand = mix(color(0x16191f), color(0xd98a12), stripeWave);
    const baseDirt = smoothstep(0.0, 0.34, uv().y);
    const rustSpeck = smoothstep(0.68, 0.86, fract(uv().x.mul(13.7).add(uv().y.mul(9.3))));
    const agedPaint = mix(color(0x7c1b1b), color(0x4d261a), rustSpeck.mul(0.42));
    const bodyPaint = mix(agedPaint, hazardBand, bandMask).mul(float(0.68).add(baseDirt.mul(0.32)));
    drumMat.colorNode = bodyPaint;
    drumMat.emissiveNode = color(0xff5a1f).mul(uHeat);

    const group = new THREE.Group();
    group.position.set(bx, 0, bz);

    const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.58, 16), ctx.mats.contactShadow);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    group.add(shadowDisc);

    const hitMesh = new THREE.Mesh(drumGeo.clone(), drumMat);
    hitMesh.castShadow = !ctx.isSoftwareGl;
    hitMesh.receiveShadow = true;
    hitMesh.userData = { hazardBarrelId: id, wallbang: 'metal' as WallbangMaterial };
    group.add(hitMesh);

    const bung = new THREE.Mesh(bungGeo.clone(), ctx.mats.gunBarrel);
    bung.position.set(0.16, 1.06, 0.08);
    group.add(bung);

    ctx.scene.add(group);
    arena.shootableMeshes.push(hitMesh);
    const collider = {
      minX: bx - 0.38,
      maxX: bx + 0.38,
      minY: 0,
      maxY: 1.08,
      minZ: bz - 0.38,
      maxZ: bz + 0.38,
      vaultable: false,
      wallbang: 'metal' as WallbangMaterial,
      disabled: false,
    };
    arena.colliders.push(collider);
    ctx.hazardBarrels.push({
      state: {
        id,
        x: bx,
        y: 0.54,
        z: bz,
        hp: 60,
        maxHp: 60,
        leaking: false,
        detonated: false,
        fuseTimer: 0,
      },
      group,
      hitMesh,
      collider,
      uHeat,
      sparkTimer: 0,
    });
  });

  drumGeo.dispose();
  bungGeo.dispose();
}

/** Applies bullet damage to a barrel, starting a leak or detonating it outright. */
export function damageHazardBarrel(
  ctx: HazardBarrelContext,
  barrelId: string,
  damage: number,
  hitPoint: THREE.Vector3
): void {
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) return;
  const barrel = ctx.hazardBarrels.find((b) => b.state.id === barrelId);
  if (!barrel || barrel.state.detonated) return;

  const outcome = evaluateBarrelDamage(barrel.state, damage);
  ctx.spawnParticles(hitPoint.x, hitPoint.y, hitPoint.z, 7, 0xfbbf24, 5.4, 0.25);
  ctx.hitmarkerType = 'body';
  ctx.hitmarkerTimer = 0.14;
  ctx.audio.playHitmarker(false, false);

  if (outcome.leakingStarted) {
    ctx.audio.playBarrelHiss();
  }
  if (outcome.detonatedNow) {
    detonateHazardBarrel(ctx, barrel);
  }
}

/** Radial blast: damage, trauma, suppression, fireball VFX and chain reactions. */
export function detonateHazardBarrel(ctx: HazardBarrelContext, barrel: HazardBarrelRuntime): void {
  barrel.state.detonated = true;
  barrel.state.leaking = false;
  barrel.group.visible = false;
  if (barrel.collider) {
    barrel.collider.disabled = true;
  }
  if (ctx.arena) {
    const idx = ctx.arena.shootableMeshes.indexOf(barrel.hitMesh);
    if (idx !== -1) ctx.arena.shootableMeshes.splice(idx, 1);
  }

  const bx = barrel.state.x;
  const by = barrel.state.y;
  const bz = barrel.state.z;
  const playerCenterY = (ctx.py ?? 0) + 0.9;
  const distPlayer = Math.hypot(ctx.px - bx, playerCenterY - by, ctx.pz - bz);

  // Spatial blast audio + layered 3D explosion (flash, dual fireballs, shockwave, dome, plume, smoke, scorch)
  ctx.audio.playBarrelExplosion(distPlayer);
  ctx.blastPointLight.color?.setHex(0xff7b29);
  ctx.blastPointLight.position.set(bx, by + 1.35, bz);
  ctx.blastPointLight.intensity = 145;
  ctx.notifyEnemiesOfSound(bx, bz, 'gunshot_loud');

  if (ctx.spawnExplosion) {
    ctx.spawnExplosion(bx, by, bz, 1.15, 'barrel');
  } else {
    ctx.spawnParticles(bx, by + 0.5, bz, 26, 0xff6b1a, 11.5, 0.72);
    ctx.spawnParticles(bx, by + 0.8, bz, 18, 0xfde047, 13.5, 0.32);
    ctx.spawnParticles(bx, by + 1.1, bz, 16, 0x334155, 6.2, 1.15);
  }

  // Apply radial 3D blast damage to nearby enemies (respecting solid cover walls via LOS)
  for (const enemy of ctx.enemies) {
    if (!enemy.alive) continue;
    const d = Math.hypot(enemy.x - bx, enemy.y + 0.9 - by, enemy.z - bz);
    const blast = computeBlastFalloff(d, 8.8, 140);
    if (blast.inRadius && blast.damage > 0) {
      const clearBlast =
        !ctx.hasLineOfSight ||
        ctx.hasLineOfSight(bx, bz, enemy.x, enemy.z, d, by + 0.4, enemy.y + 1.0);
      if (clearBlast) {
        ctx.applyDamageToEnemy(enemy, blast.damage, false, ctx.getActiveWeaponId(), false, {
          isExplosive: true,
        });
      }
    }
  }

  // Apply camera shockwave trauma, suppression, and close-range self-damage to player
  const playerBlast = computeBlastFalloff(distPlayer, 8.8, 72);
  if (playerBlast.inRadius) {
    ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + playerBlast.trauma);
    ctx.suppression = Math.min(1, ctx.suppression + playerBlast.suppression);
    ctx.dynamicChromaticKick = Math.min(0.18, ctx.dynamicChromaticKick + 0.09);
    const clearPlayerBlast =
      !ctx.hasLineOfSight ||
      ctx.hasLineOfSight(bx, bz, ctx.px, ctx.pz, distPlayer, by + 0.4, (ctx.py ?? 0) + 1.0);
    if (clearPlayerBlast && playerBlast.damage > 8) {
      ctx.applyDamageToPlayer(playerBlast.damage, true, bx, bz);
    }
  } else if (distPlayer < 26) {
    ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + 0.24 * (1 - distPlayer / 26));
  }

  // Trigger chain-reaction detonations on nearby intact barrels only with clear LOS
  for (const other of ctx.hazardBarrels) {
    if (other === barrel || other.state.detonated) continue;
    const dOther = Math.hypot(
      other.state.x - bx,
      other.state.y - by,
      other.state.z - bz
    );
    const chain = computeBlastFalloff(dOther, 8.8, 140);
    if (chain.triggersChain) {
      const clearChain =
        !ctx.hasLineOfSight ||
        ctx.hasLineOfSight(bx, bz, other.state.x, other.state.z, dOther, by + 0.4, other.state.y + 0.4);
      if (clearChain) {
        other.state.hp = 0;
        detonateHazardBarrel(ctx, other);
      }
    }
  }
}

/** Advances leaking-barrel fuse timers and emits the pulsing spark effect. */
export function updateHazardBarrels(ctx: HazardBarrelContext, dt: number): void {
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) return;
  for (const barrel of ctx.hazardBarrels) {
    if (barrel.state.detonated) continue;
    if (barrel.state.leaking) {
      barrel.state.fuseTimer -= dt;
      barrel.uHeat.value = 0.65 + Math.sin(ctx.matchElapsed * 24) * 0.45;
      barrel.sparkTimer -= dt;
      if (barrel.sparkTimer <= 0) {
        barrel.sparkTimer = 0.14;
        ctx.spawnParticles(
          barrel.state.x,
          barrel.state.y + 0.45,
          barrel.state.z,
          3,
          0xfbbf24,
          4.2,
          0.22
        );
      }
      if (barrel.state.fuseTimer <= 0) {
        barrel.state.hp = 0;
        detonateHazardBarrel(ctx, barrel);
      }
    }
  }
}
