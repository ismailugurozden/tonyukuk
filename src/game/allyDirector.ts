import * as THREE from 'three/webgpu';
import { buildOperatorModel } from './models';
import { computeHitChance } from './tacticalAi';
import { GAME_MODES } from './rules';
import {
  computeAllyFormationSlot,
  getBotDifficultyProfile,
  type BotDifficultyId,
} from './botDifficulty';
import { computeCombatantRigPose } from './rigAnimations';
import type { TacticalAudio } from './audio';
import type { ArenaBuildResult } from './maps';
import type { MaterialLibrary } from './textures';
import type { ActiveSmoke, AllyActor, EnemyActor } from './engineTypes';
import type { EnemyArchetype, GameModeId, KillFeedEntry } from './types';
import { _v1, _v2 } from './engineScratch';

export interface AllyDirectorContext {
  arena: ArenaBuildResult | null;
  scene: THREE.Scene;
  mats: MaterialLibrary;
  audio: TacticalAudio;
  allies: AllyActor[];
  enemies: EnemyActor[];
  activeSmokes: ActiveSmoke[];
  mode: GameModeId;
  roundPhase: string;
  botDifficulty?: BotDifficultyId;
  px: number;
  py: number;
  pz: number;
  yaw: number;
  bombPlanted: boolean;
  bombPlantedByPlayer?: boolean;
  bombX: number;
  bombZ: number;
  playerScore: number;
  killFeed: KillFeedEntry[];
  killFeedSeq: number;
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
  spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed?: number,
    sizeScale?: number
  ): void;
  disposeObject3D(root: THREE.Object3D): void;
  finishOtukenRound(playerWon: boolean, objBonus: boolean): void;
  triggerMatchEnd(victory: boolean): void;
  pushHudSnapshot(): void;
}

const ALLY_CALLSIGNS = ['ALPARSLAN-1', 'ASENA-2', 'KUTLUK-3', 'TURKAN-4'];
const ALLY_ARCHETYPES: EnemyArchetype[] = ['breacher', 'marksman', 'breacher', 'heavy'];

