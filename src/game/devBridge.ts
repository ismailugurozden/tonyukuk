/**
 * Dev-only render telemetry bridge (Faz C).
 *
 * The engine drives its own requestAnimationFrame loop instead of
 * `renderer.setAnimationLoop()`, so three's `Info.autoReset` never fires: `Animation.js`
 * is the only caller of `info.reset()`. Without that reset every counter accumulates for
 * the lifetime of the page, which makes a naive `renderer.info` bridge report totals
 * rather than per-frame numbers. We therefore reset before encoding a frame and publish
 * the totals afterwards.
 *
 * Everything here is gated on `import.meta.env.DEV`, so production bundles drop the
 * module body and `window.__sentinels` is never installed.
 */

/** Per-frame numbers read from `renderer.info`. */
export interface FrameStats {
  /** Draw calls encoded for the last completed frame (includes post-processing passes). */
  drawCalls: number;
  /** Triangle primitives submitted for the last completed frame. */
  triangles: number;
  /** Frames per second, averaged over a ~1 s window. */
  fps: number;
  /** Frames recorded since the bridge was installed. */
  frameCount: number;
  /** Active GPU geometries (three's live registry, not a per-frame count). */
  geometries: number;
  /** Active GPU textures (three's live registry, not a per-frame count). */
  textures: number;
  /** Meshes in the scene graph (view-independent, unlike culled draw calls). */
  meshes: number;
  /** Meshes whose frustum culling would submit them from the current camera. */
  visibleMeshes: number;
}

declare global {
  interface Window {
    /** DEV-only telemetry bridge; undefined in production builds. */
    __sentinels?: FrameStats & {
      snapshot(): FrameStats;
      /** Live scene, for view-independent geometry audits in dev. */
      readonly scene: Object3D | null;
      /** Live match/objective state, for behavioural verification in dev. */
      readonly probe: Record<string, unknown> | null;
    };
  }
}

/** Extra state the engine exposes in dev only (round flow, objective, hostile duty). */
type DebugProbe = () => Record<string, unknown>;
let probeFn: DebugProbe | null = null;

const enabled = import.meta.env.DEV;

let drawCalls = 0;
let triangles = 0;
let geometries = 0;
let textures = 0;
let meshes = 0;
let visibleMeshes = 0;
let countedFrame = -1;
let sceneRef: Object3D | null = null;
let cameraRef: Camera | null = null;
let frameCount = 0;
let fps = 0;
let windowFrames = 0;
let windowStartMs = 0;
let installed = false;

import { Frustum, Sphere, type BufferGeometry, type Camera, type Object3D } from 'three/webgpu';

/**
 * Structural view of the renderer this module needs. Kept local so the bridge never
 * imports engine types (and therefore cannot create a cycle with renderPipeline).
 */
interface RendererInfoView {
  info: {
    reset(): void;
    render: { frameCalls: number; drawCalls: number; triangles: number };
    memory: { geometries: number; textures: number };
  };
}

const _frustum = new Frustum();
const _sphere = new Sphere();

function countMeshes(scene: Object3D, camera: Camera): { meshes: number; visible: number } {
  camera.updateMatrixWorld();
  _frustum.setFromProjectionMatrix(
    camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
  );

  let total = 0;
  let visible = 0;
  scene.traverseVisible((obj) => {
    const asMesh = obj as Object3D & { geometry?: BufferGeometry; isMesh?: boolean };
    if (!asMesh.isMesh || !asMesh.geometry) return;
    total++;
    // Frustum culling is what actually removes a mesh from the draw list; mirror its
    // cheap test here so the number matches what the renderer skips.
    if (asMesh.geometry.boundingSphere === null) asMesh.geometry.computeBoundingSphere();
    const sphere = asMesh.geometry.boundingSphere;
    if (!sphere) return;
    _sphere.radius = sphere.radius;
    _sphere.center.copy(sphere.center).applyMatrix4(obj.matrixWorld);
    if (_frustum.intersectsSphere(_sphere)) visible++;
  });
  return { meshes: total, visible };
}

function snapshot(): FrameStats {
  // Scene inventory is view-independent (unlike culled draw calls), which is the only
  // honest way to compare two builds when the camera happens to exclude the geometry
  // being optimised. Recomputed lazily per frame so the frame loop pays nothing.
  if (sceneRef && cameraRef && countedFrame !== frameCount) {
    countedFrame = frameCount;
    const counted = countMeshes(sceneRef, cameraRef);
    meshes = counted.meshes;
    visibleMeshes = counted.visible;
  }
  return { drawCalls, triangles, fps, frameCount, geometries, textures, meshes, visibleMeshes };
}

function ensureInstalled(): void {
  if (installed) return;
  installed = true;
  if (typeof window === 'undefined') return;
  window.__sentinels = {
    get drawCalls() {
      return drawCalls;
    },
    get triangles() {
      return triangles;
    },
    get fps() {
      return fps;
    },
    get frameCount() {
      return frameCount;
    },
    get geometries() {
      return geometries;
    },
    get textures() {
      return textures;
    },
    get meshes() {
      return meshes;
    },
    get visibleMeshes() {
      return visibleMeshes;
    },
    get scene() {
      return sceneRef;
    },
    get probe() {
      return probeFn ? probeFn() : null;
    },
    snapshot,
  };
}

/** Zero per-frame counters before encoding one frame. No-op in production. */
export function beginFrameStats(renderer: RendererInfoView): void {
  if (!enabled) return;
  renderer.info.reset();
}

/** Registers the dev-only state probe. No-op in production. */
export function registerDebugProbe(fn: DebugProbe): void {
  if (!enabled) return;
  probeFn = fn;
}

/** Publish the totals of the frame just encoded. No-op in production. */
export function endFrameStats(
  renderer: RendererInfoView,
  nowMs: number,
  scene?: Object3D,
  camera?: Camera
): void {
  if (!enabled) return;
  ensureInstalled();
  if (scene) sceneRef = scene;
  if (camera) cameraRef = camera;

  const render = renderer.info.render;
  // `frameCalls` counts render *passes* (post-processing runs several per frame),
  // `drawCalls` counts actual object draws — the metric this bridge exists to report.
  drawCalls = render.drawCalls;
  triangles = render.triangles;
  geometries = renderer.info.memory.geometries;
  textures = renderer.info.memory.textures;
  frameCount++;

  // ~1 s rolling window keeps `fps` responsive without per-frame jitter.
  if (windowStartMs === 0) windowStartMs = nowMs;
  windowFrames++;
  const elapsed = nowMs - windowStartMs;
  if (elapsed >= 1000) {
    fps = (windowFrames * 1000) / elapsed;
    windowFrames = 0;
    windowStartMs = nowMs;
  }
}
