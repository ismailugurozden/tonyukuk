/**
 * Unified input layer: keyboard, mouse, pointer-lock, focus and visibility handling.
 *
 * Binding contract (refactor phase 2): the handler functions live here but the
 * `SentinelsEngine` class keeps its own arrow-property wrappers that forward to them.
 * Arrows must stay class-owned because `addEventListener`/`removeEventListener` compare
 * by reference — rebuilding the functions per bind would silently leak listeners on
 * every match restart. Keeping the arrows in place makes that impossible.
 */
import * as THREE from 'three/webgpu';
import type { TacticalAudio } from './audio';
import { GAME_MODES } from './rules';
import type { EngineCallbacks } from './engineTypes';
import type { GameModeId, GamePhase } from './types';

/**
 * Structural view of the engine for input handling. Mutating a field here mutates the
 * engine itself (the ctx object *is* the engine instance).
 */
export interface InputContext {
  phase: GamePhase;
  mode: GameModeId;
  roundPhase?: string;
  buyMenuOpen: boolean;
  cameraMode: 'fpp' | 'tpp';
  hp: number;
  callbacks: EngineCallbacks;

  renderer: THREE.WebGPURenderer;
  weaponMount: THREE.Object3D;
  tppAvatar: THREE.Group | null;
  flashlightSpot: THREE.SpotLight;
  flashlightCone: THREE.Mesh;
  laserBeamMesh: THREE.Mesh;
  laserDotMesh: THREE.Mesh;
  audio: TacticalAudio;

  heldKeys: Set<string>;
  justPressed: Set<string>;
  mouseFireHeld: boolean;
  mouseAdsHeld: boolean;
  dragLookActive: boolean;
  lastDragX: number;
  lastDragY: number;
  pointerLocked: boolean;

  yaw: number;
  pitch: number;
  frameLookDeltaYaw: number;
  frameLookDeltaPitch: number;
  lastTimeMs: number;

  jumpBufferTimer: number;
  inspectTimer: number;
  inspectDuration: number;
  plateTimer: number;
  reloading: boolean;
  ziplineActive: boolean;
  flashlightOn: boolean;
  laserOn: boolean;
  sensitivityMultiplier?: number;
  vy: number;

  startMatch(): void;
  pauseGame(): void;
  resumeGame(): void;
  setBuyMenuOpen(open: boolean): void;
  pushHudSnapshot(): void;
  switchSlot(slot: 1 | 2 | 3): void;
  startReload(): void;
  tryStartSlide(): void;
  triggerOperatorAbility(): void;
  triggerTacticalPing(): void;
  triggerScorestreak(): void;
  throwVolumetricSmoke(): void;
  throwFlashbang(): void;
  equipArmorPlate(): void;
  cycleActiveFireMode(): void;
  tryFireWeapon(fromClick: boolean): void;
  tryStartFinisher?(fromInteractKey?: boolean): boolean;
  tryActivateReflexFocus?(): boolean;
}

/** True when a `[data-modal="true"]` overlay (React UI) is open or owns the event target. */
export function isModalInputActive(target: EventTarget | null): boolean {
  if (typeof document !== 'undefined' && document.querySelector('[data-modal="true"]') !== null) {
    return true;
  }
  if (target && typeof (target as HTMLElement).closest === 'function') {
    return (target as HTMLElement).closest('[data-modal="true"]') !== null;
  }
  return false;
}

