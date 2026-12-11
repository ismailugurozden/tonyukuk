import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  cos,
  dot,
  float,
  fract,
  instancedBufferAttribute,
  mix,
  mod,
  mrt,
  normalView,
  output,
  pass,
  pow,
  screenUV,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { chromaticAberration } from 'three/addons/tsl/display/ChromaticAberrationNode.js';
import type { LocalizationKey } from '../localization/locales';
import {
  DEFAULT_LOADOUTS,
  WEAPONS,
  computeWeaponStats,
} from './weapons';
import { OPERATORS } from './operators';
import {
  BOMB_FUSE_SEC,
  BOMB_PLANT_SEC,
  GAME_MODES,
  HITSCAN_THRESHOLD_METERS,
  advanceHoldProgress,
  canPlayerDefuseBomb,
  computeProjectileBaseDamage,
  computeShotRecoil,
  evaluateEmpRing,
  evaluateHybridBallistics,
  getDefuseDuration,
  getUnlockedScorestreak,
  resolveRoundEconomy,
  selectSafeSpawn,
} from './rules';
import { createMaterialLibrary, type MaterialLibrary } from './textures';
import {
  buildOperatorModel,
  buildTurretModel,
  buildWeaponViewmodel,
  createVolumetricSmokeMaterial,
  type VolumetricSmokeHandle,
} from './models';
import {
  buildArena,
  type ArenaBuildResult,
  type ArenaSkyConfig,
  type ColliderBox,
} from './maps';
import { TacticalAudio } from './audio';
import {
  computeReloadPose,
  createBodycamState,
  stepBodycamRig,
  triggerBodycamShotImpulse,
  triggerLandingImpulse,
  type BodycamState,
} from './bodycam';
import {
  canEnemyPerceiveTarget,
  evaluateSoundStimulus,
  findBestCoverSpot,
  propagateSquadAlert,
  type SoundStimulusInput,
} from './tacticalAi';
import {
  computeDamageIndicatorAngle,
  computeInspectPose,
  computeNearMissFactor,
} from './combatFeedback';
import {
  createBreathHoldState,
  cycleFireMode,
  getFireModeModifiers,
  getShotHeatDelta,
  getSupportedFireModes,
  stepBarrelHeat,
  stepBreathHold,
  type BreathHoldState,
} from './fireControl';
import {
  computeSuppressionCutoffHz,
  createInactivePing,
  projectWorldPointToScreen,
  stepSuppression,
  type ActivePingState,
} from './tacticalPing';
import { computeWorldBearingDeg, evaluateMultiKill } from './tacticalCompass';
import {
  computeBlastFalloff,
  computeLaserSpreadMultiplier,
  evaluateBarrelDamage,
  type HazardBarrelState,
} from './tacticalEnvironment';
import type {
  ComputedWeaponStats,
  EnemyArchetype,
  FireMode,
  GameModeId,
  GamePhase,
  HudSnapshot,
  KillFeedEntry,
  MatchStatsSnapshot,
  OperatorId,
  RadarBlip,
  RoundEconomyState,
  RoundPhase,
  SurfaceMaterial,
  WallbangMaterial,
  WeaponId,
  WeaponLoadout,
} from './types';

interface HazardBarrelRuntime {
  state: HazardBarrelState;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  uHeat: { value: number };
  sparkTimer: number;
}

// Scratch vectors allocated once outside the 60Hz loop (zero GC)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _laserRail = new THREE.Vector3();
const _laserTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _decalNormal = new THREE.Vector3();
const _decalUp = new THREE.Vector3(0, 0, 1);
const _decalSpin = new THREE.Quaternion();
const _normalMat3 = new THREE.Matrix3();

interface EnemyActor {
  id: string;
  callsign: string;
  archetype: EnemyArchetype;
  root: THREE.Group;
  headMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  visorMat: THREE.MeshPhysicalNodeMaterial;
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
  state: 'patrol' | 'investigate' | 'taking_cover' | 'in_cover' | 'telegraph' | 'firing' | 'flank';
  stateTimer: number;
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

interface ActiveProjectile {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  headshotMult: number;
  life: number;
  fromPlayer: boolean;
  mesh: THREE.Mesh;
}

interface ActiveSmoke {
  group: THREE.Group;
  mat: VolumetricSmokeHandle;
  x: number;
  z: number;
  radius: number;
  life: number;
  cutoutTimer: number; // 2.5s blast clearing hole
}

interface ActiveTurret {
  root: THREE.Group;
  headPivot: THREE.Group;
  x: number;
  y: number;
  z: number;
  hp: number;
  life: number;
  fireCooldown: number;
}

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
}

interface DebrisPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ShellSlot {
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
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * TSL's `chromaticAberration()` addon builds a vec4 node at runtime, but @types/three
 * declares the addon class only against the untyped Node base (it predates the generic
 * Node<"vec4"> typings). This keeps the single unavoidable narrowing in one documented
 * place so the pipeline body stays fully type-checked and a future @types update only
 * needs this helper touched.
 */
function toVec4Node(node: ReturnType<typeof chromaticAberration>): THREE.Node<'vec4'> {
  return node as unknown as THREE.Node<'vec4'>;
}

export class SentinelsEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGPURenderer;
  private rendererReady = false;
  /** Set once the GPU device/context is lost; blocks rendering until recovery finishes. */
  private deviceLost = false;
  /** Guards against an unbounded device-lost -> recover -> device-lost loop. */
  private deviceRecoveryAttempts = 0;
  private readonly maxDeviceRecoveryAttempts = 2;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private mats: MaterialLibrary;
  private audio = new TacticalAudio();

  private arena: ArenaBuildResult | null = null;
  private sky!: SkyMesh;
  private currentSkyConfig: ArenaSkyConfig | null = null;
  private currentSunDir = new THREE.Vector3(0.4, 0.7, 0.5);
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private bounceLight!: THREE.DirectionalLight;
  private ambientDust!: THREE.InstancedMesh;
  private ambientDustMat!: THREE.SpriteNodeMaterial;
  private shellPool: ShellSlot[] = [];
  private shellMesh!: THREE.InstancedMesh;
  private decalMesh!: THREE.InstancedMesh;
  private decalCursor = 0;
  private readonly decalPoolSize = 64;
  private envTexture: THREE.Texture | null = null;
  private renderPipeline: THREE.RenderPipeline | null = null;
  private ppAoStrength = uniform(0.82);
  private ppBloomMix = uniform(1.0);
  private ppChromaticStrength = uniform(0.048);
  private ppVignetteStrength = uniform(0.58);
  private ppGrainTime = uniform(0);
  private ppGrainStrength = uniform(0.026);
  private ppWindTime = uniform(0);
  private ppPingHostile = uniform(0);
  private pingBeacon!: THREE.Mesh;
  private activePing: ActivePingState = createInactivePing();
  private suppression = 0;
  private dynamicChromaticKick = 0;
  private bodycam: BodycamState = createBodycamState();
  private frameLookDeltaYaw = 0;
  private frameLookDeltaPitch = 0;
  private graphicsSettings: GraphicsSettings = {
    quality: 'ultra',
    renderScale: 1.0,
    volumetrics: true,
  };
  private debrisPieces: DebrisPiece[] = [];
  private plankGeo = new THREE.BoxGeometry(0.42, 0.06, 0.14);
  private sharedGeos = new Set<THREE.BufferGeometry>();
  private cachedWeaponStats = new Map<WeaponId, ComputedWeaponStats>();
  private viewmodelFillLight!: THREE.PointLight;
  private muzzlePointLight!: THREE.PointLight;
  private flashlightSpot!: THREE.SpotLight;
  private flashlightTarget!: THREE.Object3D;
  private flashlightCone!: THREE.Mesh;
  private flashlightOn = false;
  private laserOn = false;
  private laserBeamMesh!: THREE.Mesh;
  private laserDotMesh!: THREE.Mesh;
  private laserBeamTime = uniform(0);
  private blastPointLight!: THREE.PointLight;
  private hazardBarrels: HazardBarrelRuntime[] = [];
  private laserTargetsScratch: THREE.Object3D[] = [];
  private laserHitsScratch: THREE.Intersection[] = [];

  // Player Viewmodel & TPP Avatar
  private weaponMount = new THREE.Group();
  private viewmodelObj: {
    root: THREE.Group;
    muzzleFlash: THREE.Mesh;
    laserBeam: THREE.Mesh | null;
    boltMesh: THREE.Mesh | null;
    boltBaseZ: number;
    chargingHandle: THREE.Mesh | null;
    chargingBaseZ: number;
    barrelHeatUniform: { value: number } | null;
  } | null = null;
  private tppAvatar: THREE.Group | null = null;
  private shieldMesh: THREE.Mesh | null = null;

  // Game configuration
  private phase: GamePhase = 'title';
  private mode: GameModeId = 'otuken_5v5';
  private operatorId: OperatorId = 'borte';
  private primaryWeaponId: WeaponId = 'mpt76x';
  private loadouts: Record<WeaponId, WeaponLoadout> = structuredClone(DEFAULT_LOADOUTS);

  // Player kinematic state
  private px = 0;
  private py = 0;
  private pz = 28;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private yaw = 0;
  private pitch = 0;
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private peekTilt = 0;
  private isCrouching = false;
  private crouchToggle = false;
  private slideTimer = 0;
  private slideCooldown = 0;
  private slideDirX = 0;
  private slideDirZ = -1;
  private walkDist = 0;
  private stepDistAcc = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private recoilKickZ = 0;
  private shotIndexInSpray = 0;
  private sprayResetTimer = 0;
  private cameraTrauma = 0;
  private hitstopTimer = 0;
  private cameraMode: 'fpp' | 'tpp' = 'fpp';
  private ziplineActive = false;
  private ziplineT = 0;
  private ziplineFrom = new THREE.Vector3();
  private ziplineTo = new THREE.Vector3();

  // Combat & vitality state
  private hp = 100;
  private maxHp = 100;
  private armor = 50;
  private maxArmor = 50;
  private activeSlot: 1 | 2 | 3 = 1;
  private ammoByWeapon: Record<WeaponId, { mag: number; reserve: number }> = {} as Record<
    WeaponId,
    { mag: number; reserve: number }
  >;
  private fireCooldown = 0;
  private reloading = false;
  private reloadTimer = 0;
  private reloadDuration = 2.0;
  private plateTimer = 0;
  private plateDuration = 1.4;
  private muzzleFlashTimer = 0;
  private hitmarkerType: 'none' | 'body' | 'head' | 'kill' = 'none';
  private hitmarkerTimer = 0;
  private damageFlash = 0;
  private flashBlind = 0;
  private kursadReloadBuffTimer = 0;
  private inspectTimer = 0;
  private readonly inspectDuration = 2.2;
  private lastDamageAttackerX = 0;
  private lastDamageAttackerZ = 0;
  private damageDirAlpha = 0;
  private heartbeatTimer = 0;
  private fireModeByWeapon: Partial<Record<WeaponId, FireMode>> = {};
  private burstRemaining = 0;
  private barrelHeat = 0;
  private boltBlowback = 0;
  private breathHold: BreathHoldState = createBreathHoldState();
  private multiKillStreak = 0;
  private timeSinceLastKill = 99;
  private multiKillTier: 'none' | 'double' | 'triple' | 'quad' | 'ace' = 'none';
  private multiKillTimer = 0;

  // Equipment & Ability
  private abilityState: 'ready' | 'active' | 'cooldown' = 'ready';
  private abilityTimer = 0;
  private uavTimer = 0;
  private shieldHp = 0;
  private smokesCount = 2;
  private flashesCount = 1;
  private platesCount = 2;
  private activeSmokes: ActiveSmoke[] = [];
  private activeTurret: ActiveTurret | null = null;

  // Mode state (MR12 / BR EMP / Raid Streaks / Altai Blackout)
  private economy: RoundEconomyState = {
    credits: 3400,
    consecutiveLosses: 0,
    playerRounds: 0,
    enemyRounds: 0,
    roundNumber: 1,
    hasDefuseKit: false,
    armorTier: 2,
  };
  private roundPhase: RoundPhase = 'buy';
  private phaseTimer = 10;
  private bombPlanted = false;
  private bombPlantedByPlayer = false;
  private plantProgress = 0;
  private bombX = 0;
  private bombZ = 0;
  private bombTimer = BOMB_FUSE_SEC;
  private bombBeepAcc = 0;
  private bombMesh: THREE.Group | null = null;
  private matchElapsed = 0;
  private score = 0;
  private playerScore = 0;
  private enemyScore = 0;
  private usedStreaks = new Set<string>();
  private empPhase = 1;
  private empSpecRadius = 1600;
  private empArenaRadius = 56;
  private empDmgAcc = 0;
  private damOpened = false;
  private powerOut = false;
  private powerTimer = 0;
  private extractProgress = 0;
  private bannerKey: LocalizationKey | null = null;
  private bannerTimer = 0;
  private buyMenuOpen = false;
  private defeatDelayTimer = 0;
  private pendingOutcome: 'victory' | 'defeat' | null = null;

  // Match stats
  private eliminations = 0;
  private roundElims = 0;
  private headshots = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private damageDealt = 0;
  private killFeed: KillFeedEntry[] = [];
  private killFeedSeq = 1;

  // Entities & Pooled VFX
  private enemies: EnemyActor[] = [];
  private raycaster = new THREE.Raycaster();
  private projectiles: ActiveProjectile[] = [];
  private particles: ParticleSlot[] = [];
  private particleMesh!: THREE.InstancedMesh;
  private tracerPool: Array<{
    line: THREE.Line;
    positions: Float32Array;
    mat: THREE.LineBasicNodeMaterial;
    active: boolean;
    life: number;
  }> = [];

  // Unified Input state
  private heldKeys = new Set<string>();
  private justPressed = new Set<string>();
  private mouseFireHeld = false;
  private mouseAdsHeld = false;
  private dragLookActive = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private pointerLocked = false;
  private flyoverAngle = 0;

  // Loop management
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = 0;
  private hudSyncAcc = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const w = Math.max(320, container.clientWidth || window.innerWidth);
    const h = Math.max(240, container.clientHeight || window.innerHeight);

    // Next-Gen WebGPURenderer (built-in Three.js WebGL2 fallback if WebGPU is unavailable)
    this.renderer = new THREE.WebGPURenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.configureRenderer(w, h);

    // Scene (Dynamic sky-based PMREM GI is baked per arena after async renderer.init)
    this.scene = new THREE.Scene();

    // Camera (far = 1800 so physical atmospheric SkyMesh dome never clips)
    this.camera = new THREE.PerspectiveCamera(75, w / h, 0.08, 1800);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // TSL Physical Atmospheric Sky Dome (SkyMesh for WebGPURenderer)
    this.sky = new SkyMesh();
    this.sky.scale.setScalar(1100);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Weapon Viewmodel mount + subtle close-range tactical fill light for dark interiors (Altai Vault)
    this.sharedGeos.add(this.plankGeo);
    this.weaponMount.position.set(0.22, -0.2, -0.4);
    this.camera.add(this.weaponMount);

    this.viewmodelFillLight = new THREE.PointLight(0xdcebff, 1.35, 2.2, 2);
    this.viewmodelFillLight.position.set(0.18, 0.12, -0.22);
    this.camera.add(this.viewmodelFillLight);

    // Zero-shadow dynamic muzzle flash light for dark corridors (Altai Vault / Silk Citadel arches)
    this.muzzlePointLight = new THREE.PointLight(0xffb74d, 0, 12, 2);
    this.muzzlePointLight.position.set(0.14, -0.06, -0.75);
    this.camera.add(this.muzzlePointLight);

