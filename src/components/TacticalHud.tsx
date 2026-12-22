import React, { useEffect, useMemo, useRef } from 'react';
import { t, type LocaleCode } from '../localization/locales';
import { WEAPONS } from '../game/weapons';
import { OPERATORS } from '../game/operators';
import { GAME_MODES } from '../game/rules';
import {
  computeCompassHeadingDeg,
  computeCompassTicks,
  signedAngleDiffDeg,
} from '../game/tacticalCompass';
import { formatBodycamTimecode } from '../game/tacticalEnvironment';
import {
  CROSSHAIR_COLOR_HEX,
  DEFAULT_COMBAT_SETTINGS,
  type PlayerCombatSettings,
} from '../game/playerSettings';
import type { GameModeId, HudSnapshot, OperatorId } from '../game/types';

interface TacticalHudProps {
  hud: HudSnapshot;
  locale: LocaleCode;
  mode: GameModeId;
  operatorId: OperatorId;
  muted: boolean;
  touchHudEnabled?: boolean;
  onToggleTouchHud?: () => void;
  combatSettings?: PlayerCombatSettings;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onOpenGunsmith: () => void;
  onOpenBuyMenu: () => void;
  onToggleLocale: () => void;
}

export const TacticalHud: React.FC<TacticalHudProps> = ({
  hud,
  locale,
  mode,
  operatorId,
  muted,
  touchHudEnabled = false,
  onToggleTouchHud,
  combatSettings = DEFAULT_COMBAT_SETTINGS,
  onToggleMute,
  onTogglePause,
  onOpenGunsmith,
  onOpenBuyMenu,
  onToggleLocale,
}) => {
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const op = OPERATORS[operatorId];
  const crosshairHex = CROSSHAIR_COLOR_HEX[combatSettings.crosshairColor] ?? '#2dd4bf';

  // The compass strip projects 110 ticks every render. Snapshot identity changes on every
  // HUD push (~10 Hz idle, ~20 Hz during sustained fire), so this ran constantly. It only
  // depends on heading and the ping bearing.
  const compass = useMemo(() => {
    const heading = computeCompassHeadingDeg(hud.playerYaw);
    return {
      heading,
      ticks: computeCompassTicks(heading, locale, 110),
      pingOffset:
        hud.pingBearingDeg !== null
          ? Math.max(-1, Math.min(1, signedAngleDiffDeg(heading, hud.pingBearingDeg) / 55))
          : null,
    };
  }, [hud.playerYaw, hud.pingBearingDeg, locale]);
  const weapon = WEAPONS[hud.weaponId];
  const modeMeta = GAME_MODES[mode];

  // Draw live tactical mini-radar projecting player orientation, arena bounds & radar blips
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const range = 44; // world meters mapped to radar radius
    const scale = (w * 0.44) / range;

    ctx.clearRect(0, 0, w, h);

    // Dark obsidian radar disc
    ctx.fillStyle = 'rgba(9, 13, 18, 0.86)';
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // Subtle concentric rings + crosshairs
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.24, 0, Math.PI * 2);
    ctx.stroke();

    // Forward view cone
    ctx.fillStyle = 'rgba(45, 212, 191, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, w * 0.44, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    // Rotate blips relative to player yaw so UP is always player's facing direction
    const cosY = Math.cos(-hud.playerYaw);
    const sinY = Math.sin(-hud.playerYaw);

    for (const b of hud.radarBlips) {
      const dx = b.x - hud.playerX;
      const dz = b.z - hud.playerZ;
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;

      let sx = cx + rx * scale;
      let sy = cy + rz * scale;
      const d = Math.hypot(sx - cx, sy - cy);
      const maxR = w * 0.43;
      if (d > maxR) {
        sx = cx + ((sx - cx) / d) * maxR;
        sy = cy + ((sy - cy) / d) * maxR;
      }

      if (b.type === 'enemy') {
        ctx.fillStyle = b.revealed ? '#2dd4bf' : '#ef4444';
        ctx.beginPath();
        ctx.arc(sx, sy, b.revealed ? 3.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.type === 'ally') {
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#ccfbf1';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (b.type === 'turret') {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      } else if (b.type === 'extract' || b.type === 'objective') {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(sx - 3.5, sy - 3.5, 7, 7);
      } else if (b.type === 'loot') {
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      } else if (b.type === 'ping') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = b.revealed ? '#ef4444' : '#2dd4bf';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(-3.5, -3.5, 7, 7);
        ctx.restore();
      }
    }

    // Player chevron in center
    ctx.fillStyle = '#2dd4bf';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.lineTo(cx, cy + 2);
    ctx.lineTo(cx - 4, cy + 4);
    ctx.closePath();
    ctx.fill();
  }, [hud.playerX, hud.playerZ, hud.playerYaw, hud.radarBlips]);

  const armorSegments = [0, 1, 2, 3];
  const armorPerSeg = Math.max(1, hud.maxArmor / 4);
  const spreadPx = hud.crosshairSpread;

  const phaseLabel =
    hud.roundPhase === 'buy'
      ? t(locale, 'UI_HUD_PHASE_BUY')
      : hud.roundPhase === 'planted'
      ? t(locale, 'UI_HUD_PHASE_PLANTED')
      : hud.roundPhase === 'end'
      ? t(locale, 'UI_HUD_PHASE_END')
      : t(locale, 'UI_HUD_PHASE_ACTIVE');

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden"
      data-testid="tactical-hud"
    >
      {/* Critical Low-Vitality Peripheral Tunnel Vignette (< 30 HP) */}
      {hud.hp > 0 && hud.hp <= 30 && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at center, transparent 42%, rgba(153, 27, 27, ${
              0.22 + ((30 - hud.hp) / 30) * 0.28
            }) 100%)`,
          }}
        />
      )}

      {/* Firefight suppression darkening lives in the TSL post chain
          (ppVignetteStrength in engineLoop) so it composites with AO/bloom/CA in linear
          space. A second CSS radial gradient here doubled the effect and also dimmed the
          HUD itself. The low-vitality red tunnel above is deliberately separate: it is a
          danger cue with no GPU counterpart. */}

      {/* 3D-Projected Tactical Ping Diamond Marker ([H] / Middle-Click) */}
      {hud.pingHud.active && hud.pingHud.inFront && (
        <div
          className="fixed pointer-events-none -translate-x-1/2 -translate-y-full flex flex-col items-center gap-0.5"
          style={{
            left: `${hud.pingHud.xPct.toFixed(1)}%`,
            top: `${hud.pingHud.yPct.toFixed(1)}%`,
          }}
          data-testid="hud-tactical-ping"
        >
          <div
            className={`px-1.5 py-0.5 text-[10px] font-mono font-bold tracking-wider border ${
              hud.pingHud.kind === 'hostile'
                ? 'bg-[#2a0c10]/90 border-[#ef4444] text-[#fca5a5]'
                : 'bg-[#0a1c22]/90 border-[#2dd4bf] text-[#99f6e4]'
            }`}
          >
            {hud.pingHud.kind === 'hostile'
              ? locale === 'tr-TR'
                ? 'DÜŞMAN'
                : 'HOSTILE'
              : locale === 'tr-TR'
              ? 'İŞARET'
              : 'PING'}{' '}
            · {Math.round(hud.pingHud.distanceMeters)}m
          </div>
          <div
            className={`w-2.5 h-2.5 rotate-45 border-2 ${
              hud.pingHud.kind === 'hostile'
                ? 'border-[#ef4444] bg-[#ef4444]/40'
                : 'border-[#2dd4bf] bg-[#2dd4bf]/35'
            }`}
          />
        </div>
      )}

      {/* Peripheral Damage Vignette */}
      {hud.damageFlash > 0.02 && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at center, transparent 48%, rgba(220, 38, 38, ${
              hud.damageFlash * 0.55
            }) 100%)`,
          }}
        />
      )}

      {/* Flashbang White-Out Overlay */}
      {hud.flashBlind > 0.02 && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundColor: `rgba(248, 252, 255, ${Math.min(0.94, hud.flashBlind)})`,
          }}
        />
      )}

      {/* Tomris Optical Refraction Cloak Edge Shimmer */}
      {hud.cloakActive && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 95px rgba(56, 189, 248, 0.34), inset 0 0 28px rgba(45, 212, 191, 0.25)',
            background:
              'radial-gradient(circle at center, transparent 58%, rgba(15, 35, 52, 0.22) 100%)',
          }}
        />
      )}

      {/* Altai Vault Night Vision / Borte Thermal / UAV Edge Tint (Zero blur!) */}
      {(hud.powerOut || hud.thermalActive || hud.uavActive) && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: hud.powerOut
              ? 'inset 0 0 90px rgba(45, 212, 191, 0.28)'
              : 'inset 0 0 65px rgba(45, 212, 191, 0.22)',
            backgroundColor: hud.powerOut ? 'rgba(13, 60, 58, 0.14)' : 'transparent',
          }}
        />
      )}

      {/* EMP Zone Outside Warning Tint */}
      {hud.outsideEmp && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 85px rgba(245, 158, 11, 0.4)',
          }}
        />
      )}

      {/* Kill-Surge Adrenaline Edge Pulse (zero blur) */}
      {hud.adrenalineActive && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 68px rgba(45, 212, 191, 0.24)',
          }}
        />
      )}

      {/* Reflex Focus Bullet-Time Overdrive Peripheral Pulse (zero blur) */}
      {hud.reflexFocusActive && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow:
              'inset 0 0 110px rgba(45, 212, 191, 0.36), inset 0 0 30px rgba(56, 189, 248, 0.28)',
          }}
          data-testid="hud-reflex-focus-tint"
        />
      )}

      {/* Final-Kill Slow-Motion Cinematic Letterbox Bars */}
      {hud.finalKillSlowMo && (
        <>
          <div className="fixed top-0 left-0 right-0 h-7 bg-black/92 border-b border-[#f59e0b]/45 pointer-events-none" />
          <div className="fixed bottom-0 left-0 right-0 h-7 bg-black/92 border-t border-[#f59e0b]/45 pointer-events-none" />
        </>
      )}

      {/* EXACT CENTER DYNAMIC CROSSHAIR, DIRECTIONAL DAMAGE ARC & HITMARKER */}
      <div
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      >
        {/* Diegetic Directional Incoming Damage Indicator Arc */}
        {hud.damageDirAlpha > 0.04 && (
          <svg
            width="164"
            height="164"
            viewBox="0 0 164 164"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{
              transform: `rotate(${hud.damageDirRad}rad)`,
              opacity: Math.min(0.95, hud.damageDirAlpha),
            }}
          >
            <path
              d="M 52 16 A 70 70 0 0 1 112 16"
              fill="none"
              stroke="#ef4444"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <polygon points="82,4 75,15 89,15" fill="#f87171" />
          </svg>
        )}

        {/* Sniper Scope Frame when ADS with Bora-338 */}
        {hud.isAds && hud.weaponId === 'bora338' ? (
          <div className="relative flex items-center justify-center">
            <svg width="260" height="260" viewBox="0 0 260 260">
              <circle
                cx="130"
                cy="130"
                r="118"
                fill="none"
                stroke={hud.holdingBreath ? '#38bdf8' : '#2dd4bf'}
                strokeWidth={hud.holdingBreath ? '2' : '1.5'}
                strokeOpacity="0.88"
              />
              <line x1="12" y1="130" x2="112" y2="130" stroke="#e2e8f0" strokeWidth="1.2" />
              <line x1="148" y1="130" x2="248" y2="130" stroke="#e2e8f0" strokeWidth="1.2" />
              <line x1="130" y1="12" x2="130" y2="112" stroke="#e2e8f0" strokeWidth="1.2" />
              <line x1="130" y1="148" x2="130" y2="248" stroke="#e2e8f0" strokeWidth="1.2" />
              <circle cx="130" cy="130" r="2.2" fill="#f59e0b" />
            </svg>
            {/* Vertical Lung Stabilization Bar */}
            <div className="absolute -right-7 top-1/2 -translate-y-1/2 flex flex-col items-center gap-1">
              <div className="w-1.5 h-24 bg-black/70 border border-white/15 flex items-end overflow-hidden">
                <div
                  className={hud.holdingBreath ? 'w-full bg-[#38bdf8]' : 'w-full bg-[#2dd4bf]/80'}
                  style={{ height: `${Math.round(hud.breathStamina * 100)}%` }}
                />
              </div>
              <span className="text-[9px] font-mono text-[#cbd5e1] hud-text-shadow">SHIFT</span>
            </div>
          </div>
        ) : (
          <div
            className="relative w-12 h-12 flex items-center justify-center"
            data-testid="hud-crosshair"
            data-crosshair-style={combatSettings.crosshairStyle}
            data-crosshair-color={combatSettings.crosshairColor}
          >
            {combatSettings.crosshairStyle === 'dot' ? (
              <>
                <div
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: crosshairHex,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.75)',
                  }}
                />
                {spreadPx > 14 && (
                  <div
                    className="absolute rounded-full border"
                    style={{
                      width: `${Math.min(34, spreadPx * 1.4)}px`,
                      height: `${Math.min(34, spreadPx * 1.4)}px`,
                      borderColor: `${crosshairHex}88`,
                    }}
                  />
                )}
              </>
            ) : combatSettings.crosshairStyle === 'chevron' ? (
              <svg width="36" height="36" viewBox="0 0 36 36">
                <path
                  d={`M ${12 - Math.min(4, spreadPx * 0.16)} ${21 + Math.min(4, spreadPx * 0.16)} L 18 15 L ${
                    24 + Math.min(4, spreadPx * 0.16)
                  } ${21 + Math.min(4, spreadPx * 0.16)}`}
                  fill="none"
                  stroke="#000000"
                  strokeOpacity="0.65"
                  strokeWidth="3.6"
                  strokeLinecap="square"
                />
                <path
                  d={`M ${12 - Math.min(4, spreadPx * 0.16)} ${21 + Math.min(4, spreadPx * 0.16)} L 18 15 L ${
                    24 + Math.min(4, spreadPx * 0.16)
                  } ${21 + Math.min(4, spreadPx * 0.16)}`}
                  fill="none"
                  stroke={crosshairHex}
                  strokeWidth="2"
                  strokeLinecap="square"
                />
                <circle cx="18" cy="18" r="1.1" fill={crosshairHex} />
              </svg>
            ) : (
              <>
                <div
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: crosshairHex,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.88)',
                  }}
                />
                <div
                  className="absolute w-[2px] h-2.5"
                  style={{
                    backgroundColor: crosshairHex,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.72)',
                    transform: `translateY(${-spreadPx - 5}px)`,
                  }}
                />
                <div
                  className="absolute w-[2px] h-2.5"
                  style={{
                    backgroundColor: crosshairHex,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.72)',
                    transform: `translateY(${spreadPx + 5}px)`,
                  }}
                />
                <div
                  className="absolute h-[2px] w-2.5"
                  style={{
                    backgroundColor: crosshairHex,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.72)',
                    transform: `translateX(${-spreadPx - 5}px)`,
                  }}
                />
                <div
                  className="absolute h-[2px] w-2.5"
                  style={{
                    backgroundColor: crosshairHex,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.72)',
                    transform: `translateX(${spreadPx + 5}px)`,
                  }}
                />
              </>
            )}
          </div>
        )}

        {/* Crisp Hitmarker X */}
        {hud.hitmarkerType !== 'none' && (
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          >
            <path
              d="M5 5 L10 10 M23 5 L18 10 M5 23 L10 18 M23 23 L18 18"
              stroke={
                hud.hitmarkerType === 'kill'
                  ? '#ef4444'
                  : hud.hitmarkerType === 'head'
                  ? '#f59e0b'
                  : '#ffffff'
              }
              strokeWidth="2.4"
              strokeLinecap="square"
            />
          </svg>
        )}
      </div>

      {/* Directional Enemy Frag Grenade Danger Indicator */}
      {hud.grenadeDanger?.inDanger && (
        <div
          className="fixed left-1/2 top-[63%] -translate-x-1/2 flex items-center gap-2 px-3 py-1 bg-[#2a0c10]/94 border border-[#ef4444] text-xs font-mono font-bold text-[#fecaca]"
          data-testid="hud-grenade-danger"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            style={{ transform: `rotate(${hud.grenadeDanger.directionRad}rad)` }}
          >
            <polygon points="8,1 13,13 8,10 3,13" fill="#ef4444" />
          </svg>
          <span>{t(locale, 'UI_HUD_GRENADE_DANGER')}</span>
          <span className="text-[#f59e0b] tabular-nums">
            {hud.grenadeDanger.distanceMeters.toFixed(1)}m
          </span>
          <span className="text-[#ef4444] tabular-nums">
            {hud.grenadeDanger.fuseRemaining.toFixed(1)}s
          </span>
        </div>
      )}

      {/* Reload / Plant / Defuse / Armor Plate Progress Micro-Arc below Crosshair */}
      {(hud.reloading || hud.plantProgress > 0 || hud.plateProgress > 0) && (
        <div className="fixed left-1/2 top-[56%] -translate-x-1/2 flex flex-col items-center gap-1">
          <div className="w-28 h-1.5 bg-black/75 overflow-hidden border border-white/10">
            <div
              className={`h-full ${
                hud.plantProgress > 0
                  ? 'bg-[#f59e0b]'
                  : hud.plateProgress > 0
                  ? 'bg-[#38bdf8]'
                  : 'bg-[#2dd4bf]'
              }`}
              style={{
                width: `${Math.round(
                  (hud.plantProgress > 0
                    ? hud.plantProgress
                    : hud.plateProgress > 0
                    ? hud.plateProgress
                    : hud.reloadProgress) * 100
                )}%`,
              }}
            />
          </div>
          <span className="text-[10px] font-mono text-white hud-text-shadow">
            {hud.plantProgress > 0
              ? t(locale, hud.bombPlanted ? 'UI_HUD_DEFUSING' : 'UI_HUD_PLANTING')
              : hud.plateProgress > 0
              ? t(locale, 'UI_HUD_PLATING')
              : t(locale, 'UI_HUD_RELOADING')}
          </span>
        </div>
      )}

      {/* Upper-Center Tactical Alert, Multi-Kill & Kinetic Style Medal Banners */}
      {(hud.outsideEmp ||
        hud.bannerKey ||
        hud.multiKillTier !== 'none' ||
        hud.activeStyleMedal ||
        hud.finalKillSlowMo) && (
        <div className="fixed left-1/2 top-[104px] -translate-x-1/2 flex flex-col items-center gap-1.5">
          {hud.finalKillSlowMo && (
            <div
              className="tactical-cut-sm px-4 py-1 bg-[#1e1206]/95 border border-[#f59e0b] text-xs font-mono font-bold tracking-[0.2em] text-[#fde68a]"
              data-testid="hud-final-kill-slowmo"
            >
              {t(locale, 'UI_HUD_FINAL_KILL_SLOWMO')}
            </div>
          )}
          {hud.multiKillTier !== 'none' && (
            <div
              className="tactical-cut-sm px-4 py-1 bg-[#1e1008]/94 border border-[#f59e0b] text-xs font-mono font-bold tracking-[0.18em] text-[#fde68a]"
              data-testid="hud-multikill"
            >
              {hud.multiKillTier === 'double'
                ? locale === 'tr-TR'
                  ? 'ÇİFTE ELEME · +50'
                  : 'DOUBLE KILL · +50'
                : hud.multiKillTier === 'triple'
                ? locale === 'tr-TR'
                  ? 'ÜÇLÜ ELEME · +100'
                  : 'TRIPLE KILL · +100'
                : hud.multiKillTier === 'quad'
                ? locale === 'tr-TR'
                  ? 'DÖRTLÜ ELEME · +150'
                  : 'QUAD KILL · +150'
                : locale === 'tr-TR'
                ? 'DURDURULAMAZ · +250'
                : 'UNSTOPPABLE · +250'}
            </div>
          )}
          {hud.activeStyleMedal && (
            <div
              className={`tactical-cut-sm px-3.5 py-0.5 text-[11px] font-mono font-bold tracking-[0.14em] border ${
                hud.activeStyleMedal.accent === 'crimson'
                  ? 'bg-[#260b10]/94 border-[#ef4444] text-[#fecaca]'
                  : hud.activeStyleMedal.accent === 'amber'
                  ? 'bg-[#221406]/94 border-[#f59e0b] text-[#fde68a]'
                  : 'bg-[#081c20]/94 border-[#2dd4bf] text-[#99f6e4]'
              }`}
              data-testid="hud-style-medal"
            >
              {t(locale, hud.activeStyleMedal.labelKey)} · +{hud.activeStyleMedal.bonusScore}
            </div>
          )}
          {hud.outsideEmp && (
            <div className="px-3.5 py-1 bg-[#7c2d12]/92 border border-[#f59e0b] text-xs font-mono font-bold text-[#fde68a]">
              {t(locale, 'UI_HUD_EMP_WARNING')}
            </div>
          )}
          {hud.bannerKey && (
            <div className="tactical-cut-sm px-4 py-1 bg-[#0b131c]/92 border border-[#2dd4bf]/65 text-xs font-semibold tracking-wider text-[#2dd4bf]">
              {t(locale, hud.bannerKey)}
            </div>
          )}
        </div>
      )}

      {/* Lower-Center Contextual Kama Finisher Prompt, Interact Prompt or Aim Hint */}
      {(hud.finisherTarget || hud.interactPrompt || !hud.pointerLocked) && (
        <div className="fixed left-1/2 bottom-6 -translate-x-1/2 flex flex-col items-center gap-1.5">
          {hud.finisherTarget && (
            <div
              className="tactical-cut-sm px-4 py-1.5 bg-[#2a0c10]/95 border border-[#ef4444] text-xs font-mono font-bold tracking-wide text-[#fecaca] flex items-center gap-2"
              data-testid="hud-finisher-prompt"
            >
              <span className="w-2 h-2 bg-[#ef4444] rotate-45 inline-block" />
              <span>{t(locale, 'UI_HUD_FINISHER_PROMPT')}</span>
              <span className="text-[#f59e0b]">· {hud.finisherTarget.callsign}</span>
            </div>
          )}
          {hud.interactPrompt && (
            <div className="tactical-cut-sm px-4 py-1.5 bg-[#0c131c]/94 border border-[#f59e0b] text-xs font-mono font-semibold text-white">
              {t(locale, hud.interactPrompt)}
              {mode === 'caravan_extraction' && hud.extractProgress > 0 && (
                <span className="ml-2 text-[#2dd4bf] tabular-nums">{hud.extractProgress}%</span>
              )}
            </div>
          )}
          {!hud.pointerLocked && !touchHudEnabled && !hud.interactPrompt && !hud.finisherTarget && (
            <div className="tactical-cut-sm px-3.5 py-1 bg-[#070c12]/88 border border-white/15 text-[11px] font-mono text-[#e2e8f0] hud-text-shadow">
              {t(locale, 'UI_HUD_CLICK_TO_AIM')}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* CLUSTER 1: TOP-CENTER COMPACT MATCH SCORE, TIMER & BEARING COMPASS */}
      {/* ================================================================= */}
      <div
        className={`fixed left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 ${
          touchHudEnabled ? 'top-12 sm:top-3' : 'top-3'
        }`}
      >
        <div className="tactical-cut-sm flex items-center gap-3 sm:gap-4 px-3.5 sm:px-5 py-1.5 bg-[#0a0f16]/90 border border-white/15">
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className="text-lg font-bold text-[#2dd4bf]" data-testid="hud-player-score">
              {hud.playerScore}
            </span>
            <span className="text-xs text-[#64748b]">:</span>
            <span className="text-lg font-bold text-[#f59e0b]">{hud.enemyScore}</span>
          </div>

          <div className="h-5 w-[1px] bg-white/15" />

          <div className="text-center min-w-[74px]">
            <div
              className={`font-mono text-base font-bold tabular-nums leading-none ${
                hud.bombPlanted ? 'text-[#ef4444]' : 'text-white'
              }`}
            >
              {hud.bombPlanted
                ? `${hud.bombTimer}s`
                : mode === 'steppe_br'
                ? `${hud.empRadius}m`
                : `${hud.phaseTimer}s`}
            </div>
            <div className="text-[10px] font-mono text-[#94a3b8] tracking-wide mt-0.5 whitespace-nowrap">
              {mode === 'otuken_5v5'
                ? `${t(locale, 'UI_HUD_ROUND')} ${hud.roundNumber} · ${phaseLabel}`
                : mode === 'steppe_br'
                ? `${t(locale, 'UI_HUD_EMP_PHASE')} ${hud.empPhase}/6`
                : t(locale, modeMeta.nameKey)}
            </div>
          </div>

          <div className="h-5 w-[1px] bg-white/15" />

          <div className="text-right font-mono tabular-nums">
            <div className="text-xs font-semibold text-[#e2e8f0]" data-testid="hud-elims">
              {hud.eliminations} {t(locale, 'UI_STAT_ELIMS')}
            </div>
            <div className="text-[10px] text-[#2dd4bf] whitespace-nowrap">
              {t(locale, hud.calloutKey)}
            </div>
          </div>
        </div>

        {/* Military Bearing Compass Strip (000°-359° + Live Ping Azimuth Pip) */}
        {(() => {
          const { heading, ticks, pingOffset } = compass;
          return (
            <div
              className="w-[260px] sm:w-[300px] h-6 bg-[#0a0f16]/86 border border-white/12 flex items-stretch"
              data-testid="hud-compass"
            >
              <div className="relative flex-1 overflow-hidden">
                {ticks.map((tk) => (
                  <div
                    key={tk.deg}
                    className="absolute top-0 flex flex-col items-center -translate-x-1/2"
                    style={{ left: `${(50 + tk.offsetNorm * 45).toFixed(1)}%` }}
                  >
                    <div
                      className={
                        tk.isCardinal ? 'w-[1.5px] h-1.5 bg-[#2dd4bf]' : 'w-[1px] h-1 bg-white/35'
                      }
                    />
                    <span
                      className={`font-mono leading-none mt-1 tabular-nums ${
                        tk.isCardinal
                          ? 'text-[10px] font-bold text-white'
                          : 'text-[9px] text-[#94a3b8]'
                      }`}
                    >
                      {tk.label}
                    </span>
                  </div>
                ))}
                {pingOffset !== null && (
                  <div
                    className={`absolute top-[1px] w-1.5 h-1.5 rotate-45 -translate-x-1/2 border ${
                      hud.pingHud.kind === 'hostile'
                        ? 'bg-[#ef4444] border-[#fca5a5]'
                        : 'bg-[#2dd4bf] border-[#ccfbf1]'
                    }`}
                    style={{ left: `${(50 + pingOffset * 45).toFixed(1)}%` }}
                  />
                )}
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[2px] h-1.5 bg-[#f59e0b]" />
              </div>
              <div className="w-11 shrink-0 border-l border-white/15 bg-[#0f172a]/92 flex items-center justify-center text-[10px] font-mono font-bold text-[#f59e0b] tabular-nums">
                {String(Math.round(heading) % 360).padStart(3, '0')}°
              </div>
            </div>
          );
        })()}

        {hud.powerOut && (
          <div className="text-[11px] font-mono text-[#2dd4bf] bg-[#0a131a]/90 px-2.5 py-0.5 border border-[#2dd4bf]/40 tabular-nums">
            {t(locale, 'UI_HUD_NVG_ACTIVE')} · {hud.powerTimer}s
          </div>
        )}

        {/* Compact Mobile Combat Telemetry Strip (replaces bottom desktop panels when Touch HUD is active) */}
        {touchHudEnabled && (
          <div
            data-testid="hud-mobile-telemetry"
            className="flex items-center gap-3 px-3 py-1 bg-[#0a0f16]/90 border border-white/15 font-mono text-[11px] tabular-nums whitespace-nowrap"
          >
            <span className="text-[#2dd4bf] font-bold">HP {hud.hp}</span>
            <span className="text-[#38bdf8]">AR {hud.armor}</span>
            <span className="text-[#64748b]">|</span>
            <span className="text-white font-semibold truncate max-w-[96px]">
              {t(locale, weapon.nameKey)}
            </span>
            <span
              data-testid="hud-ammo"
              className={
                !weapon.isMelee && hud.ammo <= Math.ceil(hud.magSize * 0.25)
                  ? 'text-[#f59e0b] font-bold'
                  : 'text-white font-bold'
              }
            >
              {weapon.isMelee ? '∞' : `${hud.ammo}/${hud.reserve}`}
            </span>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* TOP-LEFT BODYCAM HELMET FEED REC TIMECODE & TACTICAL RADIO COMMS  */}
      {/* ================================================================= */}
      <div
        className={`fixed top-3 left-4 flex-col items-start gap-1.5 ${
          touchHudEnabled ? 'hidden sm:flex' : 'flex'
        }`}
      >
        <div
          className="flex items-center gap-2 px-2.5 py-1 bg-[#0a0f16]/76 border border-white/12 font-mono text-[10px] tracking-[0.14em] text-[#e2e8f0] tabular-nums"
          data-testid="hud-bodycam-rec"
        >
          <span className="w-2 h-2 rounded-full bg-[#ef4444] shadow-[0_0_6px_rgba(239,68,68,0.85)]" />
          <span className="font-bold text-white">REC</span>
          <span className="text-[#94a3b8]">{formatBodycamTimecode(hud.elapsedSec)}</span>
          <span className="text-[#64748b]">·</span>
          <span className="text-[#2dd4bf]">AXON-01</span>
        </div>

        {hud.radioComms && (
          <div
            className={`max-w-[304px] px-2.5 py-1.5 bg-[#0a0f16]/88 border-l-2 font-mono text-[10px] leading-snug ${
              hud.radioComms.priority === 'urgent'
                ? 'border-[#f59e0b] text-[#fde68a]'
                : 'border-[#2dd4bf] text-[#cbd5e1]'
            }`}
            data-testid="hud-radio-comms"
          >
            <div className="flex items-center gap-1.5 text-[9px] tracking-[0.12em] uppercase opacity-90 mb-0.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  hud.radioComms.priority === 'urgent' ? 'bg-[#f59e0b]' : 'bg-[#2dd4bf]'
                }`}
              />
              <span className="font-bold">{t(locale, hud.radioComms.speakerKey)}</span>
            </div>
            <div>{t(locale, hud.radioComms.lineKey)}</div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* TOP-RIGHT COMPACT UTILITY ICON BUTTONS & KILL FEED                */}
      {/* ================================================================= */}
      <div className="fixed top-3 right-4 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5 pointer-events-auto">
          {onToggleTouchHud && (
            <button
              type="button"
              tabIndex={0}
              data-testid="hud-touch-toggle"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleTouchHud();
              }}
              aria-label={locale === 'tr-TR' ? 'Dokunmatik Kontrolleri Aç/Kapat' : 'Toggle Touch Controls'}
              title={locale === 'tr-TR' ? 'Dokunmatik HUD' : 'Touch HUD'}
              className={`h-8 px-2 flex items-center justify-center border text-[10px] font-mono font-bold cursor-pointer whitespace-nowrap ${
                touchHudEnabled
                  ? 'bg-[#13252a]/92 border-[#2dd4bf] text-[#2dd4bf]'
                  : 'bg-[#0a0f16]/90 border-white/15 text-[#94a3b8] hover:text-white'
              }`}
            >
              {locale === 'tr-TR' ? 'MOBİL' : 'TOUCH'}
            </button>
          )}
          <button
            type="button"
            tabIndex={0}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleLocale();
            }}
            aria-label="Toggle Language"
            className="w-8 h-8 flex items-center justify-center bg-[#0a0f16]/90 border border-white/15 text-[11px] font-mono font-bold text-[#2dd4bf] hover:border-[#2dd4bf] cursor-pointer"
          >
            {t(locale, 'UI_LANG_LABEL')}
          </button>
          <button
            type="button"
            tabIndex={0}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenGunsmith();
            }}
            aria-label={t(locale, 'UI_CTA_GUNSMITH')}
            title={t(locale, 'UI_CTA_GUNSMITH')}
            className="w-8 h-8 flex items-center justify-center bg-[#0a0f16]/90 border border-white/15 text-[#f59e0b] hover:border-[#f59e0b] cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
            </svg>
          </button>
          <button
            type="button"
            tabIndex={0}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? t(locale, 'UI_HUD_UNMUTE') : t(locale, 'UI_HUD_MUTE')}
            className="w-8 h-8 flex items-center justify-center bg-[#0a0f16]/90 border border-white/15 text-[#cbd5e1] hover:text-white cursor-pointer"
          >
            {muted ? (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>
          <button
            type="button"
            tabIndex={0}
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            aria-label={t(locale, 'UI_HUD_PAUSE')}
            className="w-8 h-8 flex items-center justify-center bg-[#0a0f16]/90 border border-white/15 text-[#cbd5e1] hover:text-white cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
          </button>
        </div>

        {/* Compact Kill Feed */}
        {hud.killFeed.length > 0 && (
          <div className="space-y-1">
            {hud.killFeed.map((kf) => (
              <div
                key={kf.id}
                className="px-2.5 py-1 bg-[#0a0f16]/85 border-r-2 border-[#2dd4bf] text-[11px] font-mono text-right whitespace-nowrap"
              >
                <span className="text-[#2dd4bf] font-semibold">{kf.killer}</span>
                <span className="text-[#94a3b8] mx-1.5">
                  [{t(locale, kf.weaponKey)}{kf.headshot ? ' ⌖' : ''}]
                </span>
                <span className="text-[#f87171]">{kf.victim}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* CLUSTER 2: BOTTOM-LEFT RADAR, VITALITY SOCKETS & OPERATOR ABILITY */}
      {/* ================================================================= */}
      {!touchHudEnabled && (
      <div className="fixed bottom-4 left-4 flex flex-col items-start gap-2">
        {/* Compact Allied Fireteam Vitality Strip (Team Modes) */}
        {hud.allies && hud.allies.length > 0 && (
          <div
            className="flex items-center gap-1.5"
            data-testid="hud-allied-squad"
          >
            {hud.allies.map((ally) => (
              <div
                key={ally.id}
                className={`px-2 py-1 bg-[#0a0f16]/88 border text-[10px] font-mono tabular-nums min-w-[104px] ${
                  ally.alive ? 'border-[#38bdf8]/45 text-[#e2e8f0]' : 'border-white/10 text-[#64748b] opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={ally.alive ? 'text-[#38bdf8] font-semibold' : 'line-through'}>
                    {ally.callsign}
                  </span>
                  <span>{ally.alive ? ally.hp : 'KIA'}</span>
                </div>
                <div className="h-1 bg-[#1e293b] mt-1 overflow-hidden">
                  <div
                    className="h-full bg-[#38bdf8]"
                    style={{ width: `${Math.round((ally.hp / Math.max(1, ally.maxHp)) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-3">
        {/* Live Mini-Radar Canvas */}
        <div className="relative w-[108px] h-[108px] shrink-0">
          <canvas ref={radarCanvasRef} width={108} height={108} className="w-full h-full" />
        </div>

        {/* Vitality + Armor Pips + Ability Socket */}
        <div className="tactical-cut-sm bg-[#080d14]/88 border border-white/[0.14] border-t-[#2dd4bf]/45 px-4 py-2.5 min-w-[248px] space-y-2 shadow-[0_6px_22px_rgba(0,0,0,0.45)]">
          {/* Top Status Micro-Row (Cloak / Bilge Sense / Crouch / Stealth / Peek) */}
          <div className="flex items-center justify-between text-[10px] font-mono text-[#94a3b8]">
            <span>
              {t(locale, op.nameKey)} · {t(locale, op.callsignKey)}
            </span>
            <span
              className={
                hud.adrenalineActive || hud.cloakActive || hud.bilgeSenseActive
                  ? 'text-[#2dd4bf] font-semibold'
                  : ''
              }
            >
              {hud.adrenalineActive
                ? t(locale, 'UI_HUD_ADRENALINE')
                : hud.cloakActive
                ? t(locale, 'UI_HUD_CLOAK_ACTIVE')
                : hud.isCrouching
                ? hud.isSilentWalk || operatorId === 'borte'
                  ? `${t(locale, 'UI_HUD_CROUCH')} · 0 dB`
                  : t(locale, 'UI_HUD_CROUCH')
                : hud.isSilentWalk
                ? t(locale, 'UI_HUD_STEALTH_WALK')
                : hud.bilgeSenseActive
                ? t(locale, 'UI_HUD_BILGE_SENSE')
                : hud.peekAngle !== 0
                ? `${hud.peekAngle > 0 ? '+' : ''}${hud.peekAngle}°`
                : hud.cameraMode === 'tpp'
                ? t(locale, 'UI_HUD_CAMERA_TPP')
                : t(locale, 'UI_HUD_CAMERA_FPP')}
            </span>
          </div>

          {/* 4 Segmented Ceramic Armor Plate Sockets (Sv 1-4) */}
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono text-[#38bdf8] w-9 tabular-nums">
              {hud.armor}
            </span>
            <div className="flex-1 grid grid-cols-4 gap-1">
              {armorSegments.map((idx) => {
                const segFill = Math.max(
                  0,
                  Math.min(1, (hud.armor - idx * armorPerSeg) / armorPerSeg)
                );
                return (
                  <div key={idx} className="h-1.5 bg-[#1e293b] overflow-hidden">
                    <div
                      className="h-full bg-[#38bdf8]"
                      style={{ width: `${Math.round(segFill * 100)}%` }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Hero HP Readout + Bar */}
          <div className="flex items-baseline gap-2.5">
            <span
              className={`font-mono text-2xl font-bold tabular-nums leading-none ${
                hud.hp <= 30 ? 'text-[#ef4444]' : 'text-white'
              }`}
              data-testid="hud-hp"
            >
              {hud.hp}
            </span>
            <div className="flex-1">
              <div className="h-2 bg-[#1e293b] overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    hud.hp <= 30 ? 'bg-[#ef4444]' : 'bg-[#2dd4bf]'
                  }`}
                  style={{ width: `${Math.round((hud.hp / hud.maxHp) * 100)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono mt-1">
                <span className="text-[#94a3b8]">{t(locale, 'UI_HUD_HP')}</span>
                <span
                  className={
                    hud.abilityState === 'ready'
                      ? 'text-[#2dd4bf] font-semibold'
                      : hud.abilityState === 'active'
                      ? 'text-[#f59e0b] font-semibold'
                      : 'text-[#64748b]'
                  }
                  data-testid="hud-ability"
                >
                  [X]{' '}
                  {hud.abilityState === 'ready'
                    ? t(locale, 'UI_HUD_ABILITY_READY')
                    : hud.abilityState === 'active'
                    ? `${t(locale, 'UI_HUD_ABILITY_ACTIVE')} ${hud.abilityTimer}s`
                    : `${hud.abilityTimer}s`}
                </span>
              </div>
            </div>
          </div>

          {/* Kinetic Flow Momentum & Reflex Focus Overdrive Meter */}
          <div
            className="pt-1.5 border-t border-white/10 space-y-1"
            data-testid="hud-flow-meter"
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums whitespace-nowrap">
              <span
                className={
                  hud.reflexFocusActive
                    ? 'text-[#2dd4bf] font-bold'
                    : hud.reflexFocusReady
                    ? 'text-[#f59e0b] font-bold'
                    : 'text-[#94a3b8]'
                }
              >
                {hud.reflexFocusActive
                  ? `${t(locale, 'UI_HUD_FOCUS_ACTIVE')} · ${hud.reflexFocusTimer ?? 0}s`
                  : hud.reflexFocusReady
                  ? t(locale, 'UI_HUD_FOCUS_READY')
                  : `${t(locale, 'UI_HUD_FLOW_MOMENTUM')} x${hud.flowTier ?? 1}`}
              </span>
              {!hud.reflexFocusActive && !hud.reflexFocusReady && (
                <span className="text-[#2dd4bf]">{hud.flowMomentum ?? 0}%</span>
              )}
            </div>
            <div className="h-1 bg-[#1e293b] overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.reflexFocusActive
                    ? 'bg-[#38bdf8]'
                    : hud.reflexFocusReady
                    ? 'bg-[#f59e0b]'
                    : 'bg-[#2dd4bf]'
                }`}
                style={{
                  width: `${
                    hud.reflexFocusActive
                      ? Math.round(
                          ((hud.reflexFocusTimer ?? 0) /
                            Math.max(0.1, hud.reflexFocusDuration ?? 3.6)) *
                            100
                        )
                      : Math.min(100, hud.flowMomentum ?? 0)
                  }%`,
                }}
              />
            </div>
          </div>
        </div>
        </div>
      </div>
      )}

      {/* ================================================================= */}
      {/* CLUSTER 3: BOTTOM-RIGHT WEAPON, AMMO, UTILITIES & ECONOMY         */}
      {/* ================================================================= */}
      {!touchHudEnabled && (
      <div className="fixed bottom-4 right-4 flex flex-col items-end gap-1.5">
        {/* Contextual Buy Menu [B] or Scorestreak [T] Prompt */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {mode === 'otuken_5v5' && (
            <button
              type="button"
              tabIndex={0}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenBuyMenu();
              }}
              className="tactical-cut-sm px-3 py-1 bg-[#142029]/95 border border-[#f59e0b]/70 text-xs font-mono font-semibold text-[#f59e0b] hover:bg-[#1e2f3d] cursor-pointer tabular-nums"
            >
              {t(locale, 'UI_HUD_BUY_PROMPT')} · {hud.credits} CR
            </button>
          )}
          {hud.scorestreakReady && (
            <div className="px-3 py-1 bg-[#14262b]/95 border border-[#2dd4bf] text-xs font-mono font-bold text-[#2dd4bf]">
              {t(locale, 'UI_HUD_STREAK_READY')} · {t(locale, hud.scorestreakReady)}
            </div>
          )}
        </div>

        <div className="tactical-cut-sm bg-[#080d14]/88 border border-white/[0.14] border-t-[#f59e0b]/45 px-4 py-2.5 min-w-[244px] shadow-[0_6px_22px_rgba(0,0,0,0.45)]">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <div
                className="text-sm font-bold text-white tracking-wide"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {t(locale, weapon.nameKey)}
              </div>
              <div className="flex items-center gap-2 text-[10px] font-mono text-[#94a3b8]">
                <span>[1] [2] [3] · {t(locale, weapon.classKey)}</span>
                {!weapon.isMelee && (
                  <span
                    className="px-1.5 py-0.5 bg-[#142029] border border-[#2dd4bf]/40 text-[9px] font-bold tracking-wider text-[#2dd4bf]"
                    data-testid="hud-fire-mode"
                  >
                    [Z] {hud.fireMode.toUpperCase()}
                  </span>
                )}
                {hud.flashlightOn && (
                  <span
                    className="px-1.5 py-0.5 bg-[#29230f] border border-[#facc15]/60 text-[9px] font-bold tracking-wider text-[#fef08a]"
                    data-testid="hud-flashlight"
                  >
                    [L] {locale === 'tr-TR' ? 'FENER' : 'LIGHT'}
                  </span>
                )}
                {hud.laserOn && !weapon.isMelee && (
                  <span
                    className="px-1.5 py-0.5 bg-[#0a2618] border border-[#22c55e]/70 text-[9px] font-bold tracking-wider text-[#86efac]"
                    data-testid="hud-laser"
                  >
                    [N] {locale === 'tr-TR' ? 'LAZER' : 'LASER'}
                  </span>
                )}
              </div>
            </div>

            {/* Hero Tabular Ammo Readout */}
            <div className="text-right font-mono tabular-nums" data-testid="hud-ammo">
              <span
                className={`text-2xl font-bold leading-none ${
                  !weapon.isMelee && hud.ammo <= Math.ceil(hud.magSize * 0.25)
                    ? 'text-[#f59e0b]'
                    : 'text-white'
                }`}
              >
                {weapon.isMelee ? '∞' : hud.ammo}
              </span>
              {!weapon.isMelee && (
                <span className="text-xs text-[#64748b] ml-1">/ {hud.reserve}</span>
              )}
            </div>
          </div>

          {/* Barrel Thermal Gauge (subtle incandescent line when firing sustained bursts) */}
          {!weapon.isMelee && hud.barrelHeat > 0.04 && (
            <div className="w-full h-1 bg-white/10 mt-1.5 overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `${Math.round(hud.barrelHeat * 100)}%`,
                  background:
                    hud.barrelHeat > 0.65
                      ? 'linear-gradient(90deg, #f59e0b, #ef4444)'
                      : '#f59e0b',
                }}
              />
            </div>
          )}

          {/* Utility Equipment Line (Smoke, Flash, Armor Plate) */}
          <div className="flex items-center justify-between text-[10px] font-mono text-[#cbd5e1] mt-2 pt-1.5 border-t border-white/10 tabular-nums">
            <span>
              {t(locale, 'UI_HUD_SMOKE')}: <strong className="text-[#2dd4bf]">{hud.smokes}</strong>
            </span>
            <span>
              {t(locale, 'UI_HUD_FLASH')}: <strong className="text-[#f59e0b]">{hud.flashes}</strong>
            </span>
            <span>
              {t(locale, 'UI_HUD_PLATE')}: <strong className="text-[#38bdf8]">{hud.plates}</strong>
            </span>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
