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
import type { ActiveSmoke, ActiveTurret, EnemyActor } from './engineTypes';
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
  yaw: number;
  isCrouching: boolean;

  uavTimer: number;
  bombPlanted: boolean;
  bombX: number;
  bombZ: number;
  suppression: number;
  cameraTrauma: number;
  dynamicChromaticKick: number;

  collidesPoint(x: number, z: number, r: number, y?: number): boolean;
  spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex?: number): void;
  applyDamageToPlayer(dmg: number, headshot: boolean, srcX: number, srcZ: number): void;
  activeTurret: ActiveTurret | null;
  applyDamageToTurret(amount: number): void;

  // Enemy-side objective planting (Faz F). Hostiles attack on even rounds; completion is
  // owned by the engine so both sides share one bomb object, one fuse and one defuse rule.
  roundPhase: string;
  isPlayerAttackingRound: boolean;
  completeEnemyPlant(x: number, z: number): void;
}

/** Perception/fire envelope per archetype: marksmen reach further than everyone else. */
const MARKS_MARKSMAN_RANGE = 52;
const MARKS_STANDARD_RANGE = 34;

/**
 * Hold time for a hostile to plant the Objective. Slightly longer than the player's
 * BOMB_PLANT_SEC (3.5s) so a defender who arrives late still has a window to stop it.
 */
const ENEMY_PLANT_SEC = 4.2;