export function handleKeyDown(ctx: InputContext, e: KeyboardEvent): void {
  if (e.repeat) return;
  const code = e.code;

  if (ctx.phase === 'title') {
    if ((code === 'Enter' || code === 'Space') && !isModalInputActive(e.target)) {
      e.preventDefault();
      ctx.startMatch();
    }
    return;
  }

  if (code === 'Escape' || code === 'KeyP') {
    e.preventDefault();
    if (ctx.buyMenuOpen) {
      ctx.setBuyMenuOpen(false);
      ctx.callbacks.onBuyMenuToggle(false);
    } else if (ctx.phase === 'playing') {
      ctx.pauseGame();
    } else if (ctx.phase === 'paused') {
      ctx.resumeGame();
    }
    return;
  }

  if (ctx.phase !== 'playing') return;

  if (code === 'KeyB' && ctx.mode === 'otuken_5v5') {
    e.preventDefault();
    const next = !ctx.buyMenuOpen;
    ctx.setBuyMenuOpen(next);
    ctx.callbacks.onBuyMenuToggle(next);
    return;
  }

  if (ctx.buyMenuOpen || ctx.hp <= 0) return;

  ctx.heldKeys.add(code);
  ctx.justPressed.add(code);

  const buyPhaseLocked = ctx.mode === 'otuken_5v5' && ctx.roundPhase === 'buy';

  if (code === 'Space') {
    e.preventDefault();
    if (!buyPhaseLocked) {
      ctx.jumpBufferTimer = 0.13;
    }
  } else if (code === 'Digit1') {
    ctx.switchSlot(1);
  } else if (code === 'Digit2') {
    ctx.switchSlot(2);
  } else if (code === 'Digit3') {
    ctx.switchSlot(3);
  } else if (code === 'KeyR') {
    ctx.startReload();
  } else if (code === 'KeyX') {
    if (!buyPhaseLocked) ctx.triggerOperatorAbility();
  } else if (code === 'KeyG') {
    if (!buyPhaseLocked) ctx.throwVolumetricSmoke();
  } else if (code === 'KeyF') {
    if (!buyPhaseLocked) ctx.throwFlashbang();
  } else if (code === 'Digit4') {
    ctx.equipArmorPlate();
  } else if (code === 'KeyV' && GAME_MODES[ctx.mode].allowTpp) {
    ctx.cameraMode = ctx.cameraMode === 'fpp' ? 'tpp' : 'fpp';
    if (ctx.tppAvatar) ctx.tppAvatar.visible = ctx.cameraMode === 'tpp';
    ctx.weaponMount.visible = ctx.cameraMode === 'fpp';
    ctx.pushHudSnapshot();
  } else if (code === 'KeyT' && ctx.mode === 'raid_6v6') {
    ctx.triggerScorestreak();
  } else if (code === 'KeyC') {
    if (!buyPhaseLocked) ctx.tryStartSlide();
  } else if (code === 'KeyI') {
    if (!ctx.reloading && !ctx.mouseAdsHeld && ctx.plateTimer <= 0 && !ctx.ziplineActive) {
      ctx.inspectTimer = ctx.inspectDuration;
    }
  } else if (code === 'KeyZ') {
    ctx.cycleActiveFireMode();
  } else if (code === 'KeyH') {
    ctx.triggerTacticalPing();
  } else if (code === 'KeyL') {
    ctx.flashlightOn = !ctx.flashlightOn;
    ctx.flashlightSpot.intensity = ctx.flashlightOn ? 46 : 0;
    ctx.flashlightCone.visible = ctx.flashlightOn;
    ctx.audio.playFlashlightClick(ctx.flashlightOn);
    ctx.pushHudSnapshot();
  } else if (code === 'KeyN') {
    ctx.laserOn = !ctx.laserOn;
    if (!ctx.laserOn) {
      ctx.laserBeamMesh.visible = false;
      ctx.laserDotMesh.visible = false;
    }
    ctx.audio.playLaserToggle(ctx.laserOn);
    ctx.pushHudSnapshot();
  } else if (code === 'KeyK') {
    if (!buyPhaseLocked) ctx.tryStartFinisher?.(false);
  } else if (code === 'KeyE') {
    if (!buyPhaseLocked) ctx.tryStartFinisher?.(true);
  } else if (code === 'KeyY' || code === 'AltLeft') {
    if (!buyPhaseLocked) {
      e.preventDefault();
      ctx.tryActivateReflexFocus?.();
    }
  }
}

export function handleKeyUp(ctx: InputContext, e: KeyboardEvent): void {
  ctx.heldKeys.delete(e.code);
  // Variable jump height cut on early Space release (only while actively playing and not ziplining)
  if (
    e.code === 'Space' &&
    ctx.phase === 'playing' &&
    !ctx.buyMenuOpen &&
    !ctx.ziplineActive &&
    ctx.vy > 1.8
  ) {
    ctx.vy *= 0.48;
  }
}

