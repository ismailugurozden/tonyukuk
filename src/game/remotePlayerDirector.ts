import * as THREE from 'three/webgpu';
import { buildOperatorModel, type OperatorModelRig } from './models';
import { computeCombatantRigPose } from './rigAnimations';
import type { MaterialLibrary } from './textures';
import type { LobbyTeam, RemotePlayerState } from './multiplayerProtocol';

interface RemoteActorSlot {
  id: string;
  callsign: string;
  team: LobbyTeam;
  isFriendly: boolean;
  rig: OperatorModelRig;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  currentX: number;
  currentY: number;
  currentZ: number;
  currentYaw: number;
  moveBlend: number;
  aimBlend: number;
  crouchBlend: number;
  walkPhase: number;
  alive: boolean;
  koTimer: number;
  lastFireSeq: number;
  fireRecoilTimer: number;
  muzzleFlashTimer: number;
}

/**
 * Manages live 3D articulated rigs for remote human players in public online matches.
 * Reuses the Phase 1 Neo-Göktürk OperatorModelRig (two-bone legs, upper-body lean,
 * shouldered aim, and 3rd-person muzzle flash) and exposes opposing player hitboxes
 * so the local player can shoot real opponents and send claims to the authoritative server.
 */
export class RemotePlayerDirector {
  private actors = new Map<string, RemoteActorSlot>();
  private scene: THREE.Scene;
  private mats: MaterialLibrary;
  private localClientId: string | null = null;
  private localTeam: LobbyTeam = 'fedai';

  constructor(scene: THREE.Scene, mats: MaterialLibrary) {
    this.scene = scene;
    this.mats = mats;
  }

  setLocalIdentity(clientId: string | null, team: LobbyTeam): void {
    this.localClientId = clientId;
    this.localTeam = team;
  }

  syncRoster(players: RemotePlayerState[]): void {
    const activeIds = new Set<string>();

    for (const p of players) {
      if (this.localClientId && p.id === this.localClientId) continue;
      activeIds.add(p.id);

      const isFriendly = p.team === this.localTeam;
      let slot = this.actors.get(p.id);
      if (!slot || slot.isFriendly !== isFriendly) {
        if (slot) {
          this.removeSlot(slot);
        }
        slot = this.createSlot(p, isFriendly);
        this.actors.set(p.id, slot);
      }

      slot.callsign = p.callsign;
      slot.targetX = p.x;
      slot.targetY = p.y;
      slot.targetZ = p.z;
      slot.targetYaw = p.yaw;
      slot.moveBlend = p.moveBlend;
      slot.aimBlend = p.aimBlend;
      slot.crouchBlend = p.crouchBlend;
      slot.alive = p.alive;
      if (p.fireSeq > slot.lastFireSeq) {
        slot.lastFireSeq = p.fireSeq;
        slot.fireRecoilTimer = 0.14;
        slot.muzzleFlashTimer = 0.055;
      }
    }

    for (const [id, slot] of this.actors.entries()) {
      if (!activeIds.has(id)) {
        this.removeSlot(slot);
        this.actors.delete(id);
      }
    }
  }

  triggerFireVisual(shooterId: string): void {
    const slot = this.actors.get(shooterId);
    if (!slot || !slot.alive) return;
    slot.fireRecoilTimer = 0.15;
    slot.muzzleFlashTimer = 0.06;
  }

  getHostileHitMeshes(): THREE.Object3D[] {
    const meshes: THREE.Object3D[] = [];
    for (const slot of this.actors.values()) {
      if (!slot.alive || slot.isFriendly) continue;
      meshes.push(slot.rig.headMesh, slot.rig.bodyMesh);
    }
    return meshes;
  }

  getRemoteCount(): number {
    return this.actors.size;
  }

