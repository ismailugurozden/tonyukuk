import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildWeaponViewmodel } from '../game/models';
import {
  createWeaponSkinMaterialSet,
  type FloatUniformNode,
  type WeaponSkinMaterialSet,
} from '../game/skinMaterials';
import { detectSoftwareWebGL } from '../game/engineUtils';
import type { MaterialLibrary } from '../game/textures';
import { WEAPON_SKINS, type WeaponSkinId } from '../game/weaponSkins';
import type { WeaponId, WeaponLoadout } from '../game/types';
import { t, type LocaleCode } from '../localization/locales';

interface GunsmithPreview3DProps {
  locale: LocaleCode;
  weaponId: WeaponId;
  loadout: WeaponLoadout;
  skinId: WeaponSkinId;
}

interface PreviewMaterialKit {
  mats: MaterialLibrary;
  windTimeUniform: FloatUniformNode;
  dispose(): void;
}

/**
 * Lightweight, weapon-only MaterialLibrary subset for the isolated 3D Gunsmith viewport.
 * Avoids allocating arena terrain/foliage textures so opening the Gunsmith modal is instant.
 */
function createGunsmithMaterialKit(maxAniso: number): PreviewMaterialKit {
  const windTimeUniform = uniform(0);
  const ownedMaterials: THREE.Material[] = [];
  const skinCache = new Map<WeaponSkinId, WeaponSkinMaterialSet>();

  const track = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const obsidianMetal = track(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x161b22,
      roughness: 0.34,
      metalness: 0.88,
      clearcoat: 0.4,
      clearcoatRoughness: 0.25,
    })
  );
  const gunBody = track(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x3b4450,
      roughness: 0.3,
      metalness: 0.88,
      clearcoat: 0.35,
      clearcoatRoughness: 0.24,
    })
  );
  const gunFde = track(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x4b4235,
      roughness: 0.62,
      metalness: 0.08,
      clearcoat: 0.08,
      clearcoatRoughness: 0.55,
    })
  );
  const gunBarrel = track(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x252b34,
      roughness: 0.24,
      metalness: 0.94,
      clearcoat: 0.42,
      clearcoatRoughness: 0.2,
    })
  );
  const gunPolymer = track(
    new THREE.MeshStandardNodeMaterial({
      color: 0x161a21,
      roughness: 0.72,
      metalness: 0.08,
    })
  );
  const brushedBronze = track(
    new THREE.MeshStandardNodeMaterial({
      color: 0xc29346,
      roughness: 0.3,
      metalness: 0.88,
    })
  );
  const brassMetal = track(
    new THREE.MeshStandardNodeMaterial({
      color: 0xd4a948,
      roughness: 0.26,
      metalness: 0.92,
    })
  );
  const woodCrate = track(
    new THREE.MeshStandardNodeMaterial({
      color: 0x6b4426,
      roughness: 0.68,
      metalness: 0.08,
    })
  );
  const opticLens = track(
    new THREE.MeshPhysicalNodeMaterial({
      color: 0x2dd4bf,
      roughness: 0.06,
      metalness: 0.1,
      transparent: true,
      opacity: 0.36,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );
  const turquoiseEmissive = track(
    new THREE.MeshStandardNodeMaterial({
      color: 0x2dd4bf,
      emissive: 0x2dd4bf,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.1,
    })
  );
  const crimsonEmissive = track(
    new THREE.MeshStandardNodeMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.4,
      roughness: 0.42,
      metalness: 0.15,
    })
  );

  const getWeaponSkinMaterials = (id: WeaponSkinId): WeaponSkinMaterialSet => {
    let set = skinCache.get(id);
    if (!set) {
      set = createWeaponSkinMaterialSet(id, maxAniso, windTimeUniform);
      skinCache.set(id, set);
    }
    return set;
  };

  const mats = {
    obsidianMetal,
    gunBody,
    gunFde,
    gunBarrel,
    gunPolymer,
    brushedBronze,
    brassMetal,
    woodCrate,
    opticLens,
    turquoiseEmissive,
    crimsonEmissive,
    windTimeUniform,
    getWeaponSkinMaterials,
  } as unknown as MaterialLibrary;

  return {
    mats,
    windTimeUniform,
    dispose() {
      for (const set of skinCache.values()) set.dispose();
      skinCache.clear();
      for (const m of ownedMaterials) m.dispose();
    },
  };
}