export function handleMouseDown(ctx: InputContext, e: MouseEvent): void {
  if (ctx.phase !== 'playing' || ctx.buyMenuOpen || ctx.hp <= 0) return;
  if (e.target !== ctx.renderer.domElement) return;
  ctx.audio.unlock();

  if (e.button === 0) {
    const buyPhaseLocked = ctx.mode === 'otuken_5v5' && ctx.roundPhase === 'buy';
    if (!buyPhaseLocked) {
      ctx.mouseFireHeld = true;
      ctx.tryFireWeapon(true);
    }
    // Request PointerLock for authentic FPS mouse look if not yet locked.
    // Modern Chromium returns a Promise here: a rejected lock request (e.g. the canvas
    // lost its user gesture or lives in a detached document) rejects asynchronously, so
    // the surrounding try/catch alone would leave an unhandled rejection in the console.
    if (
      typeof document !== 'undefined' &&
      !document.pointerLockElement &&
      ctx.renderer.domElement.requestPointerLock
    ) {
      try {
        const lockRequest = ctx.renderer.domElement.requestPointerLock() as unknown;
        if (lockRequest instanceof Promise) {
          lockRequest.catch(() => {
            // Graceful fallback to drag/arrow aiming
          });
        }
      } catch {
        // Graceful fallback to drag/arrow aiming
      }
    }
    ctx.dragLookActive = true;
    ctx.lastDragX = e.clientX;
    ctx.lastDragY = e.clientY;
  } else if (e.button === 1) {
    e.preventDefault();
    ctx.triggerTacticalPing();
  } else if (e.button === 2) {
    ctx.mouseAdsHeld = true;
    ctx.inspectTimer = 0;
  }
}

export function handleMouseUp(ctx: InputContext, e: MouseEvent): void {
  if (e.button === 0) {
    ctx.mouseFireHeld = false;
    ctx.dragLookActive = false;
  } else if (e.button === 2) {
    ctx.mouseAdsHeld = false;
  }
}

export function handleMouseMove(ctx: InputContext, e: MouseEvent): void {
  if (ctx.phase !== 'playing' || ctx.buyMenuOpen || ctx.hp <= 0) return;
  const mult = ctx.sensitivityMultiplier ?? 1.0;
  const sens = (ctx.mouseAdsHeld ? 0.0014 : 0.0022) * mult;
  if (document.pointerLockElement === ctx.renderer.domElement) {
    // Guard against Chromium PointerLock first-frame synthetic jump spike
    if (Math.abs(e.movementX) > 140 || Math.abs(e.movementY) > 140) return;
    const mx = THREE.MathUtils.clamp(e.movementX, -80, 80);
    const my = THREE.MathUtils.clamp(e.movementY, -80, 80);
    const dYaw = -mx * sens;
    const dPitch = -my * sens;
    ctx.yaw += dYaw;
    ctx.pitch = THREE.MathUtils.clamp(ctx.pitch + dPitch, -Math.PI * 0.44, Math.PI * 0.44);
    ctx.frameLookDeltaYaw += dYaw;
    ctx.frameLookDeltaPitch += dPitch;
  } else if (ctx.dragLookActive) {
    const dx = THREE.MathUtils.clamp(e.clientX - ctx.lastDragX, -80, 80);
    const dy = THREE.MathUtils.clamp(e.clientY - ctx.lastDragY, -80, 80);
    ctx.lastDragX = e.clientX;
    ctx.lastDragY = e.clientY;
    const dYaw = -dx * sens * 1.4;
    const dPitch = -dy * sens * 1.4;
    ctx.yaw += dYaw;
    ctx.pitch = THREE.MathUtils.clamp(ctx.pitch + dPitch, -Math.PI * 0.44, Math.PI * 0.44);
    ctx.frameLookDeltaYaw += dYaw;
    ctx.frameLookDeltaPitch += dPitch;
  }
}

export function handlePointerLockChange(ctx: InputContext): void {
  ctx.pointerLocked = document.pointerLockElement === ctx.renderer.domElement;
  ctx.pushHudSnapshot();
}

export function handleContextMenu(ctx: InputContext, e: MouseEvent): void {
  if (ctx.phase === 'playing') {
    e.preventDefault();
  }
}

export function handleWindowBlur(ctx: InputContext): void {
  // Clear held inputs cleanly without auto-pausing (per Ultra Mode verification rule)
  ctx.heldKeys.clear();
  ctx.mouseFireHeld = false;
  ctx.mouseAdsHeld = false;
  ctx.dragLookActive = false;
}

/**
 * Backgrounded tabs throttle rAF to ~1 Hz, and a suspended GPU can leave huge gaps.
 * Rebase the frame clock on return so the first frame back is a normal ~16ms step
 * instead of a 50ms clamp-worthy jump (update() clamps, but visual smoothing —
 * bodycam sway, recoil damp, particle decay — all read the same dt).
 */
export function handleVisibilityChange(ctx: InputContext): void {
  if (document.visibilityState === 'visible') {
    ctx.lastTimeMs = performance.now();
  }
  handleWindowBlur(ctx);
}