function computeAllyFloorY(arena: ArenaBuildResult, x: number, z: number, currentY: number): number {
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

/** Spawns friendly Neo-Göktürk Fedai squadmates near the player's starting position. */
export function spawnAllies(ctx: AllyDirectorContext, count: number): void {
  if (!ctx.arena || count <= 0) return;
  const bound = ctx.arena.arenaBound - 1.5;

  for (let i = 0; i < count; i++) {
    const arch = ALLY_ARCHETYPES[i % ALLY_ARCHETYPES.length];
    const id = `ally_${i}_${Date.now()}`;
    const model = buildOperatorModel(arch, id, ctx.mats, 'fedai');

    // Strip hostile raycast metadata so player shots never trigger friendly-fire hits
    model.root.traverse((obj) => {
      if (obj.userData) {
        delete obj.userData.enemyId;
        delete obj.userData.entityId;
        delete obj.userData.hitPart;
        delete obj.userData.isHead;
      }
    });

    // Distinct bright Neo-Göktürk turquoise visor & subtle IFF chevron halo
    model.visorMat.color.setHex(0x2dd4bf);
    model.visorMat.emissive.setHex(0x2dd4bf);
    model.visorMat.emissiveIntensity = 2.8;
    model.telegraphLaser.visible = false;

    const iffGeo = new THREE.OctahedronGeometry(0.11, 0);
    const iffMat = new THREE.MeshBasicNodeMaterial({ color: 0x2dd4bf });
    const iffPip = new THREE.Mesh(iffGeo, iffMat);
    iffPip.position.set(0, 2.08, 0);
    model.root.add(iffPip);

    const slot = computeAllyFormationSlot(
      ctx.arena.playerSpawn.x,
      ctx.arena.playerSpawn.z,
      ctx.arena.playerSpawn.yaw,
      i
    );
    let sx = THREE.MathUtils.clamp(slot.x, -bound, bound);
    let sz = THREE.MathUtils.clamp(slot.z, -bound, bound);
    if (ctx.collidesPoint(sx, sz, 0.55, ctx.arena.playerSpawn.y)) {
      sx = ctx.arena.playerSpawn.x + (i % 2 === 0 ? -1.4 : 1.4);
      sz = ctx.arena.playerSpawn.z;
    }

    model.root.position.set(sx, ctx.arena.playerSpawn.y, sz);
    ctx.scene.add(model.root);

    const maxHp = arch === 'marksman' ? 105 : 120;
    ctx.allies.push({
      id,
      callsign: ALLY_CALLSIGNS[i % ALLY_CALLSIGNS.length],
      archetype: arch,
      slotIndex: i,
      root: model.root,
      visorMat: model.visorMat,
      leftLeg: model.leftLeg,
      rightLeg: model.rightLeg,
      leftShin: model.leftShin,
      rightShin: model.rightShin,
      upperBodyPivot: model.upperBodyPivot,
      headPivot: model.headPivot,
      weaponPivot: model.weaponPivot,
      weaponMuzzleFlash: model.weaponMuzzleFlash,
      fireRecoilTimer: 0,
      muzzleFlashTimer: 0,
      telegraphLaser: model.telegraphLaser,
      x: sx,
      y: ctx.arena.playerSpawn.y,
      z: sz,
      yaw: ctx.arena.playerSpawn.yaw,
      hp: maxHp,
      maxHp,
      alive: true,
      koTimer: 0,
      hitFlashTimer: 0,
      flinchTimer: 0,
      respawnTimer: 0,
      fireCooldown: 0.7 + i * 0.25,
      walkPhase: i * 1.3,
      state: 'follow',
    });
  }
}

export function clearAllies(
  ctx: Pick<AllyDirectorContext, 'allies' | 'scene' | 'disposeObject3D'>
): void {
  if (!ctx.allies) return;
  for (const a of ctx.allies) {
    ctx.scene.remove(a.root);
    ctx.disposeObject3D(a.root);
  }
  ctx.allies.length = 0;
}

/** Applies hostile fire damage to an allied squadmate bot. */
export function damageAlly(
  ctx: AllyDirectorContext,
  ally: AllyActor,
  amount: number,
  attackerCallsign = 'KARA-1'
): void {
  if (!ally.alive) return;
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) {
    return;
  }

  ally.hp -= amount;
  ally.hitFlashTimer = 0.12;
  ally.flinchTimer = 0.18;
  ctx.spawnParticles(ally.x, ally.y + 1.25, ally.z, 5, 0x38bdf8, 3.8);

  if (ally.hp <= 0) {
    ally.hp = 0;
    ally.alive = false;
    ally.koTimer = 0.42;
    ally.telegraphLaser.visible = false;
    if (ctx.mode === 'raid_6v6') {
      ally.respawnTimer = 6.0;
    }

    ctx.killFeed.unshift({
      id: ctx.killFeedSeq++,
      killer: attackerCallsign,
      victim: ally.callsign,
      weaponKey: 'WPN_AK38_NAME',
      headshot: false,
      isPlayerKiller: false,
      timestamp: performance.now(),
    });
    if (ctx.killFeed.length > 5) ctx.killFeed.pop();
    ctx.pushHudSnapshot();
  }
}

/**
 * Resolves allied bot damage against a hostile actor without skewing the player's
 * personal eliminations, headshots, or accuracy counters.
 */