    // Weapon-Mounted Tactical Flashlight ([L]) — Zero-shadow SpotLight + Pure TSL Volumetric Beam Cone
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, -0.04, -14);
    this.camera.add(this.flashlightTarget);

    this.flashlightSpot = new THREE.SpotLight(0xf2f7ff, 0, 38, 0.36, 0.65, 1.4);
    this.flashlightSpot.position.set(0.16, -0.1, -0.45);
    this.flashlightSpot.castShadow = false;
    this.flashlightSpot.target = this.flashlightTarget;
    this.camera.add(this.flashlightSpot);

    const coneGeo = new THREE.ConeGeometry(1.15, 7.2, 18, 1, true);
    coneGeo.translate(0, -3.6, 0);
    coneGeo.rotateX(Math.PI * 0.5);
    const coneMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const axialFade = pow(clamp(uv().y, 0.0, 1.0), 1.8).mul(
      smoothstep(0.0, 0.14, float(1.0).sub(uv().y))
    );
    const edgeSoft = pow(abs(dot(normalView, vec3(0.0, 0.0, 1.0))), 1.6);
    coneMat.colorNode = color(0xdcebff);
    coneMat.opacityNode = axialFade.mul(edgeSoft).mul(0.095);
    this.flashlightCone = new THREE.Mesh(coneGeo, coneMat);
    this.flashlightCone.position.set(0.16, -0.12, -0.58);
    this.flashlightCone.visible = false;
    this.camera.add(this.flashlightCone);

    // Weapon-Mounted Tactical Laser Sight ([N]) — Pure TSL Beam + Bloom Dot
    const laserGeo = new THREE.CylinderGeometry(0.0048, 0.0048, 1, 6, 1, true);
    laserGeo.rotateX(Math.PI * 0.5);
    laserGeo.translate(0, 0, 0.5);
    const laserMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const laserPulse = float(0.68).add(
      sin(this.laserBeamTime.mul(22.0).add(uv().y.mul(14.0))).mul(0.1)
    );
    laserMat.colorNode = color(0x28ff8c).mul(1.85);
    laserMat.opacityNode = laserPulse.mul(smoothstep(0.0, 0.04, uv().y));
    this.laserBeamMesh = new THREE.Mesh(laserGeo, laserMat);
    this.laserBeamMesh.visible = false;
    this.laserBeamMesh.frustumCulled = false;
    this.scene.add(this.laserBeamMesh);

    const laserDotGeo = new THREE.SphereGeometry(0.055, 8, 8);
    const laserDotMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    laserDotMat.colorNode = color(0x55ffaa).mul(2.8);
    laserDotMat.opacityNode = float(0.98);
    this.laserDotMesh = new THREE.Mesh(laserDotGeo, laserDotMat);
    this.laserDotMesh.visible = false;
    this.scene.add(this.laserDotMesh);

    // Zero-shadow transient blast shockwave flash light for explosive hazard barrels
    this.blastPointLight = new THREE.PointLight(0xff6b1a, 0, 24, 1.55);
    this.scene.add(this.blastPointLight);

    // Node Materials (triggers immediate repaint once photorealistic textures finish decoding)
    this.mats = createMaterialLibrary(this.isSoftwareGl ? 1 : 8, this.isSoftwareGl, () => {
      if (!this.disposed && this.rendererReady) {
        this.renderFrame();
      }
    });

    // Real-World Sun + Sky Hemisphere + Cool Back-Rim + Warm Ground GI Bounce Rig
    this.hemiLight = new THREE.HemisphereLight(0x8cc0ee, 0x6f583f, 0.92);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe2b8, 2.8);
    this.keyLight.position.set(28, 42, 22);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 4;
    this.keyLight.shadow.camera.far = 160;
    this.keyLight.shadow.camera.left = -52;
    this.keyLight.shadow.camera.right = 52;
    this.keyLight.shadow.camera.top = 52;
    this.keyLight.shadow.camera.bottom = -52;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.025;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x9bc4e8, 0.35);
    this.rimLight.position.set(-28, 18, -32);
    this.scene.add(this.rimLight);

    this.bounceLight = new THREE.DirectionalLight(0xd9b894, 0.45);
    this.bounceLight.position.set(-22, 6, -18);
    this.scene.add(this.bounceLight);

    // Pooled VFX (Particles + Projectiles + Steppe Dust)
    this.initPools();

    // Tugrul Folding Ballistic Shield mesh (attached to camera, hidden until active)
    this.shieldMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.65, 0.04),
      this.mats.glassTinted
    );
    this.shieldMesh.position.set(0, -0.06, -0.58);
    this.shieldMesh.visible = false;
    const shieldFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.74, 0.05, 0.05),
      this.mats.bronzeEmissive
    );
    shieldFrame.position.y = 0.32;
    this.shieldMesh.add(shieldFrame);
    this.camera.add(this.shieldMesh);

    // Load initial arena & viewmodel synchronously into the scene graph
    this.loadArenaForMode(this.mode);
    this.rebuildViewmodel();
    this.resetAmmoPools();

    // Bind events & ResizeObserver
    this.bindEvents();
    this.lastTimeMs = performance.now();

    // Safely initialize WebGPU backend asynchronously (automatic fallback to WebGL2)
    void this.initRendererAsync(w, h);
  }

  private configureRenderer(w: number, h: number): void {
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    const effectiveDpr = Math.max(0.65, baseDpr * this.graphicsSettings.renderScale);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.currentSkyConfig?.exposure ?? 1.12;
    this.renderer.setPixelRatio(effectiveDpr);
    this.renderer.shadowMap.enabled =
      !this.isSoftwareGl && this.graphicsSettings.quality !== 'balanced';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(w, h);

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
  }

  private async initRendererAsync(w: number, h: number): Promise<void> {
    try {
      await this.renderer.init();
    } catch {
      if (this.disposed) return;
      // Guaranteed WebGL2 backend fallback if WebGPU adapter/device init fails
      try {
        this.renderer.dispose();
      } catch {
        // Ignore partial-init dispose errors
      }
      this.renderer = new THREE.WebGPURenderer({
        forceWebGL: true,
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
      this.configureRenderer(w, h);
      try {
        await this.renderer.init();
      } catch {
        return;
      }
    }

    if (this.disposed) {
      try {
        this.renderer.dispose();
      } catch {
        // Ignore
      }
      return;
    }

    this.rendererReady = true;
    this.deviceLost = false;

    // Device-loss recovery: driver resets (TDR), GPU process crashes and WebGL context
    // loss all funnel through here. Without this hook three.js only logs an error and
    // freezes the frame loop, leaving the player stuck on a static screen forever.
    this.renderer.onDeviceLost = (info) => {
      this.handleDeviceLost(info.api, info.message);
    };

    // Build TSL Post-Processing Pipeline (GPU only; software fallback renders directly)
    this.initPostProcessing();

    // Bake Dynamic Sky + Ground Hemisphere PMREM Global Illumination for active arena
    if (this.currentSkyConfig) {
      this.renderer.toneMappingExposure = this.currentSkyConfig.exposure;
      this.rebuildDynamicSkyEnvironment(this.currentSkyConfig, this.currentSunDir);
    }

    // Async shader pre-warm on hardware GPU to prevent first-frame compilation stutter
    if (!this.isSoftwareGl) {
      try {
        await this.renderer.compileAsync(this.scene, this.camera);
      } catch {
        // Non-fatal; shaders compile lazily on first draw
      }
    }

    if (this.disposed) return;

    this.lastTimeMs = performance.now();
    this.renderFrame();
    this.scheduleNextFrame();
  }

  /**
   * GPU device/context loss handler (driver reset, GPU process crash, WebGL context loss).
   *
   * Flow: stop the frame loop -> attempt a bounded number of backend rebuilds ->
   * resume. If every attempt fails we stay parked (rendering blocked, sim halted) rather
   * than hot-looping a dead device. Callbacks fire so the UI can explain the state.
   */
  private handleDeviceLost(api: string, message: string): void {
    if (this.disposed || this.deviceLost) return;
    this.deviceLost = true;
    this.rendererReady = false;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.deviceRecoveryAttempts++;
    console.warn(`[SentinelsEngine] GPU device lost via ${api}: ${message}`);

    if (this.deviceRecoveryAttempts > this.maxDeviceRecoveryAttempts) {
      console.error(
        '[SentinelsEngine] GPU device lost repeatedly; rendering parked. A page reload is required.'
      );
      return;
    }

    // Give the browser/GPU process a beat to settle before rebuilding the backend.
    const attempt = this.deviceRecoveryAttempts;
    window.setTimeout(() => {
      void this.recoverFromDeviceLoss(attempt);
    }, 1200 * attempt);
  }

  private async recoverFromDeviceLoss(attempt: number): Promise<void> {
    if (this.disposed || attempt !== this.deviceRecoveryAttempts) return;
    try {
      const w = Math.max(320, this.container.clientWidth || window.innerWidth);
      const h = Math.max(240, this.container.clientHeight || window.innerHeight);
      try {
        this.renderer.dispose();
      } catch {
        // Partially-lost backend may throw on dispose; continue regardless.
      }
      this.renderer = new THREE.WebGPURenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
      this.configureRenderer(w, h);
      await this.renderer.init();
      if (this.disposed) {
        this.renderer.dispose();
        return;
      }
      this.rendererReady = true;
      this.deviceLost = false;
      this.renderer.onDeviceLost = (info) => {
        this.handleDeviceLost(info.api, info.message);
      };
      this.initPostProcessing();
      if (this.currentSkyConfig) {
        this.renderer.toneMappingExposure = this.currentSkyConfig.exposure;
        this.rebuildDynamicSkyEnvironment(this.currentSkyConfig, this.currentSunDir);
      }
      // Shaders must recompile against the fresh backend before the loop resumes,
      // otherwise the first gameplay frame after recovery hitches hard.
      try {
        await this.renderer.compileAsync(this.scene, this.camera);
      } catch {
        // Lazy compilation is acceptable.
      }
      if (this.disposed || this.deviceLost) return;
      this.lastTimeMs = performance.now();
      this.renderFrame();
      this.scheduleNextFrame();
      console.info(`[SentinelsEngine] GPU backend recovered (attempt ${attempt}).`);
    } catch (err) {
      console.error('[SentinelsEngine] GPU recovery attempt failed:', err);
      this.rendererReady = false;
      this.deviceLost = true;
      if (attempt < this.maxDeviceRecoveryAttempts && !this.disposed) {
        // Advance the shared counter so the guard in the retry matches, then back off again.
        this.deviceRecoveryAttempts = attempt + 1;
        window.setTimeout(() => {
          void this.recoverFromDeviceLoss(attempt + 1);
        }, 1500 * attempt);
      } else {
        console.error('[SentinelsEngine] GPU recovery exhausted. A page reload is required.');
      }
    }
  }

  private initPostProcessing(): void {
    if (this.isSoftwareGl || !this.rendererReady) return;
    // Rebuild path (device-loss recovery) must not leak the previous pipeline.
    this.renderPipeline?.dispose();
    this.renderPipeline = null;
    const pipeline = new THREE.RenderPipeline(this.renderer);

    const scenePass = pass(this.scene, this.camera);
    scenePass.setMRT(
      mrt({
        output,
        normal: normalView,
      })
    );

    const scenePassColor = scenePass.getTextureNode('output');
    const scenePassNormal = scenePass.getTextureNode('normal');
    const scenePassDepth = scenePass.getTextureNode('depth');

    // Screen-space Contact Ambient Occlusion (GTAO)
    const aoPass = ao(scenePassDepth, scenePassNormal, this.camera);
    aoPass.resolutionScale = 0.5;
    aoPass.radius.value = 0.65;
    aoPass.scale.value = 1.1;
    aoPass.samples.value = 8;

    const aoFactor = mix(float(1.0), aoPass.getTextureNode().r, this.ppAoStrength);
    const occludedColor = vec4(scenePassColor.rgb.mul(aoFactor), scenePassColor.a);

    // Subtle cinematic HDR Bloom — fed by the AO-occluded color so emissive/parallax
    // highlights can no longer bleed through contact shadow creases (the pre-fix chain
    // bloomed the raw scene color and effectively cancelled out the GTAO darkening).
    const bloomPass = bloom(occludedColor, 0.22, 0.42, 0.92);
    const withBloom = occludedColor.add(bloomPass.mul(this.ppBloomMix));

    // Optical lens Chromatic Aberration (subtle edge fringe).
    const aberrated = toVec4Node(
      chromaticAberration(withBloom, this.ppChromaticStrength, vec2(0.5, 0.5), float(1.0))
    );

    // Restrained optical lens Vignette falloff + pure TSL Bodycam ISO film grain
    const centered = screenUV.sub(0.5);
    const r2 = dot(centered, centered);
    const vig = clamp(float(1.0).sub(r2.mul(this.ppVignetteStrength)), 0.72, 1.0);

    // Pure TSL procedural film grain (animated optical sensor micro-texture, zero GLSL)
    const grainSeed = dot(screenUV.add(vec2(this.ppGrainTime, this.ppGrainTime.mul(0.73))), vec2(12.9898, 78.233));
    const grainNoise = fract(sin(grainSeed).mul(43758.5453)).sub(0.5).mul(this.ppGrainStrength);
    const graded = clamp(aberrated.rgb.mul(vig).add(vec3(grainNoise, grainNoise, grainNoise)), 0.0, 4.0);

    pipeline.outputNode = vec4(graded, float(1.0));
    this.renderPipeline = pipeline;
  }

  private rebuildDynamicSkyEnvironment(sc: ArenaSkyConfig, sunDir: THREE.Vector3): void {
    if (!this.rendererReady) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    let nextEnv: THREE.Texture;

    if (sc.useSky) {
      const envScene = new THREE.Scene();
      const envSky = new SkyMesh();
      envSky.scale.setScalar(200);
      envSky.turbidity.value = sc.turbidity;
      envSky.rayleigh.value = sc.rayleigh;
      envSky.mieCoefficient.value = sc.mieCoefficient;
      envSky.mieDirectionalG.value = sc.mieDirectionalG;
      envSky.sunPosition.value.copy(sunDir);
      envSky.showSunDisc.value = false; // Prevent sun-disc specular artifacts in PMREM
      envSky.cloudCoverage.value = 0.24;
      envSky.cloudDensity.value = 0.28;
      envScene.add(envSky);

      // Lower ground hemisphere bounce dome for authentic sky-to-ground GI color bleed
      const groundGeo = new THREE.SphereGeometry(
        100,
        16,
        8,
        0,
        Math.PI * 2,
        Math.PI * 0.5,
        Math.PI * 0.5
      );
      const groundMat = new THREE.MeshBasicNodeMaterial({
        color: sc.hemiGroundColor,
        side: THREE.BackSide,
      });
      const groundDome = new THREE.Mesh(groundGeo, groundMat);
      envScene.add(groundDome);

      nextEnv = pmrem.fromScene(envScene, 0.04).texture;
      groundGeo.dispose();
      groundMat.dispose();
      envSky.geometry.dispose();
      (envSky.material as THREE.Material).dispose();
    } else {
      const room = new RoomEnvironment();
      nextEnv = pmrem.fromScene(room, 0.04).texture;
      room.dispose();
    }

    pmrem.dispose();
    if (this.envTexture) {
      this.envTexture.dispose();
    }
    this.envTexture = nextEnv;
    this.scene.environment = nextEnv;
  }

  private renderFrame(): void {
    if (!this.rendererReady || this.disposed || this.deviceLost) return;
    if (
      !this.isSoftwareGl &&
      this.renderPipeline &&
      this.graphicsSettings.quality !== 'balanced'
    ) {
      this.renderPipeline.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private initPools(): void {
    // 1. Zero-GC Instanced Particle Pool (100 sparks/debris)
    const pGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    const pMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, 100);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 100; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
        size: 1,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.setHex(0xf59e0b));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // 2. Pooled Gravity Ballistic Projectiles (for >35m long-range shots & enemy rounds)
    const bGeo = new THREE.SphereGeometry(0.055, 6, 6);
    const bMat = new THREE.MeshBasicNodeMaterial({ color: 0xfde68a });
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(bGeo, bMat);
      m.visible = false;
      this.scene.add(m);
      this.projectiles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        damage: 30,
        headshotMult: 2,
        life: 0,
        fromPlayer: true,
        mesh: m,
      });
    }

    // 3. Ghost of Tsushima Pure TSL Directional Wind-Driven Leaves / Snow / Embers Stream
    const dustCount = 130;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 90;
      dustPos[i * 3 + 1] = 0.6 + Math.random() * 14;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const dustGeo = new THREE.PlaneGeometry(0.24, 0.24);
    const dustPosAttr = new THREE.InstancedBufferAttribute(dustPos, 3);
    const dustMat = new THREE.SpriteNodeMaterial({
      color: 0xe6c79c,
      transparent: true,
      depthWrite: false,
    });
    const basePos = instancedBufferAttribute(dustPosAttr) as unknown as ReturnType<typeof vec3>;
    const wt = this.ppWindTime;
    // Continuous directional steppe gust wrap-around in [-45, +45] with organic curl & flutter
    const driftX = mod(basePos.x.add(wt.mul(3.4)).add(45.0), 90.0).sub(45.0);
    const driftZ = mod(basePos.z.add(wt.mul(1.85)).add(45.0), 90.0).sub(45.0);
    const swirlY = basePos.y.add(sin(wt.mul(1.7).add(basePos.x.mul(0.35))).mul(0.85));
    const swirlX = driftX.add(cos(wt.mul(1.3).add(basePos.z.mul(0.25))).mul(0.9));
    dustMat.positionNode = vec3(swirlX, swirlY, driftZ);
    const dCentered = uv().sub(0.5);
    const dRadial = clamp(float(1.0).sub(dot(dCentered, dCentered).mul(4.0)), 0.0, 1.0);
    dustMat.opacityNode = dRadial.mul(0.48);
    this.ambientDustMat = dustMat;
    this.ambientDust = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    this.ambientDust.frustumCulled = false;
    _mat4.identity();
    for (let i = 0; i < dustCount; i++) {
      this.ambientDust.setMatrixAt(i, _mat4);
    }
    this.ambientDust.instanceMatrix.needsUpdate = true;
    this.scene.add(this.ambientDust);

    // 4. Pooled Ballistic Tracer Lines (24 reusable lines — zero per-shot allocations)
    for (let i = 0; i < 24; i++) {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicNodeMaterial({
        color: 0x2dd4bf,
        transparent: true,
        opacity: 0.82,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this.tracerPool.push({ line, positions, mat, active: false, life: 0 });
    }

    // 5. Zero-GC Pooled Ejected Brass Shell Casings (48 metallic shells with gravity & floor bounce)
    const shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.044, 6);
    shellGeo.rotateZ(Math.PI * 0.5);
    this.shellMesh = new THREE.InstancedMesh(shellGeo, this.mats.brassMetal, 48);
    this.shellMesh.frustumCulled = false;
    this.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 48; i++) {
      this.shellPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        life: 0,
        bounced: false,
      });
      _mat4.makeScale(0, 0, 0);
      this.shellMesh.setMatrixAt(i, _mat4);
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.shellMesh);

    // 6. Zero-GC Pooled Pure TSL Bullet Impact Decals (64 surface-aligned scorched craters)
    const decalGeo = new THREE.PlaneGeometry(0.18, 0.18);
    const decalMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const dUv = uv().sub(0.5);
    const dDistSq = dot(dUv, dUv);
    const coreMask = float(1.0).sub(smoothstep(0.012, 0.045, dDistSq));
    const scorchMask = float(1.0).sub(smoothstep(0.035, 0.22, dDistSq));
    decalMat.colorNode = mix(color(0x2b241d), color(0x090807), coreMask);
    decalMat.opacityNode = scorchMask.mul(0.88);
    this.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, this.decalPoolSize);
    this.decalMesh.frustumCulled = false;
    this.decalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < this.decalPoolSize; i++) {
      this.decalMesh.setMatrixAt(i, _mat4);
    }
    this.decalMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.decalMesh);

    // 7. Pure TSL Animated Holographic 3D Tactical Ping Beacon (zero raw GLSL, 1 reusable mesh)
    const pingGeo = new THREE.CylinderGeometry(0.14, 0.26, 3.6, 12, 1, true);
    pingGeo.translate(0, 1.8, 0);
    const pingMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pingFadeY = float(1.0).sub(smoothstep(0.05, 0.95, uv().y));
    const pingScan = sin(uv().y.mul(18.0).sub(this.ppWindTime.mul(6.5)))
      .mul(0.25)
      .add(0.75);
    pingMat.colorNode = mix(color(0x2dd4bf), color(0xef4444), this.ppPingHostile);
    pingMat.opacityNode = pingFadeY.mul(pingScan).mul(0.46);
    this.pingBeacon = new THREE.Mesh(pingGeo, pingMat);
    this.pingBeacon.visible = false;
    this.scene.add(this.pingBeacon);
  }

  private triggerTacticalPing(): void {
    if (!this.arena) return;
    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_dir);
    this.raycaster.set(_v1, _dir);
    this.raycaster.far = 120;

    const enemyHitMeshes: THREE.Object3D[] = [];
    for (const e of this.enemies) {
      if (e.alive) enemyHitMeshes.push(e.headMesh, e.bodyMesh);
    }
    const worldHits = this.raycaster.intersectObjects(this.arena.shootableMeshes, false);
    const enemyHits = this.raycaster.intersectObjects(enemyHitMeshes, false);

    const firstWallDist = worldHits.length > 0 ? worldHits[0].distance : 120;
    if (enemyHits.length > 0 && enemyHits[0].distance <= firstWallDist) {
      const enemyId = enemyHits[0].object.userData.entityId as string;
      const enemy = this.enemies.find((en) => en.id === enemyId && en.alive);
      if (enemy) {
        this.activePing = {
          active: true,
          kind: 'hostile',
          x: enemy.x,
          y: enemy.y,
          z: enemy.z,
          targetEnemyId: enemy.id,
          remainingSec: 8.0,
        };
        this.ppPingHostile.value = 1;
        this.pingBeacon.position.set(enemy.x, enemy.y, enemy.z);
        this.pingBeacon.visible = true;
        this.audio.playTacticalPing(true);
        this.pushHudSnapshot();
        return;
      }
    }

    if (worldHits.length > 0) {
      const pt = worldHits[0].point;
      this.activePing = {
        active: true,
        kind: 'location',
        x: pt.x,
        y: pt.y,
        z: pt.z,
        targetEnemyId: null,
        remainingSec: 8.0,
      };
      this.ppPingHostile.value = 0;
      this.pingBeacon.position.set(pt.x, pt.y, pt.z);
      this.pingBeacon.visible = true;
      this.audio.playTacticalPing(false);
      this.pushHudSnapshot();
    }
  }

  private stampBulletDecal(hit: THREE.Intersection, wallMat?: WallbangMaterial): void {
    if (!hit.face || !this.decalMesh) return;
    _normalMat3.getNormalMatrix(hit.object.matrixWorld);
    _decalNormal.copy(hit.face.normal).applyMatrix3(_normalMat3).normalize();
    if (_decalNormal.lengthSq() < 0.01) return;

    _quat.setFromUnitVectors(_decalUp, _decalNormal);
    _decalSpin.setFromAxisAngle(_decalUp, Math.random() * Math.PI * 2);
    _quat.multiply(_decalSpin);

    _v3.copy(hit.point).addScaledVector(_decalNormal, 0.018);
    const sc =
      (wallMat === 'metal' ? 0.78 : wallMat === 'wood' ? 1.15 : 1.0) *
      (0.85 + Math.random() * 0.3);
    _scale.set(sc, sc, sc);
    _mat4.compose(_v3, _quat, _scale);

    this.decalMesh.setMatrixAt(this.decalCursor, _mat4);
    this.decalMesh.instanceMatrix.needsUpdate = true;
    this.decalCursor = (this.decalCursor + 1) % this.decalPoolSize;
  }

  private ejectBrassShell(): void {
    let slot = this.shellPool.find((s) => !s.active);
    if (!slot) {
      slot = this.shellPool.reduce((a, b) => (a.life < b.life ? a : b));
    }
    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_dir);
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    slot.active = true;
    slot.bounced = false;
    slot.life = 2.6;
    slot.pos
      .copy(_v1)
      .addScaledVector(_dir, 0.42)
      .addScaledVector(_right, 0.24);
    slot.pos.y -= 0.14;

    slot.vel
      .set(0, 1.55 + Math.random() * 0.65, 0)
      .addScaledVector(_right, 1.9 + Math.random() * 0.9)
      .addScaledVector(_dir, -0.35 + (Math.random() - 0.5) * 0.4);
    slot.rot.set(Math.random() * Math.PI, this.yaw, Math.random() * Math.PI);
    slot.rotVel.set(
      (Math.random() - 0.5) * 26,
      (Math.random() - 0.5) * 22,
      (Math.random() - 0.5) * 26
    );
  }

  private notifyEnemiesOfSound(
    soundX: number,
    soundZ: number,
    kind: SoundStimulusInput['kind']
  ): void {
    if (kind === 'silent') return;
    for (const e of this.enemies) {
      if (!e.alive || e.stunTimer > 0) continue;
      const stim = evaluateSoundStimulus({
        soundX,
        soundZ,
        enemyX: e.x,
        enemyZ: e.z,
        kind,
      });
      if (!stim.heard) continue;
      e.alertLevel = Math.min(1, e.alertLevel + stim.urgency * 0.85);
      e.investigateX = soundX;
      e.investigateZ = soundZ;
      if (e.state === 'patrol') {
        e.state = 'investigate';
        e.stateTimer = Math.min(e.stateTimer, 0.45);
      }
    }
  }

  private spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed = 5.5,
    sizeScale = 1.0
  ): void {
    let spawned = 0;
    _color.setHex(colorHex);
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.pos.set(x, y, z);
        p.vel.set(
          (Math.random() - 0.5) * speed * 2,
          Math.random() * speed * 1.1 + 0.8,
          (Math.random() - 0.5) * speed * 2
        );
        p.life = 0.25 + Math.random() * 0.35;
        p.maxLife = p.life;
        p.size = (0.65 + Math.random() * 0.9) * sizeScale;
        this.particleMesh.setColorAt(i, _color);
        spawned++;
      }
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = 0x2dd4bf): void {
    let slot = this.tracerPool.find((t) => !t.active);
    if (!slot) {
      // Recycle oldest tracer when all 24 slots are busy
      slot = this.tracerPool.reduce((a, b) => (a.life < b.life ? a : b));
    }
    slot.positions[0] = from.x;
    slot.positions[1] = from.y;
    slot.positions[2] = from.z;
    slot.positions[3] = to.x;
    slot.positions[4] = to.y;
    slot.positions[5] = to.z;
    const posAttr = slot.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    slot.mat.color.setHex(colorHex);
    slot.active = true;
    slot.life = 0.085;
    slot.line.visible = true;
  }

  private getWeaponStats(wId: WeaponId): ComputedWeaponStats {
    let cached = this.cachedWeaponStats.get(wId);
    if (!cached) {
      cached = computeWeaponStats(wId, this.loadouts[wId]);
      this.cachedWeaponStats.set(wId, cached);
    }
    return cached;
  }

  private disposeObject3D(root: THREE.Object3D): void {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    root.traverse((obj) => {
      const renderable = obj as THREE.Mesh;
      if (renderable.geometry && !this.sharedGeos.has(renderable.geometry) && !disposedGeos.has(renderable.geometry)) {
        disposedGeos.add(renderable.geometry);
        renderable.geometry.dispose();
      }
      const mat = renderable.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (m && !this.mats.sharedMaterials.has(m) && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      } else if (mat && !this.mats.sharedMaterials.has(mat) && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    });
  }

  // --- Public API for React UI ---
  public setMode(mode: GameModeId): void {
    if (this.mode === mode && this.arena) return;
    this.mode = mode;
    this.cameraMode = 'fpp';
    this.loadArenaForMode(mode);
    this.pushHudSnapshot();
  }

  public setOperator(operatorId: OperatorId): void {
    this.operatorId = operatorId;
    this.pushHudSnapshot();
  }

  public setPrimaryWeapon(weaponId: WeaponId): void {
    this.primaryWeaponId = weaponId;
    const stats = this.getWeaponStats(weaponId);
    this.ammoByWeapon[weaponId] = {
      mag: stats.magSize,
      reserve: WEAPONS[weaponId].reserveMax,
    };
    if (this.activeSlot === 1) {
      this.rebuildViewmodel();
    }
    this.pushHudSnapshot();
  }

  public setLoadout(weaponId: WeaponId, loadout: WeaponLoadout): void {
    this.loadouts[weaponId] = { ...loadout };
    this.cachedWeaponStats.delete(weaponId);
    const stats = this.getWeaponStats(weaponId);
    this.ammoByWeapon[weaponId] = {
      mag: stats.magSize,
      reserve: WEAPONS[weaponId].reserveMax,
    };
    if (this.getActiveWeaponId() === weaponId) {
      this.rebuildViewmodel();
    }
    this.pushHudSnapshot();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public playUiClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
  }

  public setGraphicsSettings(partial: Partial<GraphicsSettings>): void {
    this.graphicsSettings = {
      ...this.graphicsSettings,
      ...partial,
    };
    const { quality, renderScale, volumetrics } = this.graphicsSettings;
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    const effectiveDpr = Math.max(0.65, baseDpr * renderScale);

    this.renderer.setPixelRatio(effectiveDpr);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && quality !== 'balanced';
    this.ppBloomMix.value = quality === 'ultra' ? 1.0 : 0.0;
    this.ppAoStrength.value = quality === 'ultra' ? 0.82 : quality === 'high' ? 0.5 : 0.0;
    this.ppChromaticStrength.value = quality === 'ultra' ? 0.055 : 0.0;
    this.ppVignetteStrength.value = quality !== 'balanced' ? 0.58 : 0.0;
    this.keyLight.castShadow = !this.isSoftwareGl && quality !== 'balanced';
    if (this.arena) {
      this.arena.godRayGroup.visible = volumetrics && !this.powerOut;
    }
    this.renderFrame();
  }

  public setBuyMenuOpen(open: boolean): void {
    this.buyMenuOpen = open;
    if (open && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
  }

  public purchaseItem(itemId: string): boolean {
    const prices: Record<string, number> = {
      mpt76x: WEAPONS.mpt76x.cost,
      ak38: WEAPONS.ak38.cost,
      kirgiz9: WEAPONS.kirgiz9.cost,
      bora338: WEAPONS.bora338.cost,
      turan12: WEAPONS.turan12.cost,
      armor_lv2: 650,
      armor_lv4: 1000,
      defuse_kit: 400,
      smoke: 300,
      flash: 200,
    };
    const cost = prices[itemId];
    if (cost === undefined || this.economy.credits < cost) return false;

    this.economy.credits -= cost;
    if (itemId in WEAPONS) {
      this.setPrimaryWeapon(itemId as WeaponId);
      this.activeSlot = 1;
      this.rebuildViewmodel();
    } else if (itemId === 'armor_lv2') {
      this.economy.armorTier = 2;
      this.maxArmor = 50;
      this.armor = 50;
    } else if (itemId === 'armor_lv4') {
      this.economy.armorTier = 4;
      this.maxArmor = 100;
      this.armor = 100;
    } else if (itemId === 'defuse_kit') {
      this.economy.hasDefuseKit = true;
    } else if (itemId === 'smoke') {
      this.smokesCount = Math.min(3, this.smokesCount + 1);
    } else if (itemId === 'flash') {
      this.flashesCount = Math.min(3, this.flashesCount + 1);
    }

    this.audio.playReload();
    this.pushHudSnapshot();
    return true;
  }

  public startMatch(): void {
    this.audio.unlock();
    this.heldKeys.clear();
    this.justPressed.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.pendingOutcome = null;
    this.defeatDelayTimer = 0;
    this.buyMenuOpen = false;
    this.callbacks.onBuyMenuToggle(false);

    // Reset full match stats
    this.eliminations = 0;
    this.roundElims = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.damageDealt = 0;
    this.score = 0;
    this.playerScore = 0;
    this.enemyScore = 0;
    this.matchElapsed = 0;
    this.usedStreaks.clear();
    this.killFeed = [];
    this.economy = {
      credits: 3400,
      consecutiveLosses: 0,
      playerRounds: 0,
      enemyRounds: 0,
      roundNumber: 1,
      hasDefuseKit: false,
      armorTier: 2,
    };

    this.loadArenaForMode(this.mode);
    this.startRoundOrSession(true);
    this.camera.rotation.set(0, 0, 0);
    this.updateCameraRig(0.016);
    this.renderFrame();

    this.phase = 'playing';
    this.audio.setAmbientPaused(false);
    document.body.dataset.state = 'playing';
    this.callbacks.onPhaseChange('playing');
    this.pushHudSnapshot();
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.audio.setAmbientPaused(true);
    this.buyMenuOpen = false;
    this.callbacks.onBuyMenuToggle(false);
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    document.body.dataset.state = 'paused';
    this.callbacks.onPhaseChange('paused');
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.audio.unlock();
    this.audio.setAmbientPaused(false);
    this.heldKeys.clear();
    this.phase = 'playing';
    document.body.dataset.state = 'playing';
    this.callbacks.onPhaseChange('playing');
    this.pushHudSnapshot();
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.audio.setAmbientPaused(true);
    this.buyMenuOpen = false;
    this.callbacks.onBuyMenuToggle(false);
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    document.body.dataset.state = 'title';
    this.callbacks.onPhaseChange('title');
  }

  private resetAmmoPools(): void {
    (Object.keys(WEAPONS) as WeaponId[]).forEach((id) => {
      const stats = this.getWeaponStats(id);
      this.ammoByWeapon[id] = {
        mag: stats.magSize,
        reserve: WEAPONS[id].reserveMax,
      };
    });
  }

  private clearDynamicWorldObjects(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.root);
      this.disposeObject3D(e.root);
    }
    this.enemies = [];

    for (const s of this.activeSmokes) {
      this.scene.remove(s.group);
      this.disposeObject3D(s.group);
    }
    this.activeSmokes = [];

    if (this.shellMesh && this.shellPool.length > 0) {
      _mat4.makeScale(0, 0, 0);
      for (let i = 0; i < this.shellPool.length; i++) {
        this.shellPool[i].active = false;
        this.shellMesh.setMatrixAt(i, _mat4);
      }
      this.shellMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.decalMesh) {
      _mat4.makeScale(0, 0, 0);
      for (let i = 0; i < this.decalPoolSize; i++) {
        this.decalMesh.setMatrixAt(i, _mat4);
      }
      this.decalMesh.instanceMatrix.needsUpdate = true;
      this.decalCursor = 0;
    }
    this.damageDirAlpha = 0;
    this.inspectTimer = 0;
    this.heartbeatTimer = 0;
    this.burstRemaining = 0;
    this.barrelHeat = 0;
    this.boltBlowback = 0;
    this.breathHold = createBreathHoldState();
    this.activePing = createInactivePing();
    if (this.pingBeacon) {
      this.pingBeacon.visible = false;
    }
    this.suppression = 0;
    this.audio.setSuppressionMuffle(20000);
    this.multiKillStreak = 0;
    this.timeSinceLastKill = 99;
    this.multiKillTier = 'none';
    this.multiKillTimer = 0;
    if (this.muzzlePointLight) {
      this.muzzlePointLight.intensity = 0;
    }
    if (this.blastPointLight) {
      this.blastPointLight.intensity = 0;
    }
    if (this.laserBeamMesh) this.laserBeamMesh.visible = false;
    if (this.laserDotMesh) this.laserDotMesh.visible = false;

    for (const hb of this.hazardBarrels) {
      if (this.arena) {
        const idx = this.arena.shootableMeshes.indexOf(hb.hitMesh);
        if (idx !== -1) this.arena.shootableMeshes.splice(idx, 1);
      }
      this.scene.remove(hb.group);
      this.disposeObject3D(hb.group);
    }
    this.hazardBarrels = [];

    if (this.activeTurret) {
      this.scene.remove(this.activeTurret.root);
      this.disposeObject3D(this.activeTurret.root);
      this.activeTurret = null;
    }

    if (this.bombMesh) {
      this.scene.remove(this.bombMesh);
      this.disposeObject3D(this.bombMesh);
      this.bombMesh = null;
    }

    if (this.tppAvatar) {
      this.scene.remove(this.tppAvatar);
      this.disposeObject3D(this.tppAvatar);
      this.tppAvatar = null;
    }

    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }

    for (const tr of this.tracerPool) {
      tr.active = false;
      tr.life = 0;
      tr.line.visible = false;
    }

    for (const d of this.debrisPieces) {
      this.scene.remove(d.mesh);
    }
    this.debrisPieces = [];
  }

  private loadArenaForMode(mode: GameModeId): void {
    this.clearDynamicWorldObjects();
    if (this.arena) {
      this.scene.remove(this.arena.group);
      this.disposeObject3D(this.arena.group);
      this.arena = null;
    }

    const meta = GAME_MODES[mode];
    const arena = buildArena(meta.mapId, this.mats);
    this.arena = arena;
    this.scene.add(arena.group);
    this.audio.setAmbientBiome(meta.mapId);
    // Biome-specific Ghost of Tsushima atmospheric wind particles (golden leaves, sea mist, snow, embers)
    if (this.ambientDustMat) {
      const dustHex =
        meta.mapId === 'silk_citadel'
          ? 0xe2b778
          : meta.mapId === 'caspian_rig'
          ? 0xcbd8e4
          : meta.mapId === 'orkhon_valley'
          ? 0xe8f1f8
          : 0xf59e0b;
      this.ambientDustMat.color.setHex(dustHex);
    }

    // Configure TSL Physical Atmospheric SkyMesh & Sun Direction per Arena
    const sc = arena.skyConfig;
    const phi = THREE.MathUtils.degToRad(90 - sc.elevation);
    const theta = THREE.MathUtils.degToRad(sc.azimuth);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    this.currentSkyConfig = sc;
    this.currentSunDir.copy(sunDir);

    this.sky.visible = sc.useSky;
    if (sc.useSky) {
      this.sky.turbidity.value = sc.turbidity;
      this.sky.rayleigh.value = sc.rayleigh;
      this.sky.mieCoefficient.value = sc.mieCoefficient;
      this.sky.mieDirectionalG.value = sc.mieDirectionalG;
      this.sky.sunPosition.value.copy(sunDir);
      this.sky.showSunDisc.value = true;
      this.sky.cloudCoverage.value = 0.25;
      this.sky.cloudDensity.value = 0.3;
      this.scene.background = null;
    } else {
      this.scene.background = new THREE.Color(arena.skyColor);
    }

    this.keyLight.color.setHex(sc.sunColor);
    this.keyLight.intensity = sc.sunIntensity;
    this.keyLight.position.copy(sunDir).multiplyScalar(75);
    this.hemiLight.color.setHex(sc.hemiSkyColor);
    this.hemiLight.groundColor.setHex(sc.hemiGroundColor);
    this.hemiLight.intensity = sc.hemiIntensity;
    this.rimLight.intensity = sc.useSky ? 0.35 : 0.15;
    this.bounceLight.color.setHex(sc.hemiGroundColor);
    this.bounceLight.intensity = sc.useSky ? 0.55 : 0.25;
    this.bounceLight.position.set(-sunDir.x * 40, 8, -sunDir.z * 40);
    this.renderer.toneMappingExposure = sc.exposure;

    // Bake real-time dynamic Sky + Ground Hemisphere PMREM Global Illumination
    if (this.rendererReady) {
      this.rebuildDynamicSkyEnvironment(sc, sunDir);
    }
    arena.godRayGroup.visible = this.graphicsSettings.volumetrics;

    if (arena.oceanMat) {
      arena.oceanMat.uSunDir.value.copy(sunDir).normalize();
      arena.oceanMat.uSunColor.value.setHex(sc.sunColor);
    }

    this.scene.fog = new THREE.FogExp2(arena.fogColor, arena.fogDensity);
    if (!this.isSoftwareGl && this.rendererReady) {
      void this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    }

    // Set spawn immediately so even pre-start camera knows arena bounds
    this.px = arena.playerSpawn.x;
    this.py = arena.playerSpawn.y;
    this.pz = arena.playerSpawn.z;
    this.yaw = arena.playerSpawn.yaw;
    this.pitch = 0;

    // Build TPP player avatar (only shown when player toggles TPP in Steppe Siege BR)
    const tpp = buildOperatorModel('breacher', 'player_tpp', this.mats);
    tpp.visorMat.color.setHex(0x2dd4bf);
    tpp.visorMat.emissive.setHex(0x2dd4bf);
    tpp.root.visible = false;
    this.scene.add(tpp.root);
    this.tppAvatar = tpp.root;
  }

  private startRoundOrSession(resetLoadoutAmmo: boolean): void {
    if (!this.arena) return;
    this.clearDynamicWorldObjects();

    // Recreate TPP avatar after clear
    const tpp = buildOperatorModel('breacher', 'player_tpp', this.mats);
    tpp.visorMat.color.setHex(0x2dd4bf);
    tpp.visorMat.emissive.setHex(0x2dd4bf);
    tpp.root.visible = this.cameraMode === 'tpp';
    this.scene.add(tpp.root);
    this.tppAvatar = tpp.root;

    this.px = this.arena.playerSpawn.x;
    this.py = this.arena.playerSpawn.y;
    this.pz = this.arena.playerSpawn.z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = this.arena.playerSpawn.yaw;
    this.pitch = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.peekTilt = 0;
    this.isCrouching = false;
    this.crouchToggle = false;
    this.ziplineActive = false;

    this.hp = 100;
    this.maxHp = 100;
    this.maxArmor = this.economy.armorTier >= 4 ? 100 : this.economy.armorTier >= 2 ? 50 : 25;
    this.armor = this.maxArmor;
    this.abilityState = 'ready';
    this.abilityTimer = 0;
    this.uavTimer = 0;
    this.shieldHp = 0;
    if (this.shieldMesh) this.shieldMesh.visible = false;
    this.reloading = false;
    this.plateTimer = 0;
    this.roundElims = 0;
    this.smokesCount = Math.max(1, this.smokesCount);
    this.flashesCount = Math.max(1, this.flashesCount);
    this.platesCount = 2;
    this.bombPlanted = false;
    this.bombPlantedByPlayer = false;
    this.plantProgress = 0;
    this.bombTimer = BOMB_FUSE_SEC;
    this.extractProgress = 0;
    this.powerOut = false;
    this.powerTimer = 0;
    this.damOpened = false;
    if (this.arena.damGateMesh) {
      this.arena.damGateMesh.position.y = 3.8;
    }
    if (this.arena.damGateCollider) {
      this.arena.damGateCollider.disabled = false;
    }
    for (const l of this.arena.vaultLights) {
      l.intensity = 34;
    }
    for (const inter of this.arena.interactables) {
      inter.used = false;
    }
    this.arena.godRayGroup.visible = this.graphicsSettings.volumetrics;
    // Restore any shattered wooden crates on fresh round/match start
    for (const prop of this.arena.destructibles) {
      prop.hp = prop.maxHp;
      prop.destroyed = false;
      prop.shakeTimer = 0;
      prop.collider.disabled = false;
      prop.mesh.visible = true;
      prop.mesh.position.set(prop.x, prop.baseY, prop.z);
      if (!this.arena.shootableMeshes.includes(prop.mesh)) {
        this.arena.shootableMeshes.push(prop.mesh);
      }
    }
    this.spawnHazardBarrels();

    if (resetLoadoutAmmo) {
      this.resetAmmoPools();
    }

    this.activeSlot = 1;
    this.rebuildViewmodel();

    if (this.mode === 'otuken_5v5') {
      this.roundPhase = 'buy';
      this.phaseTimer = 8; // Crisp tactical buy phase (player can already move & press B)
      this.spawnEnemies(5);
    } else if (this.mode === 'raid_6v6') {
      this.roundPhase = 'active';
      this.phaseTimer = 300;
      this.spawnEnemies(6);
    } else if (this.mode === 'steppe_br') {
      this.roundPhase = 'active';
      this.phaseTimer = 360;
      this.spawnEnemies(7);
    } else {
      // Caravan Extraction
      this.roundPhase = 'active';
      this.phaseTimer = 240;
      this.spawnEnemies(5);
    }
  }

  private spawnEnemies(count: number): void {
    if (!this.arena) return;
    const archetypes: EnemyArchetype[] = ['breacher', 'marksman', 'heavy', 'breacher', 'marksman', 'heavy', 'breacher'];
    const callsigns = ['KARA-1', 'BOZ-2', 'TUNG-3', 'DEMIR-4', 'ALPER-5', 'KAGAN-6', 'SUNGUR-7'];

    for (let i = 0; i < count; i++) {
      const sp = this.arena.enemySpawns[i % this.arena.enemySpawns.length];
      const arch = archetypes[i % archetypes.length];
      const id = `enemy_${i}_${Date.now()}`;
      const model = buildOperatorModel(arch, id, this.mats);
      const jitterX = (Math.random() - 0.5) * 2.2;
      const jitterZ = (Math.random() - 0.5) * 2.2;
      const x = sp.x + jitterX;
      const z = sp.z + jitterZ;
      model.root.position.set(x, sp.y, z);
      this.scene.add(model.root);

      const maxHp = arch === 'heavy' ? 145 : arch === 'marksman' ? 85 : 100;
      this.enemies.push({
        id,
        callsign: callsigns[i % callsigns.length],
        archetype: arch,
        root: model.root,
        headMesh: model.headMesh,
        bodyMesh: model.bodyMesh,
        visorMat: model.visorMat,
        leftLeg: model.leftLeg,
        rightLeg: model.rightLeg,
        weaponPivot: model.weaponPivot,
        telegraphLaser: model.telegraphLaser,
        x,
        y: sp.y,
        z,
        yaw: Math.atan2(this.px - x, this.pz - z),
        hp: maxHp,
        maxHp,
        alive: true,
        koTimer: 0,
        hitFlashTimer: 0,
        stunTimer: 0,
        state: 'patrol',
        // Opening grace so game survives first few seconds cleanly without instant spawn-death
        stateTimer: 2.2 + i * 0.55,
        burstRemaining: 0,
        fireCooldown: 0.4,
        patrolTargetX: x + (Math.random() - 0.5) * 14,
        patrolTargetZ: z + (Math.random() - 0.5) * 14,
        walkPhase: Math.random() * Math.PI * 2,
        respawnTimer: 0,
        alertLevel: 0,
        coverX: x,
        coverZ: z,
        peekX: x,
        peekZ: z,
        hasCover: false,
        coverTimer: 0,
        postureY: 1,
        investigateX: x,
        investigateZ: z,
      });
    }
  }

  private getActiveWeaponId(): WeaponId {
    if (this.activeSlot === 1) return this.primaryWeaponId;
    if (this.activeSlot === 2) return 'sarsilmaz9x';
    return 'kama';
  }

  private rebuildViewmodel(): void {
    if (this.viewmodelObj) {
      this.weaponMount.remove(this.viewmodelObj.root);
      this.disposeObject3D(this.viewmodelObj.root);
      this.viewmodelObj = null;
    }
    const wId = this.getActiveWeaponId();
    this.viewmodelObj = buildWeaponViewmodel(wId, this.loadouts[wId], this.mats);
    this.weaponMount.add(this.viewmodelObj.root);
  }

  // --- Input Binding ---
  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    const code = e.code;

    if (this.phase === 'title') {
      if ((code === 'Enter' || code === 'Space') && !this.isModalInputActive(e.target)) {
        e.preventDefault();
        this.startMatch();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (this.buyMenuOpen) {
        this.setBuyMenuOpen(false);
        this.callbacks.onBuyMenuToggle(false);
      } else if (this.phase === 'playing') {
        this.pauseGame();
      } else if (this.phase === 'paused') {
        this.resumeGame();
      }
      return;
    }

    if (this.phase !== 'playing') return;

    if (code === 'KeyB' && this.mode === 'otuken_5v5') {
      e.preventDefault();
      const next = !this.buyMenuOpen;
      this.setBuyMenuOpen(next);
      this.callbacks.onBuyMenuToggle(next);
      return;
    }

    if (this.buyMenuOpen) return;

    this.heldKeys.add(code);
    this.justPressed.add(code);

    if (code === 'Space') {
      e.preventDefault();
      this.jumpBufferTimer = 0.13;
    } else if (code === 'Digit1') {
      this.switchSlot(1);
    } else if (code === 'Digit2') {
      this.switchSlot(2);
    } else if (code === 'Digit3') {
      this.switchSlot(3);
    } else if (code === 'KeyR') {
      this.startReload();
    } else if (code === 'KeyX') {
      this.triggerOperatorAbility();
    } else if (code === 'KeyG') {
      this.throwVolumetricSmoke();
    } else if (code === 'KeyF') {
      this.throwFlashbang();
    } else if (code === 'Digit4') {
      this.equipArmorPlate();
    } else if (code === 'KeyV' && GAME_MODES[this.mode].allowTpp) {
      this.cameraMode = this.cameraMode === 'fpp' ? 'tpp' : 'fpp';
      if (this.tppAvatar) this.tppAvatar.visible = this.cameraMode === 'tpp';
      this.weaponMount.visible = this.cameraMode === 'fpp';
      this.pushHudSnapshot();
    } else if (code === 'KeyT' && this.mode === 'raid_6v6') {
      this.triggerScorestreak();
    } else if (code === 'KeyC') {
      this.tryStartSlide();
    } else if (code === 'KeyI') {
      if (!this.reloading && !this.mouseAdsHeld && this.plateTimer <= 0 && !this.ziplineActive) {
        this.inspectTimer = this.inspectDuration;
      }
    } else if (code === 'KeyZ') {
      this.cycleActiveFireMode();
    } else if (code === 'KeyH') {
      this.triggerTacticalPing();
    } else if (code === 'KeyL') {
      this.flashlightOn = !this.flashlightOn;
      this.flashlightSpot.intensity = this.flashlightOn ? 46 : 0;
      this.flashlightCone.visible = this.flashlightOn;
      this.audio.playFlashlightClick(this.flashlightOn);
      this.pushHudSnapshot();
    } else if (code === 'KeyN') {
      this.laserOn = !this.laserOn;
      if (!this.laserOn) {
        this.laserBeamMesh.visible = false;
        this.laserDotMesh.visible = false;
      }
      this.audio.playLaserToggle(this.laserOn);
      this.pushHudSnapshot();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
    // Variable jump height cut on early Space release
    if (e.code === 'Space' && this.vy > 1.8) {
      this.vy *= 0.48;
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing' || this.buyMenuOpen) return;
    if (e.target !== this.renderer.domElement) return;
    this.audio.unlock();

    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.tryFireWeapon(true);
      // Request PointerLock for authentic FPS mouse look if not yet locked
      if (!document.pointerLockElement && this.renderer.domElement.requestPointerLock) {
        try {
          this.renderer.domElement.requestPointerLock();
        } catch {
          // Graceful fallback to drag/arrow aiming
        }
      }
      this.dragLookActive = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    } else if (e.button === 1) {
      e.preventDefault();
      this.triggerTacticalPing();
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
      this.inspectTimer = 0;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseFireHeld = false;
      this.dragLookActive = false;
    } else if (e.button === 2) {
      this.mouseAdsHeld = false;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing' || this.buyMenuOpen) return;
    const sens = this.mouseAdsHeld ? 0.0014 : 0.0022;
    if (document.pointerLockElement === this.renderer.domElement) {
      // Guard against Chromium PointerLock first-frame synthetic jump spike
      if (Math.abs(e.movementX) > 140 || Math.abs(e.movementY) > 140) return;
      const mx = THREE.MathUtils.clamp(e.movementX, -80, 80);
      const my = THREE.MathUtils.clamp(e.movementY, -80, 80);
      const dYaw = -mx * sens;
      const dPitch = -my * sens;
      this.yaw += dYaw;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + dPitch,
        -Math.PI * 0.44,
        Math.PI * 0.44
      );
      this.frameLookDeltaYaw += dYaw;
      this.frameLookDeltaPitch += dPitch;
    } else if (this.dragLookActive) {
      const dx = THREE.MathUtils.clamp(e.clientX - this.lastDragX, -80, 80);
      const dy = THREE.MathUtils.clamp(e.clientY - this.lastDragY, -80, 80);
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      const dYaw = -dx * sens * 1.4;
      const dPitch = -dy * sens * 1.4;
      this.yaw += dYaw;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + dPitch,
        -Math.PI * 0.44,
        Math.PI * 0.44
      );
      this.frameLookDeltaYaw += dYaw;
      this.frameLookDeltaPitch += dPitch;
    }
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.pushHudSnapshot();
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.phase === 'playing') {
      e.preventDefault();
    }
  };

  private onWindowBlur = () => {
    // Clear held inputs cleanly without auto-pausing (per Ultra Mode verification rule)
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.dragLookActive = false;
  };

  /**
   * Backgrounded tabs throttle rAF to ~1 Hz, and a suspended GPU can leave huge gaps.
   * Rebase the frame clock on return so the first frame back is a normal ~16ms step
   * instead of a 50ms clamp-worthy jump (update() clamps, but visual smoothing -
   * bodycam sway, recoil damp, particle decay - all read the same dt).
   */
  private onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      this.lastTimeMs = performance.now();
    }
    this.onWindowBlur();
  };

  private isModalInputActive(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.closest('[data-modal="true"]') !== null;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      const w = Math.max(320, this.container.clientWidth || window.innerWidth);
      const h = Math.max(240, this.container.clientHeight || window.innerHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this.resizeObserver.observe(this.container);
  }

  // --- Combat, Weapons & Abilities ---
  private switchSlot(slot: 1 | 2 | 3): void {
    if (this.activeSlot === slot) return;
    this.activeSlot = slot;
    this.reloading = false;
    this.shotIndexInSpray = 0;
    this.inspectTimer = 0;
    this.burstRemaining = 0;
    this.barrelHeat = 0;
    this.boltBlowback = 0;
    this.rebuildViewmodel();
    this.audio.playReload();
    this.pushHudSnapshot();
  }

  private getActiveFireMode(): FireMode {
    const wId = this.getActiveWeaponId();
    const supported = getSupportedFireModes(wId);
    const saved = this.fireModeByWeapon[wId];
    if (saved && supported.includes(saved)) return saved;
    return supported[0];
  }

  private cycleActiveFireMode(): void {
    const wId = this.getActiveWeaponId();
    if (WEAPONS[wId].isMelee) return;
    const current = this.getActiveFireMode();
    const next = cycleFireMode(wId, current);
    if (next === current) return;
    this.fireModeByWeapon[wId] = next;
    this.burstRemaining = 0;
    this.audio.playSelectorClick();
    this.pushHudSnapshot();
  }

  private startReload(): void {
    const wId = this.getActiveWeaponId();
    const weapon = WEAPONS[wId];
    if (weapon.isMelee || this.reloading) return;
    const stats = this.getWeaponStats(wId);
    const pool = this.ammoByWeapon[wId];
    if (pool.mag >= stats.magSize || pool.reserve <= 0) return;

    this.plateTimer = 0;
    this.inspectTimer = 0;
    this.burstRemaining = 0;
    this.reloading = true;
    let mult = 1.0;
    if (this.operatorId === 'almila') mult *= 0.75; // +25% faster passive
    if (this.operatorId === 'kursad' && this.kursadReloadBuffTimer > 0) mult *= 0.82; // +18% kill passive
    this.reloadDuration = Math.max(0.6, stats.reloadTime * mult);
    this.reloadTimer = this.reloadDuration;
    this.audio.playReload(this.reloadDuration);
    this.pushHudSnapshot();
  }

  private tryStartSlide(): void {
    const speed = Math.hypot(this.vx, this.vz);
    // Moving quickly on ground -> Tactical Slide; slow/stationary -> Crouch toggle (supports Borte 0 dB crouch stealth!)
    if (!this.grounded || speed < 2.2 || this.slideTimer > 0 || this.slideCooldown > 0) {
      if (this.slideTimer <= 0) {
        this.crouchToggle = !this.crouchToggle;
        this.isCrouching = this.crouchToggle;
        this.pushHudSnapshot();
      }
      return;
    }
    this.crouchToggle = false;
    this.isCrouching = false;
    this.plateTimer = 0;
    this.slideTimer = 0.55;
    this.slideCooldown = 1.1; // Spec: 1.1s slide cooldown
    this.slideDirX = this.vx / speed;
    this.slideDirZ = this.vz / speed;
    if (this.arena) {
      this.audio.playFootstep(this.getGroundSurfaceMaterial(), 'slide');
    }
    this.pushHudSnapshot();
  }

  private triggerOperatorAbility(): void {
    if (this.abilityState !== 'ready') return;
    const op = OPERATORS[this.operatorId];
    this.abilityState = 'active';
    this.abilityTimer = op.durationSec;
    this.audio.playAbility(380, 920);

    if (this.operatorId === 'borte') {
      // Raven Thermal UAV: highlights enemies through walls for 6s
      this.showBanner('OP_BORTE_ACTIVE');
    } else if (this.operatorId === 'tugrul') {
      // 350 HP Ballistic Shield + front flash burst
      this.shieldHp = 350;
      if (this.shieldMesh) this.shieldMesh.visible = true;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dist = Math.hypot(e.x - this.px, e.z - this.pz);
        if (dist < 14) e.stunTimer = Math.max(e.stunTimer, 2.5);
      }
      this.showBanner('OP_TUGRUL_ACTIVE');
    } else if (this.operatorId === 'almila') {
      // Nano-Stim: instant +45 HP & armor boost
      this.hp = Math.min(this.maxHp, this.hp + 45);
      this.armor = Math.min(this.maxArmor, this.armor + 25);
      this.showBanner('OP_ALMILA_ACTIVE');
    } else if (this.operatorId === 'kursad') {
      // 12m EMP Shock Cell disabling enemies/turrets
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dist = Math.hypot(e.x - this.px, e.z - this.pz);
        if (dist <= 16) {
          e.stunTimer = 5.5;
          this.spawnParticles(e.x, e.y + 1.2, e.z, 10, 0x38bdf8, 4.5);
        }
      }
      this.audio.playExplosion();
      this.showBanner('OP_KURSAD_ACTIVE');
    } else if (this.operatorId === 'tomris') {
      // Optical Refraction Cloak (breaks on firing)
      this.showBanner('OP_TOMRIS_ACTIVE');
    } else if (this.operatorId === 'bilge') {
      // Deploy 200 HP Autonomous Suppression Turret in front of player
      if (this.activeTurret) {
        this.scene.remove(this.activeTurret.root);
        this.disposeObject3D(this.activeTurret.root);
      }
      const tx = this.px - Math.sin(this.yaw) * 2.4;
      const tz = this.pz - Math.cos(this.yaw) * 2.4;
      const turret = buildTurretModel(this.mats);
      turret.root.position.set(tx, this.py, tz);
      this.scene.add(turret.root);
      this.activeTurret = {
        root: turret.root,
        headPivot: turret.headPivot,
        x: tx,
        y: this.py,
        z: tz,
        hp: 200,
        life: op.durationSec,
        fireCooldown: 0.3,
      };
      this.showBanner('OP_BILGE_ACTIVE');
    }

    this.pushHudSnapshot();
  }

  private throwVolumetricSmoke(): void {
    if (this.smokesCount <= 0) return;
    this.smokesCount--;
    const sx = THREE.MathUtils.clamp(
      this.px - Math.sin(this.yaw) * 9,
      -(this.arena?.arenaBound ?? 32),
      this.arena?.arenaBound ?? 32
    );
    const sz = THREE.MathUtils.clamp(
      this.pz - Math.cos(this.yaw) * 9,
      -(this.arena?.arenaBound ?? 32),
      this.arena?.arenaBound ?? 32
    );

    const smokeGroup = new THREE.Group();
    const smokeHandle = createVolumetricSmokeMaterial();
    // 5 overlapping billowing spheres forming a rich volumetric 3D cloud
    const offsets: Array<[number, number, number, number]> = [
      [0, 1.8, 0, 2.5],
      [-1.3, 1.4, 0.8, 1.95],
      [1.3, 1.5, -0.7, 2.05],
      [0.4, 2.5, 0.9, 1.7],
      [-0.7, 1.3, -1.2, 1.85],
    ];
    for (const [ox, oy, oz, rad] of offsets) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 2), smokeHandle.material);
      puff.position.set(ox, oy, oz);
      smokeGroup.add(puff);
    }
    smokeGroup.position.set(sx, 0, sz);
    this.scene.add(smokeGroup);
    this.activeSmokes.push({
      group: smokeGroup,
      mat: smokeHandle,
      x: sx,
      z: sz,
      radius: 3.6,
      life: 14,
      cutoutTimer: 0,
    });
    this.audio.playAbility(240, 110);
    this.pushHudSnapshot();
  }

  private throwFlashbang(): void {
    if (this.flashesCount <= 0) return;
    this.flashesCount--;
    // Raycast forward up to 10m so flashbang bounces off close walls instead of clipping through
    let popDist = 10;
    if (this.arena) {
      this.camera.getWorldPosition(_v1);
      this.camera.getWorldDirection(_dir);
      this.raycaster.set(_v1, _dir);
      this.raycaster.far = 10;
      const wallHits = this.raycaster.intersectObjects(this.arena.shootableMeshes, false);
      if (wallHits.length > 0) {
        popDist = Math.max(1.2, wallHits[0].distance - 0.6);
      }
    }
    const fx = this.px - Math.sin(this.yaw) * popDist;
    const fz = this.pz - Math.cos(this.yaw) * popDist;
    this.audio.playExplosion();
    this.spawnParticles(fx, 1.2, fz, 18, 0xffffff, 8);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);

    // Self-flash glare when detonating right in front of player's face
    if (popDist < 5.5) {
      this.flashBlind = Math.max(this.flashBlind, 0.72 * (1 - popDist / 6.5));
    }

    // Blast inside volumetric smoke carves a 2.5s radial visibility cutout!
    for (const smoke of this.activeSmokes) {
      if (Math.hypot(smoke.x - fx, smoke.z - fz) < smoke.radius + 4.5) {
        smoke.cutoutTimer = 2.5;
      }
    }
    // Stun nearby enemies and alert distant guards via explosion acoustic wave
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.hypot(e.x - fx, e.z - fz) < 12) {
        e.stunTimer = Math.max(e.stunTimer, 3.5);
      }
    }
    this.notifyEnemiesOfSound(fx, fz, 'explosion');
    this.suppression = Math.min(1, this.suppression + (popDist < 6 ? 0.55 : 0.2));
    this.dynamicChromaticKick = Math.min(0.18, this.dynamicChromaticKick + 0.12);
    this.pushHudSnapshot();
  }

  private equipArmorPlate(): void {
    if (this.platesCount <= 0 || this.armor >= this.maxArmor || this.plateTimer > 0) return;
    // Almila passive: +25% faster armor plate equip (1.05s vs 1.4s)
    this.plateDuration = this.operatorId === 'almila' ? 1.05 : 1.4;
    this.plateTimer = this.plateDuration;
    this.inspectTimer = 0;
    this.reloading = false;
    this.audio.playReload();
    this.pushHudSnapshot();
  }

  private triggerScorestreak(): void {
    const streak = getUnlockedScorestreak(this.score, this.usedStreaks);
    if (!streak) return;
    this.usedStreaks.add(streak.id);
    this.showBanner(streak.nameKey);
    this.audio.playAbility(320, 1080);

    if (streak.id === 'uav') {
      // Dedicated UAV timer so it never clobbers operator abilities
      this.uavTimer = Math.max(this.uavTimer, 10);
    } else if (streak.id === 'jammer') {
      for (const e of this.enemies) {
        if (e.alive) e.stunTimer = Math.max(e.stunTimer, 4.5);
      }
    } else if (streak.id === 'mortar') {
      this.audio.playExplosion();
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.6);
      for (const e of this.enemies) {
        if (e.alive) {
          this.applyDamageToEnemy(e, 65, false, this.getActiveWeaponId());
          this.spawnParticles(e.x, e.y + 1, e.z, 14, 0xf59e0b, 8);
        }
      }
      for (const s of this.activeSmokes) s.cutoutTimer = 2.5;
    } else if (streak.id === 'supply') {
      this.hp = this.maxHp;
      this.armor = this.maxArmor;
      this.smokesCount = Math.min(3, this.smokesCount + 1);
      this.platesCount = Math.min(4, this.platesCount + 2);
      this.resetAmmoPools();
    }
    this.pushHudSnapshot();
  }

  private tryFireWeapon(isTriggerPull = true): void {
    if (this.fireCooldown > 0 || this.reloading || this.ziplineActive) return;
    this.plateTimer = 0;
    this.inspectTimer = 0;
    const wId = this.getActiveWeaponId();
    const weapon = WEAPONS[wId];
    const stats = this.getWeaponStats(wId);
    const pool = this.ammoByWeapon[wId];
    const fireMode = this.getActiveFireMode();
    const fmMods = getFireModeModifiers(fireMode);

    // Firing cancels Tomris Optical Cloak
    if (this.operatorId === 'tomris' && this.abilityState === 'active') {
      this.abilityState = 'cooldown';
      this.abilityTimer = OPERATORS.tomris.cooldownSec;
    }

    if (!weapon.isMelee) {
      if (pool.mag <= 0) {
        this.burstRemaining = 0;
        if (pool.reserve > 0) {
          this.startReload();
        } else {
          this.fireCooldown = 0.22;
          this.audio.playEmptyClick();
        }
        return;
      }
      pool.mag--;
    }

    this.fireCooldown = 60 / (stats.rpm * fmMods.cadenceMult);
    this.shotsFired++;
    this.recoilKickZ = weapon.isMelee ? -0.14 : 0.085;
    this.muzzleFlashTimer = 0.045;
    this.audio.playGunshot(wId, stats.suppressed);

    if (!weapon.isMelee) {
      this.muzzlePointLight.intensity = stats.suppressed
        ? 1.6
        : weapon.id === 'bora338'
        ? 6.2
        : 4.4;
      this.barrelHeat = Math.min(1, this.barrelHeat + getShotHeatDelta(wId));
      this.boltBlowback = 1.0;
      if (isTriggerPull && fireMode === 'burst') {
        this.burstRemaining = fmMods.burstCount - 1;
      }
      if (pool.mag <= Math.ceil(stats.magSize * 0.25)) {
        this.audio.playLowAmmoClick(pool.mag / Math.max(1, stats.magSize));
      }
    }

    if (this.viewmodelObj && !weapon.isMelee) {
      this.viewmodelObj.muzzleFlash.visible = true;
      this.viewmodelObj.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    }

    const moveSpeedRatio = Math.min(1, Math.hypot(this.vx, this.vz) / weapon.moveSpeed);
    const recoil = computeShotRecoil({
      weapon,
      shotIndex: this.shotIndexInSpray,
      recoilMult: stats.recoilMult * fmMods.recoilMult,
      isAds: this.mouseAdsHeld,
      isCrouching: this.isCrouching || this.slideTimer > 0,
      moveSpeedRatio,
      isAirborne: !this.grounded,
    });
    const effectiveSpread =
      recoil.spreadRad *
      fmMods.spreadMult *
      computeLaserSpreadMultiplier(this.laserOn, this.mouseAdsHeld) *
      (this.breathHold.holding ? 0.55 : 1.0);
    this.shotIndexInSpray++;
    this.sprayResetTimer = 0.34;
    this.recoilPitch += recoil.pitchKick;
    this.recoilYaw += recoil.yawKick;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + (weapon.id === 'bora338' ? 0.28 : 0.08));
    triggerBodycamShotImpulse(
      this.bodycam,
      weapon.id === 'bora338' || weapon.id === 'turan12' ? 1.45 : 0.72,
      recoil.yawKick >= 0 ? 1 : -1
    );
    this.dynamicChromaticKick = Math.min(
      0.16,
      this.dynamicChromaticKick + (weapon.id === 'bora338' ? 0.08 : 0.025)
    );

    if (!weapon.isMelee) {
      this.ejectBrassShell();
      // Fine hot propellant sparks emitted at barrel tip (never occluding center sightline)
      this.camera.getWorldPosition(_v1);
      this.camera.getWorldDirection(_dir);
      _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      _v2
        .copy(_v1)
        .addScaledVector(_dir, 1.08)
        .addScaledVector(_right, this.mouseAdsHeld ? 0.0 : 0.16);
      _v2.y -= 0.13;
      this.spawnParticles(_v2.x, _v2.y, _v2.z, 3, 0xfcd34d, 2.2, 0.16);
      this.notifyEnemiesOfSound(
        this.px,
        this.pz,
        stats.suppressed ? 'gunshot_suppressed' : 'gunshot_loud'
      );
    }

    // Raycast from camera center with computed spread (handles multi-pellet shotgun too)
    const enemyHitMeshes: THREE.Object3D[] = [];
    for (const e of this.enemies) {
      if (e.alive) {
        enemyHitMeshes.push(e.headMesh, e.bodyMesh);
      }
    }
    const worldMeshes = this.arena ? this.arena.shootableMeshes : [];

    for (let p = 0; p < weapon.pellets; p++) {
      const spreadX = (Math.random() - 0.5) * effectiveSpread * 2;
      const spreadY = (Math.random() - 0.5) * effectiveSpread * 2;

      this.camera.getWorldPosition(_v1);
      this.camera.getWorldDirection(_dir);
      _dir.x += spreadX;
      _dir.y += spreadY;
      _dir.normalize();

      const maxDist = weapon.isMelee ? 2.6 : 160;
      this.raycaster.set(_v1, _dir);
      this.raycaster.far = maxDist;

      const worldHits = this.raycaster.intersectObjects(worldMeshes, false);
      const enemyHits = this.raycaster.intersectObjects(enemyHitMeshes, false);

      let firstWallDist = worldHits.length > 0 ? worldHits[0].distance : maxDist;
      let wallMat: WallbangMaterial | undefined =
        worldHits.length > 0 ? (worldHits[0].object.userData.wallbang as WallbangMaterial) : undefined;

      // Muzzle tracer start
      _v2.copy(_v1).addScaledVector(_dir, 0.7);
      _v2.y -= 0.08;

      if (enemyHits.length > 0) {
        const hit = enemyHits[0];
        const enemyId = hit.object.userData.entityId as string;
        const isHead = hit.object.userData.hitPart === 'head';
        const enemy = this.enemies.find((en) => en.id === enemyId);

        const blockedByWall = hit.distance > firstWallDist;
        const canWallbang = blockedByWall && wallMat && wallMat !== 'stone';

        if (enemy && (!blockedByWall || canWallbang)) {
          if (blockedByWall && worldHits.length > 0) {
            const destId = worldHits[0].object.userData.destructibleId as string | undefined;
            if (destId) {
              this.damageDestructibleProp(destId, stats.damage, worldHits[0].point);
            }
          }
          const evalResult = evaluateHybridBallistics({
            distanceMeters: hit.distance,
            baseDamage: stats.damage,
            headshot: isHead,
            headshotMult: stats.headshotMult,
            muzzleVelocity: stats.muzzleVelocity,
            wallbangThrough: blockedByWall ? wallMat : undefined,
          });

          if (evalResult.mode === 'hitscan' || hit.distance <= HITSCAN_THRESHOLD_METERS) {
            // Instant 0-35m crisp hitscan
            this.applyDamageToEnemy(enemy, evalResult.effectiveDamage, isHead, wId);
            this.spawnParticles(hit.point.x, hit.point.y, hit.point.z, isHead ? 14 : 7, isHead ? 0xf59e0b : 0x2dd4bf, 5.5);
            if (!weapon.isMelee) this.spawnTracer(_v2, hit.point, isHead ? 0xf59e0b : 0x2dd4bf);
          } else {
            // > 35m realistic physical gravity projectile (base damage without double headshot scaling!)
            const baseProjDmg = computeProjectileBaseDamage(
              stats.damage,
              blockedByWall ? wallMat : undefined
            );
            if (baseProjDmg > 0) {
              this.spawnProjectile(
                _v2,
                _dir,
                stats.muzzleVelocity * 0.14,
                baseProjDmg,
                stats.headshotMult,
                true
              );
            }
          }
          continue;
        }
      }

      if (worldHits.length > 0 && !weapon.isMelee) {
        const wh = worldHits[0];
        const barrelId = wh.object.userData.hazardBarrelId as string | undefined;
        const destId = wh.object.userData.destructibleId as string | undefined;
        if (barrelId) {
          this.damageHazardBarrel(barrelId, stats.damage, wh.point);
        } else if (destId) {
          this.damageDestructibleProp(destId, stats.damage, wh.point);
        } else {
          this.stampBulletDecal(wh, wallMat);
          const impactHex =
            wallMat === 'metal' ? 0xfbbf24 : wallMat === 'wood' ? 0x8c6239 : 0xd4c3a3;
          this.spawnParticles(
            wh.point.x,
            wh.point.y,
            wh.point.z,
            wallMat === 'metal' ? 7 : 5,
            impactHex,
            wallMat === 'metal' ? 5.6 : 4
          );
        }
        if (p === 0 && wallMat) {
          this.audio.playImpact(wallMat);
        }
        this.spawnTracer(_v2, wh.point, 0x94a3b8);
      } else if (!weapon.isMelee) {
        _v3.copy(_v1).addScaledVector(_dir, 60);
        this.spawnTracer(_v2, _v3, 0x94a3b8);
      }
    }

    if (!weapon.isMelee && pool.mag === 0 && pool.reserve > 0) {
      this.startReload();
    }
    this.pushHudSnapshot();
  }

  private spawnHazardBarrels(): void {
    if (!this.arena) return;
    const spotsByMode: Record<GameModeId, Array<[number, number]>> = {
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
    const spots = spotsByMode[this.mode];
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
      const stripeWave = smoothstep(
        0.46,
        0.54,
        fract(uv().x.mul(7.0).add(uv().y.mul(3.2)))
      );
      const hazardBand = mix(color(0x16191f), color(0xf59e0b), stripeWave);
      const bodyPaint = mix(color(0x9b1c1c), hazardBand, bandMask);
      drumMat.colorNode = bodyPaint;
      drumMat.emissiveNode = color(0xff5a1f).mul(uHeat);

      const group = new THREE.Group();
      group.position.set(bx, 0, bz);

      const hitMesh = new THREE.Mesh(drumGeo.clone(), drumMat);
      hitMesh.position.y = 0.54;
      hitMesh.castShadow = !this.isSoftwareGl;
      hitMesh.receiveShadow = true;
      hitMesh.userData = { hazardBarrelId: id, wallbang: 'metal' as WallbangMaterial };
      group.add(hitMesh);

      const hoopMat = this.mats.obsidianMetal;
      for (const hy of [0.18, 0.54, 0.9]) {
        const hoop = new THREE.Mesh(hoopGeo.clone(), hoopMat);
        hoop.position.y = hy;
        group.add(hoop);
      }

      this.scene.add(group);
      this.arena!.shootableMeshes.push(hitMesh);
      this.hazardBarrels.push({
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

  private damageHazardBarrel(barrelId: string, damage: number, hitPoint: THREE.Vector3): void {
    const barrel = this.hazardBarrels.find((b) => b.state.id === barrelId);
    if (!barrel || barrel.state.detonated) return;

    const outcome = evaluateBarrelDamage(barrel.state, damage);
    this.spawnParticles(hitPoint.x, hitPoint.y, hitPoint.z, 7, 0xfbbf24, 5.4, 0.25);
    this.hitmarkerType = 'body';
    this.hitmarkerTimer = 0.14;
    this.audio.playHitmarker(false, false);

    if (outcome.leakingStarted) {
      this.audio.playBarrelHiss();
    }
    if (outcome.detonatedNow) {
      this.detonateHazardBarrel(barrel);
    }
  }

  private detonateHazardBarrel(barrel: HazardBarrelRuntime): void {
    barrel.state.detonated = true;
    barrel.state.leaking = false;
    barrel.group.visible = false;
    if (this.arena) {
      const idx = this.arena.shootableMeshes.indexOf(barrel.hitMesh);
      if (idx !== -1) this.arena.shootableMeshes.splice(idx, 1);
    }

    const bx = barrel.state.x;
    const by = barrel.state.y;
    const bz = barrel.state.z;
    const distPlayer = Math.hypot(this.px - bx, this.pz - bz);

    // Spatial blast audio + transient zero-shadow orange fireball flash
    this.audio.playBarrelExplosion(distPlayer);
    this.blastPointLight.position.set(bx, by + 1.1, bz);
    this.blastPointLight.intensity = 95;
    this.notifyEnemiesOfSound(bx, bz, 'gunshot_loud');

    // Layered fireball, bright ember core, and heavy scorch smoke VFX
    this.spawnParticles(bx, by + 0.5, bz, 26, 0xff6b1a, 11.5, 0.72);
    this.spawnParticles(bx, by + 0.8, bz, 18, 0xfde047, 13.5, 0.32);
    this.spawnParticles(bx, by + 1.1, bz, 16, 0x334155, 6.2, 1.15);

    // Apply radial blast damage to nearby enemies
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const d = Math.hypot(enemy.x - bx, enemy.z - bz);
      const blast = computeBlastFalloff(d, 8.8, 140);
      if (blast.inRadius && blast.damage > 0) {
        this.applyDamageToEnemy(enemy, blast.damage, false, this.getActiveWeaponId());
      }
    }

    // Apply camera shockwave trauma, suppression, and close-range self-damage to player
    const playerBlast = computeBlastFalloff(distPlayer, 8.8, 72);
    if (playerBlast.inRadius) {
      this.cameraTrauma = Math.min(1, this.cameraTrauma + playerBlast.trauma);
      this.suppression = Math.min(1, this.suppression + playerBlast.suppression);
      this.dynamicChromaticKick = Math.min(0.18, this.dynamicChromaticKick + 0.09);
      if (playerBlast.damage > 8) {
        this.applyDamageToPlayer(playerBlast.damage, true, bx, bz);
      }
    } else if (distPlayer < 26) {
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.24 * (1 - distPlayer / 26));
    }

    // Trigger chain-reaction detonations on nearby intact barrels
    for (const other of this.hazardBarrels) {
      if (other === barrel || other.state.detonated) continue;
      const dOther = Math.hypot(other.state.x - bx, other.state.z - bz);
      const chain = computeBlastFalloff(dOther, 8.8, 140);
      if (chain.triggersChain) {
        other.state.hp = 0;
        this.detonateHazardBarrel(other);
      }
    }
  }

  private updateHazardBarrels(dt: number): void {
    for (const barrel of this.hazardBarrels) {
      if (barrel.state.detonated) continue;
      if (barrel.state.leaking) {
        barrel.state.fuseTimer -= dt;
        barrel.uHeat.value = 0.65 + Math.sin(this.matchElapsed * 24) * 0.45;
        barrel.sparkTimer -= dt;
        if (barrel.sparkTimer <= 0) {
          barrel.sparkTimer = 0.14;
          this.spawnParticles(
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
          this.detonateHazardBarrel(barrel);
        }
      }
    }
  }

  private updateLaserSight(dt: number): void {
    this.laserBeamTime.value += dt;
    const weapon = WEAPONS[this.getActiveWeaponId()];
    if (
      !this.laserOn ||
      this.cameraMode !== 'fpp' ||
      this.reloading ||
      weapon.isMelee ||
      this.phase !== 'playing'
    ) {
      this.laserBeamMesh.visible = false;
      this.laserDotMesh.visible = false;
      return;
    }

    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_dir);
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    // Origin on right-hand weapon picatinny rail (tighter to centerline during ADS)
    _laserRail
      .copy(_v1)
      .addScaledVector(_dir, 0.56)
      .addScaledVector(_right, this.mouseAdsHeld ? 0.035 : 0.155);
    _laserRail.y -= this.mouseAdsHeld ? 0.065 : 0.115;

    const maxRange = 65;
    this.raycaster.set(_v1, _dir);
    this.raycaster.far = maxRange;

    let bestDist = maxRange;
    let hasSurfaceHit = false;

    if (this.arena) {
      this.laserHitsScratch.length = 0;
      this.raycaster.intersectObjects(
        this.arena.shootableMeshes,
        false,
        this.laserHitsScratch
      );
      if (this.laserHitsScratch.length > 0 && this.laserHitsScratch[0].distance < bestDist) {
        bestDist = this.laserHitsScratch[0].distance;
        _laserTarget.copy(this.laserHitsScratch[0].point);
        hasSurfaceHit = true;
      }
    }
    this.laserTargetsScratch.length = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      this.laserTargetsScratch.push(e.headMesh, e.bodyMesh);
    }
    if (this.laserTargetsScratch.length > 0) {
      this.laserHitsScratch.length = 0;
      this.raycaster.intersectObjects(
        this.laserTargetsScratch,
        false,
        this.laserHitsScratch
      );
      if (this.laserHitsScratch.length > 0 && this.laserHitsScratch[0].distance < bestDist) {
        bestDist = this.laserHitsScratch[0].distance;
        _laserTarget.copy(this.laserHitsScratch[0].point);
        hasSurfaceHit = true;
      }
    }

    if (!hasSurfaceHit) {
      _laserTarget.copy(_v1).addScaledVector(_dir, maxRange);
    }

    const beamLen = Math.max(0.15, _laserRail.distanceTo(_laserTarget));
    this.laserBeamMesh.position.copy(_laserRail);
    this.laserBeamMesh.lookAt(_laserTarget);
    this.laserBeamMesh.scale.set(1, 1, beamLen);
    this.laserBeamMesh.visible = true;

    if (hasSurfaceHit) {
      this.laserDotMesh.position.copy(_laserTarget).addScaledVector(_dir, -0.03);
      this.laserDotMesh.visible = true;
    } else {
      this.laserDotMesh.visible = false;
    }
  }

  private damageDestructibleProp(propId: string, damage: number, hitPoint: THREE.Vector3): void {
    if (!this.arena) return;
    const prop = this.arena.destructibles.find((d) => d.id === propId);
    if (!prop || prop.destroyed) return;

    prop.hp -= damage;
    prop.shakeTimer = 0.14;
    this.spawnParticles(hitPoint.x, hitPoint.y, hitPoint.z, 8, 0x8c6239, 5.2);

    if (prop.hp <= 0) {
      prop.destroyed = true;
      prop.mesh.visible = false;
      prop.collider.disabled = true;
      const idx = this.arena.shootableMeshes.indexOf(prop.mesh);
      if (idx !== -1) this.arena.shootableMeshes.splice(idx, 1);

      this.audio.playExplosion();
      this.spawnParticles(prop.x, prop.y + prop.h * 0.5, prop.z, 18, 0x9c6e41, 7.2);

      // Spawn physical tumbling wooden planks with gravity + floor bounce
      for (let i = 0; i < 8; i++) {
        const plank = new THREE.Mesh(this.plankGeo, this.mats.woodCrate);
        plank.position.set(
          prop.x + (Math.random() - 0.5) * prop.w * 0.7,
          prop.y + 0.25 + Math.random() * prop.h * 0.7,
          prop.z + (Math.random() - 0.5) * prop.d * 0.7
        );
        plank.rotation.set(
          Math.random() * Math.PI,
          Math.random() * Math.PI,
          Math.random() * Math.PI
        );
        plank.castShadow = !this.isSoftwareGl;
        this.scene.add(plank);
        this.debrisPieces.push({
          mesh: plank,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 6.5,
            2.4 + Math.random() * 3.8,
            (Math.random() - 0.5) * 6.5
          ),
          rotVel: new THREE.Vector3(
            (Math.random() - 0.5) * 11,
            (Math.random() - 0.5) * 11,
            (Math.random() - 0.5) * 11
          ),
          life: 3.4,
          maxLife: 3.4,
        });
      }
    }
  }

  private spawnProjectile(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    damage: number,
    headshotMult: number,
    fromPlayer: boolean
  ): void {
    for (const p of this.projectiles) {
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

  private applyDamageToEnemy(
    enemy: EnemyActor,
    dmg: number,
    headshot: boolean,
    weaponId: WeaponId
  ): void {
    if (!enemy.alive || dmg <= 0) return;
    enemy.hp -= dmg;
    enemy.hitFlashTimer = 0.08;
    this.shotsHit++;
    this.damageDealt += dmg;

    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.koTimer = 0.42;
      enemy.telegraphLaser.visible = false;
      this.eliminations++;
      this.roundElims++;
      if (headshot) this.headshots++;
      this.score += headshot ? 150 : 100;
      this.economy.credits = Math.min(16000, this.economy.credits + 300);
      this.hitmarkerType = 'kill';
      this.hitmarkerTimer = 0.28;
      this.hitstopTimer = headshot ? 0.055 : 0.035; // Tactile sim hitstop on elimination
      this.audio.playHitmarker(headshot, true);
      this.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, 20, headshot ? 0xf59e0b : 0xef4444, 7);

      const mk = evaluateMultiKill(this.multiKillStreak, this.timeSinceLastKill);
      this.multiKillStreak = mk.streakCount;
      this.timeSinceLastKill = 0;
      if (mk.tier !== 'none') {
        this.score += mk.bonusScore;
        this.multiKillTier = mk.tier;
        this.multiKillTimer = 2.6;
        this.audio.playMultiKillSting(mk.tier);
      }

      if (this.operatorId === 'kursad') {
        this.kursadReloadBuffTimer = 3.0; // Passive: +18% reload speed for 3s after kill
      }

      this.killFeed.unshift({
        id: this.killFeedSeq++,
        killer: OPERATORS[this.operatorId].id.toUpperCase(),
        victim: enemy.callsign,
        weaponKey: WEAPONS[weaponId].nameKey,
        headshot,
        isPlayerKiller: true,
        timestamp: performance.now(),
      });
      if (this.killFeed.length > 4) this.killFeed.pop();

      if (this.mode === 'raid_6v6') {
        this.playerScore++;
        enemy.respawnTimer = 4.5;
        if (this.playerScore >= GAME_MODES.raid_6v6.targetScore) {
          this.triggerMatchEnd(true);
        }
      } else if (this.mode === 'steppe_br') {
        this.playerScore++;
        const remaining = this.enemies.filter((e) => e.alive).length;
        if (remaining === 0) {
          this.triggerMatchEnd(true);
        }
      } else if (this.mode === 'otuken_5v5') {
        const remaining = this.enemies.filter((e) => e.alive).length;
        if (remaining === 0) {
          this.finishOtukenRound(true, this.bombPlanted);
        }
      }
    } else {
      this.hitmarkerType = headshot ? 'head' : 'body';
      this.hitmarkerTimer = 0.18;
      this.audio.playHitmarker(headshot, false);
      // Taking fire alerts the target immediately and triggers tactical cover retreat
      enemy.alertLevel = 1;
      enemy.investigateX = this.px;
      enemy.investigateZ = this.pz;
      if (this.arena && enemy.hp < enemy.maxHp * 0.78 && enemy.state !== 'taking_cover' && enemy.state !== 'in_cover') {
        const occupied = this.enemies
          .filter((other) => other.alive && other.id !== enemy.id && other.hasCover)
          .map((other) => ({ x: other.coverX, z: other.coverZ }));
        const spot = findBestCoverSpot({
          enemyX: enemy.x,
          enemyZ: enemy.z,
          threatX: this.px,
          threatZ: this.pz,
          colliders: this.arena.colliders,
          arenaBound: this.arena.arenaBound,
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

  private applyDamageToPlayer(
    amount: number,
    isExplosive = false,
    attackerX?: number,
    attackerZ?: number
  ): void {
    if (this.pendingOutcome || this.phase !== 'playing') return;
    if (attackerX !== undefined && attackerZ !== undefined) {
      this.lastDamageAttackerX = attackerX;
      this.lastDamageAttackerZ = attackerZ;
      this.damageDirAlpha = 1.0;
    }
    let dmg = amount;
    if (isExplosive && this.operatorId === 'tugrul') {
      dmg *= 0.8; // Passive: -20% explosive damage
    }
    // Tugrul active ballistic shield absorbs incoming frontal fire!
    if (this.operatorId === 'tugrul' && this.abilityState === 'active' && this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, dmg);
      this.shieldHp -= absorbed;
      dmg -= absorbed;
      if (this.shieldHp <= 0 && this.shieldMesh) {
        this.shieldMesh.visible = false;
      }
    }

    if (dmg <= 0) return;

    // Armor absorbs 55% of damage until depleted
    const prevArmor = this.armor;
    if (this.armor > 0) {
      const armorDmg = Math.min(this.armor, dmg * 0.55);
      this.armor = Math.max(0, this.armor - armorDmg);
      dmg -= armorDmg;
    }
    const armorBroken = prevArmor > 0 && this.armor <= 0;

    this.hp = Math.max(0, this.hp - dmg);
    this.damageFlash = 0.65;
    this.suppression = Math.min(1, this.suppression + (isExplosive ? 0.45 : 0.28));
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.25);
    this.dynamicChromaticKick = Math.min(0.18, this.dynamicChromaticKick + 0.11);
    triggerBodycamShotImpulse(this.bodycam, 1.35, Math.random() > 0.5 ? 1 : -1);
    this.audio.playDamageTaken(armorBroken);

    if (this.hp <= 0) {
      if (this.mode === 'otuken_5v5') {
        this.finishOtukenRound(false, false);
      } else if (this.mode === 'raid_6v6') {
        this.enemyScore++;
        if (this.enemyScore >= GAME_MODES.raid_6v6.targetScore) {
          this.triggerMatchEnd(false);
        } else {
          // Respawn via Dynamic Spawn-Flip (>= 22m safe distance)
          this.respawnPlayerSafe();
        }
      } else {
        this.triggerMatchEnd(false);
      }
    }
    this.pushHudSnapshot();
  }

  private respawnPlayerSafe(): void {
    if (!this.arena) return;
    const candidates = [
      { x: 0, z: 26 },
      { x: 0, z: -26 },
      { x: -24, z: 20 },
      { x: 24, z: 20 },
      { x: -24, z: -20 },
      { x: 24, z: -20 },
    ];
    const hostiles = this.enemies.filter((e) => e.alive).map((e) => ({ x: e.x, z: e.z }));
    const chosen = selectSafeSpawn(candidates, hostiles);
    this.px = chosen.x;
    this.pz = chosen.z;
    this.py = 0;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.audio.playAbility(340, 600);
  }

  private finishOtukenRound(playerWon: boolean, objBonus: boolean): void {
    this.economy = resolveRoundEconomy(this.economy, playerWon, this.roundElims, objBonus);
    this.playerScore = this.economy.playerRounds;
    this.enemyScore = this.economy.enemyRounds;

    const target = GAME_MODES.otuken_5v5.targetScore;
    if (this.economy.playerRounds >= target) {
      this.triggerMatchEnd(true);
      return;
    }
    if (this.economy.enemyRounds >= target) {
      this.triggerMatchEnd(false);
      return;
    }

    this.roundPhase = 'end';
    this.phaseTimer = 3.2;
    this.showBanner('UI_HUD_PHASE_END');
    this.audio.playOutcomeSting(playerWon);
    this.pushHudSnapshot();
  }

  private triggerMatchEnd(victory: boolean): void {
    if (this.pendingOutcome) return;
    this.pendingOutcome = victory ? 'victory' : 'defeat';
    this.defeatDelayTimer = victory ? 0.25 : 0.55; // Brief dramatic beat before end modal
    this.audio.playOutcomeSting(victory);
  }

  private finalizeMatchEnd(): void {
    const victory = this.pendingOutcome === 'victory';
    this.pendingOutcome = null;
    this.phase = 'gameover';
    this.audio.setAmbientPaused(true);
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    document.body.dataset.state = 'gameover';
    this.callbacks.onPhaseChange('gameover');
    this.callbacks.onMatchEnd({
      victory,
      eliminations: this.eliminations,
      headshots: this.headshots,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      damageDealt: Math.round(this.damageDealt),
      playerRounds: this.playerScore,
      enemyRounds: this.enemyScore,
      score: this.score,
      elapsedSec: Math.round(this.matchElapsed),
      mode: this.mode,
    });
  }

  private showBanner(key: LocalizationKey): void {
    this.bannerKey = key;
    this.bannerTimer = 3.2;
  }

  // --- Simulation Step ---
  private update(rawDt: number): void {
    const dt = Math.min(rawDt, 0.05); // Clamp frame delta time <= 50ms

    // Update TSL shaders (cloth/foliage wind, water ripples, wind-stream leaves, sunbeams, EMP, ocean)
    this.mats.windTimeUniform.value += dt;
    this.ppWindTime.value += dt;
    this.ppGrainTime.value = (this.ppGrainTime.value + dt * 7.3) % 100;
    this.dynamicChromaticKick = THREE.MathUtils.damp(this.dynamicChromaticKick, 0, 9.5, dt);
    const baseCa = this.mouseAdsHeld ? 0.025 : 0.048;
    const slideCa = this.slideTimer > 0 ? 0.055 : 0;
    this.ppChromaticStrength.value = baseCa + slideCa + this.dynamicChromaticKick;

    if (this.arena?.godRayMats) {
      for (const gMat of this.arena.godRayMats) {
        gMat.uTime.value += dt;
      }
    }
    if (this.arena?.empRingMat) {
      this.arena.empRingMat.uTime.value += dt;
    }
    if (this.arena?.oceanMat) {
      this.arena.oceanMat.uTime.value += dt;
    }

    if (this.phase === 'title') {
      this.updateTitleFlyover(dt);
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    // Pending victory/defeat beat
    if (this.pendingOutcome) {
      this.defeatDelayTimer -= dt;
      if (this.defeatDelayTimer <= 0) {
        this.finalizeMatchEnd();
      }
      return;
    }

    // Real-time visual feedback timers (always tick even during hitstop)
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0 && this.viewmodelObj) {
        this.viewmodelObj.muzzleFlash.visible = false;
      }
    }
    if (this.muzzlePointLight.intensity > 0.01) {
      this.muzzlePointLight.intensity = THREE.MathUtils.damp(
        this.muzzlePointLight.intensity,
        0,
        38,
        dt
      );
    } else {
      this.muzzlePointLight.intensity = 0;
    }
    if (this.blastPointLight.intensity > 0.05) {
      this.blastPointLight.intensity = THREE.MathUtils.damp(
        this.blastPointLight.intensity,
        0,
        9.5,
        dt
      );
    } else {
      this.blastPointLight.intensity = 0;
    }
    this.updateHazardBarrels(dt);
    this.updateLaserSight(dt);
    if (this.inspectTimer > 0) {
      this.inspectTimer = Math.max(0, this.inspectTimer - dt);
    }
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarkerType = 'none';
    }
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.9);
    this.damageDirAlpha = Math.max(0, this.damageDirAlpha - dt * 1.15);
    this.flashBlind = Math.max(0, this.flashBlind - dt * 0.9);
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.8);
    this.suppression = stepSuppression(this.suppression, dt, 0);
    this.ppVignetteStrength.value = 0.58 + this.suppression * 0.34;
    this.audio.setSuppressionMuffle(computeSuppressionCutoffHz(this.suppression));
    this.timeSinceLastKill += dt;
    if (this.multiKillTimer > 0) {
      this.multiKillTimer -= dt;
      if (this.multiKillTimer <= 0) {
        this.multiKillTier = 'none';
      }
    }

    // Update 3D tactical ping lifecycle & live enemy tracking
    if (this.activePing.active) {
      this.activePing.remainingSec -= dt;
      if (this.activePing.targetEnemyId) {
        const tracked = this.enemies.find(
          (en) => en.id === this.activePing.targetEnemyId && en.alive
        );
        if (tracked) {
          this.activePing.x = tracked.x;
          this.activePing.y = tracked.y;
          this.activePing.z = tracked.z;
          this.pingBeacon.position.set(tracked.x, tracked.y, tracked.z);
        } else {
          this.activePing.remainingSec = 0;
        }
      }
      if (this.activePing.remainingSec <= 0) {
        this.activePing.active = false;
        this.pingBeacon.visible = false;
      }
    }

    if (this.hp > 0 && this.hp <= 30) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        const severity = Math.min(1, (35 - this.hp) / 30);
        this.audio.playHeartbeat(severity);
        this.heartbeatTimer = 0.72 + (1 - severity) * 0.34;
      }
    } else {
      this.heartbeatTimer = 0;
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerKey = null;
    }

    // Hitstop pauses gameplay sim briefly while camera shake & hit flashes stay alive
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.updateCameraRig(dt);
      return;
    }

    const simDt = dt;
    this.matchElapsed += simDt;

    this.updatePlayerMovement(simDt);
    this.updateWeaponsAndAbility(simDt);
    this.updateModeRulesAndInteractables(simDt);
    this.updateEnemies(simDt);
    this.updateTurret(simDt);
    this.updateProjectiles(simDt);
    this.updateSmokesAndParticles(simDt);
    this.updateCameraRig(simDt);

    this.justPressed.clear();

    // Throttled HUD update (~10Hz) so React never reconciles at 60Hz
    this.hudSyncAcc += dt;
    if (this.hudSyncAcc >= 0.1) {
      this.hudSyncAcc = 0;
      this.pushHudSnapshot();
    }
  }

  private updateTitleFlyover(dt: number): void {
    if (!this.arena) return;
    this.flyoverAngle += dt * 0.14;
    const r = this.arena.flyoverRadius;
    const cx = this.arena.flyoverCenter.x;
    const cy = this.arena.flyoverCenter.y;
    const cz = this.arena.flyoverCenter.z;
    this.camera.position.set(
      cx + Math.sin(this.flyoverAngle) * r,
      cy + 7.5 + Math.sin(this.flyoverAngle * 1.6) * 1.6,
      cz + Math.cos(this.flyoverAngle) * r
    );
    this.camera.lookAt(cx, cy - 1.2, cz);
    this.weaponMount.visible = false;
  }

  private updatePlayerMovement(dt: number): void {
    if (!this.arena) return;
    this.weaponMount.visible = this.cameraMode === 'fpp';

    // Arrow key camera turning fallback (enables keyboard-only play & headless testing)
    const turnSpeed = 2.1;
    if (this.heldKeys.has('ArrowLeft')) {
      this.yaw += turnSpeed * dt;
      this.frameLookDeltaYaw += turnSpeed * dt;
    }
    if (this.heldKeys.has('ArrowRight')) {
      this.yaw -= turnSpeed * dt;
      this.frameLookDeltaYaw -= turnSpeed * dt;
    }
    if (this.heldKeys.has('ArrowUp')) {
      this.pitch = THREE.MathUtils.clamp(this.pitch + 1.4 * dt, -Math.PI * 0.44, Math.PI * 0.44);
      this.frameLookDeltaPitch += 1.4 * dt;
    }
    if (this.heldKeys.has('ArrowDown')) {
      this.pitch = THREE.MathUtils.clamp(this.pitch - 1.4 * dt, -Math.PI * 0.44, Math.PI * 0.44);
      this.frameLookDeltaPitch -= 1.4 * dt;
    }

    // Active Zipline ride (Caspian Rig)
    if (this.ziplineActive) {
      this.ziplineT = Math.min(1, this.ziplineT + dt * 0.55);
      this.px = THREE.MathUtils.lerp(this.ziplineFrom.x, this.ziplineTo.x, this.ziplineT);
      this.py =
        THREE.MathUtils.lerp(this.ziplineFrom.y, this.ziplineTo.y, this.ziplineT) +
        Math.sin(this.ziplineT * Math.PI) * 3.8;
      this.pz = THREE.MathUtils.lerp(this.ziplineFrom.z, this.ziplineTo.z, this.ziplineT);
      if (this.ziplineT >= 1) {
        this.ziplineActive = false;
        this.py = 0;
      }
      return;
    }

    // Crouch state (Ctrl hold or stationary C toggle)
    const holdCtrl = this.heldKeys.has('ControlLeft') || this.heldKeys.has('ControlRight');
    this.isCrouching = this.slideTimer <= 0 && (holdCtrl || this.crouchToggle);

    // Peek Lean (Q / E => ±18°)
    const targetTilt =
      (this.heldKeys.has('KeyQ') ? 1 : 0) - (this.heldKeys.has('KeyE') && !this.getNearInteractable() ? 1 : 0);
    this.peekTilt = THREE.MathUtils.damp(this.peekTilt, targetTilt, 12, dt);

    // Cooldowns
    if (this.slideCooldown > 0) this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    const wId = this.getActiveWeaponId();
    const weapon = WEAPONS[wId];
    const isSilentWalk = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');

    let targetSpeed = weapon.moveSpeed;
    if (weapon.isMelee && this.operatorId === 'tomris') {
      targetSpeed *= 1.15; // Tomris Passive: +15% knife sprint speed
    }
    if (isSilentWalk) targetSpeed = 3.0;
    if (this.isCrouching) targetSpeed = Math.min(targetSpeed, weapon.moveSpeed * 0.56);
    if (this.mouseAdsHeld) targetSpeed *= 0.68;

    let moveForward = (this.heldKeys.has('KeyW') ? 1 : 0) - (this.heldKeys.has('KeyS') ? 1 : 0);
    let moveRight = (this.heldKeys.has('KeyD') ? 1 : 0) - (this.heldKeys.has('KeyA') ? 1 : 0);

    if (this.buyMenuOpen) {
      moveForward = 0;
      moveRight = 0;
    }

    _forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
      const slideSpeed = 8.8 * (0.45 + 0.55 * (this.slideTimer / 0.55));
      this.vx = this.slideDirX * slideSpeed;
      this.vz = this.slideDirZ * slideSpeed;
    } else {
      const len = Math.hypot(moveForward, moveRight);
      let tvx = 0;
      let tvz = 0;
      if (len > 0) {
        const nf = moveForward / len;
        const nr = moveRight / len;
        tvx = (_forward.x * nf + _right.x * nr) * targetSpeed;
        tvz = (_forward.z * nf + _right.z * nr) * targetSpeed;
      }
      const accel = this.grounded ? 14 : 4.5;
      this.vx = THREE.MathUtils.damp(this.vx, tvx, accel, dt);
      this.vz = THREE.MathUtils.damp(this.vz, tvz, accel, dt);
    }

    // Coyote time & buffered Jump + Vault/Mantle over 60-210 cm obstacles
    if (this.grounded) {
      this.coyoteTimer = 0.11;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.vy = 6.2;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.slideTimer = 0;
      this.crouchToggle = false;
    }

    // Gravity
    this.vy -= 18.5 * dt;

    // Horizontal movement with smooth AABB collision & vault/mantle check
    const playerRadius = 0.48;
    const nextX = THREE.MathUtils.clamp(
      this.px + this.vx * dt,
      -this.arena.arenaBound,
      this.arena.arenaBound
    );
    const nextZ = THREE.MathUtils.clamp(
      this.pz + this.vz * dt,
      -this.arena.arenaBound,
      this.arena.arenaBound
    );

    const resolveAxis = (candX: number, candZ: number): boolean => {
      for (const box of this.arena!.colliders) {
        if (box.disabled) continue;
        if (this.py + 0.35 >= box.maxY) continue; // Standing above box / catwalk lip
        if (this.py + 1.65 <= box.minY) continue; // Walking underneath elevated catwalk slab
        if (
          candX + playerRadius > box.minX &&
          candX - playerRadius < box.maxX &&
          candZ + playerRadius > box.minZ &&
          candZ - playerRadius < box.maxZ
        ) {
          // Vault / Mantle over 60-210 cm cover when pressing Space!
          if (box.vaultable && this.heldKeys.has('Space') && box.maxY - this.py <= 2.1) {
            this.py = Math.max(this.py, box.maxY + 0.05);
            this.vy = Math.max(this.vy, 3.2);
            return false;
          }
          return true;
        }
      }
      return false;
    };

    if (!resolveAxis(nextX, this.pz)) this.px = nextX;
    else this.vx = 0;

    if (!resolveAxis(this.px, nextZ)) this.pz = nextZ;
    else this.vz = 0;

    // Vertical floor, elevated catwalk & sloped ramp landing check
    let floorY = 0;
    for (const ramp of this.arena.ramps) {
      if (
        this.px >= ramp.minX &&
        this.px <= ramp.maxX &&
        this.pz >= ramp.minZ &&
        this.pz <= ramp.maxZ
      ) {
        const span = ramp.axis === 'z' ? ramp.maxZ - ramp.minZ : ramp.maxX - ramp.minX;
        const t =
          span > 0.001
            ? THREE.MathUtils.clamp(
                ((ramp.axis === 'z' ? this.pz - ramp.minZ : this.px - ramp.minX)) / span,
                0,
                1
              )
            : 0;
        const rampY = THREE.MathUtils.lerp(ramp.yStart, ramp.yEnd, t);
        if (this.py >= rampY - 0.65) {
          floorY = Math.max(floorY, rampY);
        }
      }
    }

    for (const box of this.arena.colliders) {
      if (box.disabled) continue;
      if (
        this.px + playerRadius * 0.8 > box.minX &&
        this.px - playerRadius * 0.8 < box.maxX &&
        this.pz + playerRadius * 0.8 > box.minZ &&
        this.pz - playerRadius * 0.8 < box.maxZ
      ) {
        if (this.py >= box.maxY - 0.4) {
          floorY = Math.max(floorY, box.maxY);
        }
      }
    }

    const wasGrounded = this.grounded;
    const prevVy = this.vy;
    this.py += this.vy * dt;
    if (this.py <= floorY) {
      this.py = floorY;
      this.vy = 0;
      this.grounded = true;
      if (!wasGrounded && prevVy < -2.4) {
        const landStrength = triggerLandingImpulse(this.bodycam, -prevVy);
        if (landStrength > 0) {
          this.audio.playLanding(landStrength, this.getGroundSurfaceMaterial());
          this.notifyEnemiesOfSound(this.px, this.pz, 'footstep_run');
        }
      }
    } else {
      this.grounded = false;
    }

    // Distance-synced footsteps (0 dB silent when Shift held or Borte crouched/sliding)
    const frameDist = Math.hypot(this.vx * dt, this.vz * dt);
    if (this.grounded && frameDist > 0.001) {
      this.walkDist += frameDist;
      this.stepDistAcc += frameDist;
      const silent =
        isSilentWalk || (this.operatorId === 'borte' && (this.isCrouching || this.slideTimer > 0));
      if (this.stepDistAcc >= 2.15 && !silent && this.slideTimer <= 0) {
        this.stepDistAcc = 0;
        this.bodycam.footstepPulse = 1.0;
        this.audio.playFootstep(this.getGroundSurfaceMaterial(), 'run');
        this.notifyEnemiesOfSound(this.px, this.pz, 'footstep_run');
      }
    }

    if (this.tppAvatar) {
      this.tppAvatar.position.set(this.px, this.py, this.pz);
      this.tppAvatar.rotation.y = this.yaw + Math.PI;
    }
  }

  private getGroundSurfaceMaterial(): SurfaceMaterial {
    if (!this.arena) return 'stone';
    if (this.py > 0.25) {
      for (const box of this.arena.colliders) {
        if (box.disabled) continue;
        if (
          this.px >= box.minX &&
          this.px <= box.maxX &&
          this.pz >= box.minZ &&
          this.pz <= box.maxZ &&
          Math.abs(this.py - box.maxY) < 0.25
        ) {
          if (box.wallbang === 'wood') return 'wood';
          if (box.wallbang === 'metal') return 'metal';
        }
      }
    }
    for (const zone of this.arena.surfaceZones) {
      if (
        this.px >= zone.minX &&
        this.px <= zone.maxX &&
        this.pz >= zone.minZ &&
        this.pz <= zone.maxZ
      ) {
        return zone.material;
      }
    }
    return this.arena.surfaceMaterial;
  }

  private updateWeaponsAndAbility(dt: number): void {
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.kursadReloadBuffTimer > 0) this.kursadReloadBuffTimer -= dt;
    if (this.uavTimer > 0) this.uavTimer = Math.max(0, this.uavTimer - dt);

    // Selective fire execution (queued 3-round burst OR full-auto trigger hold)
    const wId = this.getActiveWeaponId();
    if (this.burstRemaining > 0 && this.fireCooldown <= 0 && !this.reloading && !this.buyMenuOpen) {
      this.burstRemaining--;
      this.tryFireWeapon(false);
    } else if (
      this.mouseFireHeld &&
      this.getActiveFireMode() === 'auto' &&
      WEAPONS[wId].automatic &&
      !this.buyMenuOpen
    ) {
      this.tryFireWeapon(false);
    }

    // ADS Breath-Hold stabilization (Shift while aiming down sights)
    const wantsHoldBreath = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
    const breathCue = stepBreathHold(this.breathHold, dt, wantsHoldBreath, this.mouseAdsHeld);
    if (breathCue) {
      this.audio.playBreathCue(breathCue);
    }

    // Physical barrel thermal cooling + TSL blackbody emissive uniform sync
    this.barrelHeat = stepBarrelHeat(this.barrelHeat, dt);
    if (this.viewmodelObj?.barrelHeatUniform) {
      this.viewmodelObj.barrelHeatUniform.value = this.barrelHeat;
    }

    // Reciprocating brass bolt carrier & charging handle spring return
    this.boltBlowback = THREE.MathUtils.damp(this.boltBlowback, 0, 26, dt);
    if (this.viewmodelObj?.boltMesh) {
      this.viewmodelObj.boltMesh.position.z =
        this.viewmodelObj.boltBaseZ + this.boltBlowback * 0.055;
    }
    if (this.viewmodelObj?.chargingHandle) {
      this.viewmodelObj.chargingHandle.position.z =
        this.viewmodelObj.chargingBaseZ + this.boltBlowback * 0.045;
    }

    // Recoil recovery & spray index reset
    if (this.sprayResetTimer > 0) {
      this.sprayResetTimer -= dt;
      if (this.sprayResetTimer <= 0) this.shotIndexInSpray = 0;
    }
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 10, dt);
    this.recoilYaw = THREE.MathUtils.damp(this.recoilYaw, 0, 10, dt);
    this.recoilKickZ = THREE.MathUtils.damp(this.recoilKickZ, 0, 16, dt);

    // Reload completion
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const stats = this.getWeaponStats(wId);
        const pool = this.ammoByWeapon[wId];
        const needed = stats.magSize - pool.mag;
        const load = Math.min(needed, pool.reserve);
        pool.mag += load;
        pool.reserve -= load;
        this.pushHudSnapshot();
      }
    }

    // Armor Plate equip channel (Almila +25% faster passive)
    if (this.plateTimer > 0) {
      this.plateTimer -= dt;
      if (this.plateTimer <= 0) {
        this.plateTimer = 0;
        if (this.platesCount > 0 && this.armor < this.maxArmor) {
          this.platesCount--;
          this.armor = Math.min(this.maxArmor, this.armor + 35);
          this.audio.playAbility(520, 740);
          this.pushHudSnapshot();
        }
      }
    }

    // Operator Ability state machine
    const op = OPERATORS[this.operatorId];
    if (this.abilityState === 'active') {
      this.abilityTimer -= dt;
      if (this.operatorId === 'almila') {
        this.hp = Math.min(this.maxHp, this.hp + 8 * dt);
      }
      if (this.abilityTimer <= 0) {
        this.abilityState = 'cooldown';
        this.abilityTimer = op.cooldownSec;
        if (this.shieldMesh) this.shieldMesh.visible = false;
        this.pushHudSnapshot();
      }
    } else if (this.abilityState === 'cooldown') {
      this.abilityTimer -= dt;
      if (this.abilityTimer <= 0) {
        this.abilityState = 'ready';
        this.abilityTimer = 0;
        this.pushHudSnapshot();
      }
    }
  }

  private getNearInteractable() {
    if (!this.arena) return null;
    for (const inter of this.arena.interactables) {
      if (inter.used) continue;
      const dist = Math.hypot(inter.x - this.px, inter.z - this.pz);
      if (dist <= inter.radius) return inter;
    }
    return null;
  }

  private updateModeRulesAndInteractables(dt: number): void {
    if (!this.arena) return;

    // 1. Ötüken Muhafızı 5v5 Round State Machine & Bomb Timer
    if (this.mode === 'otuken_5v5') {
      if (this.roundPhase === 'buy') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.roundPhase = 'active';
          this.phaseTimer = 115;
          if (this.buyMenuOpen) {
            this.setBuyMenuOpen(false);
            this.callbacks.onBuyMenuToggle(false);
          }
          this.pushHudSnapshot();
        }
      } else if (this.roundPhase === 'active') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.finishOtukenRound(false, false);
        }
      } else if (this.roundPhase === 'planted') {
        this.bombTimer -= dt;
        this.bombBeepAcc += dt;
        const beepInterval = this.bombTimer < 10 ? 0.35 : 0.95;
        if (this.bombBeepAcc >= beepInterval) {
          this.bombBeepAcc = 0;
          this.audio.playBombBeep(this.bombTimer < 10);
        }
        if (this.bombTimer <= 0) {
          this.audio.playExplosion();
          this.finishOtukenRound(this.bombPlantedByPlayer, true);
        }
      } else if (this.roundPhase === 'end') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.startRoundOrSession(true);
        }
      }
    }

    // 2. Steppe Siege BR 6-Phase EMP Circle + Orkhon Dam Phase-3 Floodgates
    if (this.mode === 'steppe_br') {
      const emp = evaluateEmpRing(this.matchElapsed);
      this.empPhase = emp.phase;
      this.empSpecRadius = emp.specRadius;
      this.empArenaRadius = emp.arenaRadius;

      if (this.arena.empRingMesh) {
        this.arena.empRingMesh.scale.set(emp.arenaRadius, 1, emp.arenaRadius);
      }

      if (emp.damOpened && !this.damOpened) {
        this.damOpened = true;
        if (this.arena.damGateCollider) {
          this.arena.damGateCollider.disabled = true;
        }
        this.showBanner('UI_HUD_DAM_OPEN');
        this.audio.playExplosion();
      }
      if (this.damOpened && this.arena.damGateMesh) {
        this.arena.damGateMesh.position.y = THREE.MathUtils.damp(
          this.arena.damGateMesh.position.y,
          10.2,
          2.2,
          dt
        );
      }

      const distFromCenter = Math.hypot(this.px, this.pz);
      if (distFromCenter > emp.arenaRadius) {
        this.empDmgAcc += emp.damagePerSec * dt;
        if (this.empDmgAcc >= 1) {
          const tick = Math.floor(this.empDmgAcc);
          this.empDmgAcc -= tick;
          this.applyDamageToPlayer(tick, true);
        }
      }
    }

    // 3. Altai Vault 45s Blackout Timer
    if (this.mode === 'caravan_extraction' && this.powerOut) {
      this.powerTimer -= dt;
      if (this.powerTimer <= 0) {
        this.powerOut = false;
        for (const l of this.arena.vaultLights) l.intensity = 34;
        this.arena.godRayGroup.visible = this.graphicsSettings.volumetrics;
        this.pushHudSnapshot();
      }
    }

    // 4. Hold-to-Plant / Hold-to-Defuse for 5v5 Data Core Sites (prevents instant self-defusal!)
    const inter = this.getNearInteractable();
    const holdingE = this.heldKeys.has('KeyE') && !this.buyMenuOpen;
    const onBombSite =
      this.mode === 'otuken_5v5' &&
      inter !== null &&
      (inter.type === 'site_a' || inter.type === 'site_b');

    if (onBombSite && !this.bombPlanted && (this.roundPhase === 'active' || this.roundPhase === 'buy')) {
      this.plantProgress = advanceHoldProgress(this.plantProgress, dt, BOMB_PLANT_SEC, holdingE);
      if (this.plantProgress >= 1) {
        this.plantProgress = 0;
        this.bombPlanted = true;
        this.bombPlantedByPlayer = true;
        this.bombX = inter.x;
        this.bombZ = inter.z;
        this.roundPhase = 'planted';
        this.bombTimer = BOMB_FUSE_SEC;
        this.audio.playBombBeep(true);
        this.showBanner('UI_HUD_PHASE_PLANTED');

        // Place visible glowing Data Core unit on the site pad
        if (this.bombMesh) {
          this.scene.remove(this.bombMesh);
          this.disposeObject3D(this.bombMesh);
        }
        const coreGroup = new THREE.Group();
        const casing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.34), this.mats.obsidianMetal);
        casing.position.y = 0.14;
        coreGroup.add(casing);
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.18), this.mats.bronzeEmissive);
        beacon.position.y = 0.29;
        coreGroup.add(beacon);
        coreGroup.position.set(inter.x, 0.08, inter.z);
        this.scene.add(coreGroup);
        this.bombMesh = coreGroup;
        this.pushHudSnapshot();
      }
    } else if (onBombSite && canPlayerDefuseBomb(this.bombPlanted, this.bombPlantedByPlayer)) {
      const defuseSec = getDefuseDuration(this.economy.hasDefuseKit);
      this.plantProgress = advanceHoldProgress(this.plantProgress, dt, defuseSec, holdingE);
      if (this.plantProgress >= 1) {
        this.plantProgress = 0;
        this.score += defuseSec <= 3.5 ? 400 : 300;
        this.finishOtukenRound(true, true);
      }
    } else {
      this.plantProgress = 0;
    }

    // 5. Instant Interactables ([E] Zipline / Breaker / Loot / Extract)
    if (inter && this.justPressed.has('KeyE')) {
      if (inter.type === 'zipline_a' || inter.type === 'zipline_b') {
        this.ziplineActive = true;
        this.ziplineT = 0;
        this.ziplineFrom.set(this.px, this.py, this.pz);
        this.ziplineTo.set(inter.targetX ?? 0, inter.targetY ?? 0, inter.targetZ ?? 0);
        this.audio.playAbility(620, 1280);
      } else if (inter.type === 'breaker' && !this.powerOut) {
        this.powerOut = true;
        this.powerTimer = 45;
        for (const l of this.arena.vaultLights) l.intensity = 1.5;
        this.arena.godRayGroup.visible = false;
        for (const e of this.enemies) {
          if (e.alive) e.stunTimer = Math.max(e.stunTimer, 4.0);
        }
        this.showBanner('UI_HUD_POWER_OUT');
        this.audio.playExplosion();
      } else if (inter.type === 'loot') {
        inter.used = true;
        this.armor = 100;
        this.maxArmor = 100;
        this.economy.armorTier = 4;
        this.platesCount = Math.min(4, this.platesCount + 2);
        this.smokesCount = Math.min(3, this.smokesCount + 1);
        this.score += 200;
        this.resetAmmoPools();
        this.audio.playAbility(500, 1020);
      } else if (inter.type === 'extract') {
        this.extractProgress = Math.min(1, this.extractProgress + 0.34);
        this.audio.playAbility(480, 880);
        if (this.extractProgress >= 1) {
          this.triggerMatchEnd(true);
        }
      }
      this.pushHudSnapshot();
    }

    // Continuous Extraction hold when standing inside Altai Helipad
    if (this.mode === 'caravan_extraction' && inter && inter.type === 'extract') {
      this.extractProgress = Math.min(1, this.extractProgress + dt * 0.22);
      if (this.extractProgress >= 1) {
        this.triggerMatchEnd(true);
      }
    }
  }

  private updateEnemies(dt: number): void {
    if (!this.arena) return;
    const isPlayerCloaked = this.operatorId === 'tomris' && this.abilityState === 'active';
    const isThermalActive =
      (this.operatorId === 'borte' && this.abilityState === 'active') || this.uavTimer > 0;
    const isBilge = this.operatorId === 'bilge';

    // Crowd Attack Token Pool: max 3 enemies may telegraph/fire simultaneously
    let activeAttackers = this.enemies.filter(
      (e) => e.alive && (e.state === 'telegraph' || e.state === 'firing')
    ).length;

    for (const e of this.enemies) {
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
        if (this.mode === 'raid_6v6' && e.respawnTimer > 0) {
          e.respawnTimer -= dt;
          if (e.respawnTimer <= 0) {
            const safe = selectSafeSpawn(
              this.arena.enemySpawns.map((s) => ({ x: s.x, z: s.z })),
              [{ x: this.px, z: this.pz }]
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

      const dx = this.px - e.x;
      const dz = this.pz - e.z;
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
      const inSmoke = this.activeSmokes.some(
        (s) => s.cutoutTimer <= 0 && Math.hypot(this.px - s.x, this.pz - s.z) < s.radius
      );

      // Line of sight raycast against solid world walls
      let clearLos = !isPlayerCloaked && !inSmoke && dist < (e.archetype === 'marksman' ? 52 : 34);
      if (clearLos) {
        _v1.set(e.x, e.y + 1.45, e.z);
        _v2.set(this.px, this.py + 1.45, this.pz);
        _dir.copy(_v2).sub(_v1).normalize();
        this.raycaster.set(_v1, _dir);
        this.raycaster.far = dist;
        const wallHits = this.raycaster.intersectObjects(this.arena.shootableMeshes, false);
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
              targetX: this.px,
              targetZ: this.pz,
              maxRange: e.archetype === 'marksman' ? 52 : 34,
              isTargetCloaked: isPlayerCloaked,
              isTargetInSmoke: inSmoke,
              isTargetCrouching: this.isCrouching,
              hasLineOfSight: clearLos,
            });

      const wasAlerted = e.alertLevel > 0.45;
      if (hasLos) {
        e.alertLevel = 1;
        e.investigateX = this.px;
        e.investigateZ = this.pz;
        // First visual contact -> tactical radio callout alerting nearby squadmates within 20m
        if (!wasAlerted) {
          const alertedIds = propagateSquadAlert(
            e.id,
            e.x,
            e.z,
            this.enemies.map((m) => ({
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
            const rdx = e.x - this.px;
            const rdz = e.z - this.pz;
            const rDist = Math.hypot(rdx, rdz);
            const rightX = Math.cos(this.yaw);
            const rightZ = -Math.sin(this.yaw);
            const pan =
              rDist > 0.1
                ? THREE.MathUtils.clamp((rdx * rightX + rdz * rightZ) / rDist, -1, 1)
                : 0;
            this.audio.playRadioSquawk(pan);
            for (const aid of alertedIds) {
              const ally = this.enemies.find((m) => m.id === aid);
              if (!ally) continue;
              ally.alertLevel = 0.88;
              ally.investigateX = this.px;
              ally.investigateZ = this.pz;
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
      const baseSpeed =
        e.archetype === 'breacher' ? 4.3 : e.archetype === 'heavy' ? 2.1 : 2.9;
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
          -this.arena!.arenaBound + 1,
          this.arena!.arenaBound - 1
        );
        const nz = THREE.MathUtils.clamp(
          e.z + stepZ,
          -this.arena!.arenaBound + 1,
          this.arena!.arenaBound - 1
        );
        if (!this.collidesPoint(nx, nz, 0.52, e.y)) {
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
        if (hasLos && e.stateTimer <= 0 && activeAttackers < 3) {
          e.state = 'telegraph';
          e.stateTimer = e.archetype === 'marksman' ? 0.52 : 0.38;
          activeAttackers++;
        } else {
          let targetX = e.patrolTargetX;
          let targetZ = e.patrolTargetZ;
          if (
            this.mode === 'otuken_5v5' &&
            this.bombPlanted &&
            Math.hypot(this.bombX - e.x, this.bombZ - e.z) > 3.5
          ) {
            targetX = this.bombX;
            targetZ = this.bombZ;
          } else if (e.archetype === 'breacher' && !isPlayerCloaked && e.alertLevel > 0.25 && dist > 6) {
            const perpX = -dz / Math.max(1, dist);
            const perpZ = dx / Math.max(1, dist);
            targetX = this.px + perpX * 5.5;
            targetZ = this.pz + perpZ * 5.5;
          } else if (e.archetype === 'marksman' && e.alertLevel > 0.25 && dist < 14) {
            targetX = e.x - (dx / Math.max(1, dist)) * 10;
            targetZ = e.z - (dz / Math.max(1, dist)) * 10;
          } else if (Math.hypot(targetX - e.x, targetZ - e.z) < 2.2) {
            e.patrolTargetX = THREE.MathUtils.clamp(
              e.x + (Math.random() - 0.5) * 18,
              -this.arena.arenaBound + 3,
              this.arena.arenaBound - 3
            );
            e.patrolTargetZ = THREE.MathUtils.clamp(
              e.z + (Math.random() - 0.5) * 18,
              -this.arena.arenaBound + 3,
              this.arena.arenaBound - 3
            );
          }

          const blocked = moveTowards(targetX, targetZ, moveSpeed);
          if (blocked) {
            e.patrolTargetX = (Math.random() - 0.5) * 32;
            e.patrolTargetZ = (Math.random() - 0.5) * 32;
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
          const accuracy = e.archetype === 'marksman' ? 0.58 : 0.42;
          const hitRoll = Math.random() < accuracy && hasLos;
          const dmg = e.archetype === 'marksman' ? 16 : e.archetype === 'heavy' ? 9 : 8;
          _v1.set(e.x, e.y + 1.25, e.z);
          _v2.set(
            this.px + (Math.random() - 0.5) * 0.6,
            this.py + 1.35 + (Math.random() - 0.5) * 0.4,
            this.pz + (Math.random() - 0.5) * 0.6
          );
          this.spawnTracer(_v1, _v2, 0xf59e0b);
          this.audio.playSpatialGunshot(
            e.archetype === 'marksman' ? 'bora338' : e.archetype === 'heavy' ? 'ak38' : 'mpt76x',
            false,
            e.x - this.px,
            e.z - this.pz,
            this.yaw,
            e.y + 1.25 - (this.py + 1.35)
          );
          if (hitRoll) {
            this.applyDamageToPlayer(dmg, false, e.x, e.z);
          } else {
            const nm = computeNearMissFactor(this.px, this.pz, this.yaw, _v2.x, _v2.z, 2.4);
            if (nm.intensity > 0) {
              this.audio.playBulletWhiz(nm.pan, nm.intensity, {
                dx: _v2.x - this.px,
                dy: _v2.y - (this.py + 1.35),
                dz: _v2.z - this.pz,
              });
              this.suppression = Math.min(1, this.suppression + 0.24 * nm.intensity);
              this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.045 * nm.intensity);
              this.dynamicChromaticKick = Math.min(
                0.16,
                this.dynamicChromaticKick + 0.03 * nm.intensity
              );
            }
          }
        }
        if (e.burstRemaining <= 0) {
          // After firing a burst, seek nearby tactical cover instead of standing exposed
          const occupied = this.enemies
            .filter((other) => other.alive && other.id !== e.id && other.hasCover)
            .map((other) => ({ x: other.coverX, z: other.coverZ }));
          const cover = findBestCoverSpot({
            enemyX: e.x,
            enemyZ: e.z,
            threatX: this.px,
            threatZ: this.pz,
            colliders: this.arena.colliders,
            arenaBound: this.arena.arenaBound,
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

  private collidesPoint(x: number, z: number, r: number, y = 0): boolean {
    if (!this.arena) return false;
    for (const b of this.arena.colliders) {
      if (b.disabled || b.maxY < y + 0.5 || b.minY > y + 1.6) continue;
      if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) {
        return true;
      }
    }
    return false;
  }

  private updateTurret(dt: number): void {
    if (!this.activeTurret) return;
    this.activeTurret.life -= dt;
    if (this.activeTurret.life <= 0 || this.activeTurret.hp <= 0) {
      this.scene.remove(this.activeTurret.root);
      this.disposeObject3D(this.activeTurret.root);
      this.activeTurret = null;
      return;
    }

    // Find nearest living enemy within 26m
    let nearest: EnemyActor | null = null;
    let bestD = 26;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - this.activeTurret.x, e.z - this.activeTurret.z);
      if (d < bestD) {
        bestD = d;
        nearest = e;
      }
    }

    if (nearest) {
      const targetYaw = Math.atan2(nearest.x - this.activeTurret.x, nearest.z - this.activeTurret.z);
      this.activeTurret.headPivot.rotation.y = targetYaw;
      this.activeTurret.fireCooldown -= dt;
      if (this.activeTurret.fireCooldown <= 0) {
        this.activeTurret.fireCooldown = 0.32;
        _v1.set(this.activeTurret.x, this.activeTurret.y + 0.9, this.activeTurret.z);
        _v2.set(nearest.x, nearest.y + 1.15, nearest.z);
        this.spawnTracer(_v1, _v2, 0x2dd4bf);
        this.audio.playSpatialGunshot(
          'kirgiz9',
          true,
          this.activeTurret.x - this.px,
          this.activeTurret.z - this.pz,
          this.yaw,
          this.activeTurret.y + 0.9 - (this.py + 1.35)
        );
        this.applyDamageToEnemy(nearest, 14, false, 'mpt76x');
      }
    } else {
      this.activeTurret.headPivot.rotation.y += dt * 0.9;
    }
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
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

      if (p.pos.y <= 0 || this.collidesPoint(p.pos.x, p.pos.z, 0.1)) {
        this.spawnParticles(p.pos.x, Math.max(0.1, p.pos.y), p.pos.z, 5, 0xd4c3a3, 4);
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      if (p.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const distXZ = Math.hypot(p.pos.x - e.x, p.pos.z - e.z);
          if (distXZ < 0.65 && p.pos.y >= e.y && p.pos.y <= e.y + 1.85) {
            const isHead = p.pos.y > e.y + 1.38;
            this.applyDamageToEnemy(
              e,
              Math.round(p.damage * (isHead ? p.headshotMult : 1)),
              isHead,
              this.getActiveWeaponId()
            );
            p.active = false;
            p.mesh.visible = false;
            break;
          }
        }
      }
    }
  }

  private updateSmokesAndParticles(dt: number): void {
    // Volumetric 3D Smoke update + 2.5s radial blast cutout
    for (let i = this.activeSmokes.length - 1; i >= 0; i--) {
      const s = this.activeSmokes[i];
      s.life -= dt;
      s.mat.uTime.value += dt;
      if (s.cutoutTimer > 0) {
        s.cutoutTimer = Math.max(0, s.cutoutTimer - dt);
        s.mat.uCutoutStrength.value = Math.min(1, s.cutoutTimer / 0.4);
      } else {
        s.mat.uCutoutStrength.value = 0;
      }
      s.mat.uOpacity.value = Math.min(0.84, s.life * 0.45);
      if (s.life <= 0) {
        this.scene.remove(s.group);
        this.disposeObject3D(s.group);
        this.activeSmokes.splice(i, 1);
      }
    }

    // Pooled InstancedMesh particles
    let dirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vel.y -= 14 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const s = p.size * (p.life / p.maxLife);
      _scale.set(s, s, s);
      _mat4.compose(p.pos, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // Pooled tracer line decay (zero allocations / disposals during combat)
    for (const tr of this.tracerPool) {
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        tr.line.visible = false;
      }
    }

    // Destructible crate impact shake
    if (this.arena) {
      for (const prop of this.arena.destructibles) {
        if (!prop.destroyed && prop.shakeTimer > 0) {
          prop.shakeTimer = Math.max(0, prop.shakeTimer - dt);
          const mag = prop.shakeTimer * 0.45;
          prop.mesh.position.set(
            prop.x + (Math.random() - 0.5) * mag,
            prop.baseY,
            prop.z + (Math.random() - 0.5) * mag
          );
          if (prop.shakeTimer <= 0) {
            prop.mesh.position.set(prop.x, prop.baseY, prop.z);
          }
        }
      }
    }

    // Physical tumbling plank debris (gravity + floor bounce)
    for (let i = this.debrisPieces.length - 1; i >= 0; i--) {
      const d = this.debrisPieces[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.debrisPieces.splice(i, 1);
        continue;
      }
      d.vel.y -= 16.5 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      if (d.mesh.position.y < 0.04) {
        d.mesh.position.y = 0.04;
        d.vel.y = Math.abs(d.vel.y) * 0.32;
        d.vel.x *= 0.76;
        d.vel.z *= 0.76;
        d.rotVel.multiplyScalar(0.65);
      }
      if (d.life < 0.6) {
        const s = Math.max(0.01, d.life / 0.6);
        d.mesh.scale.setScalar(s);
      }
    }

    // Pooled spinning brass shell casings physics (gravity + floor bounce + clink)
    let shellsDirty = false;
    for (let i = 0; i < this.shellPool.length; i++) {
      const sh = this.shellPool[i];
      if (!sh.active) continue;
      shellsDirty = true;
      sh.life -= dt;
      if (sh.life <= 0) {
        sh.active = false;
        _mat4.makeScale(0, 0, 0);
        this.shellMesh.setMatrixAt(i, _mat4);
        continue;
      }
      sh.vel.y -= 13.8 * dt;
      sh.pos.addScaledVector(sh.vel, dt);
      sh.rot.x += sh.rotVel.x * dt;
      sh.rot.y += sh.rotVel.y * dt;
      sh.rot.z += sh.rotVel.z * dt;
      if (sh.pos.y < this.py + 0.015) {
        sh.pos.y = this.py + 0.015;
        if (!sh.bounced) {
          sh.bounced = true;
          this.audio.playShellClink(this.getGroundSurfaceMaterial());
        }
        sh.vel.y = Math.abs(sh.vel.y) * 0.36;
        sh.vel.x *= 0.62;
        sh.vel.z *= 0.62;
        sh.rotVel.multiplyScalar(0.5);
      }
      const scaleFade = sh.life < 0.4 ? sh.life / 0.4 : 1;
      _euler.copy(sh.rot);
      _quat.setFromEuler(_euler);
      _scale.set(scaleFade, scaleFade, scaleFade);
      _mat4.compose(sh.pos, _quat, _scale);
      this.shellMesh.setMatrixAt(i, _mat4);
    }
    if (shellsDirty) {
      this.shellMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateCameraRig(dt: number): void {
    const wId = this.getActiveWeaponId();
    const weapon = WEAPONS[wId];
    const stats = this.getWeaponStats(wId);

    // Compute lateral velocity along camera right axis for Bodycam strafe banking
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const strafeVel = this.vx * rightX + this.vz * rightZ;
    const horizSpeed = Math.hypot(this.vx, this.vz);
    const isSilentWalk = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');

    const camKin = stepBodycamRig(this.bodycam, {
      dt,
      horizSpeed,
      maxSpeed: weapon.moveSpeed,
      strafeVelocity: strafeVel,
      walkDist: this.walkDist,
      lookDeltaYaw: this.frameLookDeltaYaw,
      lookDeltaPitch: this.frameLookDeltaPitch,
      grounded: this.grounded,
      isAds: this.mouseAdsHeld,
      isCrouching: this.isCrouching,
      isSliding: this.slideTimer > 0,
      isSilentWalk,
    });
    this.frameLookDeltaYaw = 0;
    this.frameLookDeltaPitch = 0;

    // Eye height drops smoothly during Tactical Slide (1.02m) or Crouch (1.18m)
    const eyeH = this.slideTimer > 0 ? 1.02 : this.isCrouching ? 1.18 : 1.62;
    // Lateral peek offset (±18° lean) + Bodycam figure-8 stride lateral shift
    const peekOffset = -this.peekTilt * 0.46 + (this.cameraMode === 'fpp' ? camKin.camOffsetX : 0);
    const rx = rightX * peekOffset;
    const rz = rightZ * peekOffset;

    // Decaying trauma^2 camera shake
    const shake = this.cameraTrauma * this.cameraTrauma;
    const shakeYaw = (Math.random() - 0.5) * shake * 0.035;
    const shakePitch = (Math.random() - 0.5) * shake * 0.035;
    const shakeRoll = (Math.random() - 0.5) * shake * 0.045;

    if (this.cameraMode === 'tpp') {
      // Smooth third-person over-shoulder chase camera
      const desiredDist = this.mouseAdsHeld ? 2.2 : 3.6;
      const ox = Math.sin(this.yaw) * desiredDist + rightX * 0.55;
      const oz = Math.cos(this.yaw) * desiredDist + rightZ * 0.55;
      this.camera.position.set(this.px + ox, this.py + 2.15, this.pz + oz);
    } else {
      this.camera.position.set(
        this.px + rx,
        this.py + eyeH + camKin.camOffsetY,
        this.pz + rz
      );
    }

    const breathMult = this.mouseAdsHeld ? this.breathHold.swayScale : 1.0;
    const fppRoll = this.cameraMode === 'fpp' ? camKin.camRollOffset * breathMult : 0;
    const fppPitch = this.cameraMode === 'fpp' ? camKin.camPitchOffset * breathMult : 0;
    const fppYaw = this.cameraMode === 'fpp' ? camKin.camYawOffset * breathMult : 0;

    this.camera.rotation.set(
      THREE.MathUtils.clamp(this.pitch + this.recoilPitch + fppPitch + shakePitch, -1.42, 1.42),
      this.yaw + this.recoilYaw + fppYaw + shakeYaw,
      this.peekTilt * THREE.MathUtils.degToRad(18) + fppRoll + shakeRoll
    );

    // Keep the Web Audio listener locked to the actual ear position/orientation so HRTF
    // enemy gunfire and near-miss whizzes track the player across the whole arena.
    this.audio.updateListenerPose(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      this.yaw,
      this.pitch
    );

    // Dynamic FOV (ADS zoom + Breath-hold micro focus + Slide speed FOV kick)
    const targetFov = this.mouseAdsHeld
      ? Math.max(18, stats.zoomFov - (this.breathHold.holding ? 3.5 : 0))
      : this.slideTimer > 0
      ? 84
      : 75;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 14, dt);
      this.camera.updateProjectionMatrix();
    }

    // Viewmodel Unrecord inertia sway, ADS centering, 4-stage tactical reload & armor plate motion
    const reloadProgress =
      this.reloading && this.reloadDuration > 0
        ? 1 - Math.max(0, this.reloadTimer) / this.reloadDuration
        : 0;
    const reloadPose = this.reloading
      ? computeReloadPose(reloadProgress)
      : { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };

    const equippingPlate = this.plateTimer > 0;
    const inspectPose =
      this.inspectTimer > 0 && !this.reloading && !this.mouseAdsHeld && !equippingPlate
        ? computeInspectPose(1 - this.inspectTimer / this.inspectDuration)
        : { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };

    const baseVmX = this.mouseAdsHeld && !this.reloading ? 0.0 : 0.22;
    const baseVmY = equippingPlate
      ? -0.34
      : this.mouseAdsHeld && !this.reloading
      ? -0.145
      : -0.2;
    const baseVmZ = (this.mouseAdsHeld && !this.reloading ? -0.32 : -0.4) + this.recoilKickZ;

    const targetVmX = baseVmX + camKin.vmOffsetX * breathMult + reloadPose.posX + inspectPose.posX;
    const targetVmY = baseVmY + camKin.vmOffsetY * breathMult + reloadPose.posY + inspectPose.posY;
    const targetVmZ = baseVmZ + camKin.vmOffsetZ + reloadPose.posZ + inspectPose.posZ;
    const targetRotX = equippingPlate
      ? -0.42
      : this.recoilKickZ * 1.45 + camKin.vmRotX + reloadPose.rotX + inspectPose.rotX;
    const targetRotY = camKin.vmRotY + reloadPose.rotY + inspectPose.rotY;
    const targetRotZ = camKin.vmRotZ + reloadPose.rotZ + inspectPose.rotZ;

    this.weaponMount.position.x = THREE.MathUtils.damp(this.weaponMount.position.x, targetVmX, 16, dt);
    this.weaponMount.position.y = THREE.MathUtils.damp(this.weaponMount.position.y, targetVmY, 16, dt);
    this.weaponMount.position.z = THREE.MathUtils.damp(this.weaponMount.position.z, targetVmZ, 18, dt);
    this.weaponMount.rotation.x = THREE.MathUtils.damp(this.weaponMount.rotation.x, targetRotX, 16, dt);
    this.weaponMount.rotation.y = THREE.MathUtils.damp(this.weaponMount.rotation.y, targetRotY, 16, dt);
    this.weaponMount.rotation.z = THREE.MathUtils.damp(this.weaponMount.rotation.z, targetRotZ, 16, dt);
  }

  private getCurrentCallout(): LocalizationKey {
    if (!this.arena) return 'MAP_SILK_CITADEL_NAME';
    for (const z of this.arena.calloutZones) {
      if (Math.hypot(this.px - z.x, this.pz - z.z) <= z.r) {
        return z.nameKey;
      }
    }
    return GAME_MODES[this.mode].mapNameKey;
  }

  private getInteractPromptKey(): LocalizationKey | null {
    const inter = this.getNearInteractable();
    if (!inter) return null;
    if (inter.type === 'site_a' || inter.type === 'site_b') {
      if (this.mode !== 'otuken_5v5') return null;
      if (!this.bombPlanted) return 'UI_HUD_PLANT_PROMPT';
      return canPlayerDefuseBomb(this.bombPlanted, this.bombPlantedByPlayer)
        ? 'UI_HUD_DEFUSE_PROMPT'
        : 'UI_HUD_DEFEND_CORE';
    }
    if (inter.type === 'zipline_a' || inter.type === 'zipline_b') return 'UI_HUD_ZIPLINE_PROMPT';
    if (inter.type === 'breaker') return this.powerOut ? null : 'UI_HUD_SWITCH_PROMPT';
    if (inter.type === 'extract') return 'UI_HUD_EXTRACT_PROMPT';
    if (inter.type === 'loot') return 'UI_HUD_LOOT_PROMPT';
    return null;
  }

  private pushHudSnapshot(): void {
    const wId = this.getActiveWeaponId();
    const stats = this.getWeaponStats(wId);
    const pool = this.ammoByWeapon[wId] ?? { mag: stats.magSize, reserve: 90 };
    const op = OPERATORS[this.operatorId];
    const streak = this.mode === 'raid_6v6' ? getUnlockedScorestreak(this.score, this.usedStreaks) : null;

    const blips: RadarBlip[] = [];
    const thermal = this.operatorId === 'borte' && this.abilityState === 'active';
    const uavActive = this.uavTimer > 0;
    const isBilge = this.operatorId === 'bilge';
    let bilgeSenseActive = false;

    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dist = Math.hypot(e.x - this.px, e.z - this.pz);
      const bilgeReveal = isBilge && dist <= 15;
      if (bilgeReveal) bilgeSenseActive = true;
      const revealed = thermal || uavActive || bilgeReveal;
      if (revealed || dist < 24 || e.state === 'firing') {
        blips.push({ x: e.x, z: e.z, type: 'enemy', revealed });
      }
    }
    if (this.activeTurret) {
      blips.push({ x: this.activeTurret.x, z: this.activeTurret.z, type: 'turret' });
    }
    if (this.arena) {
      for (const inter of this.arena.interactables) {
        if (inter.used) continue;
        blips.push({
          x: inter.x,
          z: inter.z,
          type: inter.type === 'extract' ? 'extract' : inter.type === 'loot' ? 'loot' : 'objective',
        });
      }
    }

    if (this.activePing.active) {
      blips.push({
        x: this.activePing.x,
        z: this.activePing.z,
        type: 'ping',
        revealed: this.activePing.kind === 'hostile',
      });
    }

    const moveRatio = Math.min(1, Math.hypot(this.vx, this.vz) / 6);
    const crouchBonus = this.isCrouching ? 0.65 : 1.0;
    const laserBonus = computeLaserSpreadMultiplier(this.laserOn, this.mouseAdsHeld);
    const crosshairSpread = this.mouseAdsHeld
      ? 4
      : Math.round((8 + moveRatio * 14 + this.shotIndexInSpray * 2.5) * crouchBonus * laserBonus);

    const damageDirRad =
      this.damageDirAlpha > 0.02
        ? computeDamageIndicatorAngle(
            this.px,
            this.pz,
            this.yaw,
            this.lastDamageAttackerX,
            this.lastDamageAttackerZ
          )
        : 0;

    const pingProj = this.activePing.active
      ? projectWorldPointToScreen({
          camX: this.camera.position.x,
          camY: this.camera.position.y,
          camZ: this.camera.position.z,
          camYaw: this.camera.rotation.y,
          camPitch: this.camera.rotation.x,
          fovDeg: this.camera.fov,
          aspect: this.camera.aspect,
          worldX: this.activePing.x,
          worldY: this.activePing.y + (this.activePing.kind === 'hostile' ? 2.15 : 0.75),
          worldZ: this.activePing.z,
        })
      : { xPct: 50, yPct: 50, inFront: false, distanceMeters: 0 };

    this.callbacks.onHudUpdate({
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      armor: Math.round(this.armor),
      maxArmor: this.maxArmor,
      armorTier: this.economy.armorTier,
      ammo: pool.mag,
      magSize: stats.magSize,
      reserve: pool.reserve,
      reloading: this.reloading,
      reloadProgress: this.reloading
        ? Math.min(1, 1 - this.reloadTimer / Math.max(0.1, this.reloadDuration))
        : 0,
      weaponId: wId,
      activeSlot: this.activeSlot,
      isAds: this.mouseAdsHeld,
      isSilentWalk: this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight'),
      isCrouching: this.isCrouching,
      isSliding: this.slideTimer > 0,
      slideCooldown: Number(this.slideCooldown.toFixed(1)),
      peekAngle: Math.round(this.peekTilt * 18),
      crosshairSpread,
      hitmarkerType: this.hitmarkerType,
      damageFlash: this.damageFlash,
      damageDirRad,
      damageDirAlpha: this.damageDirAlpha,
      flashBlind: this.flashBlind,
      plantProgress: this.plantProgress,
      plateProgress:
        this.plateTimer > 0
          ? Math.min(1, 1 - this.plateTimer / Math.max(0.1, this.plateDuration))
          : 0,
      abilityState: this.abilityState,
      abilityTimer: Number(this.abilityTimer.toFixed(1)),
      abilityDuration: op.durationSec,
      abilityCooldown: op.cooldownSec,
      smokes: this.smokesCount,
      flashes: this.flashesCount,
      plates: this.platesCount,
      credits: this.economy.credits,
      score: this.score,
      scorestreakReady: streak ? streak.nameKey : null,
      playerScore: this.playerScore,
      enemyScore: this.enemyScore,
      targetScore: GAME_MODES[this.mode].targetScore,
      roundNumber: this.economy.roundNumber,
      roundPhase: this.roundPhase,
      phaseTimer: Math.max(0, Math.ceil(this.phaseTimer)),
      bombTimer: Math.max(0, Math.ceil(this.bombTimer)),
      bombPlanted: this.bombPlanted,
      bombPlantedByPlayer: this.bombPlantedByPlayer,
      hasDefuseKit: this.economy.hasDefuseKit,
      empPhase: this.empPhase,
      empRadius: this.empSpecRadius,
      outsideEmp: this.mode === 'steppe_br' && Math.hypot(this.px, this.pz) > this.empArenaRadius,
      damOpened: this.damOpened,
      powerOut: this.powerOut,
      powerTimer: Math.max(0, Math.ceil(this.powerTimer)),
      extractProgress: Math.round(this.extractProgress * 100),
      cameraMode: this.cameraMode,
      pointerLocked: this.pointerLocked,
      interactPrompt: this.getInteractPromptKey(),
      calloutKey: this.getCurrentCallout(),
      bannerKey: this.bannerKey,
      playerX: this.px,
      playerZ: this.pz,
      playerYaw: this.yaw,
      radarBlips: blips,
      killFeed: [...this.killFeed],
      eliminations: this.eliminations,
      headshots: this.headshots,
      aliveEnemies: this.enemies.filter((e) => e.alive).length,
      shieldHp: Math.round(this.shieldHp),
      thermalActive: thermal,
      uavActive,
      bilgeSenseActive,
      cloakActive: this.operatorId === 'tomris' && this.abilityState === 'active',
      fireMode: this.getActiveFireMode(),
      holdingBreath: this.breathHold.holding,
      breathStamina: this.breathHold.stamina,
      barrelHeat: this.barrelHeat,
      suppression: this.suppression,
      pingHud: {
        active: this.activePing.active,
        kind: this.activePing.kind,
        xPct: pingProj.xPct,
        yPct: pingProj.yPct,
        distanceMeters: pingProj.distanceMeters,
        inFront: pingProj.inFront,
      },
      flashlightOn: this.flashlightOn,
      laserOn: this.laserOn,
      elapsedSec: Math.floor(this.matchElapsed),
      multiKillTier: this.multiKillTier,
      multiKillTimer: this.multiKillTimer,
      pingBearingDeg: this.activePing.active
        ? computeWorldBearingDeg(this.px, this.pz, this.activePing.x, this.activePing.z)
        : null,
    });
  }

  // --- Render Loop with Safe Software-WebGL / WebGPU afterDraw Pacing ---
  private afterDraw(cb: () => void): void {
    const backend = this.renderer.backend as
      | { gl?: WebGL2RenderingContext; device?: { queue?: { onSubmittedWorkDone?: () => Promise<void> } } }
      | undefined;
    const gl = backend?.gl;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else if (backend?.device?.queue?.onSubmittedWorkDone) {
      backend.device.queue
        .onSubmittedWorkDone()
        .then(() => {
          if (!this.disposed) {
            this.frameId = window.setTimeout(cb, 80);
          }
        })
        .catch(() => {
          if (!this.disposed) {
            this.frameId = window.setTimeout(cb, 80);
          }
        });
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed || !this.rendererReady) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTimeMs) / 1000);
    this.lastTimeMs = now;

    this.update(rawDt);
    this.renderFrame();
    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.resizeObserver?.disconnect();
    this.clearDynamicWorldObjects();
    if (this.arena) {
      this.scene.remove(this.arena.group);
      this.disposeObject3D(this.arena.group);
      this.arena = null;
    }
    if (this.viewmodelObj) {
      this.weaponMount.remove(this.viewmodelObj.root);
      this.disposeObject3D(this.viewmodelObj.root);
      this.viewmodelObj = null;
    }
    if (this.shieldMesh) {
      this.camera.remove(this.shieldMesh);
      this.disposeObject3D(this.shieldMesh);
      this.shieldMesh = null;
    }
    for (const tr of this.tracerPool) {
      this.scene.remove(tr.line);
      tr.line.geometry.dispose();
      tr.mat.dispose();
    }
    this.tracerPool = [];
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
    }
    if (this.projectiles.length > 0) {
      this.projectiles[0].mesh.geometry.dispose();
      (this.projectiles[0].mesh.material as THREE.Material).dispose();
      this.projectiles = [];
    }
    if (this.particleMesh) {
      this.scene.remove(this.particleMesh);
      this.particleMesh.geometry.dispose();
      (this.particleMesh.material as THREE.Material).dispose();
    }
    if (this.ambientDust) {
      this.scene.remove(this.ambientDust);
      this.ambientDust.geometry.dispose();
      (this.ambientDust.material as THREE.Material).dispose();
    }
    if (this.shellMesh) {
      this.scene.remove(this.shellMesh);
      this.shellMesh.geometry.dispose();
    }
    if (this.decalMesh) {
      this.scene.remove(this.decalMesh);
      this.decalMesh.geometry.dispose();
      (this.decalMesh.material as THREE.Material).dispose();
    }
    if (this.pingBeacon) {
      this.scene.remove(this.pingBeacon);
      this.pingBeacon.geometry.dispose();
      (this.pingBeacon.material as THREE.Material).dispose();
    }
    if (this.muzzlePointLight) {
      this.camera.remove(this.muzzlePointLight);
    }
    if (this.flashlightSpot) {
      this.camera.remove(this.flashlightSpot);
    }
    if (this.flashlightTarget) {
      this.camera.remove(this.flashlightTarget);
    }
    if (this.flashlightCone) {
      this.camera.remove(this.flashlightCone);
      this.flashlightCone.geometry.dispose();
      (this.flashlightCone.material as THREE.Material).dispose();
    }
    if (this.laserBeamMesh) {
      this.scene.remove(this.laserBeamMesh);
      this.laserBeamMesh.geometry.dispose();
      (this.laserBeamMesh.material as THREE.Material).dispose();
    }
    if (this.laserDotMesh) {
      this.scene.remove(this.laserDotMesh);
      this.laserDotMesh.geometry.dispose();
      (this.laserDotMesh.material as THREE.Material).dispose();
    }
    if (this.blastPointLight) {
      this.scene.remove(this.blastPointLight);
    }
    if (this.sky) {
      this.scene.remove(this.sky);
      this.sky.geometry.dispose();
      (this.sky.material as THREE.Material).dispose();
    }
    this.plankGeo.dispose();
    if (this.envTexture) {
      this.envTexture.dispose();
      this.envTexture = null;
    }
    this.renderPipeline?.dispose();
    this.mats.disposeAll();
    this.audio.dispose();
    if (this.rendererReady) {
      try {
        this.renderer.dispose();
      } catch {
        // Ignore teardown warnings on uninitialized backend
      }
    }
  }
}
