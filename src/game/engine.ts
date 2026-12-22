import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  dot,
  float,
  normalView,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';

import { SkyMesh } from 'three/addons/objects/SkyMesh.js';

import type { LocalizationKey } from '../localization/locales';
import {
  DEFAULT_LOADOUTS,
  WEAPONS,
} from './weapons';

import {
  BOMB_FUSE_SEC,
  GAME_MODES,
  isPlayerAttackingRound,
} from './rules';
import { createMaterialLibrary, type MaterialLibrary } from './textures';
import type { WeaponViewmodelRig } from './models';
import {
  createDefaultWeaponSkins,
  sanitizeWeaponSkinId,
  type WeaponSkinId,
} from './weaponSkins';
import {
  createMobileDrsState,
  stepMobileDrs,
  type MobileDrsState,
} from './mobilePerformance';

import {
  type ArenaBuildResult,
  type ArenaSkyConfig,
} from './maps';
import { TacticalAudio } from './audio';
import {
  createBodycamState,
  type BodycamState,
} from './bodycam';
import {
  type SoundStimulusInput,
} from './tacticalAi';

import {
  createBreathHoldState,
  type BreathHoldState,
} from './fireControl';
import {
  createInactivePing,
  type ActivePingState,
} from './tacticalPing';
import {
  createSunResponseState,
  type SunResponseState,
} from './sunResponse';
import {
  activateReflexFocus,
  computeFinisherCameraCurve,
  createFlowState,
  createRadioCommsState,
  findFinisherCandidate,
  FINISHER_ARMOR_SIPHON,
  FINISHER_DURATION_SEC,
  FINISHER_HP_SIPHON,
  FINISHER_STRIKE_T,
  triggerRadioComms as dispatchRadioComms,
  type FlowState,
  type RadioCommsEvent,
  type RadioCommsState,
  type StyleMedalSpec,
} from './actionCombat';

import type {
  ComputedWeaponStats,
  FireMode,
  GameModeId,
  GamePhase,
  KillFeedEntry,
  OperatorId,
  RoundEconomyState,
  RoundPhase,
  SurfaceMaterial,
  WallbangMaterial,
  WeaponId,
  WeaponLoadout,
} from './types';
import {
  detectSoftwareWebGL,
} from './engineUtils';
import type {
  ActiveEnemyGrenade,
  ActiveProjectile,
  ActiveSmoke,
  ActiveTurret,
  AllyActor,
  DebrisPiece,
  EnemyActor,
  EngineCallbacks,
  GraphicsSettings,
  HazardBarrelRuntime,
  ParticleSlot,
  ShellSlot,
} from './engineTypes';
import {
  getAlliedSquadCount,
  type BotDifficultyId,
} from './botDifficulty';
import {
  clearAllies,
  damageAlly,
  spawnAllies,
  updateAllies,
  type AllyDirectorContext,
} from './allyDirector';
import { RemotePlayerDirector } from './remotePlayerDirector';
import type { ClientPoseDelta, LobbyTeam, RemotePlayerState } from './multiplayerProtocol';
import {
  sanitizeCombatSettings,
  type PlayerCombatSettings,
} from './playerSettings';
import {
  spawnEnemyGrenade,
  updateEnemyGrenades,
  type EnemyGrenadeContext,
} from './enemyGrenadesRuntime';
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
  spawnExplosion,
  spawnParticles,
  spawnTracer,
  stampBulletDecal,
  updateSmokesAndParticles,
  type ExplosionSlot,
  type TracerSlot,
  type VfxContext,
} from './vfxParticles';
import type { ExplosionKind } from './explosionMath';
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
import { registerDebugProbe } from './devBridge';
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
import {
  updateModeRulesAndInteractables,
  spawnPlantedCore,
  updateTitleFlyover,
  type ModeRulesContext,
} from './modeRules';
import {
  damageDestructibleProp,
  notifyEnemiesOfSound,
  pushHudSnapshot,
  type HudSnapshotContext,
} from './hudSnapshot';
import { applyDamageToTurret, updateTurret, type TurretContext } from './turretRuntime';
import { updateWeaponsAndAbility, type WeaponsTickContext } from './weaponsTick';
import { update, type EngineLoopContext } from './engineLoop';
import {
  bindEvents,
  configureRenderer,
  dispose,
  disposeObject3D,
  type EngineTeardownContext,
} from './engineTeardown';
import {
  afterDraw,
  handleDeviceLost,
  initPostProcessing,
  initRendererAsync,
  rebuildDynamicSkyEnvironment,
  recoverFromDeviceLoss,
  renderFrame,
  type RenderPipelineContext,
} from './renderPipeline';