function applyAllyDamageToEnemy(
  ctx: AllyDirectorContext,
  ally: AllyActor,
  enemy: EnemyActor,
  dmg: number
): void {
  if (!enemy.alive) return;
  enemy.hp -= dmg;
  enemy.hitFlashTimer = 0.1;
  enemy.flinchTimer = 0.16;
  enemy.flinchPitch = -0.18;
  enemy.flinchRoll = (Math.random() - 0.5) * 0.2;
  enemy.alertLevel = 1;
  ctx.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, 5, 0xf59e0b, 4.2);

  if (enemy.hp <= 0) {
    enemy.hp = 0;
    enemy.alive = false;
    enemy.koTimer = 0.42;
    enemy.koFallAngle = (Math.random() - 0.5) * 0.55;
    enemy.telegraphLaser.visible = false;
    enemy.plantProgress = 0;
    enemy.defuseProgress = 0;

    if (ctx.mode === 'raid_6v6') {
      enemy.respawnTimer = 5.5;
      ctx.playerScore++;
      if (ctx.playerScore >= GAME_MODES.raid_6v6.targetScore) {
        ctx.triggerMatchEnd(true);
      }
    }

    ctx.killFeed.unshift({
      id: ctx.killFeedSeq++,
      killer: ally.callsign,
      victim: enemy.callsign,
      weaponKey: ally.archetype === 'marksman' ? 'WPN_BORA338_NAME' : 'WPN_MPT76X_NAME',
      headshot: false,
      isPlayerKiller: false,
      timestamp: performance.now(),
    });
    if (ctx.killFeed.length > 5) ctx.killFeed.pop();

    // Transfer objective carrier role if an ally drops the hostile carrier pre-plant
    if (ctx.mode === 'otuken_5v5' && enemy.isObjectiveCarrier && !ctx.bombPlanted) {
      enemy.isObjectiveCarrier = false;
      const successor = ctx.enemies.find((other) => other.alive);
      if (successor) {
        successor.isObjectiveCarrier = true;
        successor.targetSiteType = enemy.targetSiteType;
      }
    }

    if (ctx.mode === 'otuken_5v5') {
      const aliveCount = ctx.enemies.filter((e) => e.alive).length;
      if (aliveCount === 0 && (!ctx.bombPlanted || ctx.bombPlantedByPlayer)) {
        ctx.finishOtukenRound(true, ctx.bombPlanted);
      }
    }
    ctx.pushHudSnapshot();
  }
}

