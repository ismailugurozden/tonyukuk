import React from 'react';
import { t, type LocaleCode } from '../localization/locales';
import { GAME_MODE_LIST } from '../game/rules';
import { OPERATOR_LIST, OPERATORS } from '../game/operators';
import { PRIMARY_WEAPON_IDS, WEAPONS } from '../game/weapons';
import type { GameModeId, OperatorId, WeaponId } from '../game/types';

interface TitleOverlayProps {
  locale: LocaleCode;
  onToggleLocale: () => void;
  selectedMode: GameModeId;
  onSelectMode: (mode: GameModeId) => void;
  selectedOperator: OperatorId;
  onSelectOperator: (op: OperatorId) => void;
  selectedWeapon: WeaponId;
  onSelectWeapon: (wpn: WeaponId) => void;
  onDeploy: () => void;
  onOpenGunsmith: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  locale,
  onToggleLocale,
  selectedMode,
  onSelectMode,
  selectedOperator,
  onSelectOperator,
  selectedWeapon,
  onSelectWeapon,
  onDeploy,
  onOpenGunsmith,
  muted,
  onToggleMute,
}) => {
  const activeOp = OPERATORS[selectedOperator];
  const activeModeObj = GAME_MODE_LIST.find((m) => m.id === selectedMode) ?? GAME_MODE_LIST[0];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between">
      {/* Left-third calm atmospheric gradient scrim so title & controls stay crisp over live 3D arena */}
      <div
        className="absolute inset-y-0 left-0 w-full md:w-[54%] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(7,10,14,0.92) 0%, rgba(7,10,14,0.78) 62%, rgba(7,10,14,0.0) 100%)',
        }}
      />

      {/* Top Utility Strip (Language & Audio only — no website navbar!) */}
      <div className="relative z-10 flex items-center justify-end gap-2 px-6 pt-5 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleLocale}
          aria-label="Switch Language"
          className="tactical-cut-sm px-3.5 py-2 text-xs font-mono font-semibold tracking-wider bg-[#10161e]/90 border border-[#2dd4bf]/35 text-[#2dd4bf] hover:bg-[#18222e] transition-colors cursor-pointer whitespace-nowrap"
        >
          {locale === 'tr-TR' ? 'TR / EN' : 'EN / TR'}
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? t(locale, 'UI_HUD_UNMUTE') : t(locale, 'UI_HUD_MUTE')}
          className="tactical-cut-sm px-3 py-2 text-xs font-mono font-semibold bg-[#10161e]/90 border border-white/15 text-[#cbd5e1] hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap"
        >
          {muted ? t(locale, 'UI_HUD_UNMUTE') : t(locale, 'UI_HUD_MUTE')}
        </button>
      </div>

      {/* Main Asymmetric Left Command Column */}
      <div className="relative z-10 flex-1 flex items-center px-6 md:px-12 py-2 overflow-y-auto">
        <div className="w-full max-w-[490px] pointer-events-auto space-y-5">
          {/* Bespoke Inline SVG Neo-Göktürk Crest + Title Lockup */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-3.5">
              <svg
                viewBox="0 0 56 56"
                className="w-12 h-12 shrink-0"
                aria-hidden="true"
              >
                <polygon
                  points="28,2 52,14 48,42 28,54 8,42 4,14"
                  fill="#0D141C"
                  stroke="#F59E0B"
                  strokeWidth="2.2"
                />
                <polygon
                  points="28,8 45,17 42,38 28,47 14,38 11,17"
                  fill="none"
                  stroke="#2DD4BF"
                  strokeWidth="1.2"
                  strokeOpacity="0.65"
                />
                {/* Stylized Geometric Orkhon Runic Spear & Wolf Crest */}
                <path
                  d="M28 12 L34 22 L28 19 L22 22 Z M28 19 L28 43 M20 29 L28 24 L36 29 M22 36 L28 32 L34 36"
                  fill="none"
                  stroke="#2DD4BF"
                  strokeWidth="2.4"
                  strokeLinecap="square"
                />
                <circle cx="28" cy="24" r="2.2" fill="#F59E0B" />
              </svg>
              <div>
                <h1
                  className="font-bold tracking-wide text-white leading-[1.06] hud-text-shadow"
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 'clamp(1.75rem, 3vw, 2.55rem)',
                  }}
                >
                  {t(locale, 'GAME_TITLE')}
                </h1>
                <p className="text-xs md:text-sm text-[#94a3b8] mt-0.5">
                  {t(locale, 'GAME_SUBTITLE')}
                </p>
              </div>
            </div>
          </div>

          {/* 4 Game Modes & Arenas Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#94a3b8]">
              <span className="font-semibold tracking-wider text-[#cbd5e1]">
                {t(locale, 'UI_MODE_SECTION')}
              </span>
              <span className="font-mono text-[#2dd4bf]">
                {t(locale, activeModeObj.mapNameKey)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {GAME_MODE_LIST.map((m) => {
                const active = m.id === selectedMode;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMode(m.id)}
                    className={`tactical-cut-sm text-left px-3 py-2.5 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#13252a]/95 border-[#2dd4bf] text-white'
                        : 'bg-[#0e141c]/88 border-white/10 text-[#cbd5e1] hover:border-white/25'
                    }`}
                  >
                    <div
                      className="text-xs font-bold leading-tight truncate"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {t(locale, m.nameKey)}
                    </div>
                    <div className="text-[11px] text-[#94a3b8] mt-0.5 truncate">
                      {t(locale, m.mapNameKey)}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#94a3b8] leading-relaxed">
              {t(locale, activeModeObj.descKey)}
            </p>
          </div>

          {/* 6 Specialist Operators Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold tracking-wider text-[#cbd5e1]">
                {t(locale, 'UI_OPERATOR_SECTION')}
              </span>
              <span className="text-[#f59e0b] font-medium">
                {t(locale, activeOp.nameKey)} · {t(locale, activeOp.callsignKey)} · {t(locale, activeOp.roleKey)}
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {OPERATOR_LIST.map((op) => {
                const active = op.id === selectedOperator;
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => onSelectOperator(op.id)}
                    className={`tactical-cut-sm px-2 py-2 text-center border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1a1f28]/95 border-[#f59e0b] text-white'
                        : 'bg-[#0e141c]/88 border-white/10 text-[#94a3b8] hover:text-white hover:border-white/25'
                    }`}
                  >
                    <div
                      className="text-xs font-bold truncate"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {t(locale, op.nameKey)}
                    </div>
                    <div className="text-[10px] opacity-75 truncate">
                      {t(locale, op.roleKey)}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="bg-[#0d131a]/90 border border-white/10 px-3 py-2 text-xs space-y-1">
              <div className="text-[#e2e8f0]">
                <span className="font-mono text-[#2dd4bf] mr-1.5">[X]</span>
                {t(locale, activeOp.activeKey)}
              </div>
              <div className="text-[#94a3b8]">
                <span className="font-mono text-[#f59e0b] mr-1.5">P</span>
                {t(locale, activeOp.passiveKey)}
              </div>
            </div>
          </div>

          {/* Primary Weapon Quick Strip */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold tracking-wider text-[#cbd5e1]">
                {t(locale, 'UI_WEAPON_SECTION')}
              </span>
              <span className="font-mono text-[#94a3b8]">
                {t(locale, WEAPONS[selectedWeapon].classKey)}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRIMARY_WEAPON_IDS.map((wId) => {
                const active = wId === selectedWeapon;
                return (
                  <button
                    key={wId}
                    type="button"
                    onClick={() => onSelectWeapon(wId)}
                    className={`px-2.5 py-1.5 text-xs font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#13252a] border-[#2dd4bf] text-white'
                        : 'bg-[#0e141c]/88 border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {t(locale, WEAPONS[wId].nameKey)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Deploy CTA + Gunsmith CTA (<= 2 actions) */}
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={onDeploy}
              className="tactical-cut flex-1 py-3.5 px-6 bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] font-bold tracking-wider text-sm md:text-base transition-colors cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_CTA_DEPLOY')}
            </button>
            <button
              type="button"
              onClick={onOpenGunsmith}
              className="tactical-cut py-3.5 px-5 bg-[#131a23]/95 hover:bg-[#1c2633] border border-[#f59e0b]/60 text-[#f59e0b] font-semibold tracking-wide text-sm transition-colors cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_CTA_GUNSMITH')}
            </button>
          </div>
        </div>
      </div>

      {/* Single Flat Borderless Control-Hint Line at Bottom Safe Margin */}
      <div className="relative z-10 px-6 pb-4 pt-6 bg-gradient-to-t from-black/75 via-black/35 to-transparent text-center md:text-left">
        <p className="text-[11px] font-mono text-[#cbd5e1] hud-text-shadow truncate">
          {t(locale, 'UI_CONTROL_HINTS')}
        </p>
      </div>
    </div>
  );
};
