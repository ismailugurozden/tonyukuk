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
}

declare global {
  interface Window {
    /** DEV-only telemetry bridge; undefined in production builds. */
    __sentinels?: FrameStats & { snapshot(): FrameStats };
  }
}

const enabled = import.meta.env.DEV;

let drawCalls = 0;
let triangles = 0;
let geometries = 0;
let textures = 0;
let frameCount = 0;
let fps = 0;
let windowFrames = 0;
let windowStartMs = 0;
let installed = false;

/**
 * Structural view of the renderer this module needs. Kept local so the bridge never
 * imports engine types (and therefore cannot create a cycle with renderPipeline).
 */
interface RendererInfoView {
  info: {
    reset(): void;
    render: { frameCalls: number; triangles: number };
    memory: { geometries: number; textures: number };
  };
}

function snapshot(): FrameStats {
  return { drawCalls, triangles, fps, frameCount, geometries, textures };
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
    snapshot,
  };
}

/** Zero per-frame counters before encoding one frame. No-op in production. */
export function beginFrameStats(renderer: RendererInfoView): void {
  if (!enabled) return;
  renderer.info.reset();
}

/** Publish the totals of the frame just encoded. No-op in production. */
export function endFrameStats(renderer: RendererInfoView, nowMs: number): void {
  if (!enabled) return;
  ensureInstalled();

  const render = renderer.info.render;
  drawCalls = render.frameCalls;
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
