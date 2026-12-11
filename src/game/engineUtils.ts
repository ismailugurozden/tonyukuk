/**
 * Standalone engine helpers with no engine-state dependencies.
 */
import * as THREE from 'three/webgpu';
import type ChromaticAberrationNode from 'three/addons/tsl/display/ChromaticAberrationNode.js';

/**
 * Detects software rasterizers (SwiftShader / llvmpipe / WARP) so the engine can skip
 * GPU-only paths: post-processing, shader pre-warm and antialiasing all cost real
 * frames on a CPU rasterizer. Returns true when no accelerated path is available.
 */
export function detectSoftwareWebGL(): boolean {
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
export function toVec4Node(node: ChromaticAberrationNode): THREE.Node<'vec4'> {
  return node as unknown as THREE.Node<'vec4'>;
}
