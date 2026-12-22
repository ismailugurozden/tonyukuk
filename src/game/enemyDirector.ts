/**
 * Enemy AI director: the per-frame behaviour state machine for every hostile actor.
 *
 * Extraction contract (refactor phase 3): the body is a line-for-line port of
 * `SentinelsEngine.updateEnemies`. The nested `moveTowards` helper stays a closure —
 * it captures `e`, `dt` and the arena bound per enemy per frame, and hoisting it would
 * mean threading eight arguments through on every call for no gain.
 */
import * as THREE from 'three/webgpu';
import type { TacticalAudio } from './audio';
import type { ArenaBuildResult } from './maps';
import {
  canEnemyPerceiveTarget,
  computeHitChance,
  findBestCoverSpot,
  propagateSquadAlert,
} from './tacticalAi';
import { computeNearMissFactor } from './combatFeedback';
import { selectSafeSpawn, shouldEnemiesAttack } from './rules';
import {
  ENEMY_GRENADE_SQUAD_COOLDOWN_SEC,
  shouldThrowFlushGrenade,
} from './enemyGrenades';
import { getBotDifficultyProfile, type BotDifficultyId } from './botDifficulty';
import { computeCombatantRigPose } from './rigAnimations';
import { HEAVY_SHIELD_MAX_HP, type RadioCommsEvent } from './actionCombat';
import type { ActiveEnemyGrenade, ActiveSmoke, ActiveTurret, AllyActor, EnemyActor } from './engineTypes';
import type { GameModeId, OperatorId } from './types';
import { _dir, _v1, _v2 } from './engineScratch';

export interface EnemyDirectorContext {
  arena: ArenaBuildResult | null;
  enemies: EnemyActor[];
  activeSmokes: ActiveSmoke[];
  audio: TacticalAudio;
  raycaster: THREE.Raycaster;

  mode: GameModeId;
  operatorId: OperatorId;
  abilityState: string;

  px: number;
  py: number;
  pz: number;
  hp?: number;
  yaw: number;
  isCrouching: boolean;

  uavTimer: number;
  bombPlanted: boolean;
  bombPlantedByPlayer?: boolean;
  bombX: number;
  bombZ: number;
  suppression: number;
  cameraTrauma: number;
  dynamicChromaticKick: number;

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
  spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex?: number): void;
  applyDamageToPlayer(dmg: number, isExplosive: boolean, srcX: number, srcZ: number): void;
  activeTurret: ActiveTurret | null;
  applyDamageToTurret(amount: number): void;

  // Enemy-side objective planting & defusing (Faz F). Hostiles attack on even rounds; completion is
  // owned by the engine so both sides share one bomb object, one fuse and one defuse rule.
  roundPhase: string;
  isPlayerAttackingRound: boolean;
  botDifficulty?: BotDifficultyId;
  allies?: AllyActor[];
  damageAlly?(ally: AllyActor, amount: number, attackerCallsign?: string): void;
  completeEnemyPlant(x: number, z: number): void;
  completeEnemyDefuse?(): void;
  enemyGrenades?: ActiveEnemyGrenade[];
  enemyGrenadeCooldown?: number;
  spawnEnemyGrenade?(
    fromX: number,
    fromY: number,
    fromZ: number,
    targetX: number,
    targetY: number,
    targetZ: number
  ): void;
  triggerRadioComms?(event: RadioCommsEvent): void;
}

/** Perception/fire envelope per archetype: marksmen reach further than everyone else. */
const MARKS_MARKSMAN_RANGE = 52;
const MARKS_STANDARD_RANGE = 34;

/**
 * Hold time for a hostile to plant the Objective. Slightly longer than the player's
 * BOMB_PLANT_SEC (3.5s) so a defender who arrives late still has a window to stop it.
 */
const ENEMY_PLANT_SEC = 4.2;

/** Hold time for a hostile to defuse a player-planted Data Core on attacking rounds. */
const ENEMY_DEFUSE_SEC = 6.5;

/** Evaluates ground / ramp / catwalk support height beneath an enemy at (x, z). */
function computeEnemyFloorY(
  arena: ArenaBuildResult,
  x: number,
  z: number,
  currentY: number
): number {
  let floorY = 0;
  const r = 0.4;
  if (arena.ramps) {
    for (const ramp of arena.ramps) {
      if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
        const span = ramp.axis === 'z' ? ramp.maxZ - ramp.minZ : ramp.maxX - ramp.minX;
        const t =
          span > 0.001
            ? THREE.MathUtils.clamp(
                (ramp.axis === 'z' ? z - ramp.minZ : x - ramp.minX) / span,
                0,
                1
              )
            : 0;
        const rampY = THREE.MathUtils.lerp(ramp.yStart, ramp.yEnd, t);
        if (currentY >= rampY - 0.65) {
          floorY = Math.max(floorY, rampY);
        }
      }
    }
  }
  for (const box of arena.colliders) {
    if (box.disabled) continue;
    if (
      x + r > box.minX &&
      x - r < box.maxX &&
      z + r > box.minZ &&
      z - r < box.maxZ &&
      currentY >= box.maxY - 0.4
    ) {
      floorY = Math.max(floorY, box.maxY);
    }
  }
  return floorY;
}

