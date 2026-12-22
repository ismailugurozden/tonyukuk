import React from 'react';
import { t, type LocaleCode } from '../localization/locales';
import { GAME_MODE_LIST } from '../game/rules';
import { OPERATOR_LIST, OPERATORS } from '../game/operators';
import { PRIMARY_WEAPON_IDS, WEAPONS } from '../game/weapons';
import { computeRankInfo, type CareerProfile } from '../game/careerStats';
import { DEFAULT_COMBAT_SETTINGS, type PlayerCombatSettings } from '../game/playerSettings';
import type { BotDifficultyId } from '../game/botDifficulty';
import type { GameModeId, OperatorId, WeaponId } from '../game/types';

import { computeRankedLeague } from '../game/rankedLeague';
import { PWAInstallButton } from './PWAInstallButton';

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
  onOpenQuickMatch?: () => void;
  onOpenLeaderboard?: () => void;
  onOpenMobilePlan?: () => void;
  touchHudEnabled?: boolean;
  onToggleTouchHud?: () => void;
  cloudUser?: { uid: string; displayName: string | null } | null;
  authBusy?: boolean;
  onSignInCloud?: () => void;
  muted: boolean;
  onToggleMute: () => void;
  careerProfile?: CareerProfile;
  combatSettings?: PlayerCombatSettings;
  onUpdateCombatSettings?: (partial: Partial<PlayerCombatSettings>) => void;
}

