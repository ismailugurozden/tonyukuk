/**
 * Scratch objects allocated once at module load and reused inside the 60Hz loop.
 *
 * Zero-GC contract: never add per-frame allocations here. Every consumer must treat
 * these as borrowed temporaries — assume any scratch value is stale on read and
 * overwrite before use. They are intentionally module-scoped (single engine instance
 * per page) rather than class fields so extracted modules can share them without
 * threading a context object through every hot path.
 */
import * as THREE from 'three/webgpu';

export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _dir = new THREE.Vector3();
export const _forward = new THREE.Vector3();
export const _right = new THREE.Vector3();
export const _up = new THREE.Vector3();
export const _laserRail = new THREE.Vector3();
export const _laserTarget = new THREE.Vector3();
export const _mat4 = new THREE.Matrix4();
export const _quat = new THREE.Quaternion();
export const _euler = new THREE.Euler();
export const _scale = new THREE.Vector3();
export const _color = new THREE.Color();
export const _decalNormal = new THREE.Vector3();
export const _decalUp = new THREE.Vector3(0, 0, 1);
export const _decalSpin = new THREE.Quaternion();
export const _normalMat3 = new THREE.Matrix3();
