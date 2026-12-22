import React, { useEffect, useRef, useState } from 'react';
import type { LocaleCode } from '../localization/locales';
import type { GameModeId, HudSnapshot, WeaponId } from '../game/types';
import {
  computeGyroLookDelta,
  computeVirtualStickVector,
  getDefaultHudElementOverride,
  sanitizeHudElementOverride,
  triggerMobileHaptic,
  type EditableHudElementId,
  type GyroCurveMode,
  type HapticPatternId,
  type HudElementOverride,
  type MobileControlPrefs,
  type MobileTouchAction,
} from '../game/mobileControls';

interface MobileTouchHudProps {
  locale: LocaleCode;
  mode: GameModeId;
  hud: HudSnapshot;
  prefs: MobileControlPrefs;
  onUpdatePrefs: (partial: Partial<MobileControlPrefs>) => void;
  onMove: (right: number, forward: number) => void;
  onLookDelta: (dxPx: number, dyPx: number) => void;
  onGyroDelta: (dYawRad: number, dPitchRad: number) => void;
  onFireChange: (active: boolean) => void;
  onAdsChange: (active: boolean) => void;
  onAction: (action: MobileTouchAction) => void;
  onOpenBuyMenu: () => void;
}

function getWeaponFireHaptic(weaponId: WeaponId): HapticPatternId {
  switch (weaponId) {
    case 'bora338':
    case 'turan12':
      return 'fire_sniper';
    case 'kirgiz9':
      return 'fire_smg';
    case 'sarsilmaz9x':
      return 'fire_pistol';
    case 'kama':
      return 'kama_finisher';
    default:
      return 'fire_assault';
  }
}

const ELEMENT_LABELS: Record<EditableHudElementId, { tr: string; en: string }> = {
  leftFire: { tr: 'Sol Tetik', en: 'Left Fire' },
  rightFire: { tr: 'Sağ Tetik', en: 'Right Fire' },
  ads: { tr: 'Dürbün (ADS)', en: 'ADS Scope' },
  joystick: { tr: 'Joystick', en: 'Thumbstick' },
  tacticalCluster: { tr: 'Hareket Grubu', en: 'Action Cluster' },
  utilityRow: { tr: 'Yetenek / Ekipman', en: 'Utility Row' },
};

const GYRO_CURVES: Array<{ id: GyroCurveMode; tr: string; en: string }> = [
  { id: 'linear', tr: 'Lineer', en: 'Linear' },
  { id: 'exponential', tr: 'Üstel', en: 'Exp' },
  { id: 'precision_ads', tr: 'Keskin ADS', en: 'ADS Prec' },
];