const DIFF_OPTIONS: Array<{
  id: BotDifficultyId;
  labelKey: 'UI_DIFF_RECRUIT' | 'UI_DIFF_VETERAN' | 'UI_DIFF_ELITE';
}> = [
  { id: 'recruit', labelKey: 'UI_DIFF_RECRUIT' },
  { id: 'veteran', labelKey: 'UI_DIFF_VETERAN' },
  { id: 'elite', labelKey: 'UI_DIFF_ELITE' },
];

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
  onOpenQuickMatch,
  onOpenLeaderboard,
  onOpenMobilePlan,
  touchHudEnabled = false,
  onToggleTouchHud,
  cloudUser = null,
  authBusy = false,
  onSignInCloud,
  muted,
  onToggleMute,
  careerProfile,
  combatSettings = DEFAULT_COMBAT_SETTINGS,
  onUpdateCombatSettings,
}) => {
  const activeOp = OPERATORS[selectedOperator];
  const activeModeObj = GAME_MODE_LIST.find((m) => m.id === selectedMode) ?? GAME_MODE_LIST[0];
  const rankInfo = careerProfile ? computeRankInfo(careerProfile.xp) : null;
  const leagueInfo = careerProfile ? computeRankedLeague(careerProfile.rankedPoints ?? 1000) : null;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between">
      {/* Mobile full-width atmospheric scrim for crisp edge-to-edge readability */}
      <div className="absolute inset-0 md:hidden bg-[#070a0e]/82 pointer-events-none" />
      {/* Desktop left-third calm atmospheric gradient scrim so title & controls stay crisp over live 3D arena */}
      <div
        className="hidden md:block absolute inset-y-0 left-0 w-[56%] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(6,10,15,0.92) 0%, rgba(6,10,15,0.80) 56%, rgba(6,10,15,0.28) 82%, rgba(6,10,15,0.0) 100%)',
        }}
      />

      {/* Top Utility Strip (Ranked League / Leaderboard, Optional Cloud Account, Language & Audio) */}
      <div className="relative z-10 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 px-3 sm:px-6 pt-3 sm:pt-5 pb-1 shrink-0 pointer-events-auto">
        {rankInfo && leagueInfo && (
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="tactical-cut-sm px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-mono tracking-wider bg-[#10161e]/90 border border-[#f59e0b]/45 text-[#fde68a] hover:bg-[#19222e] transition-colors cursor-pointer whitespace-nowrap tabular-nums"
            data-testid="title-career-rank"
          >
            <span className="text-[#f59e0b] font-bold">LV.{rankInfo.level}</span>
            <span className="text-[#64748b] mx-1.5">·</span>
            <span style={{ color: leagueInfo.tier.colorHex }}>
              {locale === 'tr-TR' ? leagueInfo.tier.nameTr : leagueInfo.tier.nameEn}
            </span>
            <span className="text-[#64748b] mx-1.5">·</span>
            <span className="text-white">{leagueInfo.rp} RP</span>
          </button>
        )}
        {onSignInCloud && (
          <button
            type="button"
            disabled={authBusy}
            onClick={cloudUser ? onOpenLeaderboard : onSignInCloud}
            data-testid="title-cloud-account-btn"
            className={`tactical-cut-sm px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-mono font-semibold tracking-wider border transition-colors cursor-pointer whitespace-nowrap ${
              cloudUser
                ? 'bg-[#13252a]/90 border-[#2dd4bf]/60 text-[#2dd4bf]'
                : 'bg-[#10161e]/90 border-white/20 text-[#e2e8f0] hover:border-[#2dd4bf]/60 hover:text-white'
            }`}
          >
            {cloudUser
              ? `${t(locale, 'UI_CLOUD_SYNCED')} · ${(cloudUser.displayName ?? 'FEDAI').split(' ')[0]}`
              : authBusy
              ? '...'
              : t(locale, 'UI_CLOUD_ACCOUNT')}
          </button>
        )}
        {onOpenMobilePlan && (
          <button
            type="button"
            onClick={onOpenMobilePlan}
            data-testid="title-mobile-plan-btn"
            className="tactical-cut-sm px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-mono font-semibold tracking-wider bg-[#13252a]/92 border border-[#2dd4bf]/60 text-[#2dd4bf] hover:bg-[#1a343b] transition-colors cursor-pointer whitespace-nowrap"
          >
            {t(locale, 'UI_CTA_MOBILE_PLAN')}
          </button>
        )}
        <PWAInstallButton locale={locale} />
        <button
          type="button"
          onClick={onToggleLocale}
          aria-label="Switch Language"
          className="tactical-cut-sm px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-mono font-semibold tracking-wider bg-[#10161e]/90 border border-[#2dd4bf]/35 text-[#2dd4bf] hover:bg-[#18222e] transition-colors cursor-pointer whitespace-nowrap"
        >
          {locale === 'tr-TR' ? 'TR / EN' : 'EN / TR'}
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? t(locale, 'UI_HUD_UNMUTE') : t(locale, 'UI_HUD_MUTE')}
          className="tactical-cut-sm px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-mono font-semibold bg-[#10161e]/90 border border-white/15 text-[#cbd5e1] hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap"
        >
          {muted ? t(locale, 'UI_HUD_UNMUTE') : t(locale, 'UI_HUD_MUTE')}
        </button>
      </div>

      {/* Main Asymmetric Left Command Column */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col px-4 sm:px-6 md:px-12 pt-3 pb-6 sm:py-4 overflow-y-auto pointer-events-auto">
        <div className="w-full max-w-[476px] my-auto space-y-3 sm:space-y-3.5">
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
                    className={`tactical-cut-sm text-left px-3 py-2 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0f262b]/90 border-[#2dd4bf] text-white shadow-[inset_2px_0_0_#2dd4bf]'
                        : 'bg-[#080e15]/74 border-white/[0.11] text-[#cbd5e1] hover:border-white/25 hover:bg-[#0d1520]/84'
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
                    className={`tactical-cut-sm px-2 py-1.5 text-center border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1c1812]/90 border-[#f59e0b] text-white shadow-[inset_0_-2px_0_#f59e0b]'
                        : 'bg-[#080e15]/74 border-white/[0.11] text-[#94a3b8] hover:text-white hover:border-white/25'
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
            <div className="bg-[#080e15]/78 border-l-2 border-[#2dd4bf]/70 border-y border-r border-y-white/[0.08] border-r-white/[0.08] px-3 py-2 text-xs space-y-1">
              <div className="flex items-baseline gap-2.5 text-[#e2e8f0]">
                <span className="w-6 shrink-0 font-mono text-[#2dd4bf] font-semibold">[X]</span>
                <span>{t(locale, activeOp.activeKey)}</span>
              </div>
              <div className="flex items-baseline gap-2.5 text-[#94a3b8]">
                <span className="w-6 shrink-0 font-mono text-[#f59e0b] font-semibold text-center">P</span>
                <span>{t(locale, activeOp.passiveKey)}</span>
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

          {/* Compact Bot Difficulty & Allied Fireteam Row */}
          {onUpdateCombatSettings && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 bg-[#080e15]/76 border border-white/[0.11] px-3 py-2"
              data-testid="title-bot-controls"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold tracking-wider text-[#cbd5e1] mr-1">
                  {t(locale, 'UI_BOT_DIFFICULTY')}
                </span>
                {DIFF_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateCombatSettings({ botDifficulty: opt.id })}
                    className={`px-2 py-1 text-[11px] font-mono border cursor-pointer ${
                      combatSettings.botDifficulty === opt.id
                        ? opt.id === 'elite'
                          ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fde68a]'
                          : 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                        : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {t(locale, opt.labelKey)}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCombatSettings({ alliesEnabled: !combatSettings.alliesEnabled })
                  }
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer whitespace-nowrap ${
                    combatSettings.alliesEnabled
                      ? 'bg-[#2dd4bf]/15 border-[#2dd4bf]/70 text-[#2dd4bf]'
                      : 'bg-[#111822] border-white/15 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_ALLIES_LABEL')}:{' '}
                  {combatSettings.alliesEnabled ? t(locale, 'UI_GFX_ON') : t(locale, 'UI_GFX_OFF')}
                </button>
                {onToggleTouchHud && (
                  <button
                    type="button"
                    data-testid="title-touch-hud-toggle"
                    onClick={onToggleTouchHud}
                    className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer whitespace-nowrap ${
                      touchHudEnabled
                        ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fde68a]'
                        : 'bg-[#111822] border-white/15 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {locale === 'tr-TR' ? 'Dokunmatik' : 'Touch'}:{' '}
                    {touchHudEnabled ? t(locale, 'UI_GFX_ON') : t(locale, 'UI_GFX_OFF')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Primary Deploy CTA + Online Quick Match + Gunsmith */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={onDeploy}
              className="tactical-cut flex-1 min-w-[165px] py-3.5 px-5 bg-[#2dd4bf] hover:bg-[#5eead4] text-[#051014] font-bold tracking-[0.09em] text-sm md:text-base transition-colors cursor-pointer whitespace-nowrap shadow-[0_0_24px_rgba(45,212,191,0.28)]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_CTA_DEPLOY')}
            </button>
            {onOpenQuickMatch && (
              <button
                type="button"
                data-testid="title-quickmatch-btn"
                onClick={onOpenQuickMatch}
                className="tactical-cut py-3.5 px-4 bg-[#0d2026]/88 hover:bg-[#16343c] border border-[#2dd4bf]/70 text-[#5eead4] font-semibold tracking-wide text-sm transition-colors cursor-pointer whitespace-nowrap"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {t(locale, 'UI_CTA_QUICKMATCH')}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenGunsmith}
              className="tactical-cut py-3.5 px-4 bg-[#0d141d]/88 hover:bg-[#1a2432] border border-[#f59e0b]/65 text-[#fbbf24] font-semibold tracking-wide text-sm transition-colors cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_CTA_GUNSMITH')}
            </button>
          </div>
        </div>
      </div>

      {/* Single Flat Borderless Control-Hint Line at Bottom Safe Margin (desktop/tablet) */}
      <div
        className="hidden sm:block relative z-10 px-6 md:px-12 pb-3.5 pt-7 shrink-0 text-center md:text-left"
        style={{
          background:
            'linear-gradient(0deg, rgba(4,7,11,0.94) 0%, rgba(4,7,11,0.68) 58%, rgba(4,7,11,0.0) 100%)',
        }}
      >
        <p className="text-[11px] font-mono text-[#e2e8f0]/95 tracking-[0.02em] hud-text-shadow truncate">
          {t(locale, 'UI_CONTROL_HINTS')}
        </p>
      </div>
    </div>
  );
};
