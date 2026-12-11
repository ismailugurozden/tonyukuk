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
} from './tacticalEnvironment';
import type {
  ComputedWeaponStats,
  EnemyArchetype,
  FireMode,
  GameModeId,
  GamePhase,
  KillFeedEntry,
  OperatorId,
  RadarBlip,
  RoundEconomyState,
  RoundPhase,
  SurfaceMaterial,
  WallbangMaterial,
  WeaponId,
  WeaponLoadout,
} from './types';
import { detectSoftwareWebGL, toVec4Node } from './engineUtils';
import type {
  ActiveProjectile,
  ActiveSmoke,
  ActiveTurret,
  DebrisPiece,
  EnemyActor,
  EngineCallbacks,
  GraphicsQuality,
  GraphicsSettings,
  HazardBarrelRuntime,
  ParticleSlot,
  ShellSlot,
} from './engineTypes';
import {
  _dir,
  _forward,
  _laserRail,
  _laserTarget,
  _mat4,
  _quat,
  _right,
  _v1,
  _v2,
  _v3,
} from './engineScratch';
import {
  ejectBrassShell,
  initVfxPools,
  spawnParticles,
  spawnTracer,
  stampBulletDecal,
  updateSmokesAndParticles,
  type TracerSlot,
  type VfxContext,
} from './vfxParticles';
import {
  handleContextMenu,
  handleKeyDown,
  handleKeyUp,
  handleMouseDown,
  handleMouseMove,
  handleMouseUp,
  handlePointerLockChange,
  handleVisibilityChange,
  handleWindowBlur,
  isModalInputActive as isTargetInsideModal,
  type InputContext,
} from './engineInput';
import { updateEnemies, type EnemyDirectorContext } from './enemyDirector';
import {
  damageHazardBarrel,
  detonateHazardBarrel,
  spawnHazardBarrels,
  updateHazardBarrels,
  type HazardBarrelContext,
} from './hazardBarrels';
import {
  applyDamageToEnemy,
  applyDamageToPlayer,
  respawnPlayerSafe,
  spawnProjectile,
  updateProjectiles,
  type CombatContext,
} from './combatDamage';
import {
  equipArmorPlate,
  throwFlashbang,
  throwVolumetricSmoke,
  triggerOperatorAbility,
  triggerScorestreak,
  triggerTacticalPing,
  updateLaserSight,
  type AbilitiesContext,
} from './operatorAbilities';
import {
  cycleActiveFireMode,
  getActiveFireMode,
  getActiveWeaponId,
  getWeaponStats,
  rebuildViewmodel,
  startReload,
  switchSlot,
  tryFireWeapon,
  type WeaponsContext,
} from './weaponsRuntime';
import {
  collidesPoint,
  getGroundSurfaceMaterial,
  tryStartSlide,
  updateCameraRig,
  updatePlayerMovement,
  type MovementContext,
} from './movementController';
import {
  setMode,
  setOperator,
  setPrimaryWeapon,
  setLoadout,
  setMuted,
  playUiClick,
  setGraphicsSettings,
  setBuyMenuOpen,
  purchaseItem,
  startMatch,
  pauseGame,
  resumeGame,
  returnToTitle,
  resetAmmoPools,
  clearDynamicWorldObjects,
  loadArenaForMode,
  startRoundOrSession,
  spawnEnemies,
  finishOtukenRound,
  triggerMatchEnd,
  finalizeMatchEnd,
  showBanner,
  getCurrentCallout,
  getInteractPromptKey,
  type MatchContext,
} from './matchLifecycle';