/** Advances every hostile actor by one frame (movement, cover, perception, firing). */
export function updateEnemies(ctx: EnemyDirectorContext, dt: number): void {
  if (!ctx.arena) return;
  const isPlayerCloaked = ctx.operatorId === 'tomris' && ctx.abilityState === 'active';
  const isThermalActive =
    (ctx.operatorId === 'borte' && ctx.abilityState === 'active') || ctx.uavTimer > 0;
  const isBilge = ctx.operatorId === 'bilge';

  // Crowd Attack Token Pool: max 3 enemies may telegraph/fire simultaneously
  let activeAttackers = ctx.enemies.filter(
    (e) => e.alive && (e.state === 'telegraph' || e.state === 'firing')
  ).length;

  for (const e of ctx.enemies) {
    if (!e.alive) {
      // 0.42s KO topple transition
      if (e.koTimer > 0) {
        e.koTimer = Math.max(0, e.koTimer - dt);
        const fallT = 1 - e.koTimer / 0.42;
        e.root.rotation.x = -fallT * (Math.PI * 0.48);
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
          e.x = safe.x;
          e.z = safe.z;
          e.hp = e.maxHp;
          e.alive = true;
          e.root.visible = true;
          e.root.rotation.x = 0;
          e.root.position.set(e.x, e.y, e.z);
          e.state = 'patrol';
          e.stateTimer = 1.6;
        }
      }
      continue;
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

    // Check if player is hidden inside volumetric smoke
    const inSmoke = ctx.activeSmokes.some(
      (s) => s.cutoutTimer <= 0 && Math.hypot(ctx.px - s.x, ctx.pz - s.z) < s.radius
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

    const moveTowards = (tx: number, tz: number, speed: number): boolean => {
      const mdx = tx - e.x;
      const mdz = tz - e.z;
      const mlen = Math.hypot(mdx, mdz);
      if (mlen <= 0.45) return true;
      const stepX = (mdx / mlen) * speed * dt;
      const stepZ = (mdz / mlen) * speed * dt;
      const nx = THREE.MathUtils.clamp(
        e.x + stepX,
        -ctx.arena!.arenaBound + 1,
        ctx.arena!.arenaBound - 1
      );
      const nz = THREE.MathUtils.clamp(
        e.z + stepZ,
        -ctx.arena!.arenaBound + 1,
        ctx.arena!.arenaBound - 1
      );
      if (!ctx.collidesPoint(nx, nz, 0.52, e.y)) {
        e.x = nx;
        e.z = nz;
        e.walkPhase += speed * dt * 2.4;
        e.leftLeg.rotation.x = Math.sin(e.walkPhase) * 0.5;
        e.rightLeg.rotation.x = -Math.sin(e.walkPhase) * 0.5;
        e.yaw = Math.atan2(mdx, mdz);
        return false;
      }
      return true; // Blocked by obstacle
    };

    if (e.state === 'taking_cover') {
      e.telegraphLaser.visible = false;
      const reached = moveTowards(e.coverX, e.coverZ, moveSpeed);
      if (reached) {
        e.state = 'in_cover';
        e.coverTimer = 0.85 + Math.random() * 0.75;
        e.leftLeg.rotation.x = 0;
        e.rightLeg.rotation.x = 0;
      }
    } else if (e.state === 'in_cover') {
      // Crouch behind cover, orient toward threat, then peek out to engage
      e.telegraphLaser.visible = false;
      e.yaw = Math.atan2(dx, dz);
      e.leftLeg.rotation.x = 0;
      e.rightLeg.rotation.x = 0;
      e.coverTimer -= dt;
      if (e.coverTimer <= 0) {
        if (hasLos && activeAttackers < 3) {
          e.state = 'telegraph';
          e.stateTimer = e.archetype === 'marksman' ? 0.5 : 0.36;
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
      if (hasLos && e.stateTimer <= 0 && activeAttackers < 3) {
        e.state = 'telegraph';
        e.stateTimer = e.archetype === 'marksman' ? 0.52 : 0.38;
        activeAttackers++;
      } else {
        const arrived = moveTowards(e.investigateX, e.investigateZ, moveSpeed * 0.92);
        if (arrived || e.alertLevel <= 0.1) {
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
      } else if (hasLos && e.stateTimer <= 0 && activeAttackers < 3) {
        e.state = 'telegraph';
        e.stateTimer = e.archetype === 'marksman' ? 0.52 : 0.38;
        activeAttackers++;
      } else {
        let targetX = e.patrolTargetX;
        let targetZ = e.patrolTargetZ;
        if (
          ctx.mode === 'otuken_5v5' &&
          ctx.bombPlanted &&
          Math.hypot(ctx.bombX - e.x, ctx.bombZ - e.z) > 3.5
        ) {
          targetX = ctx.bombX;
          targetZ = ctx.bombZ;
        } else if (e.archetype === 'breacher' && !isPlayerCloaked && e.alertLevel > 0.25 && dist > 6) {
          const perpX = -dz / Math.max(1, dist);
          const perpZ = dx / Math.max(1, dist);
          targetX = ctx.px + perpX * 5.5;
          targetZ = ctx.pz + perpZ * 5.5;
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

        const blocked = moveTowards(targetX, targetZ, moveSpeed);
        if (blocked) {
          e.patrolTargetX = (Math.random() - 0.5) * 32;
          e.patrolTargetZ = (Math.random() - 0.5) * 32;
        }
      }
    } else if (e.state === 'planting') {
      // Objective carrier: walks onto the site and holds to plant. It deliberately ignores
      // LOS/telegraph so the attacking side can actually complete its objective instead of
      // being pulled back into a firefight the moment it is spotted.
      e.telegraphLaser.visible = false;
      e.leftLeg.rotation.x = 0;
      e.rightLeg.rotation.x = 0;
      const site = ctx.arena.interactables.find(
        (i) => i.type === 'site_a' || i.type === 'site_b'
      );
      if (!site || !shouldEnemiesAttack(ctx.isPlayerAttackingRound, ctx.bombPlanted, ctx.roundPhase)) {
        // Sides flipped mid-round, the core is already down, or no objective exists:
        // fall back to normal hunting instead of holding a dead state forever.
        e.state = 'patrol';
        e.stateTimer = 0.5;
        e.plantProgress = 0;
      } else {
        const arrived = moveTowards(site.x, site.z, moveSpeed * 1.05);
        if (arrived) {
          e.yaw = Math.atan2(ctx.px - e.x, ctx.pz - e.z);
          e.plantProgress = Math.min(1, e.plantProgress + dt / ENEMY_PLANT_SEC);
          if (e.plantProgress >= 1) {
            e.plantProgress = 0;
            ctx.completeEnemyPlant(site.x, site.z);
            e.state = 'patrol';
            e.stateTimer = 0.8;
          }
        } else {
          // Moving cancels the hold: a runner cannot plant while repositioning.
          e.plantProgress = 0;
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
        // Hit chance must fall off with range: a flat 42/58% meant a marksman 50 m away was
        // exactly as lethal as one at 5 m, which erased the point of closing distance.
        // Full accuracy inside the archetype's sweet spot, tapering to a floor at max range.
        const accuracy = computeHitChance(
          e.archetype === 'marksman' ? 0.58 : 0.42,
          dist,
          e.archetype === 'marksman' ? MARKS_MARKSMAN_RANGE : MARKS_STANDARD_RANGE
        );
        const hitRoll = Math.random() < accuracy && hasLos;
        const dmg = e.archetype === 'marksman' ? 16 : e.archetype === 'heavy' ? 9 : 8;

        // A deployed turret that is closer than the player becomes the burst's target.
        // Without this the turret's 200 HP was unreachable: nothing ever reduced it, so the
        // hp <= 0 branch in updateTurret was dead code and Bilge's turret could only expire.
        const turret = ctx.activeTurret;
        const turretDist = turret ? Math.hypot(turret.x - e.x, turret.z - e.z) : Infinity;
        const shootingTurret = turret !== null && turretDist < dist;

        _v1.set(e.x, e.y + 1.25, e.z);
        if (shootingTurret) {
          _v2.set(turret.x, turret.y + 0.9, turret.z);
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
          if (Math.random() < accuracy) ctx.applyDamageToTurret(dmg);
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

    // Smooth crouch posture when holding cover vs standing
    const targetPosture = e.state === 'in_cover' ? 0.76 : 1.0;
    e.postureY = THREE.MathUtils.damp(e.postureY, targetPosture, 10, dt);
    e.root.scale.set(1, e.postureY, 1);
    e.root.position.set(e.x, e.y, e.z);
    e.root.rotation.y = e.yaw;
  }
}
