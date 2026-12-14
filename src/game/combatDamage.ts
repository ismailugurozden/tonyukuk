/**
 * Combat resolution: bullet/explosive damage into enemies and the player, kill rewards,
 * tactical retreat on damage, respawn and pooled ballistic projectile flight.
 *
 * Extraction contract (refactor phase 4b): line-for-line ports of `applyDamageToEnemy`,
 * `applyDamageToPlayer`, `respawnPlayerSafe`, `spawnProjectile` and `updateProjectiles`.
 *
 * This is the widest interface in the split (46 fields) because scoring, kill feed,
 * economy, multi-kill tracking and round termination all live on the engine. The surface
 * is declared explicitly rather than reached through `any`, so every future field rename
 * still fails at compile time.
 */
import * as THREE from 'three/webgpu';
import type { TacticalAudio } from './audio';
import type { ArenaBuildResult } from './maps';
import { GAME_MODES, selectSafeSpawn } from './rules';
import { OPERATORS } from './operators';
import { WEAPONS } from './weapons';
import { evaluateMultiKill } from './tacticalCompass';
import { findBestCoverSpot } from './tacticalAi';
import { triggerBodycamShotImpulse, type BodycamState } from './bodycam';
import type { ActiveProjectile, ActiveTurret, EnemyActor } from './engineTypes';
import type {
  GameModeId,
  KillFeedEntry,
  OperatorId,
  RoundEconomyState,
  RoundPhase,
  WeaponId,
} from './types';

export interface CombatContext {
  arena: ArenaBuildResult | null;
  enemies: EnemyActor[];
  projectiles: ActiveProjectile[];
  audio: TacticalAudio;
  bodycam: BodycamState;

  mode: GameModeId;
  operatorId: OperatorId;
  abilityState: string;
  abilityTimer: number;
  /** Round phase, so a death after the plant does not cancel the ticking core. */
  roundPhase: RoundPhase;
  phase: string;
  pendingOutcome: boolean;

  // Player vitals & combat timers
  px: number;
  py: number;
  pz: number;
  /** Camera yaw, used to decide whether an impact is frontal for Tugrul's shield. */
  yaw: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  shieldHp: number;
  shieldMesh: THREE.Mesh | null;
  activeTurret: ActiveTurret | null;
  scene: THREE.Scene;

  disposeObject3D(root: THREE.Object3D): void;

  cameraTrauma: number;
  suppression: number;
  dynamicChromaticKick: number;
  damageFlash: number;
  damageDirAlpha: number;
  lastDamageAttackerX: number;
  lastDamageAttackerZ: number;
  hitstopTimer: number;
  hitmarkerType: 'none' | 'body' | 'head' | 'kill';
  hitmarkerTimer: number;
  bombPlanted: boolean;
  kursadReloadBuffTimer: number;

  // Scoring / progression
  score: number;
  playerScore: number;
  enemyScore: number;
  eliminations: number;
  roundElims: number;
  headshots: number;
  shotsHit: number;
  damageDealt: number;
  economy: RoundEconomyState;
  killFeed: KillFeedEntry[];
  killFeedSeq: number;
  multiKillStreak: number;
  multiKillTier: string;
  multiKillTimer: number;
  timeSinceLastKill: number;

  spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed?: number,
    sizeScale?: number
  ): void;
  collidesPoint(x: number, z: number, r: number, y?: number): boolean;
  getActiveWeaponId(): WeaponId;
  pushHudSnapshot(): void;
  triggerMatchEnd(playerWon: boolean): void;
  finishOtukenRound(playerWon: boolean, objBonus: boolean): void;
}

/**
 * Applies damage to one hostile. Handles the kill path (score, economy, kill feed,
 * multi-kill tiers, mode-specific round wins) and the survival path (hitmarker +
 * immediate tactical cover retreat).
 */
