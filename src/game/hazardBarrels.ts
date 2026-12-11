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
import type { GameModeId, WallbangMaterial, WeaponId } from './types';

export interface HazardBarrelContext {
  arena: ArenaBuildResult | null;
  scene: THREE.Scene;
  mats: MaterialLibrary;
  audio: TacticalAudio;
  isSoftwareGl: boolean;

  mode: GameModeId;

  hazardBarrels: HazardBarrelRuntime[];
  enemies: EnemyActor[];
  blastPointLight: THREE.PointLight;

  px: number;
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
  notifyEnemiesOfSound(x: number, z: number, kind: SoundStimulusInput['kind']): void;
  applyDamageToEnemy(enemy: EnemyActor, damage: number, headshot: boolean, weaponId: WeaponId): void;
  applyDamageToPlayer(damage: number, headshot: boolean, srcX: number, srcZ: number): void;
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
  const drumGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.08, 16);
  const hoopGeo = new THREE.TorusGeometry(0.368, 0.024, 6, 18);
  hoopGeo.rotateX(Math.PI * 0.5);

  spots.forEach(([bx, bz], idx) => {
    const id = `hazard_barrel_${idx}`;
    const uHeat = uniform(0);
    const drumMat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.42,
      metalness: 0.48,
    });
    // Procedural TSL military hazard stripe band (crimson steel + amber/obsidian chevron band)
    const bandMask = smoothstep(0.36, 0.39, uv().y).mul(
      float(1.0).sub(smoothstep(0.61, 0.64, uv().y))
    );
    const stripeWave = smoothstep(0.46, 0.54, fract(uv().x.mul(7.0).add(uv().y.mul(3.2))));
    const hazardBand = mix(color(0x16191f), color(0xf59e0b), stripeWave);
    const bodyPaint = mix(color(0x9b1c1c), hazardBand, bandMask);
    drumMat.colorNode = bodyPaint;
    drumMat.emissiveNode = color(0xff5a1f).mul(uHeat);

    const group = new THREE.Group();
    group.position.set(bx, 0, bz);

    const hitMesh = new THREE.Mesh(drumGeo.clone(), drumMat);
    hitMesh.position.y = 0.54;
    hitMesh.castShadow = !ctx.isSoftwareGl;
    hitMesh.receiveShadow = true;
    hitMesh.userData = { hazardBarrelId: id, wallbang: 'metal' as WallbangMaterial };
    group.add(hitMesh);

    const hoopMat = ctx.mats.obsidianMetal;
    for (const hy of [0.18, 0.54, 0.9]) {
      const hoop = new THREE.Mesh(hoopGeo.clone(), hoopMat);
      hoop.position.y = hy;
      group.add(hoop);
    }

    ctx.scene.add(group);
    arena.shootableMeshes.push(hitMesh);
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
      uHeat,
      sparkTimer: 0,
    });
  });

  drumGeo.dispose();
  hoopGeo.dispose();
}

/** Applies bullet damage to a barrel, starting a leak or detonating it outright. */
export function damageHazardBarrel(
  ctx: HazardBarrelContext,
  barrelId: string,
  damage: number,
  hitPoint: THREE.Vector3
): void {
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
  if (ctx.arena) {
    const idx = ctx.arena.shootableMeshes.indexOf(barrel.hitMesh);
    if (idx !== -1) ctx.arena.shootableMeshes.splice(idx, 1);
  }

  const bx = barrel.state.x;
  const by = barrel.state.y;
  const bz = barrel.state.z;
  const distPlayer = Math.hypot(ctx.px - bx, ctx.pz - bz);

  // Spatial blast audio + transient zero-shadow orange fireball flash
  ctx.audio.playBarrelExplosion(distPlayer);
  ctx.blastPointLight.position.set(bx, by + 1.1, bz);
  ctx.blastPointLight.intensity = 95;
  ctx.notifyEnemiesOfSound(bx, bz, 'gunshot_loud');

  // Layered fireball, bright ember core, and heavy scorch smoke VFX
  ctx.spawnParticles(bx, by + 0.5, bz, 26, 0xff6b1a, 11.5, 0.72);
  ctx.spawnParticles(bx, by + 0.8, bz, 18, 0xfde047, 13.5, 0.32);
  ctx.spawnParticles(bx, by + 1.1, bz, 16, 0x334155, 6.2, 1.15);

  // Apply radial blast damage to nearby enemies
  for (const enemy of ctx.enemies) {
    if (!enemy.alive) continue;
    const d = Math.hypot(enemy.x - bx, enemy.z - bz);
    const blast = computeBlastFalloff(d, 8.8, 140);
    if (blast.inRadius && blast.damage > 0) {
      ctx.applyDamageToEnemy(enemy, blast.damage, false, ctx.getActiveWeaponId());
    }
  }

  // Apply camera shockwave trauma, suppression, and close-range self-damage to player
  const playerBlast = computeBlastFalloff(distPlayer, 8.8, 72);
  if (playerBlast.inRadius) {
    ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + playerBlast.trauma);
    ctx.suppression = Math.min(1, ctx.suppression + playerBlast.suppression);
    ctx.dynamicChromaticKick = Math.min(0.18, ctx.dynamicChromaticKick + 0.09);
    if (playerBlast.damage > 8) {
      ctx.applyDamageToPlayer(playerBlast.damage, true, bx, bz);
    }
  } else if (distPlayer < 26) {
    ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + 0.24 * (1 - distPlayer / 26));
  }

  // Trigger chain-reaction detonations on nearby intact barrels
  for (const other of ctx.hazardBarrels) {
    if (other === barrel || other.state.detonated) continue;
    const dOther = Math.hypot(other.state.x - bx, other.state.z - bz);
    const chain = computeBlastFalloff(dOther, 8.8, 140);
    if (chain.triggersChain) {
      other.state.hp = 0;
      detonateHazardBarrel(ctx, other);
    }
  }
}

/** Advances leaking-barrel fuse timers and emits the pulsing spark effect. */
export function updateHazardBarrels(ctx: HazardBarrelContext, dt: number): void {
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