import {
  computeTouchLookDelta,
  type MobileTouchAction,
} from './mobileControls';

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
  private touchMoveForward = 0;
  private touchMoveRight = 0;
  private ambientDustMat!: THREE.SpriteNodeMaterial;
  private shellPool: ShellSlot[] = [];
  private shellMesh!: THREE.InstancedMesh;
  private decalMesh!: THREE.InstancedMesh;
  private decalCursor = 0;
  private readonly decalPoolSize = 64;
  private envTexture: THREE.Texture | null = null;
  private envRenderTarget: THREE.RenderTarget | null = null;
  private renderPipeline: THREE.RenderPipeline | null = null;
  private ppAoStrength = uniform(0.82);
  private ppBloomMix = uniform(1.0);
  private ppSunGlareMix = uniform(0.0);
  private sunResponseState: SunResponseState = createSunResponseState();
  private ppChromaticStrength = uniform(0.048);
  private ppDesaturation = uniform(0);
  private ppVignetteStrength = uniform(0.58);
  private ppGrainTime = uniform(0);
  private ppGrainStrength = uniform(0.026);
  private ppBaseGrain = 0.026;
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
  private mobileDrs: MobileDrsState = createMobileDrsState({ enabled: false });
  // Quality-owned baselines for the two post-FX terms that also react to gameplay.
  // engineLoop composes its dynamic kick on top of these instead of overwriting them,
  // so lowering the quality actually turns the effect off.
  private ppBaseChromatic = 0.055;
  private ppBaseVignette = 0.58;
  private debrisPieces: DebrisPiece[] = [];
  private plankGeo = new THREE.BoxGeometry(0.42, 0.06, 0.14);
  private sharedGeos = new Set<THREE.BufferGeometry>();
  private cachedWeaponStats = new Map<WeaponId, ComputedWeaponStats>();
  private viewmodelFillLight!: THREE.PointLight;
  private viewmodelRimLight!: THREE.PointLight;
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
  private viewmodelObj: WeaponViewmodelRig | null = null;
  private tppAvatar: THREE.Group | null = null;
  private shieldMesh: THREE.Mesh | null = null;

  // Game configuration
  private phase: GamePhase = 'title';
  private mode: GameModeId = 'otuken_5v5';
  private operatorId: OperatorId = 'borte';
  private primaryWeaponId: WeaponId = 'mpt76x';
  private loadouts: Record<WeaponId, WeaponLoadout> = structuredClone(DEFAULT_LOADOUTS);
  private weaponSkins: Record<WeaponId, WeaponSkinId> = createDefaultWeaponSkins();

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
  /** Per-weapon heat/spray so a slot swap cannot reset a spray mid-fight. */
  private weaponSprayState: Partial<Record<WeaponId, { barrelHeat: number; shotIndex: number }>> =
    {};
  private burstRemaining = 0;
  private barrelHeat = 0;
  private boltBlowback = 0;
  private breathHold: BreathHoldState = createBreathHoldState();
  private multiKillStreak = 0;
  private timeSinceLastKill = 99;
  private multiKillTier: 'none' | 'double' | 'triple' | 'quad' | 'ace' = 'none';
  private multiKillTimer = 0;
  private adrenalineTimer = 0;
  private drawTimer = 0;
  private meleeSlashTimer = 0;
  private readonly meleeSlashDuration = 0.34;
  private sensitivityMultiplier = 1.0;
  private baseFov = 78;
  private botDifficulty: BotDifficultyId = 'veteran';
  private alliesEnabled = true;

  // AAA Action-Combat systems (Flow Momentum, Reflex Focus, Kama Finisher, Final-Kill Slow-Mo, Radio Comms)
  private flowState: FlowState = createFlowState();
  private activeStyleMedal: StyleMedalSpec | null = null;
  private styleMedalTimer = 0;
  private finalKillSlowMoTimer = 0;
  private radioComms: RadioCommsState = createRadioCommsState();
  private finisherActive = false;
  private finisherTimer = 0;
  private finisherProgress = 0;
  private finisherTargetId: string | null = null;
  private finisherStrikeDone = false;
  private finisherStartPos = new THREE.Vector3();
  private finisherEndPos = new THREE.Vector3();
  private finisherPrevSlot: 1 | 2 | 3 = 1;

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
  private allies: AllyActor[] = [];
  private enemyGrenades: ActiveEnemyGrenade[] = [];
  private enemyGrenadeCooldown = 4.5;
  private raycaster = new THREE.Raycaster();
  private projectiles: ActiveProjectile[] = [];
  private particles: ParticleSlot[] = [];
  private particleMesh!: THREE.InstancedMesh;
  private explosionPool: ExplosionSlot[] = [];
  private explosionSharedGeos: THREE.BufferGeometry[] = [];
  private scorchMesh!: THREE.InstancedMesh;
  private scorchCursor = 0;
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
    this.weaponMount.visible = false;
    this.camera.add(this.weaponMount);

    // 2-point tactical studio lighting on the FPP weapon (warm key + cool rim) for CODM/PUBGM material pop
    this.viewmodelFillLight = new THREE.PointLight(0xffe8c8, 1.55, 2.6, 1.8);
    this.viewmodelFillLight.position.set(0.26, 0.16, -0.2);
    this.camera.add(this.viewmodelFillLight);

    this.viewmodelRimLight = new THREE.PointLight(0x7eb8ff, 0.58, 2.4, 1.8);
    this.viewmodelRimLight.position.set(-0.24, 0.14, -0.34);
    this.camera.add(this.viewmodelRimLight);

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

    // Zero-shadow transient blast shockwave flash light for explosive hazard barrels & grenades
    this.blastPointLight = new THREE.PointLight(0xff7b29, 0, 34, 1.35);
    this.scene.add(this.blastPointLight);

    // Node Materials (triggers immediate repaint once photorealistic textures finish decoding)
    this.mats = createMaterialLibrary(this.isSoftwareGl ? 1 : 8, this.isSoftwareGl, () => {
      if (!this.disposed && this.rendererReady) {
        this.renderFrame();
      }
    });
    this.remotePlayers = new RemotePlayerDirector(this.scene, this.mats);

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
    this.keyLight.shadow.bias = -0.0003;
    this.keyLight.shadow.normalBias = 0.018;
    this.keyLight.shadow.radius = 2.5;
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
    this.installDebugProbe();

    // Safely initialize WebGPU backend asynchronously (automatic fallback to WebGL2)
    void this.initRendererAsync(w, h);
  }

  private configureRenderer(w: number, h: number): void {
    configureRenderer(this.teardownContext, w, h);
  }

  private async initRendererAsync(w: number, h: number): Promise<void> {
    return initRendererAsync(this.renderContext, w, h);
  }

  /**
   * DEV-only state probe for behavioural verification (playwright/browser gates).
   * Registered through devBridge, which drops the whole thing from production builds.
   */
  private installDebugProbe(): void {
    registerDebugProbe(() => ({
      mode: this.mode,
      roundNumber: this.economy.roundNumber,
      playerAttacking: isPlayerAttackingRound(this.economy.roundNumber),
      roundPhase: this.roundPhase,
      phaseTimer: Math.round(this.phaseTimer * 10) / 10,
      bombPlanted: this.bombPlanted,
      bombPlantedByPlayer: this.bombPlantedByPlayer,
      bombTimer: Math.round(this.bombTimer * 10) / 10,
      flowMomentum: Math.round(this.flowState.momentum),
      flowTier: this.flowState.tier,
      reflexFocusReady: this.flowState.overdriveReady,
      reflexFocusActive: this.flowState.reflexFocusActive,
      finisherActive: this.finisherActive,
      radioCommsKey: this.radioComms.activeKey,
      hostiles: this.enemies.map((e) => ({
        archetype: e.archetype,
        state: e.state,
        carrier: e.isObjectiveCarrier,
        plantProgress: Math.round(e.plantProgress * 100) / 100,
        alive: e.alive,
        heavyShieldHp: e.heavyShieldHp ?? 0,
        hasShieldMesh: Boolean(e.heavyShieldMesh),
        x: Math.round(e.x),
        z: Math.round(e.z),
      })),
    }));
  }

  /**
   * GPU device/context loss handler (driver reset, GPU process crash, WebGL context loss).
   *
   * Flow: stop the frame loop -> attempt a bounded number of backend rebuilds ->
   * resume. If every attempt fails we stay parked (rendering blocked, sim halted) rather
   * than hot-looping a dead device. Callbacks fire so the UI can explain the state.
   */
  private handleDeviceLost(api: string, message: string): void {
    handleDeviceLost(this.renderContext, api, message);
  }

  private async recoverFromDeviceLoss(attempt: number): Promise<void> {
    return recoverFromDeviceLoss(this.renderContext, attempt);
  }

  private initPostProcessing(): void {
    initPostProcessing(this.renderContext);
  }

  private rebuildDynamicSkyEnvironment(sc: ArenaSkyConfig, sunDir: THREE.Vector3): void {
    rebuildDynamicSkyEnvironment(this.renderContext, sc, sunDir);
  }

  private renderFrame(): void {
    renderFrame(this.renderContext);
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

  private notifyEnemiesOfSound(     soundX: number,     soundZ: number,     kind: SoundStimulusInput['kind']   ): void {
    notifyEnemiesOfSound(this.hudContext, soundX, soundZ, kind);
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

  private spawnExplosion(
    x: number,
    y: number,
    z: number,
    scale = 1.0,
    kind: ExplosionKind = 'barrel'
  ): void {
    spawnExplosion(this.vfxContext, x, y, z, scale, kind);
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = 0x2dd4bf): void {
    spawnTracer(this.vfxContext, from, to, colorHex);
  }

  private getWeaponStats(wId: WeaponId): ComputedWeaponStats {
    return getWeaponStats(this.weaponsContext, wId);
  }

  private disposeObject3D(root: THREE.Object3D): void {
    disposeObject3D(this.teardownContext, root);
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

  public setWeaponSkin(weaponId: WeaponId, skinId: WeaponSkinId): void {
    const clean = sanitizeWeaponSkinId(skinId);
    if (this.weaponSkins[weaponId] === clean) return;
    this.weaponSkins[weaponId] = clean;
    if (this.getActiveWeaponId() === weaponId) {
      this.rebuildViewmodel();
    }
  }

  // --- Live Public Multiplayer Synchronization API ---
  private remotePlayers!: RemotePlayerDirector;
  private mpOnFire: ((weaponId: WeaponId) => void) | null = null;
  private mpOnHitClaim:
    | ((
        targetId: string,
        weaponId: WeaponId,
        isHeadshot: boolean,
        aimDir?: { x: number; y: number; z: number }
      ) => void)
    | null = null;

  public setMultiplayerCallbacks(
    cbs: {
      onFire?: (weaponId: WeaponId) => void;
      onHitClaim?: (
        targetId: string,
        weaponId: WeaponId,
        isHeadshot: boolean,
        aimDir?: { x: number; y: number; z: number }
      ) => void;
    } | null
  ): void {
    this.mpOnFire = cbs?.onFire ?? null;
    this.mpOnHitClaim = cbs?.onHitClaim ?? null;
  }

  public syncRemotePlayers(
    localClientId: string | null,
    localTeam: LobbyTeam,
    players: RemotePlayerState[]
  ): void {
    this.remotePlayers.setLocalIdentity(localClientId, localTeam);
    this.remotePlayers.syncRoster(players);
  }

  public triggerRemotePlayerFire(shooterId: string): void {
    this.remotePlayers.triggerFireVisual(shooterId);
  }

  public clearRemotePlayers(): void {
    this.remotePlayers.clear();
  }

  public getLocalMultiplayerPose(): ClientPoseDelta {
    const speed = Math.hypot(this.vx, this.vz);
    const activeWpn = this.getActiveWeaponId();
    return {
      x: Number(this.px.toFixed(2)),
      y: Number(this.py.toFixed(2)),
      z: Number(this.pz.toFixed(2)),
      yaw: Number(this.yaw.toFixed(3)),
      pitch: Number(this.pitch.toFixed(3)),
      moveBlend: Math.min(1.2, Number((speed / 6.2).toFixed(2))),
      aimBlend: this.mouseAdsHeld ? 1 : 0.35,
      crouchBlend: this.isCrouching ? 1 : 0,
      weaponId: activeWpn,
      skinId: this.weaponSkins[activeWpn] ?? 'otuken_steel',
    };
  }

  public pushMultiplayerElim(entry: {
    killer: string;
    victim: string;
    weaponId: WeaponId;
    headshot: boolean;
    isPlayerKiller: boolean;
  }): void {
    const weaponCfg = WEAPONS[entry.weaponId] ?? WEAPONS.mpt76x;
    this.killFeed.unshift({
      id: this.killFeedSeq++,
      killer: entry.killer,
      victim: entry.victim,
      weaponKey: weaponCfg.nameKey,
      headshot: entry.headshot,
      isPlayerKiller: entry.isPlayerKiller,
      timestamp: this.matchElapsed,
    });
    if (this.killFeed.length > 5) this.killFeed.pop();
    if (entry.isPlayerKiller) {
      this.hitmarkerTimer = 0.28;
      this.hitmarkerType = 'kill';
      this.audio.playHitmarker(entry.headshot, true);
    }
    this.pushHudSnapshot();
  }

  public applyMultiplayerServerHit(remainingHp: number, remainingArmor: number, isHeadshot: boolean): void {
    if (this.phase !== 'playing') return;
    this.hp = Math.max(0, Math.min(this.maxHp, remainingHp));
    this.armor = Math.max(0, Math.min(100, remainingArmor));
    this.damageFlash = Math.min(1, this.damageFlash + (isHeadshot ? 0.85 : 0.45));
    this.audio.playHitmarker(isHeadshot, remainingHp <= 0);
    this.pushHudSnapshot();
  }

  public applyMultiplayerRespawn(x: number, y: number, z: number, hp: number, armor: number): void {
    this.px = x;
    this.py = y;
    this.pz = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.hp = Math.max(1, Math.min(this.maxHp, hp));
    this.armor = Math.max(0, Math.min(100, armor));
    this.reloading = false;
    this.plateTimer = 0;
    this.slideTimer = 0;
    this.ziplineActive = false;
    this.finisherActive = false;
    this.finisherTimer = 0;
    this.finisherProgress = 0;
    this.finisherTargetId = null;
    this.damageFlash = 0;
    this.flashBlind = 0;
    this.pushHudSnapshot();
  }

  private getRemoteHostileHitMeshes(): THREE.Object3D[] {
    return this.remotePlayers ? this.remotePlayers.getHostileHitMeshes() : [];
  }

  private onMultiplayerFire(weaponId: WeaponId): void {
    this.mpOnFire?.(weaponId);
  }

  private onMultiplayerHitClaim(
    targetId: string,
    weaponId: WeaponId,
    isHeadshot: boolean,
    aimDir?: { x: number; y: number; z: number }
  ): void {
    this.mpOnHitClaim?.(targetId, weaponId, isHeadshot, aimDir);
  }

  public confirmMultiplayerHit(isHeadshot: boolean): void {
    this.hitmarkerTimer = 0.22;
    this.hitmarkerType = isHeadshot ? 'head' : 'body';
    this.audio.playHitmarker(isHeadshot, false);
  }

  private updateRemotePlayers(dt: number): void {
    this.remotePlayers?.update(dt, this.matchElapsed);
  }

  public setMuted(muted: boolean): void {
    setMuted(this.lifecycleContext, muted);
  }

  public playUiClick(): void {
    playUiClick(this.lifecycleContext);
  }

  // --- Mobile Touch, 4-Finger Claw & Gyroscope Input API (AND-02 / IOS-02) ---
  public setTouchMove(right: number, forward: number): void {
    this.touchMoveRight = THREE.MathUtils.clamp(Number.isFinite(right) ? right : 0, -1, 1);
    this.touchMoveForward = THREE.MathUtils.clamp(Number.isFinite(forward) ? forward : 0, -1, 1);
  }

  public applyTouchLook(dxPx: number, dyPx: number, sensitivityScale = 1.0): void {
    if (this.phase !== 'playing' || this.buyMenuOpen || this.hp <= 0) return;
    const combinedSens = sensitivityScale * (this.sensitivityMultiplier ?? 1.0);
    const { dYaw, dPitch } = computeTouchLookDelta(dxPx, dyPx, this.mouseAdsHeld, combinedSens);
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, -Math.PI * 0.44, Math.PI * 0.44);
    this.frameLookDeltaYaw += dYaw;
    this.frameLookDeltaPitch += dPitch;
  }

  public applyGyroDelta(dYawRad: number, dPitchRad: number): void {
    if (this.phase !== 'playing' || this.buyMenuOpen || this.hp <= 0) return;
    if (!Number.isFinite(dYawRad) || !Number.isFinite(dPitchRad)) return;
    this.yaw += dYawRad;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitchRad, -Math.PI * 0.44, Math.PI * 0.44);
    this.frameLookDeltaYaw += dYawRad;
    this.frameLookDeltaPitch += dPitchRad;
  }

  public setTouchFire(active: boolean): void {
    if (this.phase !== 'playing' || this.buyMenuOpen || this.hp <= 0) {
      this.mouseFireHeld = false;
      return;
    }
    this.audio.unlock();
    const buyPhaseLocked = this.mode === 'otuken_5v5' && this.roundPhase === 'buy';
    if (active && !buyPhaseLocked) {
      this.mouseFireHeld = true;
      this.tryFireWeapon(true);
    } else {
      this.mouseFireHeld = false;
    }
  }

  public setTouchAds(active: boolean): void {
    if (this.phase !== 'playing' || this.buyMenuOpen || this.hp <= 0) {
      this.mouseAdsHeld = false;
      return;
    }
    this.mouseAdsHeld = active;
    if (active) {
      this.inspectTimer = 0;
    }
    this.pushHudSnapshot();
  }

  public triggerTouchAction(action: MobileTouchAction): void {
    if (this.phase !== 'playing' || this.buyMenuOpen || this.hp <= 0) return;
    this.audio.unlock();
    const buyPhaseLocked = this.mode === 'otuken_5v5' && this.roundPhase === 'buy';

    switch (action) {
      case 'jump':
        if (!buyPhaseLocked) this.jumpBufferTimer = 0.14;
        break;
      case 'reload':
        this.startReload();
        break;
      case 'slide':
        if (!buyPhaseLocked) this.tryStartSlide();
        break;
      case 'crouch':
        this.crouchToggle = !this.crouchToggle;
        break;
      case 'ability':
        if (!buyPhaseLocked) this.triggerOperatorAbility();
        break;
      case 'smoke':
        if (!buyPhaseLocked) this.throwVolumetricSmoke();
        break;
      case 'flash':
        if (!buyPhaseLocked) this.throwFlashbang();
        break;
      case 'plate':
        this.equipArmorPlate();
        break;
      case 'ping':
        this.triggerTacticalPing();
        break;
      case 'finisher':
        if (!buyPhaseLocked) this.tryStartFinisher(false);
        break;
      case 'focus':
        if (!buyPhaseLocked) this.tryActivateReflexFocus();
        break;
      case 'switch_weapon': {
        const nextSlot = this.activeSlot === 1 ? 2 : this.activeSlot === 2 ? 3 : 1;
        this.switchSlot(nextSlot);
        break;
      }
      case 'camera':
        if (GAME_MODES[this.mode].allowTpp) {
          this.cameraMode = this.cameraMode === 'fpp' ? 'tpp' : 'fpp';
          if (this.tppAvatar) this.tppAvatar.visible = this.cameraMode === 'tpp';
          this.weaponMount.visible = this.cameraMode === 'fpp';
          this.pushHudSnapshot();
        }
        break;
    }
  }

  public setGraphicsSettings(partial: Partial<GraphicsSettings>): void {
    setGraphicsSettings(this.lifecycleContext, partial);
  }

  public setAdaptiveMobileDrs(enabled: boolean): void {
    this.mobileDrs = createMobileDrsState({
      enabled,
      targetFps: 60,
      minScale: 0.65,
      maxScale: this.graphicsSettings.renderScale,
      initialScale: this.graphicsSettings.renderScale,
    });
  }

  public setCombatSettings(settings: PlayerCombatSettings): void {
    const clean = sanitizeCombatSettings(settings);
    this.sensitivityMultiplier = clean.sensitivity;
    this.baseFov = clean.baseFov;
    this.botDifficulty = clean.botDifficulty;
    const prevAlliesEnabled = this.alliesEnabled;
    this.alliesEnabled = clean.alliesEnabled;
    this.audio.setMusicEnabled(clean.musicEnabled);

    if (prevAlliesEnabled !== this.alliesEnabled && (this.phase === 'playing' || this.phase === 'paused')) {
      if (!this.alliesEnabled) {
        clearAllies({
          allies: this.allies,
          scene: this.scene,
          disposeObject3D: (r) => this.disposeObject3D(r),
        });
      } else if (this.allies.length === 0) {
        const count = getAlliedSquadCount(this.mode, true);
        if (count > 0) this.spawnAllies(count);
      }
      this.pushHudSnapshot();
    }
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
    bindEvents(this.teardownContext);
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
    damageDestructibleProp(this.hudContext, propId, damage, hitPoint);
  }

  private spawnProjectile(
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
    spawnProjectile(
      this.combatContext,
      origin,
      dir,
      speed,
      damage,
      headshotMult,
      fromPlayer,
      weaponId,
      remainingWallbangs,
      countAsShotHit
    );
  }

  private applyDamageToEnemy(
    enemy: EnemyActor,
    dmg: number,
    headshot: boolean,
    weaponId: WeaponId,
    countAsShotHit = true,
    opts?: { isExplosive?: boolean; isFinisher?: boolean }
  ): void {
    applyDamageToEnemy(this.combatContext, enemy, dmg, headshot, weaponId, countAsShotHit, opts);
  }

  private applyDamageToPlayer(
    amount: number,
    isExplosive = false,
    attackerX?: number,
    attackerZ?: number,
    bypassDefenses = false
  ): void {
    applyDamageToPlayer(
      this.combatContext,
      amount,
      isExplosive,
      attackerX,
      attackerZ,
      bypassDefenses
    );
  }

  private applyDamageToTurret(amount: number): void {
    applyDamageToTurret(this.turretContext, amount);
  }

  /**
   * 3D segment test used by turrets and explosive barrels so damage/fire cannot pass through walls.
   */
  private hasLineOfSight(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    distance: number,
    fromY = 0.9,
    toY = 1.15
  ): boolean {
    if (!this.arena || distance <= 0) return true;
    _v1.set(fromX, fromY, fromZ);
    _v2.set(toX, toY, toZ);
    _v3.copy(_v2).sub(_v1).normalize();
    this.raycaster.set(_v1, _v3);
    this.raycaster.far = distance;
    const hits = this.raycaster.intersectObjects(this.arena.shootableMeshes, false);
    return hits.length === 0 || hits[0].distance >= distance - 0.4;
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
    update(this.loopContext, rawDt);
  }

  private updateTitleFlyover(dt: number): void {
    updateTitleFlyover(this.modeContext, dt);
  }

  private updatePlayerMovement(dt: number): void {
    updatePlayerMovement(this.movementContext, dt);
  }

  private getGroundSurfaceMaterial(): SurfaceMaterial {
    return getGroundSurfaceMaterial(this.movementContext);
  }

  private updateWeaponsAndAbility(dt: number): void {
    updateWeaponsAndAbility(this.weaponsTickContext, dt);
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
    updateModeRulesAndInteractables(this.modeContext, dt);
  }

  private updateEnemies(dt: number): void {
    updateEnemies(this.enemyDirectorContext, dt);
  }

  /**
   * Hostile-side objective completion (Faz F). Routed through the same `spawnPlantedCore`
   * path the player's plant uses, so the fuse, banner, beep and core prop are identical
   * no matter which side committed the plant.
   */
  private completeEnemyPlant(x: number, z: number): void {
    spawnPlantedCore(this.modeContext, x, z, false);
  }

  /** Hostile defender finished defusing a player-planted Data Core -> enemy round win. */
  private completeEnemyDefuse(): void {
    this.finishOtukenRound(false, true);
  }

  /** True on odd rounds: the player attacks and may plant. See rules.ts. */
  private get isPlayerAttackingRound(): boolean {
    return isPlayerAttackingRound(this.economy.roundNumber);
  }

  private get reflexFocusActive(): boolean {
    return this.flowState.reflexFocusActive;
  }

  private triggerRadioComms(event: RadioCommsEvent): void {
    dispatchRadioComms(this.radioComms, event, this.matchElapsed);
  }

  private tryActivateReflexFocus(): boolean {
    if (this.phase !== 'playing' || this.hp <= 0 || this.finisherActive) return false;
    if (!activateReflexFocus(this.flowState)) return false;
    this.audio.playReflexFocus(true);
    this.dynamicChromaticKick = Math.min(0.18, this.dynamicChromaticKick + 0.14);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.18);
    this.triggerRadioComms('focus_active');
    this.pushHudSnapshot();
    return true;
  }

  private tryStartFinisher(fromInteractKey = false): boolean {
    if (
      this.phase !== 'playing' ||
      this.hp <= 0 ||
      this.finisherActive ||
      this.ziplineActive ||
      (this.mode === 'otuken_5v5' && (this.roundPhase === 'buy' || this.roundPhase === 'end'))
    ) {
      return false;
    }
    if (fromInteractKey) {
      // Never hijack [E] when an objective/zipline/crate/defuse prompt is active
      if (this.getInteractPromptKey() !== null) return false;
    }

    const cand = findFinisherCandidate(
      { x: this.px, y: this.py, z: this.pz, yaw: this.yaw },
      this.enemies.map((e) => ({
        id: e.id,
        callsign: e.callsign,
        archetype: e.archetype,
        x: e.x,
        y: e.y,
        z: e.z,
        yaw: e.yaw,
        hp: e.hp,
        maxHp: e.maxHp,
        alive: e.alive,
        stunTimer: e.stunTimer,
        shieldBroken: e.heavyShieldBroken,
      }))
    );
    if (!cand) return false;

    const target = this.enemies.find((e) => e.id === cand.enemyId && e.alive);
    if (!target) return false;
    if (
      !this.hasLineOfSight(
        this.px,
        this.pz,
        target.x,
        target.z,
        cand.distance,
        this.py + 1.25,
        target.y + 1.15
      )
    ) {
      return false;
    }

    this.finisherActive = true;
    this.finisherTimer = FINISHER_DURATION_SEC;
    this.finisherProgress = 0;
    this.finisherTargetId = target.id;
    this.finisherStrikeDone = false;
    this.finisherPrevSlot = this.activeSlot;
    this.finisherStartPos.set(this.px, this.py, this.pz);

    // Lunge to 1.05m in front of target (avoiding clipping into walls)
    const dx = this.px - target.x;
    const dz = this.pz - target.z;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    const desiredX = target.x + (dx / len) * 1.05;
    const desiredZ = target.z + (dz / len) * 1.05;
    if (!this.collidesPoint(desiredX, desiredZ, 0.45, this.py)) {
      this.finisherEndPos.set(desiredX, this.py, desiredZ);
    } else {
      this.finisherEndPos.set(this.px, this.py, this.pz);
    }

    // Lock target briefly during blade execution & draw Kama
    target.stunTimer = Math.max(target.stunTimer, FINISHER_DURATION_SEC + 0.15);
    target.telegraphLaser.visible = false;
    this.reloading = false;
    this.plateTimer = 0;
    this.slideTimer = 0;
    this.mouseAdsHeld = false;
    if (this.activeSlot !== 3) {
      switchSlot(this.weaponsContext, 3);
    }
    this.meleeSlashTimer = this.meleeSlashDuration;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.22);
    this.audio.playFinisherExecute();
    this.pushHudSnapshot();
    return true;
  }

  private stepFinisher(dt: number): void {
    if (!this.finisherActive) return;
    const target = this.enemies.find((e) => e.id === this.finisherTargetId);
    // If target was eliminated mid-lunge (e.g. by ally bot or hazard barrel), abort cleanly
    if (!this.finisherStrikeDone && (!target || !target.alive)) {
      this.finisherActive = false;
      this.finisherTimer = 0;
      this.finisherProgress = 0;
      this.finisherTargetId = null;
      if (this.finisherPrevSlot !== 3) {
        switchSlot(this.weaponsContext, this.finisherPrevSlot);
      }
      this.pushHudSnapshot();
      return;
    }

    this.finisherTimer = Math.max(0, this.finisherTimer - dt);
    this.finisherProgress = 1 - this.finisherTimer / FINISHER_DURATION_SEC;

    const curve = computeFinisherCameraCurve(this.finisherProgress);
    this.px = THREE.MathUtils.lerp(this.finisherStartPos.x, this.finisherEndPos.x, curve.lungeT);
    this.pz = THREE.MathUtils.lerp(this.finisherStartPos.z, this.finisherEndPos.z, curve.lungeT);
    this.vx = 0;
    this.vz = 0;

    if (target) {
      const lookYaw = Math.atan2(-(target.x - this.px), -(target.z - this.pz));
      // Smoothly wrap angular delta into [-PI, PI]
      let diff = lookYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 16);
      this.pitch = THREE.MathUtils.damp(this.pitch, -0.05, 14, dt);
    }

    if (this.finisherProgress >= FINISHER_STRIKE_T && !this.finisherStrikeDone) {
      this.finisherStrikeDone = true;
      if (target && target.alive) {
        applyDamageToEnemy(
          this.combatContext,
          target,
          target.hp + 999,
          false,
          'kama',
          false,
          { isFinisher: true }
        );
        // Siphon vitals on successful close-quarters execution
        this.hp = Math.min(this.maxHp, this.hp + FINISHER_HP_SIPHON);
        this.armor = Math.min(this.maxArmor, this.armor + FINISHER_ARMOR_SIPHON);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.36);
        this.dynamicChromaticKick = Math.min(0.18, this.dynamicChromaticKick + 0.14);
        this.triggerRadioComms('finisher');
        this.pushHudSnapshot();
      }
    }

    if (this.finisherTimer <= 0) {
      this.finisherActive = false;
      this.finisherProgress = 0;
      this.finisherTargetId = null;
      if (this.finisherPrevSlot !== 3) {
        switchSlot(this.weaponsContext, this.finisherPrevSlot);
      }
      this.pushHudSnapshot();
    }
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
    updateTurret(this.turretContext, dt);
  }

  private updateProjectiles(dt: number): void {
    updateProjectiles(this.combatContext, dt);
  }

  private spawnAllies(count: number): void {
    spawnAllies(this.allyContext, count);
  }

  private updateAllies(dt: number): void {
    updateAllies(this.allyContext, dt);
  }

  private damageAlly(ally: AllyActor, amount: number, attackerCallsign?: string): void {
    damageAlly(this.allyContext, ally, amount, attackerCallsign);
  }

  private get allyContext(): AllyDirectorContext {
    return this as unknown as AllyDirectorContext;
  }

  private spawnEnemyGrenade(
    fromX: number,
    fromY: number,
    fromZ: number,
    targetX: number,
    targetY: number,
    targetZ: number
  ): void {
    spawnEnemyGrenade(this.grenadeContext, fromX, fromY, fromZ, targetX, targetY, targetZ);
  }

  private updateEnemyGrenades(dt: number): void {
    updateEnemyGrenades(this.grenadeContext, dt);
  }

  private get grenadeContext(): EnemyGrenadeContext {
    return this as unknown as EnemyGrenadeContext;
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
    pushHudSnapshot(this.hudContext);
  }

  // --- Render Loop with Safe Software-WebGL / WebGPU afterDraw Pacing ---
  private afterDraw(cb: () => void): void {
    afterDraw(this.renderContext, cb);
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

    if (this.phase === 'playing' && this.mobileDrs.enabled) {
      const drsStep = stepMobileDrs(this.mobileDrs, rawDt);
      this.mobileDrs = drsStep.nextState;
      if (drsStep.scaleChanged) {
        this.setGraphicsSettings({ renderScale: drsStep.recommendedScale });
      }
    }

    this.update(rawDt);
    this.renderFrame();
    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.remotePlayers?.clear();
    dispose(this.teardownContext);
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

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get modeContext(): ModeRulesContext {
    return this as unknown as ModeRulesContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get hudContext(): HudSnapshotContext {
    return this as unknown as HudSnapshotContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get turretContext(): TurretContext {
    return this as unknown as TurretContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get weaponsTickContext(): WeaponsTickContext {
    return this as unknown as WeaponsTickContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get loopContext(): EngineLoopContext {
    return this as unknown as EngineLoopContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get teardownContext(): EngineTeardownContext {
    return this as unknown as EngineTeardownContext;
  }

  /**
   * Structural view of this engine for the extracted module. Same rationale as the
   * other context getters: a single documented narrowing keeps encapsulation intact.
   */
  private get renderContext(): RenderPipelineContext {
    return this as unknown as RenderPipelineContext;
  }
}