export function applyDamageToEnemy(
  ctx: CombatContext,
  enemy: EnemyActor,
  dmg: number,
  headshot: boolean,
  weaponId: WeaponId
): void {
  if (!enemy.alive || dmg <= 0) return;
  enemy.hp -= dmg;
  enemy.hitFlashTimer = 0.08;
  ctx.shotsHit++;
  ctx.damageDealt += dmg;

  if (enemy.hp <= 0) {
    enemy.alive = false;
    enemy.koTimer = 0.42;
    enemy.telegraphLaser.visible = false;
    ctx.eliminations++;
    ctx.roundElims++;
    if (headshot) ctx.headshots++;
    ctx.score += headshot ? 150 : 100;
    ctx.economy.credits = Math.min(16000, ctx.economy.credits + 300);
    ctx.hitmarkerType = 'kill';
    ctx.hitmarkerTimer = 0.28;
    ctx.hitstopTimer = headshot ? 0.055 : 0.035; // Tactile sim hitstop on elimination
    ctx.audio.playHitmarker(headshot, true);
    ctx.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, 20, headshot ? 0xf59e0b : 0xef4444, 7);

    const mk = evaluateMultiKill(ctx.multiKillStreak, ctx.timeSinceLastKill);
    ctx.multiKillStreak = mk.streakCount;
    ctx.timeSinceLastKill = 0;
    if (mk.tier !== 'none') {
      ctx.score += mk.bonusScore;
      ctx.multiKillTier = mk.tier;
      ctx.multiKillTimer = 2.6;
      ctx.audio.playMultiKillSting(mk.tier);
    }

    if (ctx.operatorId === 'kursad') {
      ctx.kursadReloadBuffTimer = 3.0; // Passive: +18% reload speed for 3s after kill
    }

    ctx.killFeed.unshift({
      id: ctx.killFeedSeq++,
      killer: OPERATORS[ctx.operatorId].id.toUpperCase(),
      victim: enemy.callsign,
      weaponKey: WEAPONS[weaponId].nameKey,
      headshot,
      isPlayerKiller: true,
      timestamp: performance.now(),
    });
    if (ctx.killFeed.length > 4) ctx.killFeed.pop();

    if (ctx.mode === 'raid_6v6') {
      ctx.playerScore++;
      enemy.respawnTimer = 4.5;
      if (ctx.playerScore >= GAME_MODES.raid_6v6.targetScore) {
        ctx.triggerMatchEnd(true);
      }
    } else if (ctx.mode === 'steppe_br') {
      ctx.playerScore++;
      const remaining = ctx.enemies.filter((e) => e.alive).length;
      if (remaining === 0) {
        ctx.triggerMatchEnd(true);
      }
    } else if (ctx.mode === 'otuken_5v5') {
      const remaining = ctx.enemies.filter((e) => e.alive).length;
      if (remaining === 0) {
        ctx.finishOtukenRound(true, ctx.bombPlanted);
      }
    }
  } else {
    ctx.hitmarkerType = headshot ? 'head' : 'body';
    ctx.hitmarkerTimer = 0.18;
    ctx.audio.playHitmarker(headshot, false);
    // Taking fire alerts the target immediately and triggers tactical cover retreat
    enemy.alertLevel = 1;
    enemy.investigateX = ctx.px;
    enemy.investigateZ = ctx.pz;
    if (
      ctx.arena &&
      enemy.hp < enemy.maxHp * 0.78 &&
      enemy.state !== 'taking_cover' &&
      enemy.state !== 'in_cover'
    ) {
      const occupied = ctx.enemies
        .filter((other) => other.alive && other.id !== enemy.id && other.hasCover)
        .map((other) => ({ x: other.coverX, z: other.coverZ }));
      const spot = findBestCoverSpot({
        enemyX: enemy.x,
        enemyZ: enemy.z,
        threatX: ctx.px,
        threatZ: ctx.pz,
        colliders: ctx.arena.colliders,
        arenaBound: ctx.arena.arenaBound,
        occupiedSpots: occupied,
      });
      if (spot) {
        enemy.coverX = spot.x;
        enemy.coverZ = spot.z;
        enemy.peekX = spot.peekX;
        enemy.peekZ = spot.peekZ;
        enemy.hasCover = true;
        enemy.state = 'taking_cover';
        enemy.telegraphLaser.visible = false;
      }
    }
  }
}