/** Advances every hostile actor by one frame (movement, cover, perception, firing). */
export function updateEnemies(ctx: EnemyDirectorContext, dt: number): void {
  if (!ctx.arena) return;
  const nowSec = performance.now() * 0.001;
  // Freeze enemy patrol/combat during Otuken 5v5 buy phase (8s shopping) and round-over beat (3.2s)
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) {
    for (const e of ctx.enemies) {
      e.telegraphLaser.visible = false;
      if (e.weaponMuzzleFlash) e.weaponMuzzleFlash.visible = false;
      const idlePose = computeCombatantRigPose({
        walkPhase: e.walkPhase,
        moveBlend: 0,
        aimBlend: 0,
        crouchBlend: 0,
        timeSec: nowSec + e.walkPhase,
        fireRecoil: 0,
        flinchAmount: 0,
        flinchPitch: 0,
        flinchRoll: 0,
      });
      e.leftLeg.rotation.x = idlePose.leftHipX;
      e.rightLeg.rotation.x = idlePose.rightHipX;
      if (e.leftShin) e.leftShin.rotation.x = idlePose.leftKneeX;
      if (e.rightShin) e.rightShin.rotation.x = idlePose.rightKneeX;
      if (e.upperBodyPivot) {
        e.upperBodyPivot.position.y = 0.78 + idlePose.upperBodyY;
        e.upperBodyPivot.rotation.set(idlePose.upperBodyPitch, idlePose.upperBodyYaw, idlePose.upperBodyRoll);
      }
      if (e.headPivot) e.headPivot.rotation.set(idlePose.headPitch, idlePose.headYaw, 0);
      if (e.weaponPivot) {
        e.weaponPivot.rotation.set(idlePose.weaponPitch, idlePose.weaponYaw, 0);
        e.weaponPivot.position.set(0, 0.42 + idlePose.weaponOffsetY, 0.08 + idlePose.weaponOffsetZ);
      }
    }
    return;
  }

  const playerAlive = (ctx.hp ?? 100) > 0;
  const isPlayerCloaked =
    !playerAlive || (ctx.operatorId === 'tomris' && ctx.abilityState === 'active');
  const isThermalActive =
    (ctx.operatorId === 'borte' && ctx.abilityState === 'active') || ctx.uavTimer > 0;
  const isBilge = ctx.operatorId === 'bilge';

  if (ctx.enemyGrenadeCooldown !== undefined && ctx.enemyGrenadeCooldown > 0) {
    ctx.enemyGrenadeCooldown = Math.max(0, ctx.enemyGrenadeCooldown - dt);
  }

  const diff = getBotDifficultyProfile(ctx.botDifficulty);

  // Crowd Attack Token Pool scaled by Bot Difficulty (2 Recruit / 3 Veteran / 4 Elite)
  let activeAttackers = ctx.enemies.filter(
    (e) => e.alive && (e.state === 'telegraph' || e.state === 'firing')
  ).length;

  for (const e of ctx.enemies) {
    if (!e.alive) {
      // 0.42s Directional KO topple transition
      if (e.koTimer > 0) {
        e.koTimer = Math.max(0, e.koTimer - dt);
        const fallT = 1 - e.koTimer / 0.42;
        e.root.rotation.x = -fallT * (Math.PI * 0.48);
        e.root.rotation.z = fallT * (e.koFallAngle ?? 0);
        e.root.position.y = Math.max(0.12, e.y - fallT * 0.18);
      } else {
        e.root.visible = false;
      }
      // Respawn in Raid 6v6 via safe spawn-flip
      if (ctx.mode === 'raid_6v6' && e.respawnTimer > 0) {
        e.respawnTimer -= dt;
        if (e.respawnTimer <= 0) {
          const safe = selectSafeSpawn(
            ctx.arena.enemySpawns.map((s) => ({ x: s.x, z: s.z })),
            [{ x: ctx.px, z: ctx.pz }]
          );
          const matchingSpawn = ctx.arena.enemySpawns.find(
            (s) => s.x === safe.x && s.z === safe.z
          );
          e.x = safe.x;
          e.y = matchingSpawn?.y ?? 0;
          e.z = safe.z;
          e.hp = e.maxHp;
          e.alive = true;
          e.root.visible = true;
          e.root.rotation.x = 0;
          e.root.rotation.z = 0;
          e.flinchTimer = 0;
          e.root.position.set(e.x, e.y, e.z);
          e.state = 'patrol';
          e.stateTimer = 1.6;
          e.plantProgress = 0;
          e.defuseProgress = 0;
          if (e.archetype === 'heavy') {
            e.heavyShieldHp = HEAVY_SHIELD_MAX_HP;
            e.heavyShieldBroken = false;
            if (e.heavyShieldMesh) e.heavyShieldMesh.visible = true;
          }
        }
      }
      continue;
    }

    // Visually swing Heavy Vanguard shield open when staggered/stunned so player sees the finisher/damage window
    if (e.heavyShieldMesh) {
      const intact = (e.heavyShieldHp ?? 0) > 0 && !e.heavyShieldBroken;
      e.heavyShieldMesh.visible = intact;
      if (intact) {
        const targetShieldYaw = e.stunTimer > 0 ? 0.85 : 0.14;
        e.heavyShieldMesh.rotation.y = THREE.MathUtils.damp(
          e.heavyShieldMesh.rotation.y,
          targetShieldYaw,
          12,
          dt
        );
      }
    }

    const prevX = e.x;
    const prevZ = e.z;
    if (e.fireRecoilTimer && e.fireRecoilTimer > 0) {
      e.fireRecoilTimer = Math.max(0, e.fireRecoilTimer - dt);
    }
    if (e.muzzleFlashTimer && e.muzzleFlashTimer > 0) {
      e.muzzleFlashTimer = Math.max(0, e.muzzleFlashTimer - dt);
    }
    if (e.weaponMuzzleFlash) {
      e.weaponMuzzleFlash.visible = (e.muzzleFlashTimer ?? 0) > 0;
      if (e.weaponMuzzleFlash.visible) {
        e.weaponMuzzleFlash.rotation.z += dt * 35;
      }
    }

    const dx = ctx.px - e.x;
    const dz = ctx.pz - e.z;
    const dist = Math.hypot(dx, dz);

    // Hit flash + Thermal UAV / Bilge 15m wall-sense highlight on enemy visor
    if (e.hitFlashTimer > 0) {
      e.hitFlashTimer -= dt;
      e.visorMat.emissive.setHex(0xffffff);
      e.visorMat.emissiveIntensity = 4.0;
    } else if (isThermalActive || (isBilge && dist <= 15)) {
      e.visorMat.emissive.setHex(0x2dd4bf);
      e.visorMat.emissiveIntensity = 3.2;
    } else {
      const baseColor =
        e.archetype === 'heavy' ? 0xf59e0b : e.archetype === 'marksman' ? 0xef4444 : 0xe11d48;
      e.visorMat.emissive.setHex(baseColor);
      e.visorMat.emissiveIntensity = 1.5;
    }

    if (e.stunTimer > 0) {
      e.stunTimer -= dt;
      e.telegraphLaser.visible = false;
      e.state = 'patrol';
      continue;
    }

    // Check if player is hidden inside volumetric smoke (respecting vertical floor separation)
    const inSmoke = ctx.activeSmokes.some(
      (s) =>
        s.cutoutTimer <= 0 &&
        Math.hypot(ctx.px - s.x, ctx.pz - s.z) < s.radius &&
        Math.abs(ctx.py - (s.y ?? 0)) <= 2.6
    );

    // Line of sight raycast against solid world walls
    let clearLos = !isPlayerCloaked && !inSmoke && dist < (e.archetype === 'marksman' ? 52 : 34);
    if (clearLos) {
      _v1.set(e.x, e.y + 1.45, e.z);
      _v2.set(ctx.px, ctx.py + 1.45, ctx.pz);
      _dir.copy(_v2).sub(_v1).normalize();
      ctx.raycaster.set(_v1, _dir);
      ctx.raycaster.far = dist;
      const wallHits = ctx.raycaster.intersectObjects(ctx.arena.shootableMeshes, false);
      if (wallHits.length > 0 && wallHits[0].distance < dist - 0.8) {
        clearLos = false;
      }
    }

    // Vision cone + proximity awareness (alerted enemies maintain 360 awareness for brief combat window)
    const hasLos =
      e.alertLevel > 0.45
        ? clearLos
        : canEnemyPerceiveTarget({
            enemyX: e.x,
            enemyZ: e.z,
            enemyYaw: e.yaw,
            targetX: ctx.px,
            targetZ: ctx.pz,
            maxRange: e.archetype === 'marksman' ? 52 : 34,
            isTargetCloaked: isPlayerCloaked,
            isTargetInSmoke: inSmoke,
            isTargetCrouching: ctx.isCrouching,
            hasLineOfSight: clearLos,
          });

    const wasAlerted = e.alertLevel > 0.45;
    if (hasLos) {
      e.alertLevel = 1;
      e.investigateX = ctx.px;
      e.investigateZ = ctx.pz;
      // First visual contact -> tactical radio callout alerting nearby squadmates within 20m
      if (!wasAlerted) {
        const alertedIds = propagateSquadAlert(
          e.id,
          e.x,
          e.z,
          ctx.enemies.map((m) => ({
            id: m.id,
            x: m.x,
            z: m.z,
            alive: m.alive,
            stunned: m.stunTimer > 0,
            alertLevel: m.alertLevel,
          })),
          20
        );
        if (alertedIds.length > 0) {
          const rdx = e.x - ctx.px;
          const rdz = e.z - ctx.pz;
          const rDist = Math.hypot(rdx, rdz);
          const rightX = Math.cos(ctx.yaw);
          const rightZ = -Math.sin(ctx.yaw);
          const pan =
            rDist > 0.1
              ? THREE.MathUtils.clamp((rdx * rightX + rdz * rightZ) / rDist, -1, 1)
              : 0;
          ctx.audio.playRadioSquawk(pan);
          for (const aid of alertedIds) {
            const ally = ctx.enemies.find((m) => m.id === aid);
            if (!ally) continue;
            ally.alertLevel = 0.88;
            ally.investigateX = ctx.px;
            ally.investigateZ = ctx.pz;
            if (ally.state === 'patrol') {
              ally.state = 'investigate';
              ally.stateTimer = 0.55;
            }
          }
        }
      }
    } else {
      e.alertLevel = Math.max(0, e.alertLevel - dt * 0.14);
    }

    // Distinct Movement & Tactical Cover Behavior Policies per Archetype
    const baseSpeed = e.archetype === 'breacher' ? 4.3 : e.archetype === 'heavy' ? 2.1 : 2.9;
    const moveSpeed = e.state === 'taking_cover' ? baseSpeed * 1.18 : baseSpeed;

    e.stateTimer -= dt;

    const moveTowards = (
      tx: number,
      tz: number,
      speed: number,
      arriveRadius = 0.45
    ): 'arrived' | 'moving' | 'blocked' => {
      const mdx = tx - e.x;
      const mdz = tz - e.z;
      const mlen = Math.hypot(mdx, mdz);
      if (mlen <= arriveRadius) return 'arrived';
      const bound = ctx.arena!.arenaBound - 1;
      const stepDist = speed * dt;
      const dirX = mdx / mlen;
      const dirZ = mdz / mlen;

      const tryStep = (sx: number, sz: number): boolean => {
        const nx = THREE.MathUtils.clamp(e.x + sx, -bound, bound);
        const nz = THREE.MathUtils.clamp(e.z + sz, -bound, bound);
        if (!ctx.collidesPoint(nx, nz, 0.52, e.y)) {
          e.x = nx;
          e.z = nz;
          e.walkPhase += stepDist * 2.4;
          e.leftLeg.rotation.x = Math.sin(e.walkPhase) * 0.5;
          e.rightLeg.rotation.x = -Math.sin(e.walkPhase) * 0.5;
          e.yaw = Math.atan2(sx, sz);
          return true;
        }
        return false;
      };

      // Try direct line first, then axis-sliding / diagonal detour so carriers steer cleanly around crates
      if (tryStep(dirX * stepDist, dirZ * stepDist)) return 'moving';
      if (Math.abs(dirX) > 0.15 && tryStep(Math.sign(dirX) * stepDist * 0.85, 0)) return 'moving';
      if (Math.abs(dirZ) > 0.15 && tryStep(0, Math.sign(dirZ) * stepDist * 0.85)) return 'moving';
      // Perpendicular steer around direct head-on pillars
      const perpX = -dirZ * stepDist * 0.85;
      const perpZ = dirX * stepDist * 0.85;
      if (tryStep(perpX, perpZ) || tryStep(-perpX, -perpZ)) return 'moving';
      return 'blocked';
    };

    if (e.state === 'taking_cover') {
      e.telegraphLaser.visible = false;
      const moveRes = moveTowards(e.coverX, e.coverZ, moveSpeed);
      if (moveRes === 'arrived') {
        e.state = 'in_cover';
        e.coverTimer = 0.85 + Math.random() * 0.75;
        e.leftLeg.rotation.x = 0;
        e.rightLeg.rotation.x = 0;
      } else if (moveRes === 'blocked') {
        // Blocked en route to cover: abort cover claim instead of crouching in the open
        e.hasCover = false;
        e.state = 'flank';
        e.stateTimer = 0.6;
      }
    } else if (e.state === 'in_cover') {
      // Crouch behind cover, orient toward threat, then peek out to engage
      e.telegraphLaser.visible = false;
      e.yaw = Math.atan2(dx, dz);
      e.leftLeg.rotation.x = 0;
      e.rightLeg.rotation.x = 0;
      e.coverTimer -= dt;
      if (e.coverTimer <= 0) {
        if (hasLos && activeAttackers < diff.maxAttackers) {
          e.state = 'telegraph';
          e.stateTimer = (e.archetype === 'marksman' ? 0.5 : 0.36) * diff.telegraphMult;
          activeAttackers++;
        } else {
          // Step out to peek lane or flank around obstacle
          e.patrolTargetX = e.peekX;
          e.patrolTargetZ = e.peekZ;
          e.hasCover = false;
          e.state = 'flank';
          e.stateTimer = 0.65;
        }
      }
    } else if (e.state === 'investigate') {
      e.telegraphLaser.visible = false;
      if (hasLos && e.stateTimer <= 0 && activeAttackers < diff.maxAttackers) {
        e.state = 'telegraph';
        e.stateTimer = (e.archetype === 'marksman' ? 0.52 : 0.38) * diff.telegraphMult;
        activeAttackers++;
      } else {
        const moveRes = moveTowards(e.investigateX, e.investigateZ, moveSpeed * 0.92);
        if (moveRes !== 'moving' || e.alertLevel <= 0.1) {
          e.state = 'patrol';
          e.stateTimer = 0.9;
        }
      }
    } else if (e.state === 'patrol' || e.state === 'flank') {
      e.telegraphLaser.visible = false;
      // Objective duty outranks hunting for the designated carrier: on the hostiles'
      // attacking rounds the squad must plant, otherwise every round on their side is an
      // unwinnable timer loss. Only the carrier breaks off; the rest keep fighting so the
      // objective run stays covered.
      if (e.isObjectiveCarrier && shouldEnemiesAttack(
        ctx.isPlayerAttackingRound,
        ctx.bombPlanted,
        ctx.roundPhase
      )) {
        e.state = 'planting';
        e.plantProgress = 0;
        e.blockedTimer = 0;
      } else if (
        ctx.mode === 'otuken_5v5' &&
        ctx.bombPlanted &&
        ctx.bombPlantedByPlayer &&
        ctx.roundPhase === 'planted' &&
        Math.hypot(ctx.bombX - e.x, ctx.bombZ - e.z) <= 3.2 &&
        (!hasLos || !playerAlive) &&
        !ctx.enemies.some((other) => other.alive && other !== e && other.state === 'defusing')
      ) {
        e.state = 'defusing';
        e.defuseProgress = 0;
      } else if (hasLos && e.stateTimer <= 0 && activeAttackers < diff.maxAttackers) {
        e.state = 'telegraph';
        e.stateTimer = (e.archetype === 'marksman' ? 0.52 : 0.38) * diff.telegraphMult;
        activeAttackers++;
        ctx.triggerRadioComms?.('contact');
      } else if (
        ctx.spawnEnemyGrenade &&
        shouldThrowFlushGrenade({
          archetype: e.archetype,
          distanceToPlayer: dist,
          hasLineOfSight: hasLos,
          alertLevel: e.alertLevel,
          squadCooldown: ctx.enemyGrenadeCooldown ?? 0,
          activeEnemyGrenades: ctx.enemyGrenades?.length ?? 0,
          playerAlive,
        })
      ) {
        // Alerted breacher/heavy lobs a flush frag grenade toward the player's last known position
        e.yaw = Math.atan2(dx, dz);
        ctx.spawnEnemyGrenade(
          e.x,
          e.y + 1.45,
          e.z,
          e.investigateX,
          ctx.py,
          e.investigateZ
        );
        ctx.enemyGrenadeCooldown = ENEMY_GRENADE_SQUAD_COOLDOWN_SEC * diff.grenadeCooldownMult;
        ctx.triggerRadioComms?.('grenade_warning');
        e.stateTimer = 0.85;
      } else {
        let targetX = e.patrolTargetX;
        let targetZ = e.patrolTargetZ;
        if (
          ctx.mode === 'otuken_5v5' &&
          ctx.bombPlanted &&
          Math.hypot(ctx.bombX - e.x, ctx.bombZ - e.z) > 2.6
        ) {
          targetX = ctx.bombX;
          targetZ = ctx.bombZ;
        } else if (e.archetype === 'breacher' && !isPlayerCloaked && e.alertLevel > 0.25 && dist > 6) {
          const perpX = -dz / Math.max(1, dist);
          const perpZ = dx / Math.max(1, dist);
          targetX = ctx.px + perpX * 5.5;
          targetZ = ctx.pz + perpZ * 5.5;
          if (dist < 18) ctx.triggerRadioComms?.('flank_alert');
        } else if (e.archetype === 'marksman' && e.alertLevel > 0.25 && dist < 14) {
          targetX = e.x - (dx / Math.max(1, dist)) * 10;
          targetZ = e.z - (dz / Math.max(1, dist)) * 10;
        } else if (Math.hypot(targetX - e.x, targetZ - e.z) < 2.2) {
          e.patrolTargetX = THREE.MathUtils.clamp(
            e.x + (Math.random() - 0.5) * 18,
            -ctx.arena.arenaBound + 3,
            ctx.arena.arenaBound - 3
          );
          e.patrolTargetZ = THREE.MathUtils.clamp(
            e.z + (Math.random() - 0.5) * 18,
            -ctx.arena.arenaBound + 3,
            ctx.arena.arenaBound - 3
          );
        }

        const moveRes = moveTowards(targetX, targetZ, moveSpeed);
        if (moveRes === 'blocked') {
          e.patrolTargetX = (Math.random() - 0.5) * 32;
          e.patrolTargetZ = (Math.random() - 0.5) * 32;
        }
      }
    } else if (e.state === 'defusing') {
      // Defender hostile disarming a player-planted Data Core
      e.telegraphLaser.visible = false;
      e.leftLeg.rotation.x = 0;
      e.rightLeg.rotation.x = 0;
      if (
        ctx.mode !== 'otuken_5v5' ||
        !ctx.bombPlanted ||
        !ctx.bombPlantedByPlayer ||
        ctx.roundPhase !== 'planted' ||
        Math.hypot(ctx.bombX - e.x, ctx.bombZ - e.z) > 3.8
      ) {
        e.defuseProgress = 0;
        e.state = 'patrol';
        e.stateTimer = 0.4;
      } else if (hasLos && playerAlive && activeAttackers < diff.maxAttackers) {
        // Living attacker spotted: break defuse to contest
        e.defuseProgress = 0;
        e.state = 'telegraph';
        e.stateTimer = (e.archetype === 'marksman' ? 0.5 : 0.36) * diff.telegraphMult;
        activeAttackers++;
      } else {
        e.yaw = Math.atan2(ctx.bombX - e.x, ctx.bombZ - e.z);
        e.defuseProgress = Math.min(1, (e.defuseProgress ?? 0) + dt / ENEMY_DEFUSE_SEC);
        if (e.defuseProgress >= 1) {
          e.defuseProgress = 0;
          ctx.completeEnemyDefuse?.();
          e.state = 'patrol';
          e.stateTimer = 0.8;
        }
      }
    } else if (e.state === 'planting') {
      // Objective carrier: walks onto its chosen bombsite and holds to plant ONLY once
      // physically inside the site pad radius (never teleports a plant from behind a wall).
      e.telegraphLaser.visible = false;
      e.leftLeg.rotation.x = 0;
      e.rightLeg.rotation.x = 0;
      const sites = ctx.arena.interactables.filter(
        (i) => i.type === 'site_a' || i.type === 'site_b'
      );
      const site =
        (e.targetSiteType ? sites.find((s) => s.type === e.targetSiteType) : undefined) ??
        sites[0];
      if (!site || !shouldEnemiesAttack(ctx.isPlayerAttackingRound, ctx.bombPlanted, ctx.roundPhase)) {
        // Sides flipped mid-round, the core is already down, or no objective exists:
        // fall back to normal hunting instead of holding a dead state forever.
        e.state = 'patrol';
        e.stateTimer = 0.5;
        e.plantProgress = 0;
        e.blockedTimer = 0;
      } else {
        const distToSite = Math.hypot(site.x - e.x, site.z - e.z);
        const plantRadius = Math.max(1.8, Math.min(site.radius, 3.0));
        if (distToSite <= plantRadius) {
          e.blockedTimer = 0;
          e.yaw = Math.atan2(ctx.px - e.x, ctx.pz - e.z);
          e.plantProgress = Math.min(1, e.plantProgress + dt / ENEMY_PLANT_SEC);
          if (e.plantProgress >= 1) {
            e.plantProgress = 0;
            ctx.completeEnemyPlant(site.x, site.z);
            e.state = 'patrol';
            e.stateTimer = 0.8;
          }
        } else {
          // Moving or blocked outside the site cancels the hold — never remote-plant!
          e.plantProgress = 0;
          const moveRes = moveTowards(site.x, site.z, moveSpeed * 1.05, plantRadius * 0.75);
          if (moveRes === 'blocked') {
            e.blockedTimer = (e.blockedTimer ?? 0) + dt;
            if (e.blockedTimer >= 0.8 && sites.length > 1) {
              e.targetSiteType = site.type === 'site_a' ? 'site_b' : 'site_a';
              e.blockedTimer = 0;
            }
          } else {
            e.blockedTimer = 0;
          }
        }
      }
    } else if (e.state === 'telegraph') {
      e.yaw = Math.atan2(dx, dz);
      e.telegraphLaser.visible = true;
      e.leftLeg.rotation.x = 0;
      e.rightLeg.rotation.x = 0;
      if (!hasLos) {
        e.state = 'investigate';
        e.stateTimer = 0.65;
        e.telegraphLaser.visible = false;
      } else if (e.stateTimer <= 0) {
        e.state = 'firing';
        e.burstRemaining = e.archetype === 'heavy' ? 4 : e.archetype === 'marksman' ? 1 : 3;
        e.fireCooldown = 0.05;
      }
    } else if (e.state === 'firing') {
      e.yaw = Math.atan2(dx, dz);
      e.telegraphLaser.visible = false;
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0 && e.burstRemaining > 0) {
        e.burstRemaining--;
        e.fireCooldown = e.archetype === 'heavy' ? 0.16 : 0.14;
        e.fireRecoilTimer = 0.15;
        e.muzzleFlashTimer = 0.055;
        if (e.weaponMuzzleFlash) {
          e.weaponMuzzleFlash.visible = true;
          e.weaponMuzzleFlash.rotation.z = Math.random() * Math.PI * 2;
        }
        // Hit chance must fall off with range: a flat 42/58% meant a marksman 50 m away was
        // exactly as lethal as one at 5 m, which erased the point of closing distance.
        // Full accuracy inside the archetype's sweet spot, tapering to a floor at max range.
        const maxRange =
          e.archetype === 'marksman' ? MARKS_MARKSMAN_RANGE : MARKS_STANDARD_RANGE;
        const baseAcc = e.archetype === 'marksman' ? 0.58 : 0.42;
        const accuracy = Math.min(0.92, computeHitChance(baseAcc, dist, maxRange) * diff.accuracyMult);
        const hitRoll = Math.random() < accuracy && hasLos;
        const baseDmg = e.archetype === 'marksman' ? 16 : e.archetype === 'heavy' ? 9 : 8;
        const dmg = Math.max(4, Math.round(baseDmg * diff.damageMult));

        // A deployed turret or living allied squadmate closer than the player with clear LOS can draw fire
        const turret = ctx.activeTurret;
        const turretDist = turret
          ? Math.hypot(turret.x - e.x, turret.y + 0.9 - (e.y + 1.25), turret.z - e.z)
          : Infinity;
        const turretHasLos =
          turret !== null &&
          (!ctx.hasLineOfSight ||
            ctx.hasLineOfSight(
              e.x,
              e.z,
              turret.x,
              turret.z,
              turretDist,
              e.y + 1.25,
              turret.y + 0.9
            ));
        const shootingTurret = turret !== null && turretDist < dist && turretHasLos;

        let targetAlly: AllyActor | null = null;
        let targetAllyDist = dist;
        if (!shootingTurret && ctx.allies && ctx.damageAlly) {
          for (const ally of ctx.allies) {
            if (!ally.alive) continue;
            const ad = Math.hypot(ally.x - e.x, ally.z - e.z);
            if (ad < targetAllyDist && ad <= maxRange) {
              const allyLos =
                !ctx.hasLineOfSight ||
                ctx.hasLineOfSight(e.x, e.z, ally.x, ally.z, ad, e.y + 1.25, ally.y + 1.25);
              if (allyLos) {
                targetAlly = ally;
                targetAllyDist = ad;
              }
            }
          }
        }

        _v1.set(e.x, e.y + 1.25, e.z);
        if (shootingTurret) {
          _v2.set(turret.x, turret.y + 0.9, turret.z);
        } else if (targetAlly) {
          _v2.set(targetAlly.x, targetAlly.y + 1.25, targetAlly.z);
        } else {
          _v2.set(
            ctx.px + (Math.random() - 0.5) * 0.6,
            ctx.py + 1.35 + (Math.random() - 0.5) * 0.4,
            ctx.pz + (Math.random() - 0.5) * 0.6
          );
        }
        ctx.spawnTracer(_v1, _v2, shootingTurret ? 0x2dd4bf : 0xf59e0b);
        ctx.audio.playSpatialGunshot(
          e.archetype === 'marksman' ? 'bora338' : e.archetype === 'heavy' ? 'ak38' : 'mpt76x',
          false,
          e.x - ctx.px,
          e.z - ctx.pz,
          ctx.yaw,
          e.y + 1.25 - (ctx.py + 1.35)
        );
        if (shootingTurret) {
          const turretAccuracy = Math.min(0.92, computeHitChance(baseAcc, turretDist, maxRange) * diff.accuracyMult);
          if (Math.random() < turretAccuracy) ctx.applyDamageToTurret(dmg);
        } else if (targetAlly && ctx.damageAlly) {
          const allyAccuracy = Math.min(0.9, computeHitChance(baseAcc, targetAllyDist, maxRange) * diff.accuracyMult);
          if (Math.random() < allyAccuracy) ctx.damageAlly(targetAlly, dmg, e.callsign);
        } else if (hitRoll) {
          ctx.applyDamageToPlayer(dmg, false, e.x, e.z);
        } else {
          const nm = computeNearMissFactor(ctx.px, ctx.pz, ctx.yaw, _v2.x, _v2.z, 2.4);
          if (nm.intensity > 0) {
            ctx.audio.playBulletWhiz(nm.pan, nm.intensity, {
              dx: _v2.x - ctx.px,
              dy: _v2.y - (ctx.py + 1.35),
              dz: _v2.z - ctx.pz,
            });
            ctx.suppression = Math.min(1, ctx.suppression + 0.24 * nm.intensity);
            ctx.cameraTrauma = Math.min(1, ctx.cameraTrauma + 0.045 * nm.intensity);
            ctx.dynamicChromaticKick = Math.min(
              0.16,
              ctx.dynamicChromaticKick + 0.03 * nm.intensity
            );
          }
        }
      }
      if (e.burstRemaining <= 0) {
        // After firing a burst, seek nearby tactical cover instead of standing exposed
        const occupied = ctx.enemies
          .filter((other) => other.alive && other.id !== e.id && other.hasCover)
          .map((other) => ({ x: other.coverX, z: other.coverZ }));
        const cover = findBestCoverSpot({
          enemyX: e.x,
          enemyZ: e.z,
          threatX: ctx.px,
          threatZ: ctx.pz,
          colliders: ctx.arena.colliders,
          arenaBound: ctx.arena.arenaBound,
          occupiedSpots: occupied,
        });
        if (cover && Math.random() < 0.72) {
          e.coverX = cover.x;
          e.coverZ = cover.z;
          e.peekX = cover.peekX;
          e.peekZ = cover.peekZ;
          e.hasCover = true;
          e.state = 'taking_cover';
        } else {
          e.state = 'flank';
          e.stateTimer = 1.2 + Math.random() * 0.9;
        }
      }
    }

    // Keep enemies grounded on ramps, catwalks, and ledges so 2nd-floor hostiles never float in mid-air
    const floorY = computeEnemyFloorY(ctx.arena, e.x, e.z, e.y);
    if (floorY > e.y) {
      e.y = Math.min(floorY, e.y + 6.5 * dt);
    } else if (e.y > floorY) {
      e.y = Math.max(floorY, e.y - 9.5 * dt);
    }

    // Articulated two-bone gait, crouch posture, shouldered aim, breathing & directional hit-flinch
    const frameMoved = Math.hypot(e.x - prevX, e.z - prevZ);
    const moveBlend = THREE.MathUtils.clamp(frameMoved / Math.max(0.001, baseSpeed * dt), 0, 1.15);
    const isCrouchState = e.state === 'in_cover' || e.state === 'defusing';
    const targetPosture = isCrouchState ? 0.84 : 1.0;
    e.postureY = THREE.MathUtils.damp(e.postureY, targetPosture, 10, dt);
    const crouchBlend = THREE.MathUtils.clamp((1 - e.postureY) / 0.16, 0, 1);

    const aimBlend =
      e.state === 'telegraph' || e.state === 'firing'
        ? 1.0
        : e.state === 'investigate' || e.state === 'flank' || e.alertLevel > 0.5
        ? 0.48
        : 0.08;

    let flinchAmount = 0;
    if (e.flinchTimer && e.flinchTimer > 0) {
      e.flinchTimer = Math.max(0, e.flinchTimer - dt);
      flinchAmount = e.flinchTimer / 0.22;
    }
    const fireRecoil = THREE.MathUtils.clamp((e.fireRecoilTimer ?? 0) / 0.15, 0, 1);

    const pose = computeCombatantRigPose({
      walkPhase: e.walkPhase,
      moveBlend,
      aimBlend,
      crouchBlend,
      timeSec: nowSec + (e.archetype === 'heavy' ? 1.2 : 0),
      fireRecoil,
      flinchAmount,
      flinchPitch: e.flinchPitch ?? -0.22,
      flinchRoll: e.flinchRoll ?? 0,
    });

    e.leftLeg.rotation.x = THREE.MathUtils.damp(e.leftLeg.rotation.x, pose.leftHipX, 16, dt);
    e.rightLeg.rotation.x = THREE.MathUtils.damp(e.rightLeg.rotation.x, pose.rightHipX, 16, dt);
    if (e.leftShin) e.leftShin.rotation.x = THREE.MathUtils.damp(e.leftShin.rotation.x, pose.leftKneeX, 16, dt);
    if (e.rightShin) e.rightShin.rotation.x = THREE.MathUtils.damp(e.rightShin.rotation.x, pose.rightKneeX, 16, dt);
    if (e.upperBodyPivot) {
      e.upperBodyPivot.position.y = THREE.MathUtils.damp(e.upperBodyPivot.position.y, 0.78 + pose.upperBodyY, 14, dt);
      e.upperBodyPivot.rotation.x = THREE.MathUtils.damp(e.upperBodyPivot.rotation.x, pose.upperBodyPitch, 14, dt);
      e.upperBodyPivot.rotation.y = THREE.MathUtils.damp(e.upperBodyPivot.rotation.y, pose.upperBodyYaw, 14, dt);
      e.upperBodyPivot.rotation.z = THREE.MathUtils.damp(e.upperBodyPivot.rotation.z, pose.upperBodyRoll, 14, dt);
    }
    if (e.headPivot) {
      e.headPivot.rotation.x = THREE.MathUtils.damp(e.headPivot.rotation.x, pose.headPitch, 14, dt);
      e.headPivot.rotation.y = THREE.MathUtils.damp(e.headPivot.rotation.y, pose.headYaw, 14, dt);
    }
    if (e.weaponPivot) {
      e.weaponPivot.rotation.x = THREE.MathUtils.damp(e.weaponPivot.rotation.x, pose.weaponPitch, 16, dt);
      e.weaponPivot.rotation.y = THREE.MathUtils.damp(e.weaponPivot.rotation.y, pose.weaponYaw, 16, dt);
      e.weaponPivot.position.y = THREE.MathUtils.damp(e.weaponPivot.position.y, 0.42 + pose.weaponOffsetY, 16, dt);
      e.weaponPivot.position.z = THREE.MathUtils.damp(e.weaponPivot.position.z, 0.08 + pose.weaponOffsetZ, 16, dt);
    }

    const archScale = e.archetype === 'heavy' ? 1.08 : e.archetype === 'marksman' ? 0.96 : 1.0;
    e.root.scale.set(archScale, archScale * (1 - crouchBlend * 0.1), archScale);
    e.root.position.set(e.x, e.y, e.z);
    e.root.rotation.x = THREE.MathUtils.damp(e.root.rotation.x, flinchAmount * (e.flinchPitch ?? -0.1) * 0.4, 14, dt);
    e.root.rotation.z = THREE.MathUtils.damp(e.root.rotation.z, flinchAmount * (e.flinchRoll ?? 0) * 0.4, 14, dt);
    e.root.rotation.y = e.yaw;
  }
}
