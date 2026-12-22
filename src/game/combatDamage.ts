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
import {
  addFlowMomentum,
  evaluateHeavyShieldImpact,
  evaluateStyleMedals,
  FINAL_KILL_SLOWMO_SEC,
  REFLEX_FOCUS_DAMAGE_MULT,
  STYLE_MEDALS,
  type FlowState,
  type RadioCommsEvent,
  type RadioCommsState,
  type StyleMedalSpec,
} from './actionCombat';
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
  vx?: number;
  vy?: number;
  vz?: number;
  grounded?: boolean;
  ziplineActive?: boolean;
  slideTimer?: number;
  reloading?: boolean;
  plateTimer?: number;
  finisherActive?: boolean;
  finisherTimer?: number;
  finisherProgress?: number;
  finisherTargetId?: string | null;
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
  bombPlantedByPlayer?: boolean;
  kursadReloadBuffTimer: number;
  heldKeys?: Set<string>;
  mouseFireHeld?: boolean;
  mouseAdsHeld?: boolean;
  burstRemaining?: number;
  plantProgress?: number;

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
  adrenalineTimer?: number;
  flowState?: FlowState;
  activeStyleMedal?: StyleMedalSpec | null;
  styleMedalTimer?: number;
  finalKillSlowMoTimer?: number;
  radioComms?: RadioCommsState;
  triggerRadioComms?(event: RadioCommsEvent): void;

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
  resetAmmoPools?(): void;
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
  weaponId: WeaponId,
  countAsShotHit = true,
  opts?: { isExplosive?: boolean; isFinisher?: boolean }
): void {
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) return;
  if (!enemy.alive || dmg <= 0) return;

  // Reflex Focus overdrive amplifies outgoing precision damage by +20%
  let resolvedDamage =
    ctx.flowState?.reflexFocusActive && !opts?.isFinisher
      ? Math.round(dmg * REFLEX_FOCUS_DAMAGE_MULT)
      : dmg;

  // Heavy Vanguard composite frontal ballistic shield interception
  if (enemy.archetype === 'heavy' && (enemy.heavyShieldHp ?? 0) > 0) {
    const shieldRes = evaluateHeavyShieldImpact({
      archetype: enemy.archetype,
      shieldHp: enemy.heavyShieldHp ?? 0,
      enemyX: enemy.x,
      enemyZ: enemy.z,
      enemyYaw: enemy.yaw,
      attackerX: ctx.px,
      attackerZ: ctx.pz,
      incomingDamage: resolvedDamage,
      isHeadshot: headshot,
      isExplosive: opts?.isExplosive,
      isStunned: enemy.stunTimer > 0,
      isFinisher: opts?.isFinisher,
    });

    if (shieldRes.ricochet) {
      enemy.heavyShieldHp = shieldRes.remainingShieldHp;
      resolvedDamage = shieldRes.hpDamage;
      ctx.spawnParticles(enemy.x, enemy.y + 1.15, enemy.z, shieldRes.shieldBroken ? 22 : 9, 0xfbbf24, shieldRes.shieldBroken ? 8.2 : 6.2);
      if (shieldRes.shieldBroken) {
        enemy.heavyShieldBroken = true;
        if (enemy.heavyShieldMesh) {
          enemy.heavyShieldMesh.visible = false;
        }
        // Stagger heavy briefly on shield shatter to open a Kama Finisher window
        enemy.stunTimer = Math.max(enemy.stunTimer, 1.35);
        ctx.audio.playShieldShatter?.();
        ctx.score += STYLE_MEDALS.SHIELD_BREAKER.bonusScore;
        if (ctx.activeStyleMedal !== undefined) {
          ctx.activeStyleMedal = STYLE_MEDALS.SHIELD_BREAKER;
          ctx.styleMedalTimer = 2.4;
        }
        ctx.audio.playStyleMedal?.();
        if (ctx.flowState) {
          const focusJustReady = addFlowMomentum(ctx.flowState, STYLE_MEDALS.SHIELD_BREAKER.momentumGain);
          if (focusJustReady) ctx.triggerRadioComms?.('focus_ready');
        }
        ctx.triggerRadioComms?.('shield_broken');
      } else {
        ctx.audio.playShieldRicochet?.();
        ctx.triggerRadioComms?.('heavy_shield');
      }
    }
  }

  enemy.hp -= resolvedDamage;
  enemy.hitFlashTimer = 0.08;
  // Directional hit-flinch impulse (snaps enemy backward/sideways relative to incoming shot vector)
  enemy.flinchTimer = headshot ? 0.22 : 0.14;
  enemy.flinchPitch = headshot ? -0.34 : -0.16;
  enemy.flinchRoll = (Math.random() > 0.5 ? 1 : -1) * (headshot ? 0.22 : 0.13);
  if (countAsShotHit) {
    ctx.shotsHit++;
  }
  ctx.damageDealt += resolvedDamage;

  if (enemy.hp <= 0) {
    enemy.alive = false;
    enemy.koTimer = 0.42;
    // Directional KO knockback roll based on incoming bullet angle relative to enemy facing
    const hitDx = enemy.x - ctx.px;
    const hitDz = enemy.z - ctx.pz;
    const enemyRightX = Math.cos(enemy.yaw);
    const enemyRightZ = -Math.sin(enemy.yaw);
    const hitLen = Math.max(0.01, Math.hypot(hitDx, hitDz));
    const sideDot = (hitDx * enemyRightX + hitDz * enemyRightZ) / hitLen;
    enemy.koFallAngle = sideDot * 0.42;
    enemy.telegraphLaser.visible = false;
    ctx.eliminations++;
    ctx.roundElims++;
    if (headshot) ctx.headshots++;
    ctx.score += headshot ? 150 : 100;
    ctx.economy.credits = Math.min(16000, ctx.economy.credits + 300);
    ctx.hitmarkerType = 'kill';
    ctx.hitmarkerTimer = 0.28;
    ctx.hitstopTimer = headshot ? 0.055 : 0.035; // Tactile sim hitstop on elimination
    if (ctx.adrenalineTimer !== undefined) {
      ctx.adrenalineTimer = headshot ? 3.2 : 2.6;
    }
    ctx.audio.playHitmarker(headshot, true);
    ctx.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, 20, headshot ? 0xf59e0b : 0xef4444, 7);

    // Kinetic Style Medals & Flow Momentum surge
    const killDist = Math.hypot(enemy.x - ctx.px, enemy.z - ctx.pz);
    const style = evaluateStyleMedals({
      isFinisher: opts?.isFinisher,
      isSliding: (ctx.slideTimer ?? 0) > 0,
      isAirborne: ctx.grounded === false && ctx.py > 0.35,
      isZiplining: Boolean(ctx.ziplineActive),
      distanceMeters: killDist,
      playerHp: ctx.hp,
      headshot,
    });
    if (style.bonusScore > 0) {
      ctx.score += style.bonusScore;
    }
    if (style.primaryMedal && ctx.activeStyleMedal !== undefined) {
      ctx.activeStyleMedal = style.primaryMedal;
      ctx.styleMedalTimer = 2.5;
      ctx.audio.playStyleMedal?.();
      if (!opts?.isFinisher) {
        ctx.triggerRadioComms?.('style_kill');
      }
    }
    if (ctx.flowState) {
      const focusJustReady = addFlowMomentum(ctx.flowState, style.momentumGain);
      if (focusJustReady) {
        ctx.triggerRadioComms?.('focus_ready');
      }
    }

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
        if (ctx.finalKillSlowMoTimer !== undefined) {
          ctx.finalKillSlowMoTimer = FINAL_KILL_SLOWMO_SEC;
        }
        ctx.triggerRadioComms?.('final_kill');
        ctx.triggerMatchEnd(true);
      }
    } else if (ctx.mode === 'steppe_br') {
      ctx.playerScore++;
      const remaining = ctx.enemies.filter((e) => e.alive).length;
      if (remaining === 0) {
        if (ctx.finalKillSlowMoTimer !== undefined) {
          ctx.finalKillSlowMoTimer = FINAL_KILL_SLOWMO_SEC;
        }
        ctx.triggerRadioComms?.('final_kill');
        ctx.triggerMatchEnd(true);
      }
    } else if (ctx.mode === 'otuken_5v5') {
      // Transfer objective carrier role to nearest surviving teammate if the carrier fell pre-plant
      if (enemy.isObjectiveCarrier && !ctx.bombPlanted) {
        enemy.isObjectiveCarrier = false;
        let nextCarrier: EnemyActor | null = null;
        let bestDist = Infinity;
        for (const other of ctx.enemies) {
          if (!other.alive || other === enemy) continue;
          const d = Math.hypot(other.x - enemy.x, other.z - enemy.z);
          if (d < bestDist) {
            bestDist = d;
            nextCarrier = other;
          }
        }
        if (nextCarrier) {
          nextCarrier.isObjectiveCarrier = true;
          nextCarrier.targetSiteType = enemy.targetSiteType;
        }
      }
      const remaining = ctx.enemies.filter((e) => e.alive).length;
      if (remaining === 0) {
        // When hostiles planted the core, killing the last enemy does NOT win the round:
        // the defender must still defuse the live core before detonation.
        if (!ctx.bombPlanted || ctx.bombPlantedByPlayer !== false) {
          if (ctx.finalKillSlowMoTimer !== undefined) {
            ctx.finalKillSlowMoTimer = FINAL_KILL_SLOWMO_SEC;
          }
          ctx.triggerRadioComms?.('final_kill');
          ctx.finishOtukenRound(true, ctx.bombPlanted);
        }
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
  attackerZ?: number,
  bypassDefenses = false
): void {
  if (ctx.pendingOutcome || ctx.phase !== 'playing' || ctx.hp <= 0) return;
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) return;
  if (attackerX !== undefined && attackerZ !== undefined) {
    ctx.lastDamageAttackerX = attackerX;
    ctx.lastDamageAttackerZ = attackerZ;
    ctx.damageDirAlpha = 1.0;
  }
  let dmg = amount;
  if (!bypassDefenses && isExplosive && ctx.operatorId === 'tugrul') {
    dmg *= 0.8; // Passive: -20% explosive damage
  }
  // Active close-quarters Kama Finisher grants 55% heroic damage reduction
  if (!bypassDefenses && ctx.finisherActive) {
    dmg *= 0.45;
  }
  // Tugrul active ballistic shield absorbs incoming frontal fire (bypassed by environmental zones like EMP).
  if (!bypassDefenses && ctx.operatorId === 'tugrul' && ctx.abilityState === 'active' && ctx.shieldHp > 0) {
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
      if (ctx.shieldHp <= 0) {
        ctx.shieldHp = 0;
        if (ctx.shieldMesh) ctx.shieldMesh.visible = false;
        ctx.abilityState = 'cooldown';
        ctx.abilityTimer = OPERATORS.tugrul.cooldownSec;
      }
      if (dmg <= 0) {
        ctx.pushHudSnapshot();
        return;
      }
    }
  }

  if (dmg <= 0) return;

  // Armor absorbs 55% of damage until depleted (bypassed by environmental EMP radiation)
  const prevArmor = ctx.armor;
  if (!bypassDefenses && ctx.armor > 0) {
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
  if (ctx.hp > 0 && ctx.hp <= 30) {
    ctx.triggerRadioComms?.('low_hp_clutch');
  }

  if (ctx.hp <= 0) {
    if (ctx.finisherActive !== undefined) ctx.finisherActive = false;
    if (ctx.finisherTimer !== undefined) ctx.finisherTimer = 0;
    if (ctx.finisherProgress !== undefined) ctx.finisherProgress = 0;
    if (ctx.finisherTargetId !== undefined) ctx.finisherTargetId = null;

    if (ctx.mode === 'otuken_5v5') {
      // Clear active combat inputs immediately so a dead player can never move, fire, or defuse.
      ctx.heldKeys?.clear();
      if (ctx.mouseFireHeld !== undefined) ctx.mouseFireHeld = false;
      if (ctx.mouseAdsHeld !== undefined) ctx.mouseAdsHeld = false;
      if (ctx.burstRemaining !== undefined) ctx.burstRemaining = 0;
      if (ctx.plantProgress !== undefined) ctx.plantProgress = 0;

      // If the player planted the core, it keeps ticking after the attacker dies (detonation
      // decides the round). If hostiles planted it (`bombPlantedByPlayer === false`), the lone
      // defender dying leaves nobody to defuse, so the round ends immediately in defeat.
      if (ctx.roundPhase !== 'planted' || ctx.bombPlantedByPlayer === false) {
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
  if (ctx.vx !== undefined) ctx.vx = 0;
  if (ctx.vy !== undefined) ctx.vy = 0;
  if (ctx.vz !== undefined) ctx.vz = 0;
  if (ctx.ziplineActive !== undefined) ctx.ziplineActive = false;
  if (ctx.slideTimer !== undefined) ctx.slideTimer = 0;
  if (ctx.reloading !== undefined) ctx.reloading = false;
  if (ctx.plateTimer !== undefined) ctx.plateTimer = 0;
  if (ctx.burstRemaining !== undefined) ctx.burstRemaining = 0;
  if (ctx.finisherActive !== undefined) ctx.finisherActive = false;
  if (ctx.finisherTimer !== undefined) ctx.finisherTimer = 0;
  if (ctx.finisherProgress !== undefined) ctx.finisherProgress = 0;
  if (ctx.finisherTargetId !== undefined) ctx.finisherTargetId = null;
  ctx.hp = ctx.maxHp;
  ctx.armor = ctx.maxArmor;
  ctx.resetAmmoPools?.();

  // Death ends any active ability and starts its real cooldown instead of granting a free reset.
  if (ctx.abilityState === 'active') {
    ctx.abilityState = 'cooldown';
    ctx.abilityTimer = OPERATORS[ctx.operatorId].cooldownSec;
  }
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
  fromPlayer: boolean,
  weaponId?: WeaponId,
  remainingWallbangs = 0,
  countAsShotHit = true
): void {
  for (const p of ctx.projectiles) {
    if (!p.active) {
      p.active = true;
      p.pos.copy(origin);
      p.prevPos.copy(origin);
      p.vel.copy(dir).multiplyScalar(speed);
      p.damage = damage;
      p.headshotMult = headshotMult;
      p.life = 2.6;
      p.fromPlayer = fromPlayer;
      p.weaponId = weaponId ?? ctx.getActiveWeaponId();
      p.remainingWallbangs = remainingWallbangs;
      p.countAsShotHit = countAsShotHit;
      p.mesh.position.copy(origin);
      p.mesh.visible = true;
      return;
    }
  }
}

/**
 * 3D segment vs AABB slab intersection. Returns parametric hit t in [0, 1], or null if disjoint.
 * Prevents high-velocity (>35m) sniper projectiles from tunneling through thin walls or crates.
 */
export function segmentIntersectsAabb3D(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number
): number | null {
  let tmin = 0;
  let tmax = 1;

  const checkAxis = (a: number, b: number, lo: number, hi: number): boolean => {
    const d = b - a;
    if (Math.abs(d) < 1e-8) {
      return a >= lo && a <= hi;
    }
    let t1 = (lo - a) / d;
    let t2 = (hi - a) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(ax, bx, minX, maxX)) return null;
  if (!checkAxis(ay, by, minY, maxY)) return null;
  if (!checkAxis(az, bz, minZ, maxZ)) return null;
  if (tmax < 0 || tmin > 1) return null;
  return Math.max(0, tmin);
}

/**
 * 3D segment vs vertical finite cylinder intersection (used for swept enemy hitbox checks).
 * Returns parametric hit t in [0, 1], or null if the bullet segment misses the actor.
 */
export function segmentIntersectsVerticalCylinder(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cz: number,
  radius: number,
  yMin: number,
  yMax: number
): number | null {
  const dx = bx - ax;
  const dz = bz - az;
  const fx = ax - cx;
  const fz = az - cz;
  const r2 = radius * radius;

  // Check if segment starts inside XZ circle
  const a = dx * dx + dz * dz;
  let tEnter = 0;
  let tExit = 1;

  if (a < 1e-8) {
    if (fx * fx + fz * fz > r2) return null;
  } else {
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - r2;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / (2 * a);
    const t2 = (-b + sqrtDisc) / (2 * a);
    tEnter = Math.max(0, Math.min(t1, t2));
    tExit = Math.min(1, Math.max(t1, t2));
    if (tExit < 0 || tEnter > 1 || tEnter > tExit) return null;
  }

  // Clamp [tEnter, tExit] against vertical [yMin, yMax] interval
  const dy = by - ay;
  if (Math.abs(dy) < 1e-8) {
    if (ay < yMin || ay > yMax) return null;
    return tEnter;
  }
  let ty1 = (yMin - ay) / dy;
  let ty2 = (yMax - ay) / dy;
  if (ty1 > ty2) [ty1, ty2] = [ty2, ty1];
  const tFinalEnter = Math.max(tEnter, ty1);
  const tFinalExit = Math.min(tExit, ty2);
  if (tFinalEnter > tFinalExit || tFinalExit < 0 || tFinalEnter > 1) return null;
  return tFinalEnter;
}

/** Integrates gravity-dropped projectiles using continuous swept segment collision (zero tunneling). */
export function updateProjectiles(ctx: CombatContext, dt: number): void {
  for (const p of ctx.projectiles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      p.mesh.visible = false;
      continue;
    }

    p.prevPos.copy(p.pos);
    // Realistic gravity bullet drop
    p.vel.y -= 9.81 * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.position.copy(p.pos);

    const ax = p.prevPos.x;
    const ay = p.prevPos.y;
    const az = p.prevPos.z;
    const bx = p.pos.x;
    const by = p.pos.y;
    const bz = p.pos.z;

    // 1. Earliest ground or solid world collider hit along [prevPos, pos]
    let worldHitT = Infinity;
    let hitGround = false;
    if (by <= 0 && ay > 0) {
      worldHitT = ay / (ay - by);
      hitGround = true;
    } else if (by <= 0) {
      worldHitT = 0;
      hitGround = true;
    }

    if (ctx.arena) {
      const boxHits: Array<{ t: number; penetrable: boolean }> = [];
      for (const box of ctx.arena.colliders) {
        if (box.disabled) continue;
        const t = segmentIntersectsAabb3D(
          ax,
          ay,
          az,
          bx,
          by,
          bz,
          box.minX,
          box.maxX,
          box.minY,
          box.maxY,
          box.minZ,
          box.maxZ
        );
        if (t !== null && t < worldHitT) {
          boxHits.push({
            t,
            penetrable: Boolean(box.wallbang && box.wallbang !== 'stone'),
          });
        }
      }
      boxHits.sort((u, v) => u.t - v.t);
      for (const hit of boxHits) {
        // Only penetrable non-stone obstacles can be wallbanged in traversal order
        if (hit.penetrable && p.remainingWallbangs > 0 && hit.t > 0) {
          p.remainingWallbangs--;
          continue;
        }
        worldHitT = hit.t;
        hitGround = false;
        break;
      }
    }

    // 2. Earliest enemy hit along [prevPos, pos]
    let enemyHitT = Infinity;
    let hitEnemy: EnemyActor | null = null;
    if (p.fromPlayer) {
      for (const e of ctx.enemies) {
        if (!e.alive) continue;
        const t = segmentIntersectsVerticalCylinder(
          ax,
          ay,
          az,
          bx,
          by,
          bz,
          e.x,
          e.z,
          0.65,
          e.y,
          e.y + 1.85
        );
        if (t !== null && t < enemyHitT) {
          enemyHitT = t;
          hitEnemy = e;
        }
      }
    }

    // 3. Resolve whichever hit occurred first along the bullet's swept trajectory
    if (hitEnemy && enemyHitT <= worldHitT) {
      const hitY = ay + (by - ay) * enemyHitT;
      const isHead = hitY > hitEnemy.y + 1.38;
      applyDamageToEnemy(
        ctx,
        hitEnemy,
        Math.round(p.damage * (isHead ? p.headshotMult : 1)),
        isHead,
        p.weaponId,
        p.countAsShotHit ?? true
      );
      p.active = false;
      p.mesh.visible = false;
      continue;
    }

    if (worldHitT <= 1) {
      const hx = ax + (bx - ax) * worldHitT;
      const hy = hitGround ? 0.1 : Math.max(0.1, ay + (by - ay) * worldHitT);
      const hz = az + (bz - az) * worldHitT;
      ctx.spawnParticles(hx, hy, hz, 5, 0xd4c3a3, 4);
      p.active = false;
      p.mesh.visible = false;
    }
  }
}