/**
 * Applies damage to the player: Tugrul's explosive resistance and ballistic shield,
 * 55% armor absorption, camera/bodyslam feedback and mode-specific death handling.
 */
export function applyDamageToPlayer(
  ctx: CombatContext,
  amount: number,
  isExplosive = false,
  attackerX?: number,
  attackerZ?: number
): void {
  if (ctx.pendingOutcome || ctx.phase !== 'playing') return;
  if (attackerX !== undefined && attackerZ !== undefined) {
    ctx.lastDamageAttackerX = attackerX;
    ctx.lastDamageAttackerZ = attackerZ;
    ctx.damageDirAlpha = 1.0;
  }
  let dmg = amount;
  if (isExplosive && ctx.operatorId === 'tugrul') {
    dmg *= 0.8; // Passive: -20% explosive damage
  }
  // Tugrul active ballistic shield absorbs incoming frontal fire.
  // The comment always said "frontal", but no angle test existed: the shield ate shots from
  // behind and from explosions, making it strictly better than intended. The engine's yaw
  // convention is forward = (-sin yaw, -cos yaw), so a frontal impact has a positive dot
  // product with that vector; anything past 60 degrees off-centre bypasses the shield.
  if (ctx.operatorId === 'tugrul' && ctx.abilityState === 'active' && ctx.shieldHp > 0) {
    const isFrontal =
      attackerX === undefined ||
      attackerZ === undefined ||
      (() => {
        const toAttackerX = attackerX - ctx.px;
        const toAttackerZ = attackerZ - ctx.pz;
        const len = Math.hypot(toAttackerX, toAttackerZ);
        if (len < 1e-4) return true; // Same spot: treat as frontal rather than NaN.
        const fwdX = -Math.sin(ctx.yaw);
        const fwdZ = -Math.cos(ctx.yaw);
        return (toAttackerX / len) * fwdX + (toAttackerZ / len) * fwdZ > 0.5; // ~60 degrees
      })();
    if (isFrontal) {
      const absorbed = Math.min(ctx.shieldHp, dmg);
      ctx.shieldHp -= absorbed;
      dmg -= absorbed;
      if (ctx.shieldHp <= 0 && ctx.shieldMesh) {
        ctx.shieldMesh.visible = false;
      }
    }
  }

  if (dmg <= 0) return;

  // Armor absorbs 55% of damage until depleted
  const prevArmor = ctx.armor;
  if (ctx.armor > 0) {
    const armorDmg = Math.min(ctx.armor, dmg * 0.55);
    ctx.armor = Math.max(0, ctx.armor - armorDmg);
    dmg -= armorDmg;
  }
  const armorBroken = prevArmor > 0 && ctx.armor <= 0;

  ctx.hp = Math.max(0, ctx.hp - dmg);
  ctx.damageFlash = 0.65;
  ctx.suppression = Math.min(1, ctx.suppression + (isExplosive ? 0.45 : 0.28));
  ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + 0.25);
  ctx.dynamicChromaticKick = Math.min(0.18, ctx.dynamicChromaticKick + 0.11);
  triggerBodycamShotImpulse(ctx.bodycam, 1.35, Math.random() > 0.5 ? 1 : -1);
  ctx.audio.playDamageTaken(armorBroken);

  if (ctx.hp <= 0) {
    if (ctx.mode === 'otuken_5v5') {
      // A planted core keeps ticking after the attacker dies: the round is decided by the
      // detonation, not by the body. Ending it immediately on death let defenders win by
      // killing a player who had already planted, which is the opposite of how the objective
      // works. The timer in modeRules resolves the round.
      if (ctx.roundPhase !== 'planted') {
        ctx.finishOtukenRound(false, false);
      }
    } else if (ctx.mode === 'raid_6v6') {
      ctx.enemyScore++;
      if (ctx.enemyScore >= GAME_MODES.raid_6v6.targetScore) {
        ctx.triggerMatchEnd(false);
      } else {
        // Respawn via Dynamic Spawn-Flip (>= 22m safe distance)
        respawnPlayerSafe(ctx);
      }
    } else {
      ctx.triggerMatchEnd(false);
    }
  }
  ctx.pushHudSnapshot();
}

