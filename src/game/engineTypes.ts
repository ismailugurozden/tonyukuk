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
import type {
  EnemyArchetype,
  GamePhase,
  HudSnapshot,
  MatchStatsSnapshot,
} from './types';

/** Runtime wrapper around a hazard barrel: visual group + heat uniform + spark cadence. */
export interface HazardBarrelRuntime {
  state: HazardBarrelState;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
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
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  weaponPivot: THREE.Group;
  telegraphLaser: THREE.Mesh;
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
    | 'planting';
  stateTimer: number;
  /** 0..1 hold progress for the hostiles' Objective plant on their attacking rounds. */
  plantProgress: number;
  /**
   * Set on exactly one hostile when the round starts with the hostiles attacking.
   * A spawn-time flag rather than a per-frame "who is closest" race keeps the carrier
   * stable, so the squad does not swap the objective between two runners mid-approach.
   */
  isObjectiveCarrier: boolean;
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
}

export interface ActiveProjectile {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  headshotMult: number;
  life: number;
  fromPlayer: boolean;
  mesh: THREE.Mesh;
}

export interface ActiveSmoke {
  group: THREE.Group;
  mat: VolumetricSmokeHandle;
  x: number;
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
