/**
 * Shared runtime type declarations for the Sentinels engine.
 *
 * Type-only module: every consumer must use `import type` so this file contributes
 * nothing to the runtime bundle and cannot participate in an import cycle.
 */
import type * as THREE from 'three/webgpu';
import type { MeshPhysicalNodeMaterial } from 'three/webgpu';
import type { VolumetricSmokeHandle } from './models';
import type { HazardBarrelState } from './tacticalEnvironment';
import type { ColliderBox } from './maps';
import type {
  EnemyArchetype,
  GamePhase,
  HudSnapshot,
  MatchStatsSnapshot,
  WeaponId,
} from './types';

/** Runtime wrapper around a hazard barrel: visual group + collider + heat uniform + spark cadence. */
export interface HazardBarrelRuntime {
  state: HazardBarrelState;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  collider: ColliderBox;
  uHeat: { value: number };
  sparkTimer: number;
}

/** Full enemy actor state machine record (AI brain + rig references). */
export interface EnemyActor {
  id: string;
  callsign: string;
  archetype: EnemyArchetype;
  root: THREE.Group;
  headMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  visorMat: MeshPhysicalNodeMaterial;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftShin?: THREE.Object3D;
  rightShin?: THREE.Object3D;
  upperBodyPivot?: THREE.Group;
  headPivot?: THREE.Group;
  weaponPivot: THREE.Group;
  weaponMuzzleFlash?: THREE.Mesh;
  telegraphLaser: THREE.Mesh;
  heavyShieldMesh?: THREE.Group;
  heavyShieldHitMesh?: THREE.Mesh;
  heavyShieldHp?: number;
  heavyShieldBroken?: boolean;
  fireRecoilTimer?: number;
  muzzleFlashTimer?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  koTimer: number; // 0.4s KO topple transition
  hitFlashTimer: number;
  stunTimer: number;
  state:
    | 'patrol'
    | 'investigate'
    | 'taking_cover'
    | 'in_cover'
    | 'telegraph'
    | 'firing'
    | 'flank'
    | 'planting'
    | 'defusing';
  stateTimer: number;
  /** 0..1 hold progress for the hostiles' Objective plant on their attacking rounds. */
  plantProgress: number;
  /** 0..1 hold progress for a hostile defusing a player-planted Data Core. */
  defuseProgress?: number;
  /** Accumulated seconds a planting carrier has been blocked while approaching its chosen site. */
  blockedTimer?: number;
  /**
   * Set on exactly one hostile when the round starts with the hostiles attacking.
   * A spawn-time flag rather than a per-frame "who is closest" race keeps the carrier
   * stable, so the squad does not swap the objective between two runners mid-approach.
   */
  isObjectiveCarrier: boolean;
  /** Chosen bombsite ('site_a' or 'site_b') for the objective carrier's plant run. */
  targetSiteType?: 'site_a' | 'site_b';
  burstRemaining: number;
  fireCooldown: number;
  patrolTargetX: number;
  patrolTargetZ: number;
  walkPhase: number;
  respawnTimer: number;
  alertLevel: number;
  coverX: number;
  coverZ: number;
  peekX: number;
  peekZ: number;
  hasCover: boolean;
  coverTimer: number;
  postureY: number;
  investigateX: number;
  investigateZ: number;
  flinchTimer?: number;
  flinchPitch?: number;
  flinchRoll?: number;
  koFallAngle?: number;
}

/** Allied tactical Fedai squadmate bot record. */
export interface AllyActor {
  id: string;
  callsign: string;
  archetype: EnemyArchetype;
  slotIndex: number;
  root: THREE.Group;
  visorMat: MeshPhysicalNodeMaterial;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftShin?: THREE.Object3D;
  rightShin?: THREE.Object3D;
  upperBodyPivot?: THREE.Group;
  headPivot?: THREE.Group;
  weaponPivot?: THREE.Group;
  weaponMuzzleFlash?: THREE.Mesh;
  telegraphLaser: THREE.Mesh;
  fireRecoilTimer?: number;
  muzzleFlashTimer?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  koTimer: number;
  hitFlashTimer: number;
  flinchTimer: number;
  respawnTimer: number;
  fireCooldown: number;
  walkPhase: number;
  state: 'follow' | 'engage';
}

export interface ActiveEnemyGrenade {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  beepAcc: number;
  bounces: number;
  mesh: THREE.Group;
  beaconMat: THREE.MeshBasicNodeMaterial;
}

export interface ActiveProjectile {
  active: boolean;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  headshotMult: number;
  life: number;
  fromPlayer: boolean;
  weaponId: WeaponId;
  remainingWallbangs: number;
  countAsShotHit?: boolean;
  mesh: THREE.Mesh;
}

export interface ActiveSmoke {
  group: THREE.Group;
  mat: VolumetricSmokeHandle;
  x: number;
  y?: number;
  z: number;
  radius: number;
  life: number;
  cutoutTimer: number; // 2.5s blast clearing hole
}

export interface ActiveTurret {
  root: THREE.Group;
  headPivot: THREE.Group;
  x: number;
  y: number;
  z: number;
  hp: number;
  life: number;
  fireCooldown: number;
}

export interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
}

export interface DebrisPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface ShellSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  life: number;
  bounced: boolean;
  floorY: number;
}

export type GraphicsQuality = 'ultra' | 'high' | 'balanced';

export interface GraphicsSettings {
  quality: GraphicsQuality;
  renderScale: number;
  volumetrics: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onPhaseChange: (phase: GamePhase) => void;
  onMatchEnd: (stats: MatchStatsSnapshot) => void;
  onBuyMenuToggle: (open: boolean) => void;
  /**
   * Fired when the GPU backend needed rebuilding. `recovered: false` means every retry
   * failed and rendering is parked — the page must be reloaded, which the player otherwise
   * has no way of knowing (the canvas simply freezes).
   */
  onDeviceLost?: (recovered: boolean) => void;
}