/** Teleports the player to the safest candidate spawn, far from living hostiles. */
export function respawnPlayerSafe(ctx: CombatContext): void {
  if (!ctx.arena) return;
  const candidates = [
    { x: 0, z: 26 },
    { x: 0, z: -26 },
    { x: -24, z: 20 },
    { x: 24, z: 20 },
    { x: -24, z: -20 },
    { x: 24, z: -20 },
  ];
  const hostiles = ctx.enemies.filter((e) => e.alive).map((e) => ({ x: e.x, z: e.z }));
  const chosen = selectSafeSpawn(candidates, hostiles);
  ctx.px = chosen.x;
  ctx.pz = chosen.z;
  ctx.py = 0;
  ctx.hp = ctx.maxHp;
  ctx.armor = ctx.maxArmor;

  // Death ends any active ability. Without this a raid respawn kept Tugrul's shield
  // absorbing from every angle or Bilge's turret shooting for the rest of the match.
  ctx.abilityState = 'cooldown';
  ctx.abilityTimer = 0;
  ctx.shieldHp = 0;
  if (ctx.shieldMesh) ctx.shieldMesh.visible = false;
  if (ctx.activeTurret) {
    ctx.scene.remove(ctx.activeTurret.root);
    ctx.disposeObject3D(ctx.activeTurret.root);
    ctx.activeTurret = null;
  }

  ctx.audio.playAbility(340, 600);
}

/** Activates the first free ballistic projectile slot (silently drops if all are busy). */
export function spawnProjectile(
  ctx: CombatContext,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  speed: number,
  damage: number,
  headshotMult: number,
  fromPlayer: boolean
): void {
  for (const p of ctx.projectiles) {
    if (!p.active) {
      p.active = true;
      p.pos.copy(origin);
      p.vel.copy(dir).multiplyScalar(speed);
      p.damage = damage;
      p.headshotMult = headshotMult;
      p.life = 2.6;
      p.fromPlayer = fromPlayer;
      p.mesh.position.copy(origin);
      p.mesh.visible = true;
      return;
    }
  }
}

/** Integrates gravity-dropped projectiles and resolves player-round hits on enemies. */
export function updateProjectiles(ctx: CombatContext, dt: number): void {
  for (const p of ctx.projectiles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      p.mesh.visible = false;
      continue;
    }
    // Realistic gravity bullet drop
    p.vel.y -= 9.81 * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.position.copy(p.pos);

    // The world test must be a *point* test at the bullet's own altitude. It used to call
    // collidesPoint(x, z, 0.1) with the default y = 0, which evaluates a 0.5..1.6 m body
    // slab at ground level: a bullet flying over a waist-high crate registered a hit, and
    // one travelling at 5 m was tested against geometry five metres below it.
    const hitWorld =
      ctx.arena?.colliders.some(
        (b) =>
          !b.disabled &&
          p.pos.x > b.minX &&
          p.pos.x < b.maxX &&
          p.pos.z > b.minZ &&
          p.pos.z < b.maxZ &&
          p.pos.y >= b.minY &&
          p.pos.y <= b.maxY
      ) ?? false;

    if (p.pos.y <= 0 || hitWorld) {
      ctx.spawnParticles(p.pos.x, Math.max(0.1, p.pos.y), p.pos.z, 5, 0xd4c3a3, 4);
      p.active = false;
      p.mesh.visible = false;
      continue;
    }

    if (p.fromPlayer) {
      for (const e of ctx.enemies) {
        if (!e.alive) continue;
        const distXZ = Math.hypot(p.pos.x - e.x, p.pos.z - e.z);
        if (distXZ < 0.65 && p.pos.y >= e.y && p.pos.y <= e.y + 1.85) {
          const isHead = p.pos.y > e.y + 1.38;
          applyDamageToEnemy(
            ctx,
            e,
            Math.round(p.damage * (isHead ? p.headshotMult : 1)),
            isHead,
            ctx.getActiveWeaponId()
          );
          p.active = false;
          p.mesh.visible = false;
          break;
        }
      }
    }
  }
}