export const MobileTouchHud: React.FC<MobileTouchHudProps> = ({
  locale,
  mode,
  hud,
  prefs,
  onUpdatePrefs,
  onMove,
  onLookDelta,
  onGyroDelta,
  onFireChange,
  onAdsChange,
  onAction,
  onOpenBuyMenu,
}) => {
  const isTr = locale === 'tr-TR';
  const [stickVisual, setStickVisual] = useState<{
    active: boolean;
    x: number;
    y: number;
    sprint: boolean;
  }>({
    active: false,
    x: 0,
    y: 0,
    sprint: false,
  });
  const [firing, setFiring] = useState(false);

  // Phase 3 (AND-02): Live Drag-and-Drop HUD Layout & Gyro Curve Editor state
  const [editMode, setEditMode] = useState(false);
  const [selectedEl, setSelectedEl] = useState<EditableHudElementId>('rightFire');
  const [gyroCalibratedFlash, setGyroCalibratedFlash] = useState(false);

  const stickPointerIdRef = useRef<number | null>(null);
  const stickOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookPointerIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastGyroRef = useRef<{ beta: number; gamma: number } | null>(null);

  const dragStateRef = useRef<{
    elId: EditableHudElementId;
    pointerId: number;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  } | null>(null);

  // Release inputs cleanly if component unmounts or edit mode opens
  useEffect(() => {
    if (editMode) {
      onMove(0, 0);
      onFireChange(false);
      setFiring(false);
    }
    return () => {
      onMove(0, 0);
      onFireChange(false);
    };
  }, [editMode, onMove, onFireChange]);

  // Real Mobile Gyroscope Sensor Subscription (CoreMotion / SensorManager Web DeviceOrientation)
  useEffect(() => {
    if (!prefs.gyroEnabled || editMode) {
      lastGyroRef.current = null;
      return;
    }

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
      const prev = lastGyroRef.current;
      lastGyroRef.current = { beta: e.beta, gamma: e.gamma };
      if (!prev) return;
      const dBeta = e.beta - prev.beta;
      const dGamma = e.gamma - prev.gamma;
      const { dYaw, dPitch } = computeGyroLookDelta(
        dBeta,
        dGamma,
        hud.isAds,
        prefs.gyroSensitivity,
        0.08,
        prefs.gyroCurve
      );
      if (dYaw !== 0 || dPitch !== 0) {
        onGyroDelta(dYaw, dPitch);
      }
    };

    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      lastGyroRef.current = null;
    };
  }, [prefs.gyroEnabled, prefs.gyroSensitivity, prefs.gyroCurve, hud.isAds, editMode, onGyroDelta]);

  const getOverride = (id: EditableHudElementId): HudElementOverride =>
    prefs.hudOverrides[id] ?? getDefaultHudElementOverride();

  const patchOverride = (id: EditableHudElementId, patch: Partial<HudElementOverride>) => {
    const current = getOverride(id);
    const next = sanitizeHudElementOverride({ ...current, ...patch });
    onUpdatePrefs({
      hudOverrides: {
        ...prefs.hudOverrides,
        [id]: next,
      },
    });
  };

  const getElementStyle = (id: EditableHudElementId): React.CSSProperties => {
    const ov = getOverride(id);
    return {
      transform: `translate(${ov.offsetX}px, ${ov.offsetY}px) scale(${ov.scale})`,
      opacity: ov.opacity,
    };
  };

  const startElementDrag = (id: EditableHudElementId, e: React.PointerEvent<HTMLElement>) => {
    if (!editMode) return false;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const ov = getOverride(id);
    setSelectedEl(id);
    dragStateRef.current = {
      elId: id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: ov.offsetX,
      origOffsetY: ov.offsetY,
    };
    return true;
  };

  const moveElementDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragStateRef.current;
    if (!editMode || !d || d.pointerId !== e.pointerId) return false;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    patchOverride(d.elId, {
      offsetX: d.origOffsetX + dx,
      offsetY: d.origOffsetY + dy,
    });
    return true;
  };

  const endElementDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragStateRef.current;
    if (!d || d.pointerId !== e.pointerId) return false;
    e.stopPropagation();
    dragStateRef.current = null;
    triggerMobileHaptic('ui_detent', prefs.hapticsEnabled);
    return true;
  };

  const handleToggleGyro = async () => {
    const next = !prefs.gyroEnabled;
    if (next && typeof DeviceOrientationEvent !== 'undefined') {
      const maybeReq = (
        DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
      ).requestPermission;
      if (typeof maybeReq === 'function') {
        try {
          const perm = await maybeReq();
          if (perm !== 'granted') return;
        } catch {
          return;
        }
      }
    }
    onUpdatePrefs({ gyroEnabled: next });
  };

  const handleRecalibrateGyro = () => {
    lastGyroRef.current = null;
    triggerMobileHaptic('ui_detent', prefs.hapticsEnabled);
    setGyroCalibratedFlash(true);
    window.setTimeout(() => setGyroCalibratedFlash(false), 1200);
  };

  // Left Virtual Thumbstick Handlers
  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startElementDrag('joystick', e)) return;
    if (stickPointerIdRef.current !== null) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerIdRef.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    stickOriginRef.current = { x: cx, y: cy };
    const vec = computeVirtualStickVector(e.clientX - cx, e.clientY - cy, 48, 0.14);
    setStickVisual({ active: true, x: vec.knobX, y: vec.knobY, sprint: vec.sprintLocked });
    onMove(vec.right, vec.forward);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (moveElementDrag(e)) return;
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    const { x: cx, y: cy } = stickOriginRef.current;
    const vec = computeVirtualStickVector(e.clientX - cx, e.clientY - cy, 48, 0.14);
    setStickVisual({ active: true, x: vec.knobX, y: vec.knobY, sprint: vec.sprintLocked });
    onMove(vec.right, vec.forward);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (endElementDrag(e)) return;
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    stickPointerIdRef.current = null;
    setStickVisual({ active: false, x: 0, y: 0, sprint: false });
    onMove(0, 0);
  };

  // Right-Side Touch Camera Drag Surface
  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) return;
    if (lookPointerIdRef.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lookPointerIdRef.current = e.pointerId;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode || lookPointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - lookLastRef.current.x;
    const dy = e.clientY - lookLastRef.current.y;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    onLookDelta(dx, dy);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId) return;
    lookPointerIdRef.current = null;
  };

  const startFire = (id: 'leftFire' | 'rightFire', e: React.PointerEvent<HTMLButtonElement>) => {
    if (startElementDrag(id, e)) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setFiring(true);
    triggerMobileHaptic(getWeaponFireHaptic(hud.weaponId), prefs.hapticsEnabled);
    onFireChange(true);
  };

  const stopFire = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (endElementDrag(e)) return;
    e.stopPropagation();
    setFiring(false);
    onFireChange(false);
  };

  const isFourFinger = prefs.preset === 'four_finger';
  const selectedOv = getOverride(selectedEl);

  const editHighlight = (id: EditableHudElementId) =>
    editMode
      ? selectedEl === id
        ? 'ring-2 ring-[#2dd4bf] ring-offset-2 ring-offset-[#090e15] cursor-move'
        : 'ring-1 ring-dashed ring-[#f59e0b]/70 cursor-move'
      : '';

  return (
    <div
      data-testid="mobile-touch-hud"
      data-edit-mode={editMode ? 'true' : 'false'}
      className="fixed inset-0 z-[25] pointer-events-none select-none touch-none"
      style={{
        paddingLeft: 'max(8px, env(safe-area-inset-left))',
        paddingRight: 'max(8px, env(safe-area-inset-right))',
        paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
      }}
    >
      {/* Right Half Open Touch-Look Pad (underneath buttons) */}
      <div
        aria-label={isTr ? 'Dokunmatik kamera bakış alanı' : 'Touch camera look area'}
        data-testid="mobile-look-pad"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
        className="absolute inset-y-24 right-0 w-[56%] pointer-events-auto touch-none"
      />

      {/* Compact Top-Left Mobile Preset, Gyro & HUD Layout Editor Switcher */}
      {!editMode && (
        <div className="absolute top-[152px] left-3 sm:top-12 sm:left-4 flex flex-wrap items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            data-testid="mobile-preset-btn"
            onClick={() =>
              onUpdatePrefs({
                preset: isFourFinger ? 'two_finger' : 'four_finger',
              })
            }
            className="min-h-[34px] px-2.5 py-1 text-[11px] font-mono bg-[#0c1219]/88 border border-[#2dd4bf]/55 text-[#2dd4bf] cursor-pointer whitespace-nowrap"
          >
            {isFourFinger ? '4-Claw' : isTr ? '2-Parmak' : '2-Thumb'}
          </button>
          <button
            type="button"
            data-testid="mobile-gyro-btn"
            onClick={() => void handleToggleGyro()}
            className={`min-h-[34px] px-2.5 py-1 text-[11px] font-mono border cursor-pointer whitespace-nowrap ${
              prefs.gyroEnabled
                ? 'bg-[#13252a]/92 border-[#2dd4bf] text-[#2dd4bf]'
                : 'bg-[#0c1219]/88 border-white/20 text-[#94a3b8]'
            }`}
          >
            {isTr
              ? `Jiro: ${prefs.gyroEnabled ? 'AÇIK' : 'KAPALI'}`
              : `Gyro: ${prefs.gyroEnabled ? 'ON' : 'OFF'}`}
          </button>
          <button
            type="button"
            data-testid="mobile-hud-edit-btn"
            aria-pressed={editMode}
            onClick={() => setEditMode((prev) => !prev)}
            className="min-h-[34px] px-2.5 py-1 text-[11px] font-mono border cursor-pointer whitespace-nowrap bg-[#0c1219]/88 border-white/25 text-[#e2e8f0]"
          >
            {isTr ? 'HUD Düzenle' : 'Edit HUD'}
          </button>
          {mode === 'otuken_5v5' && (
            <button
              type="button"
              data-testid="mobile-buy-btn"
              onClick={onOpenBuyMenu}
              className="min-h-[34px] px-2.5 py-1 text-[11px] font-mono bg-[#1a160c]/92 border border-[#f59e0b]/70 text-[#fde68a] cursor-pointer whitespace-nowrap"
            >
              {isTr ? 'Market' : 'Buy'}
            </button>
          )}
        </div>
      )}

      {/* Phase 3 (AND-02 & IOS-02): Live Drag-and-Drop HUD & Gyro Curve Inspector Bar */}
      {editMode && (
        <div
          data-testid="mobile-hud-editor-panel"
          role="region"
          aria-label={isTr ? 'HUD ve Jiroskop Düzenleyici' : 'HUD and Gyroscope Editor'}
          className="absolute top-14 left-1/2 -translate-x-1/2 z-[35] w-[min(94vw,520px)] bg-[#0b1118]/96 border border-[#2dd4bf]/70 px-3.5 py-2.5 pointer-events-auto space-y-2 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1.5">
            <div className="text-[11px] font-mono text-[#2dd4bf] font-bold tracking-wider">
              {isTr ? 'SÜRÜKLE-BIRAK HUD & JİROSKOP' : 'DRAG-AND-DROP HUD & GYRO'}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="hud-editor-reset-btn"
                onClick={() => onUpdatePrefs({ hudOverrides: {} })}
                className="px-2 py-1 text-[10px] font-mono bg-[#16202b] border border-white/15 text-[#cbd5e1] cursor-pointer"
              >
                {isTr ? 'Sıfırla' : 'Reset'}
              </button>
              <button
                type="button"
                data-testid="hud-editor-done-btn"
                onClick={() => setEditMode(false)}
                className="px-2.5 py-1 text-[10px] font-mono font-bold bg-[#13252a] border border-[#2dd4bf] text-[#2dd4bf] cursor-pointer"
              >
                {isTr ? 'Tamam' : 'Done'}
              </button>
            </div>
          </div>

          {/* Selected Control Scale & Opacity */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#cbd5e1]">
            <span className="text-[#fde68a] font-semibold">
              {isTr ? ELEMENT_LABELS[selectedEl].tr : ELEMENT_LABELS[selectedEl].en} (
              {selectedOv.offsetX},{selectedOv.offsetY})
            </span>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5">
                <span>{isTr ? 'Boyut' : 'Scale'}</span>
                <input
                  type="range"
                  aria-label={isTr ? 'Tuş Boyutu' : 'Button Scale'}
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={selectedOv.scale}
                  onChange={(e) => patchOverride(selectedEl, { scale: Number(e.target.value) })}
                  className="w-16 accent-[#2dd4bf]"
                />
                <span className="tabular-nums w-8">{Math.round(selectedOv.scale * 100)}%</span>
              </label>
              <label className="flex items-center gap-1.5">
                <span>{isTr ? 'Opak' : 'Alpha'}</span>
                <input
                  type="range"
                  aria-label={isTr ? 'Tuş Opaklığı' : 'Button Opacity'}
                  min={0.45}
                  max={1.0}
                  step={0.05}
                  value={selectedOv.opacity}
                  onChange={(e) => patchOverride(selectedEl, { opacity: Number(e.target.value) })}
                  className="w-14 accent-[#f59e0b]"
                />
              </label>
            </div>
          </div>

          {/* Gyro Curve Selector + Calibration + Sensitivity */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[10px] font-mono">
            <div className="flex items-center gap-1">
              <span className="text-[#94a3b8] mr-1">{isTr ? 'Eğri:' : 'Curve:'}</span>
              {GYRO_CURVES.map((c) => {
                const active = prefs.gyroCurve === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`gyro-curve-${c.id}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ gyroCurve: c.id })}
                    className={`px-2 py-1 border cursor-pointer ${
                      active
                        ? 'bg-[#13252a] border-[#2dd4bf] text-[#2dd4bf] font-bold'
                        : 'bg-[#0f1620] border-white/15 text-[#94a3b8]'
                    }`}
                  >
                    {isTr ? c.tr : c.en}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[#cbd5e1]">
                <span>{isTr ? 'Hassas' : 'Sens'}</span>
                <input
                  type="range"
                  aria-label={isTr ? 'Jiroskop Hassasiyeti' : 'Gyroscope Sensitivity'}
                  min={0.3}
                  max={2.0}
                  step={0.1}
                  value={prefs.gyroSensitivity}
                  onChange={(e) => onUpdatePrefs({ gyroSensitivity: Number(e.target.value) })}
                  className="w-14 accent-[#2dd4bf]"
                />
                <span className="tabular-nums">{prefs.gyroSensitivity.toFixed(1)}</span>
              </label>
              <button
                type="button"
                data-testid="gyro-calibrate-btn"
                onClick={handleRecalibrateGyro}
                className="px-2 py-1 border border-[#f59e0b]/60 bg-[#1a160c] text-[#fde68a] cursor-pointer"
              >
                {gyroCalibratedFlash
                  ? isTr
                    ? 'Sıfırlandı'
                    : 'Zeroed'
                  : isTr
                  ? 'Kalibre Et'
                  : 'Calibrate'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Left-Index Claw Fire Trigger (Upper Left in 4-Finger Claw, Mid-Left in 2-Thumb) */}
      <button
        type="button"
        data-testid="mobile-left-fire-btn"
        aria-label={isTr ? 'Sol Ateş Tetik' : 'Left Fire Trigger'}
        style={getElementStyle('leftFire')}
        onPointerDown={(e) => startFire('leftFire', e)}
        onPointerMove={moveElementDrag}
        onPointerUp={stopFire}
        onPointerCancel={stopFire}
        className={`absolute pointer-events-auto flex items-center justify-center rounded-full border-2 font-mono text-[11px] font-bold transition-colors active:scale-95 cursor-pointer ${
          isFourFinger
            ? 'top-[198px] left-3 sm:top-28 sm:left-5 w-14 h-14 sm:w-16 sm:h-16'
            : 'bottom-[142px] left-3 sm:bottom-44 sm:left-5 w-14 h-14'
        } ${
          firing
            ? 'bg-[#0d2c2b]/92 border-[#2dd4bf] text-white'
            : 'bg-[#0c1219]/85 border-[#2dd4bf]/75 text-[#2dd4bf]'
        } ${editHighlight('leftFire')}`}
      >
        {isTr ? 'ATEŞ' : 'FIRE'}
      </button>

      {/* Left Floating Virtual Thumbstick */}
      <div
        data-testid="mobile-joystick"
        role="application"
        aria-label={isTr ? 'Sanal hareket joystick' : 'Virtual movement thumbstick'}
        style={getElementStyle('joystick')}
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
        className={`absolute bottom-5 left-3 sm:bottom-7 sm:left-6 w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#090e15]/68 border-2 border-[#2dd4bf]/55 flex items-center justify-center pointer-events-auto touch-none ${editHighlight(
          'joystick'
        )}`}
      >
        <div
          className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 flex items-center justify-center text-[10px] font-mono font-bold transition-colors ${
            stickVisual.sprint
              ? 'bg-[#f59e0b]/40 border-[#f59e0b] text-white'
              : 'bg-[#2dd4bf]/30 border-[#2dd4bf] text-white'
          }`}
          style={{
            transform: `translate(${stickVisual.x}px, ${stickVisual.y}px)`,
          }}
        >
          {stickVisual.sprint ? 'RUN' : 'MOVE'}
        </div>
      </div>

      {/* Right-Hand Primary Fire Trigger (≥ 64px) */}
      <button
        type="button"
        data-testid="mobile-fire-btn"
        aria-label={isTr ? 'Ateş Et' : 'Fire Weapon'}
        style={getElementStyle('rightFire')}
        onPointerDown={(e) => startFire('rightFire', e)}
        onPointerMove={moveElementDrag}
        onPointerUp={stopFire}
        onPointerCancel={stopFire}
        className={`absolute bottom-5 right-3 sm:bottom-10 sm:right-6 w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full border-2 pointer-events-auto flex items-center justify-center font-mono text-xs font-bold active:scale-95 transition-colors cursor-pointer ${
          firing
            ? 'bg-[#f59e0b]/45 border-[#f59e0b] text-white'
            : 'bg-[#1a160c]/86 border-[#f59e0b] text-[#fde68a]'
        } ${editHighlight('rightFire')}`}
      >
        {isTr ? 'ATEŞ' : 'FIRE'}
      </button>

      {/* ADS Scope Toggle (Upper-Right in 4-Finger Claw, Above Utility Row in 2-Thumb) */}
      <button
        type="button"
        data-testid="mobile-ads-btn"
        aria-label={isTr ? 'Dürbün Aç / Kapat' : 'Toggle ADS Scope'}
        style={getElementStyle('ads')}
        onPointerDown={(e) => {
          startElementDrag('ads', e);
        }}
        onPointerMove={moveElementDrag}
        onPointerUp={endElementDrag}
        onClick={() => {
          if (editMode) return;
          triggerMobileHaptic('ui_detent', prefs.hapticsEnabled);
          onAdsChange(!hud.isAds);
        }}
        className={`absolute pointer-events-auto w-14 h-14 rounded-full border-2 font-mono text-[11px] font-bold flex items-center justify-center cursor-pointer ${
          isFourFinger
            ? 'top-[198px] right-3 sm:top-28 sm:right-6'
            : 'bottom-[152px] right-3 sm:bottom-32 sm:right-6'
        } ${
          hud.isAds
            ? 'bg-[#0d2c2b]/92 border-[#2dd4bf] text-[#5eead4]'
            : 'bg-[#0c1219]/86 border-white/40 text-[#e2e8f0]'
        } ${editHighlight('ads')}`}
      >
        ADS
      </button>

      {/* Tactical Action Cluster (All ≥ 44x44px, cleanly clear of left thumbstick on 390px) */}
      <div
        style={getElementStyle('tacticalCluster')}
        onPointerDown={(e) => {
          startElementDrag('tacticalCluster', e);
        }}
        onPointerMove={moveElementDrag}
        onPointerUp={endElementDrag}
        className={`absolute bottom-5 right-[84px] sm:bottom-6 sm:right-28 flex items-center gap-1.5 sm:gap-2 pointer-events-auto p-0.5 rounded-full ${editHighlight(
          'tacticalCluster'
        )}`}
      >
        <button
          type="button"
          data-testid="mobile-reload-btn"
          aria-label={isTr ? 'Şarjör Değiştir' : 'Reload Weapon'}
          onClick={() => {
            if (editMode) return;
            triggerMobileHaptic('reload', prefs.hapticsEnabled);
            onAction('reload');
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[48px] sm:min-h-[48px] px-2 rounded-full bg-[#0c1219]/86 border border-white/30 text-[11px] font-mono font-semibold text-white active:scale-95 cursor-pointer"
        >
          {isTr ? 'ŞARJ' : 'RLD'}
        </button>

        <button
          type="button"
          data-testid="mobile-slide-btn"
          aria-label={isTr ? 'Kayma ve Eğilme' : 'Slide and Crouch'}
          onClick={() => {
            if (editMode) return;
            triggerMobileHaptic('slide', prefs.hapticsEnabled);
            onAction('slide');
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[48px] sm:min-h-[48px] px-2 rounded-full bg-[#0c1219]/86 border border-white/30 text-[11px] font-mono font-semibold text-[#cbd5e1] active:scale-95 cursor-pointer"
        >
          {isTr ? 'KAY' : 'SLD'}
        </button>

        <button
          type="button"
          data-testid="mobile-jump-btn"
          aria-label={isTr ? 'Zıpla veya Aş' : 'Jump or Vault'}
          onClick={() => {
            if (editMode) return;
            onAction('jump');
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[48px] sm:min-h-[48px] px-2 rounded-full bg-[#0c1219]/86 border border-white/30 text-[11px] font-mono font-semibold text-[#cbd5e1] active:scale-95 cursor-pointer"
        >
          {isTr ? 'ZIP' : 'JMP'}
        </button>
      </div>

      {/* Upper-Right Secondary Utility Row (Ability [X], Smoke, Plate, Weapon Switch) */}
      <div
        style={getElementStyle('utilityRow')}
        onPointerDown={(e) => {
          startElementDrag('utilityRow', e);
        }}
        onPointerMove={moveElementDrag}
        onPointerUp={endElementDrag}
        className={`absolute bottom-[94px] right-3 sm:bottom-24 sm:right-28 flex items-center gap-1.5 sm:gap-2 pointer-events-auto p-0.5 rounded-full ${editHighlight(
          'utilityRow'
        )}`}
      >
        <button
          type="button"
          data-testid="mobile-ability-btn"
          aria-label={isTr ? 'Operatör Yeteneği' : 'Operator Ability'}
          onClick={() => {
            if (editMode) return;
            triggerMobileHaptic('ability', prefs.hapticsEnabled);
            onAction('ability');
          }}
          className={`min-w-[44px] min-h-[44px] sm:min-w-[48px] sm:min-h-[48px] px-2 rounded-full border text-[11px] font-mono font-bold active:scale-95 cursor-pointer ${
            hud.abilityState === 'ready'
              ? 'bg-[#13252a]/92 border-[#2dd4bf] text-[#2dd4bf]'
              : 'bg-[#0c1219]/78 border-white/20 text-[#64748b]'
          }`}
        >
          [X]
        </button>

        <button
          type="button"
          aria-label={isTr ? 'Sis Bombası At' : 'Throw Smoke Grenade'}
          onClick={() => {
            if (editMode) return;
            onAction('smoke');
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[46px] sm:min-h-[46px] px-2 rounded-full bg-[#0c1219]/84 border border-white/25 text-[10px] font-mono text-[#cbd5e1] active:scale-95 cursor-pointer tabular-nums"
        >
          {isTr ? 'SİS' : 'SMK'} {hud.smokes}
        </button>

        <button
          type="button"
          aria-label={isTr ? 'Zırh Plakası Tak' : 'Equip Armor Plate'}
          onClick={() => {
            if (editMode) return;
            triggerMobileHaptic('plate', prefs.hapticsEnabled);
            onAction('plate');
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[46px] sm:min-h-[46px] px-2 rounded-full bg-[#0c1219]/84 border border-white/25 text-[10px] font-mono text-[#cbd5e1] active:scale-95 cursor-pointer tabular-nums"
        >
          {isTr ? 'ZIRH' : 'PLT'} {hud.plates}
        </button>

        <button
          type="button"
          aria-label={isTr ? 'Silah Değiştir' : 'Switch Weapon Slot'}
          onClick={() => {
            if (editMode) return;
            triggerMobileHaptic('ui_detent', prefs.hapticsEnabled);
            onAction('switch_weapon');
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[46px] sm:min-h-[46px] px-2 rounded-full bg-[#0c1219]/84 border border-[#f59e0b]/45 text-[10px] font-mono text-[#fde68a] active:scale-95 cursor-pointer"
        >
          {hud.activeSlot}/3
        </button>
      </div>
    </div>
  );
};