/** Per-frame update for allied Neo-Göktürk squadmates: formation, cover, LOS firing, and respawn. */
export function updateAllies(ctx: AllyDirectorContext, dt: number): void {
  if (!ctx.arena || !ctx.allies || ctx.allies.length === 0) return;

  const nowSec = performance.now() * 0.001;
  // Freeze allies during Otuken 5v5 buy and round-over beats (keep subtle idle breathing!)
  if (ctx.mode === 'otuken_5v5' && (ctx.roundPhase === 'buy' || ctx.roundPhase === 'end')) {
    for (const a of ctx.allies) {
      if (a.weaponMuzzleFlash) a.weaponMuzzleFlash.visible = false;
      const idlePose = computeCombatantRigPose({
        walkPhase: a.walkPhase,
        moveBlend: 0,
        aimBlend: 0.15,
        crouchBlend: 0,
        timeSec: nowSec + a.slotIndex * 0.7,
        fireRecoil: 0,
        flinchAmount: 0,
        flinchPitch: 0,
        flinchRoll: 0,
      });
      a.leftLeg.rotation.x = idlePose.leftHipX;
      a.rightLeg.rotation.x = idlePose.rightHipX;
      if (a.leftShin) a.leftShin.rotation.x = idlePose.leftKneeX;
      if (a.rightShin) a.rightShin.rotation.x = idlePose.rightKneeX;
      if (a.upperBodyPivot) {
        a.upperBodyPivot.position.y = 0.78 + idlePose.upperBodyY;
        a.upperBodyPivot.rotation.set(idlePose.upperBodyPitch, idlePose.upperBodyYaw, idlePose.upperBodyRoll);
      }
      if (a.headPivot) a.headPivot.rotation.set(idlePose.headPitch, idlePose.headYaw, 0);
      if (a.weaponPivot) {
        a.weaponPivot.rotation.set(idlePose.weaponPitch, idlePose.weaponYaw, 0);
        a.weaponPivot.position.set(0, 0.42 + idlePose.weaponOffsetY, 0.08 + idlePose.weaponOffsetZ);
      }
    }
    return;
  }

  const diff = getBotDifficultyProfile(ctx.botDifficulty);
  const bound = ctx.arena.arenaBound - 1.2;

  for (const a of ctx.allies) {
    if (!a.alive) {
      if (a.koTimer > 0) {
        a.koTimer = Math.max(0, a.koTimer - dt);
        const fallT = 1 - a.koTimer / 0.42;
        a.root.rotation.x = -fallT * (Math.PI * 0.46);
        a.root.position.y = Math.max(0.12, a.y - fallT * 0.16);
      } else {
        a.root.visible = false;
      }
      if (ctx.mode === 'raid_6v6' && a.respawnTimer > 0) {
        a.respawnTimer -= dt;
        if (a.respawnTimer <= 0) {
          const slot = computeAllyFormationSlot(ctx.px, ctx.pz, ctx.yaw, a.slotIndex);
          const rx = THREE.MathUtils.clamp(slot.x, -bound, bound);
          const rz = THREE.MathUtils.clamp(slot.z, -bound, bound);
          a.x = ctx.collidesPoint(rx, rz, 0.55, ctx.py) ? ctx.arena.playerSpawn.x : rx;
          a.z = ctx.collidesPoint(rx, rz, 0.55, ctx.py) ? ctx.arena.playerSpawn.z : rz;
          a.y = ctx.arena.playerSpawn.y;
          a.hp = a.maxHp;
          a.alive = true;
          a.root.visible = true;
          a.root.rotation.set(0, ctx.yaw, 0);
          a.root.position.set(a.x, a.y, a.z);
          a.fireCooldown = 0.7;
          a.state = 'follow';
        }
      }
      continue;
    }

    const prevX = a.x;
    const prevZ = a.z;
    if (a.fireRecoilTimer && a.fireRecoilTimer > 0) {
      a.fireRecoilTimer = Math.max(0, a.fireRecoilTimer - dt);
    }
    if (a.muzzleFlashTimer && a.muzzleFlashTimer > 0) {
      a.muzzleFlashTimer = Math.max(0, a.muzzleFlashTimer - dt);
    }
    if (a.weaponMuzzleFlash) {
      a.weaponMuzzleFlash.visible = (a.muzzleFlashTimer ?? 0) > 0;
      if (a.weaponMuzzleFlash.visible) {
        a.weaponMuzzleFlash.rotation.z += dt * 35;
      }
    }

    // Visor hit-flash feedback
    if (a.hitFlashTimer > 0) {
      a.hitFlashTimer = Math.max(0, a.hitFlashTimer - dt);
      a.visorMat.emissive.setHex(0xffffff);
      a.visorMat.emissiveIntensity = 4.0;
    } else {
      a.visorMat.emissive.setHex(0x2dd4bf);
      a.visorMat.emissiveIntensity = 2.8;
    }

    // Acquire closest visible living enemy outside volumetric smoke
    const maxRange = a.archetype === 'marksman' ? 46 : 34;
    let targetEnemy: EnemyActor | null = null;
    let targetDist = Infinity;

    for (const e of ctx.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - a.x, e.z - a.z);
      if (d > maxRange || d >= targetDist) continue;

      const inSmoke = ctx.activeSmokes.some(
        (s) =>
          s.cutoutTimer <= 0 &&
          Math.hypot(e.x - s.x, e.z - s.z) < s.radius &&
          Math.abs(e.y - (s.y ?? 0)) <= 2.6
      );
      if (inSmoke) continue;

      const clearLos =
        !ctx.hasLineOfSight ||
        ctx.hasLineOfSight(a.x, a.z, e.x, e.z, d, a.y + 1.4, e.y + 1.35);
      if (clearLos) {
        targetEnemy = e;
        targetDist = d;
      }
    }

    // Movement helper with axis-sliding obstacle avoidance
    const moveTowards = (tx: number, tz: number, speed: number, stopRadius: number): void => {
      const mdx = tx - a.x;
      const mdz = tz - a.z;
      const mlen = Math.hypot(mdx, mdz);
      if (mlen <= stopRadius) {
        a.leftLeg.rotation.x = 0;
        a.rightLeg.rotation.x = 0;
        return;
      }
      const step = speed * dt;
      const dirX = mdx / mlen;
      const dirZ = mdz / mlen;

      const tryStep = (sx: number, sz: number): boolean => {
        const nx = THREE.MathUtils.clamp(a.x + sx, -bound, bound);
        const nz = THREE.MathUtils.clamp(a.z + sz, -bound, bound);
        if (!ctx.collidesPoint(nx, nz, 0.5, a.y)) {
          a.x = nx;
          a.z = nz;
          a.walkPhase += step * 2.5;
          a.leftLeg.rotation.x = Math.sin(a.walkPhase) * 0.48;
          a.rightLeg.rotation.x = -Math.sin(a.walkPhase) * 0.48;
          if (!targetEnemy) {
            a.yaw = Math.atan2(sx, sz);
          }
          return true;
        }
        return false;
      };

      if (tryStep(dirX * step, dirZ * step)) return;
      if (Math.abs(dirX) > 0.15 && tryStep(Math.sign(dirX) * step * 0.85, 0)) return;
      if (Math.abs(dirZ) > 0.15 && tryStep(0, Math.sign(dirZ) * step * 0.85)) return;
      const perpX = -dirZ * step * 0.8;
      const perpZ = dirX * step * 0.8;
      if (!tryStep(perpX, perpZ)) {
        tryStep(-perpX, -perpZ);
      }
    };

    a.fireCooldown = Math.max(0, a.fireCooldown - dt);

    if (targetEnemy) {
      a.state = 'engage';
      a.yaw = Math.atan2(targetEnemy.x - a.x, targetEnemy.z - a.z);

      // Hold comfortable mid-range engagement band (strafe/advance if too far)
      const preferredDist = a.archetype === 'marksman' ? 18 : 11;
      if (targetDist > preferredDist + 4) {
        moveTowards(targetEnemy.x, targetEnemy.z, 3.6, preferredDist);
      } else {
        a.leftLeg.rotation.x = 0;
        a.rightLeg.rotation.x = 0;
      }

      if (a.fireCooldown <= 0) {
        a.fireCooldown = a.archetype === 'marksman' ? 1.05 : 0.44;
        a.fireRecoilTimer = 0.14;
        a.muzzleFlashTimer = 0.055;
        if (a.weaponMuzzleFlash) {
          a.weaponMuzzleFlash.visible = true;
          a.weaponMuzzleFlash.rotation.z = Math.random() * Math.PI * 2;
        }
        const baseAcc = a.archetype === 'marksman' ? 0.56 : 0.46;
        const hitChance = Math.min(0.85, computeHitChance(baseAcc, targetDist, maxRange) * diff.allyAccuracyMult);
        const dmg = a.archetype === 'marksman' ? 28 : 14;

        _v1.set(a.x, a.y + 1.32, a.z);
        _v2.set(
          targetEnemy.x + (Math.random() - 0.5) * 0.35,
          targetEnemy.y + 1.25 + (Math.random() - 0.5) * 0.25,
          targetEnemy.z + (Math.random() - 0.5) * 0.35
        );
        ctx.spawnTracer(_v1, _v2, 0x2dd4bf);
        ctx.audio.playSpatialGunshot(
          a.archetype === 'marksman' ? 'bora338' : 'mpt76x',
          false,
          a.x - ctx.px,
          a.z - ctx.pz,
          ctx.yaw,
          a.y + 1.3 - (ctx.py + 1.35)
        );
        if (Math.random() < hitChance) {
          applyAllyDamageToEnemy(ctx, a, targetEnemy, dmg);
        }
      }
    } else {
      a.state = 'follow';
      // Push planted Data Core in 5v5 or maintain tactical flank formation near the player
      if (ctx.mode === 'otuken_5v5' && ctx.bombPlanted && Math.hypot(ctx.bombX - a.x, ctx.bombZ - a.z) > 6.5) {
        moveTowards(ctx.bombX + (a.slotIndex === 0 ? -2.2 : 2.2), ctx.bombZ, 3.9, 3.5);
      } else {
        const slot = computeAllyFormationSlot(ctx.px, ctx.pz, ctx.yaw, a.slotIndex);
        const distToSlot = Math.hypot(slot.x - a.x, slot.z - a.z);
        if (distToSlot > 2.4) {
          moveTowards(slot.x, slot.z, distToSlot > 10 ? 4.8 : 3.8, 1.8);
        } else {
          a.leftLeg.rotation.x = 0;
          a.rightLeg.rotation.x = 0;
          a.yaw = THREE.MathUtils.damp(a.yaw, ctx.yaw + Math.PI, 4, dt);
        }
      }
    }

    // Track ground / ramp height smoothly
    const floorY = computeAllyFloorY(ctx.arena, a.x, a.z, a.y);
    if (floorY > a.y) {
      a.y = Math.min(floorY, a.y + 6.5 * dt);
    } else if (a.y > floorY) {
      a.y = Math.max(floorY, a.y - 9.5 * dt);
    }

    let flinchAmount = 0;
    if (a.flinchTimer > 0) {
      a.flinchTimer = Math.max(0, a.flinchTimer - dt);
      flinchAmount = a.flinchTimer / 0.18;
    }

    const frameMoved = Math.hypot(a.x - prevX, a.z - prevZ);
    const moveBlend = THREE.MathUtils.clamp(frameMoved / Math.max(0.001, 3.8 * dt), 0, 1.15);
    const aimBlend = a.state === 'engage' ? 1.0 : 0.18;
    const fireRecoil = THREE.MathUtils.clamp((a.fireRecoilTimer ?? 0) / 0.14, 0, 1);

    const pose = computeCombatantRigPose({
      walkPhase: a.walkPhase,
      moveBlend,
      aimBlend,
      crouchBlend: 0,
      timeSec: nowSec + a.slotIndex * 0.9,
      fireRecoil,
      flinchAmount,
      flinchPitch: -0.2,
      flinchRoll: 0.08,
    });

    a.leftLeg.rotation.x = THREE.MathUtils.damp(a.leftLeg.rotation.x, pose.leftHipX, 16, dt);
    a.rightLeg.rotation.x = THREE.MathUtils.damp(a.rightLeg.rotation.x, pose.rightHipX, 16, dt);
    if (a.leftShin) a.leftShin.rotation.x = THREE.MathUtils.damp(a.leftShin.rotation.x, pose.leftKneeX, 16, dt);
    if (a.rightShin) a.rightShin.rotation.x = THREE.MathUtils.damp(a.rightShin.rotation.x, pose.rightKneeX, 16, dt);
    if (a.upperBodyPivot) {
      a.upperBodyPivot.position.y = THREE.MathUtils.damp(a.upperBodyPivot.position.y, 0.78 + pose.upperBodyY, 14, dt);
      a.upperBodyPivot.rotation.x = THREE.MathUtils.damp(a.upperBodyPivot.rotation.x, pose.upperBodyPitch, 14, dt);
      a.upperBodyPivot.rotation.y = THREE.MathUtils.damp(a.upperBodyPivot.rotation.y, pose.upperBodyYaw, 14, dt);
      a.upperBodyPivot.rotation.z = THREE.MathUtils.damp(a.upperBodyPivot.rotation.z, pose.upperBodyRoll, 14, dt);
    }
    if (a.headPivot) {
      a.headPivot.rotation.x = THREE.MathUtils.damp(a.headPivot.rotation.x, pose.headPitch, 14, dt);
      a.headPivot.rotation.y = THREE.MathUtils.damp(a.headPivot.rotation.y, pose.headYaw, 14, dt);
    }
    if (a.weaponPivot) {
      a.weaponPivot.rotation.x = THREE.MathUtils.damp(a.weaponPivot.rotation.x, pose.weaponPitch, 16, dt);
      a.weaponPivot.rotation.y = THREE.MathUtils.damp(a.weaponPivot.rotation.y, pose.weaponYaw, 16, dt);
      a.weaponPivot.position.y = THREE.MathUtils.damp(a.weaponPivot.position.y, 0.42 + pose.weaponOffsetY, 16, dt);
      a.weaponPivot.position.z = THREE.MathUtils.damp(a.weaponPivot.position.z, 0.08 + pose.weaponOffsetZ, 16, dt);
    }

    a.root.rotation.x = THREE.MathUtils.damp(a.root.rotation.x, -0.08 * flinchAmount, 14, dt);
    a.root.position.set(a.x, a.y, a.z);
    a.root.rotation.y = a.yaw;
  }
}