function disposeGroupGeometry(root: THREE.Object3D): void {
  const seen = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && !seen.has(mesh.geometry)) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
  });
}

export const GunsmithPreview3D: React.FC<GunsmithPreview3DProps> = ({
  locale,
  weaponId,
  loadout,
  skinId,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [autoSpin, setAutoSpin] = useState(true);
  const autoSpinRef = useRef(true);

  const orbitRef = useRef({
    yaw: 0.68,
    pitch: 0.14,
    distance: 0.88,
    targetYaw: 0.68,
    targetPitch: 0.14,
    targetDistance: 0.88,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  const sceneRefs = useRef<{
    stagePivot: THREE.Group | null;
    weaponRoot: THREE.Group | null;
    rimLight: THREE.DirectionalLight | null;
    kit: PreviewMaterialKit | null;
    ready: boolean;
  }>({
    stagePivot: null,
    weaponRoot: null,
    rimLight: null,
    kit: null,
    ready: false,
  });

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  // Mount isolated 3D turntable WebGPURenderer once while modal is open
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    const isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(320, container.clientWidth || 520);
    const height = Math.max(220, container.clientHeight || 260);

    const renderer = new THREE.WebGPURenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b111a);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 16);

    // High-contrast 3-Point Armory Studio Lighting (sculpts bevels & metallic sheen without washout)
    const hemiLight = new THREE.HemisphereLight(0xc9dbf0, 0x111722, 0.58);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff0d6, 2.75);
    keyLight.position.set(1.9, 2.4, 2.1);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 2.45);
    rimLight.position.set(-2.2, 1.25, -1.6);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xd4a948, 0.42);
    fillLight.position.set(0.6, -1.1, 1.6);
    scene.add(fillLight);

    // Refined Neo-Göktürk Gunmetal Turntable Pedestal with concentric Orkhon gold & turquoise rings
    const pedestalRingGeo = new THREE.RingGeometry(0.31, 0.322, 64);
    pedestalRingGeo.rotateX(-Math.PI / 2);
    const pedestalRingMat = new THREE.MeshBasicNodeMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
    });
    const pedestalRing = new THREE.Mesh(pedestalRingGeo, pedestalRingMat);
    pedestalRing.position.y = -0.245;
    scene.add(pedestalRing);

    const goldRingGeo = new THREE.RingGeometry(0.22, 0.228, 64);
    goldRingGeo.rotateX(-Math.PI / 2);
    const goldRingMat = new THREE.MeshBasicNodeMaterial({
      color: 0xd4a948,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    const goldRing = new THREE.Mesh(goldRingGeo, goldRingMat);
    goldRing.position.y = -0.244;
    scene.add(goldRing);

    const pedestalDiscGeo = new THREE.CircleGeometry(0.42, 48);
    pedestalDiscGeo.rotateX(-Math.PI / 2);
    const pedestalDiscMat = new THREE.MeshStandardNodeMaterial({
      color: 0x0b1119,
      roughness: 0.52,
      metalness: 0.72,
    });
    const pedestalDisc = new THREE.Mesh(pedestalDiscGeo, pedestalDiscMat);
    pedestalDisc.position.y = -0.25;
    scene.add(pedestalDisc);

    const stagePivot = new THREE.Group();
    scene.add(stagePivot);

    const kit = createGunsmithMaterialKit(isSoftwareGl ? 1 : 4);
    sceneRefs.current.stagePivot = stagePivot;
    sceneRefs.current.rimLight = rimLight;
    sceneRefs.current.kit = kit;

    let envRenderTarget: THREE.RenderTarget | null = null;
    let lastTime = performance.now();

    const rebuildInitialWeapon = () => {
      if (disposed || !sceneRefs.current.stagePivot || !sceneRefs.current.kit) return;
      mountWeaponMesh(
        sceneRefs.current.stagePivot,
        sceneRefs.current.kit,
        sceneRefs.current.rimLight,
        weaponId,
        loadout,
        skinId,
        sceneRefs.current
      );
    };

    const renderLoop = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;

      kit.windTimeUniform.value += dt;

      const orb = orbitRef.current;
      if (autoSpinRef.current && !orb.dragging) {
        orb.targetYaw += dt * 0.42;
      }
      orb.yaw = THREE.MathUtils.damp(orb.yaw, orb.targetYaw, 10, dt);
      orb.pitch = THREE.MathUtils.damp(orb.pitch, orb.targetPitch, 10, dt);
      orb.distance = THREE.MathUtils.damp(orb.distance, orb.targetDistance, 10, dt);

      const cosP = Math.cos(orb.pitch);
      camera.position.set(
        Math.sin(orb.yaw) * cosP * orb.distance,
        Math.sin(orb.pitch) * orb.distance + 0.02,
        Math.cos(orb.yaw) * cosP * orb.distance
      );
      camera.lookAt(0, 0.01, 0);

      // Gentle zero-G armory float
      stagePivot.position.y = Math.sin(now * 0.0016) * 0.009;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        timerId = window.setTimeout(() => {
          rafId = window.requestAnimationFrame(renderLoop);
        }, 48);
      } else {
        rafId = window.requestAnimationFrame(renderLoop);
      }
    };

    const onResize = () => {
      if (disposed || !container) return;
      const w = Math.max(320, container.clientWidth || 520);
      const h = Math.max(220, container.clientHeight || 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    void renderer
      .init()
      .then(() => {
        if (disposed) return;
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envScene = new RoomEnvironment();
        envRenderTarget = pmrem.fromScene(envScene, 0.04);
        scene.environment = envRenderTarget.texture;
        envScene.dispose();
        pmrem.dispose();

        sceneRefs.current.ready = true;
        rebuildInitialWeapon();
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(renderLoop);
      })
      .catch(() => {
        // Fallback silent guard if browser denies extra context
      });

    return () => {
      disposed = true;
      sceneRefs.current.ready = false;
      window.removeEventListener('resize', onResize);
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      if (sceneRefs.current.weaponRoot) {
        stagePivot.remove(sceneRefs.current.weaponRoot);
        disposeGroupGeometry(sceneRefs.current.weaponRoot);
        sceneRefs.current.weaponRoot = null;
      }
      pedestalRingGeo.dispose();
      pedestalRingMat.dispose();
      goldRingGeo.dispose();
      goldRingMat.dispose();
      pedestalDiscGeo.dispose();
      pedestalDiscMat.dispose();
      envRenderTarget?.dispose();
      kit.dispose();
      sceneRefs.current.stagePivot = null;
      sceneRefs.current.kit = null;
      sceneRefs.current.rimLight = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // Mount renderer once per modal session; weapon/loadout/skin updates run in the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hot-swap 3D weapon geometry & Neo-Göktürk skin immediately on tab/attachment/skin click
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs.ready || !refs.stagePivot || !refs.kit) return;
    mountWeaponMesh(refs.stagePivot, refs.kit, refs.rimLight, weaponId, loadout, skinId, refs);
  }, [weaponId, loadout, skinId]);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDistRef = useRef<number | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      orbitRef.current.dragging = true;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      pinchDistRef.current = null;
    } else if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      pinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const orb = orbitRef.current;
    if (activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (pinchDistRef.current !== null && dist > 1) {
        const delta = pinchDistRef.current - dist;
        orb.targetDistance = THREE.MathUtils.clamp(orb.targetDistance + delta * 0.0028, 0.56, 1.32);
      }
      pinchDistRef.current = dist;
      return;
    }

    if (!orb.dragging) return;
    const dx = e.clientX - orb.lastX;
    const dy = e.clientY - orb.lastY;
    orb.lastX = e.clientX;
    orb.lastY = e.clientY;
    orb.targetYaw -= dx * 0.011;
    orb.targetPitch = THREE.MathUtils.clamp(orb.targetPitch + dy * 0.008, -0.62, 0.72);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchDistRef.current = null;
    }
    if (activePointersRef.current.size === 1) {
      const remaining = Array.from(activePointersRef.current.values())[0];
      orbitRef.current.lastX = remaining.x;
      orbitRef.current.lastY = remaining.y;
      orbitRef.current.dragging = true;
    } else if (activePointersRef.current.size === 0) {
      orbitRef.current.dragging = false;
    }
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const orb = orbitRef.current;
    orb.targetDistance = THREE.MathUtils.clamp(orb.targetDistance + e.deltaY * 0.0006, 0.56, 1.32);
  };

  const handleZoomStep = (delta: number) => {
    const orb = orbitRef.current;
    orb.targetDistance = THREE.MathUtils.clamp(orb.targetDistance + delta, 0.56, 1.32);
  };

  const handleResetView = () => {
    const orb = orbitRef.current;
    orb.targetYaw = 0.68;
    orb.targetPitch = 0.14;
    orb.targetDistance = 0.88;
  };

  return (
    <div className="relative w-full h-[228px] sm:h-[244px] bg-[#0f1722] border border-white/10 overflow-hidden select-none touch-none">
      <div
        ref={mountRef}
        data-testid="gunsmith-3d-preview"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
      />

      {/* Minimal bottom-left orbit hint with high-contrast scrim & bottom-right turntable controls */}
      <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-0.5 bg-[#090e15]/85 border border-white/10 text-[10px] font-mono text-[#cbd5e1] tracking-wide">
        {t(locale, 'UI_PREVIEW_DRAG_HINT')}
      </div>

      <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
        <button
          type="button"
          aria-label={locale === 'tr-TR' ? 'Yakınlaştır' : 'Zoom in'}
          onClick={() => handleZoomStep(-0.12)}
          className="min-w-[28px] min-h-[28px] px-2 py-1 text-[11px] font-mono bg-[#0c1219]/90 border border-white/15 text-[#cbd5e1] hover:text-white transition-colors cursor-pointer"
        >
          +
        </button>
        <button
          type="button"
          aria-label={locale === 'tr-TR' ? 'Uzaklaştır' : 'Zoom out'}
          onClick={() => handleZoomStep(0.12)}
          className="min-w-[28px] min-h-[28px] px-2 py-1 text-[11px] font-mono bg-[#0c1219]/90 border border-white/15 text-[#cbd5e1] hover:text-white transition-colors cursor-pointer"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => setAutoSpin((prev) => !prev)}
          className={`px-2.5 py-1 text-[10px] font-mono border transition-colors cursor-pointer ${
            autoSpin
              ? 'bg-[#13252a] border-[#2dd4bf]/70 text-[#2dd4bf]'
              : 'bg-[#0c1219]/90 border-white/15 text-[#94a3b8] hover:text-white'
          }`}
        >
          {t(locale, 'UI_PREVIEW_AUTOSPIN')}
        </button>
        <button
          type="button"
          onClick={handleResetView}
          className="px-2.5 py-1 text-[10px] font-mono bg-[#0c1219]/90 border border-white/15 text-[#94a3b8] hover:text-white transition-colors cursor-pointer"
        >
          {t(locale, 'UI_PREVIEW_RESET')}
        </button>
      </div>
    </div>
  );
};