  update(dt: number, nowSec: number): void {
    for (const slot of this.actors.values()) {
      slot.currentX = THREE.MathUtils.damp(slot.currentX, slot.targetX, 14, dt);
      slot.currentY = THREE.MathUtils.damp(slot.currentY, slot.targetY, 14, dt);
      slot.currentZ = THREE.MathUtils.damp(slot.currentZ, slot.targetZ, 14, dt);

      // Shortest-arc angular interpolation for smooth 360° turning
      const yawDiff = Math.atan2(
        Math.sin(slot.targetYaw - slot.currentYaw),
        Math.cos(slot.targetYaw - slot.currentYaw)
      );
      slot.currentYaw += yawDiff * Math.min(1, dt * 14);

      if (!slot.alive) {
        slot.koTimer = Math.min(0.45, slot.koTimer + dt);
        const k = slot.koTimer / 0.45;
        slot.rig.root.position.set(slot.currentX, slot.currentY, slot.currentZ);
        slot.rig.root.rotation.set(-k * (Math.PI * 0.48), slot.currentYaw, 0);
        if (slot.rig.weaponMuzzleFlash) slot.rig.weaponMuzzleFlash.visible = false;
        continue;
      }

      slot.koTimer = 0;
      if (slot.moveBlend > 0.08) {
        slot.walkPhase += dt * (4.5 + slot.moveBlend * 5.2);
      }
      if (slot.fireRecoilTimer > 0) slot.fireRecoilTimer = Math.max(0, slot.fireRecoilTimer - dt);
      if (slot.muzzleFlashTimer > 0) slot.muzzleFlashTimer = Math.max(0, slot.muzzleFlashTimer - dt);

      if (slot.rig.weaponMuzzleFlash) {
        slot.rig.weaponMuzzleFlash.visible = slot.muzzleFlashTimer > 0;
        if (slot.muzzleFlashTimer > 0) {
          slot.rig.weaponMuzzleFlash.rotation.z += dt * 42;
        }
      }

      const pose = computeCombatantRigPose({
        walkPhase: slot.walkPhase,
        moveBlend: slot.moveBlend,
        aimBlend: slot.aimBlend,
        crouchBlend: slot.crouchBlend,
        timeSec: nowSec,
        fireRecoil: Math.min(1, slot.fireRecoilTimer / 0.14),
        flinchAmount: 0,
        flinchPitch: 0,
        flinchRoll: 0,
      });

      slot.rig.leftLeg.rotation.x = THREE.MathUtils.damp(slot.rig.leftLeg.rotation.x, pose.leftHipX, 16, dt);
      slot.rig.rightLeg.rotation.x = THREE.MathUtils.damp(slot.rig.rightLeg.rotation.x, pose.rightHipX, 16, dt);
      slot.rig.leftShin.rotation.x = THREE.MathUtils.damp(slot.rig.leftShin.rotation.x, pose.leftKneeX, 16, dt);
      slot.rig.rightShin.rotation.x = THREE.MathUtils.damp(slot.rig.rightShin.rotation.x, pose.rightKneeX, 16, dt);
      slot.rig.upperBodyPivot.position.y = THREE.MathUtils.damp(
        slot.rig.upperBodyPivot.position.y,
        0.78 + pose.upperBodyY,
        14,
        dt
      );
      slot.rig.upperBodyPivot.rotation.set(pose.upperBodyPitch, pose.upperBodyYaw, pose.upperBodyRoll);
      slot.rig.headPivot.rotation.set(pose.headPitch, pose.headYaw, 0);
      slot.rig.weaponPivot.rotation.set(pose.weaponPitch, pose.weaponYaw, 0);
      slot.rig.weaponPivot.position.set(0, 0.42 + pose.weaponOffsetY, 0.08 + pose.weaponOffsetZ);

      slot.rig.root.position.set(slot.currentX, slot.currentY, slot.currentZ);
      slot.rig.root.rotation.set(0, slot.currentYaw, 0);
      slot.rig.root.scale.set(1, 1 - slot.crouchBlend * 0.1, 1);
    }
  }

  clear(): void {
    for (const slot of this.actors.values()) {
      this.removeSlot(slot);
    }
    this.actors.clear();
  }

  private createSlot(p: RemotePlayerState, isFriendly: boolean): RemoteActorSlot {
    const rig = buildOperatorModel('breacher', `remote-${p.id}`, this.mats, isFriendly ? 'fedai' : 'hostile');
    rig.telegraphLaser.visible = false;

    // Tag opposing human players for raycast hit reporting; strip hit tags on teammates
    rig.root.traverse((obj) => {
      delete obj.userData.entityId;
      delete obj.userData.enemyId;
    });
    if (!isFriendly) {
      rig.headMesh.userData.remotePlayerId = p.id;
      rig.headMesh.userData.hitPart = 'head';
      rig.bodyMesh.userData.remotePlayerId = p.id;
      rig.bodyMesh.userData.hitPart = 'body';
    } else {
      delete rig.headMesh.userData.hitPart;
      delete rig.bodyMesh.userData.hitPart;
    }

    rig.root.position.set(p.x, p.y, p.z);
    rig.root.rotation.y = p.yaw;
    this.scene.add(rig.root);

    return {
      id: p.id,
      callsign: p.callsign,
      team: p.team,
      isFriendly,
      rig,
      targetX: p.x,
      targetY: p.y,
      targetZ: p.z,
      targetYaw: p.yaw,
      currentX: p.x,
      currentY: p.y,
      currentZ: p.z,
      currentYaw: p.yaw,
      moveBlend: p.moveBlend,
      aimBlend: p.aimBlend,
      crouchBlend: p.crouchBlend,
      walkPhase: 0,
      alive: p.alive,
      koTimer: 0,
      lastFireSeq: p.fireSeq,
      fireRecoilTimer: 0,
      muzzleFlashTimer: 0,
    };
  }

  private removeSlot(slot: RemoteActorSlot): void {
    this.scene.remove(slot.rig.root);
    slot.rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry?.dispose();
      }
    });
    slot.rig.visorMat?.dispose();
  }
}