export type { EngineCallbacks, GraphicsQuality, GraphicsSettings } from './engineTypes';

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
  private tracerPool: TracerSlot[] = [];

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
    initVfxPools(this.vfxContext);
  }

  /**
   * Structural view of this engine for the extracted VFX module.
   *
   * TS refuses `this` where an interface needs public members that the class declares
   * private, so the narrowing lives here in one documented place. The field list is
   * checked by VfxContext itself: add or rename a field there and this cast fails to
   * compile, which keeps the two in sync without loosening the engine's encapsulation.
   */
  private get vfxContext(): VfxContext {
    return this as unknown as VfxContext;
  }

  /**
   * Structural view of this engine for the extracted input module. Same rationale as
   * `vfxContext`: one documented narrowing instead of loosening field visibility.
   */
  private get inputContext(): InputContext {
    return this as unknown as InputContext;
  }

  private triggerTacticalPing(): void {
    triggerTacticalPing(this.abilitiesContext);
  }

  private stampBulletDecal(hit: THREE.Intersection, wallMat?: WallbangMaterial): void {
    stampBulletDecal(this.vfxContext, hit, wallMat);
  }

  private ejectBrassShell(): void {
    ejectBrassShell(this.vfxContext);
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
    spawnParticles(this.vfxContext, x, y, z, count, colorHex, speed, sizeScale);
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = 0x2dd4bf): void {
    spawnTracer(this.vfxContext, from, to, colorHex);
  }

  private getWeaponStats(wId: WeaponId): ComputedWeaponStats {
    return getWeaponStats(this.weaponsContext, wId);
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
    setMode(this.lifecycleContext, mode);
  }

  public setOperator(operatorId: OperatorId): void {
    setOperator(this.lifecycleContext, operatorId);
  }

  public setPrimaryWeapon(weaponId: WeaponId): void {
    setPrimaryWeapon(this.lifecycleContext, weaponId);
  }

  public setLoadout(weaponId: WeaponId, loadout: WeaponLoadout): void {
    setLoadout(this.lifecycleContext, weaponId, loadout);
  }

  public setMuted(muted: boolean): void {
    setMuted(this.lifecycleContext, muted);
  }

  public playUiClick(): void {
    playUiClick(this.lifecycleContext);
  }

  public setGraphicsSettings(partial: Partial<GraphicsSettings>): void {
    setGraphicsSettings(this.lifecycleContext, partial);
  }

  public setBuyMenuOpen(open: boolean): void {
    setBuyMenuOpen(this.lifecycleContext, open);
  }

  public purchaseItem(itemId: string): boolean {
    return purchaseItem(this.lifecycleContext, itemId);
  }

  public startMatch(): void {
    startMatch(this.lifecycleContext);
  }

  public pauseGame(): void {
    pauseGame(this.lifecycleContext);
  }

  public resumeGame(): void {
    resumeGame(this.lifecycleContext);
  }

  public returnToTitle(): void {
    returnToTitle(this.lifecycleContext);
  }

  private resetAmmoPools(): void {
    resetAmmoPools(this.lifecycleContext);
  }

  private clearDynamicWorldObjects(): void {
    clearDynamicWorldObjects(this.lifecycleContext);
  }

  private loadArenaForMode(mode: GameModeId): void {
    loadArenaForMode(this.lifecycleContext, mode);
  }

  private startRoundOrSession(resetLoadoutAmmo: boolean): void {
    startRoundOrSession(this.lifecycleContext, resetLoadoutAmmo);
  }

  private spawnEnemies(count: number): void {
    spawnEnemies(this.lifecycleContext, count);
  }

  private getActiveWeaponId(): WeaponId {
    return getActiveWeaponId(this.weaponsContext);
  }

  private rebuildViewmodel(): void {
    rebuildViewmodel(this.weaponsContext);
  }

  // --- Input Binding ---
  private onKeyDown = (e: KeyboardEvent) => handleKeyDown(this.inputContext, e);

  private onKeyUp = (e: KeyboardEvent) => handleKeyUp(this.inputContext, e);

  private onMouseDown = (e: MouseEvent) => handleMouseDown(this.inputContext, e);

  private onMouseUp = (e: MouseEvent) => handleMouseUp(this.inputContext, e);

  private onMouseMove = (e: MouseEvent) => handleMouseMove(this.inputContext, e);

  private onPointerLockChange = () => handlePointerLockChange(this.inputContext);

  private onContextMenu = (e: MouseEvent) => handleContextMenu(this.inputContext, e);

  private onWindowBlur = () => handleWindowBlur(this.inputContext);

  /**
   * Backgrounded tabs throttle rAF to ~1 Hz, and a suspended GPU can leave huge gaps.
   * Rebase the frame clock on return so the first frame back is a normal ~16ms step
   * instead of a 50ms clamp-worthy jump (update() clamps, but visual smoothing -
   * bodycam sway, recoil damp, particle decay - all read the same dt).
   */
  private onVisibilityChange = () => handleVisibilityChange(this.inputContext);

  private isModalInputActive(target: EventTarget | null): boolean {
    // Aliased import: calling the same-named module function directly would recurse.
    return isTargetInsideModal(target);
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
    switchSlot(this.weaponsContext, slot);
  }

  private getActiveFireMode(): FireMode {
    return getActiveFireMode(this.weaponsContext);
  }

  private cycleActiveFireMode(): void {
    cycleActiveFireMode(this.weaponsContext);
  }

  private startReload(): void {
    startReload(this.weaponsContext);
  }

  private tryStartSlide(): void {
    tryStartSlide(this.movementContext);
  }

  private triggerOperatorAbility(): void {
    triggerOperatorAbility(this.abilitiesContext);
  }

  private throwVolumetricSmoke(): void {
    throwVolumetricSmoke(this.abilitiesContext);
  }

  private throwFlashbang(): void {
    throwFlashbang(this.abilitiesContext);
  }

  private equipArmorPlate(): void {
    equipArmorPlate(this.abilitiesContext);
  }

  private triggerScorestreak(): void {
    triggerScorestreak(this.abilitiesContext);
  }

  private tryFireWeapon(isTriggerPull = true): void {
    tryFireWeapon(this.weaponsContext, isTriggerPull);
  }

  private spawnHazardBarrels(): void {
    spawnHazardBarrels(this.hazardBarrelContext);
  }

  private damageHazardBarrel(barrelId: string, damage: number, hitPoint: THREE.Vector3): void {
    damageHazardBarrel(this.hazardBarrelContext, barrelId, damage, hitPoint);
  }

  private detonateHazardBarrel(barrel: HazardBarrelRuntime): void {
    detonateHazardBarrel(this.hazardBarrelContext, barrel);
  }

  private updateHazardBarrels(dt: number): void {
    updateHazardBarrels(this.hazardBarrelContext, dt);
  }

  /**
   * Structural view of this engine for the extracted hazard-barrel module. Same rationale
   * as the other context getters: one documented narrowing keeps encapsulation intact.
   */
  private get hazardBarrelContext(): HazardBarrelContext {
    return this as unknown as HazardBarrelContext;
  }

  private updateLaserSight(dt: number): void {
    updateLaserSight(this.abilitiesContext, dt);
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
    spawnProjectile(this.combatContext, origin, dir, speed, damage, headshotMult, fromPlayer);
  }

  private applyDamageToEnemy(
    enemy: EnemyActor,
    dmg: number,
    headshot: boolean,
    weaponId: WeaponId
  ): void {
    applyDamageToEnemy(this.combatContext, enemy, dmg, headshot, weaponId);
  }

  private applyDamageToPlayer(
    amount: number,
    isExplosive = false,
    attackerX?: number,
    attackerZ?: number
  ): void {
    applyDamageToPlayer(this.combatContext, amount, isExplosive, attackerX, attackerZ);
  }

  private respawnPlayerSafe(): void {
    respawnPlayerSafe(this.combatContext);
  }

  private finishOtukenRound(playerWon: boolean, objBonus: boolean): void {
    finishOtukenRound(this.lifecycleContext, playerWon, objBonus);
  }

  private triggerMatchEnd(victory: boolean): void {
    triggerMatchEnd(this.lifecycleContext, victory);
  }

  private finalizeMatchEnd(): void {
    finalizeMatchEnd(this.lifecycleContext);
  }

  private showBanner(key: LocalizationKey): void {
    showBanner(this.lifecycleContext, key);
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
    updatePlayerMovement(this.movementContext, dt);
  }

  private getGroundSurfaceMaterial(): SurfaceMaterial {
    return getGroundSurfaceMaterial(this.movementContext);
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
    updateEnemies(this.enemyDirectorContext, dt);
  }

  /**
   * Structural view of this engine for the extracted enemy-AI module. Same rationale as
   * `vfxContext` / `inputContext`: one documented narrowing keeps encapsulation intact.
   */
  private get enemyDirectorContext(): EnemyDirectorContext {
    return this as unknown as EnemyDirectorContext;
  }

  private collidesPoint(x: number, z: number, r: number, y = 0): boolean {
    return collidesPoint(this.movementContext, x, z, r, y);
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
    updateProjectiles(this.combatContext, dt);
  }

  /**
   * Structural view of this engine for the extracted combat module. Same rationale as
   * the other context getters.
   */
  private get combatContext(): CombatContext {
    return this as unknown as CombatContext;
  }

  private updateSmokesAndParticles(dt: number): void {
    updateSmokesAndParticles(this.vfxContext, dt);
  }

  private updateCameraRig(dt: number): void {
    updateCameraRig(this.movementContext, dt);
  }

  private getCurrentCallout(): LocalizationKey {
    return getCurrentCallout(this.lifecycleContext);
  }

  private getInteractPromptKey(): LocalizationKey | null {
    return getInteractPromptKey(this.lifecycleContext);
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

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get abilitiesContext(): AbilitiesContext {
    return this as unknown as AbilitiesContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get weaponsContext(): WeaponsContext {
    return this as unknown as WeaponsContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get movementContext(): MovementContext {
    return this as unknown as MovementContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get lifecycleContext(): MatchContext {
    return this as unknown as MatchContext;
  }
}