function mountWeaponMesh(
  stagePivot: THREE.Group,
  kit: PreviewMaterialKit,
  rimLight: THREE.DirectionalLight | null,
  weaponId: WeaponId,
  loadout: WeaponLoadout,
  skinId: WeaponSkinId,
  refs: { weaponRoot: THREE.Group | null }
): void {
  if (refs.weaponRoot) {
    stagePivot.remove(refs.weaponRoot);
    disposeGroupGeometry(refs.weaponRoot);
    refs.weaponRoot = null;
  }

  const rig = buildWeaponViewmodel(weaponId, loadout, kit.mats, skinId, { includeHands: false });
  const wrapper = new THREE.Group();

  // Orient weapon side-on (+X muzzle -> right) for classic 3D armory silhouette
  if (weaponId === 'kama') {
    rig.root.rotation.z = -Math.PI * 0.36;
    rig.root.rotation.y = Math.PI * 0.15;
  } else {
    rig.root.rotation.y = Math.PI / 2;
  }
  wrapper.add(rig.root);

  // Auto-center & normalize bounding box so every weapon fills the 3D frame cleanly
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(0.2, size.x, size.y, size.z);
  const targetSpan = weaponId === 'sarsilmaz9x' || weaponId === 'kama' ? 0.56 : 0.78;
  const scale = targetSpan / maxDim;

  rig.root.position.sub(center);
  wrapper.scale.setScalar(scale);

  stagePivot.add(wrapper);
  refs.weaponRoot = wrapper;

  // Match rim backlight subtly to the selected Neo-Göktürk finish
  if (rimLight) {
    const spec = WEAPON_SKINS[skinId];
    rimLight.color.setHex(spec.emissiveAccentHex);
  }
}
