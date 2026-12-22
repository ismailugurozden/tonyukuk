import React from 'react';
import { t, type LocaleCode } from '../localization/locales';
import type { GamePhase, MatchStatsSnapshot } from '../game/types';
import type { GraphicsQuality, GraphicsSettings } from '../game/engine';
import {
  CROSSHAIR_COLOR_HEX,
  DEFAULT_COMBAT_SETTINGS,
  type CrosshairColorId,
  type CrosshairStyle,
  type PlayerCombatSettings,
} from '../game/playerSettings';
import type { BotDifficultyId } from '../game/botDifficulty';
import {
  computeRankInfo,
  type CareerProfile,
  type MatchXpBreakdown,
} from '../game/careerStats';

interface StatusModalProps {
  phase: GamePhase;
  locale: LocaleCode;
  stats: MatchStatsSnapshot | null;
  graphicsSettings: GraphicsSettings;
  onUpdateGraphics: (partial: Partial<GraphicsSettings>) => void;
  combatSettings?: PlayerCombatSettings;
  onUpdateCombatSettings?: (partial: Partial<PlayerCombatSettings>) => void;
  careerProfile?: CareerProfile;
  lastMatchXp?: MatchXpBreakdown | null;
  onResume: () => void;
  onRestart: () => void;
  onOpenGunsmith: () => void;
  onReturnTitle: () => void;
}

const QUALITY_OPTIONS: Array<{ id: GraphicsQuality; labelKey: 'UI_GFX_ULTRA' | 'UI_GFX_HIGH' | 'UI_GFX_BALANCED' }> = [
  { id: 'ultra', labelKey: 'UI_GFX_ULTRA' },
  { id: 'high', labelKey: 'UI_GFX_HIGH' },
  { id: 'balanced', labelKey: 'UI_GFX_BALANCED' },
];

const SCALE_OPTIONS = [1.0, 0.85, 0.75];
const SENS_OPTIONS = [0.6, 0.8, 1.0, 1.3, 1.6];
const FOV_OPTIONS = [70, 78, 86, 95];
const CROSSHAIR_STYLE_OPTIONS: Array<{
  id: CrosshairStyle;
  labelKey: 'UI_CROSSHAIR_CROSS' | 'UI_CROSSHAIR_DOT' | 'UI_CROSSHAIR_CHEVRON';
}> = [
  { id: 'cross', labelKey: 'UI_CROSSHAIR_CROSS' },
  { id: 'dot', labelKey: 'UI_CROSSHAIR_DOT' },
  { id: 'chevron', labelKey: 'UI_CROSSHAIR_CHEVRON' },
];
const CROSSHAIR_COLORS: CrosshairColorId[] = ['turquoise', 'amber', 'white', 'emerald'];
const DIFF_OPTIONS: Array<{
  id: BotDifficultyId;
  labelKey: 'UI_DIFF_RECRUIT' | 'UI_DIFF_VETERAN' | 'UI_DIFF_ELITE';
}> = [
  { id: 'recruit', labelKey: 'UI_DIFF_RECRUIT' },
  { id: 'veteran', labelKey: 'UI_DIFF_VETERAN' },
  { id: 'elite', labelKey: 'UI_DIFF_ELITE' },
];

export const StatusModal: React.FC<StatusModalProps> = ({
  phase,
  locale,
  stats,
  graphicsSettings,
  onUpdateGraphics,
  combatSettings = DEFAULT_COMBAT_SETTINGS,
  onUpdateCombatSettings,
  careerProfile,
  lastMatchXp,
  onResume,
  onRestart,
  onOpenGunsmith,
  onReturnTitle,
}) => {
  if (phase !== 'paused' && phase !== 'gameover') return null;

  const isVictory = phase === 'gameover' && stats?.victory;
  const accuracy =
    stats && stats.shotsFired > 0
      ? Math.min(100, Math.round((stats.shotsHit / stats.shotsFired) * 100))
      : 0;
  const rankInfo = careerProfile ? computeRankInfo(careerProfile.xp) : null;

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="tactical-cut w-full max-w-[500px] max-h-[90vh] overflow-y-auto bg-[#0c1219] border border-white/20 p-5 space-y-3.5">
        <div className="space-y-1">
          <h2
            className={`text-2xl font-bold tracking-wider ${
              phase === 'paused'
                ? 'text-white'
                : isVictory
                ? 'text-[#2dd4bf]'
                : 'text-[#f59e0b]'
            }`}
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {phase === 'paused'
              ? t(locale, 'UI_MODAL_PAUSED_TITLE')
              : isVictory
              ? t(locale, 'UI_MODAL_VICTORY_TITLE')
              : t(locale, 'UI_MODAL_DEFEAT_TITLE')}
          </h2>
        </div>

        {/* Combat, Controls & Adaptive Music Settings (Paused) */}
        {phase === 'paused' && onUpdateCombatSettings && (
          <div
            className="bg-[#090d13] border border-white/10 p-3 space-y-2.5"
            data-testid="combat-settings-panel"
          >
            <div className="text-[11px] font-mono tracking-wider text-[#f59e0b]">
              {t(locale, 'UI_SETTINGS_COMBAT')}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_SETTINGS_SENS')}</span>
              <div className="flex gap-1">
                {SENS_OPTIONS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onUpdateCombatSettings({ sensitivity: val })}
                    className={`px-2 py-1 text-[11px] font-mono tabular-nums border cursor-pointer ${
                      Math.abs(combatSettings.sensitivity - val) < 0.03
                        ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fde68a]'
                        : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {val.toFixed(1)}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_SETTINGS_FOV')}</span>
              <div className="flex gap-1">
                {FOV_OPTIONS.map((fov) => (
                  <button
                    key={fov}
                    type="button"
                    onClick={() => onUpdateCombatSettings({ baseFov: fov })}
                    className={`px-2 py-1 text-[11px] font-mono tabular-nums border cursor-pointer ${
                      combatSettings.baseFov === fov
                        ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                        : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {fov}°
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_SETTINGS_CROSSHAIR')}</span>
              <div className="flex items-center gap-1.5">
                <div className="flex gap-1">
                  {CROSSHAIR_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateCombatSettings({ crosshairStyle: opt.id })}
                      className={`px-2 py-1 text-[11px] font-mono border cursor-pointer ${
                        combatSettings.crosshairStyle === opt.id
                          ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                          : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {t(locale, opt.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="h-4 w-[1px] bg-white/10" />
                <div className="flex items-center gap-1">
                  {CROSSHAIR_COLORS.map((cid) => (
                    <button
                      key={cid}
                      type="button"
                      aria-label={`Crosshair color ${cid}`}
                      onClick={() => onUpdateCombatSettings({ crosshairColor: cid })}
                      className={`w-5 h-5 border cursor-pointer flex items-center justify-center ${
                        combatSettings.crosshairColor === cid
                          ? 'border-white scale-105'
                          : 'border-white/20 opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: CROSSHAIR_COLOR_HEX[cid] }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_SETTINGS_MUSIC')}</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateCombatSettings({ musicEnabled: true })}
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                    combatSettings.musicEnabled
                      ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                      : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_GFX_ON')}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateCombatSettings({ musicEnabled: false })}
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                    !combatSettings.musicEnabled
                      ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#f59e0b]'
                      : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_GFX_OFF')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_BOT_DIFFICULTY')}</span>
              <div className="flex gap-1">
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
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_ALLIES_LABEL')}</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateCombatSettings({ alliesEnabled: true })}
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                    combatSettings.alliesEnabled
                      ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                      : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_GFX_ON')}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateCombatSettings({ alliesEnabled: false })}
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                    !combatSettings.alliesEnabled
                      ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#f59e0b]'
                      : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_GFX_OFF')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Graphics & Dynamic Render Scale Controls (Paused) */}
        {phase === 'paused' && (
          <div className="bg-[#090d13] border border-white/10 p-3 space-y-2.5">
            <div className="text-[11px] font-mono tracking-wider text-[#2dd4bf]">
              {t(locale, 'UI_GFX_TITLE')}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_GFX_QUALITY')}</span>
              <div className="flex gap-1">
                {QUALITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateGraphics({ quality: opt.id })}
                    className={`px-2 py-1 text-[11px] font-mono border cursor-pointer ${
                      graphicsSettings.quality === opt.id
                        ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                        : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {t(locale, opt.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_GFX_SCALE')}</span>
              <div className="flex gap-1">
                {SCALE_OPTIONS.map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => onUpdateGraphics({ renderScale: sc })}
                    className={`px-2 py-1 text-[11px] font-mono tabular-nums border cursor-pointer ${
                      Math.abs(graphicsSettings.renderScale - sc) < 0.01
                        ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                        : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {Math.round(sc * 100)}%
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#cbd5e1]">{t(locale, 'UI_GFX_VOLUMETRICS')}</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateGraphics({ volumetrics: true })}
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                    graphicsSettings.volumetrics
                      ? 'bg-[#2dd4bf]/20 border-[#2dd4bf] text-[#2dd4bf]'
                      : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_GFX_ON')}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateGraphics({ volumetrics: false })}
                  className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                    !graphicsSettings.volumetrics
                      ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#f59e0b]'
                      : 'bg-[#111822] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t(locale, 'UI_GFX_OFF')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* End-of-Run Frozen Stats Snapshot + Career Mastery Rank XP */}
        {phase === 'gameover' && stats && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5 bg-[#090d13] border border-white/10 p-3.5 font-mono tabular-nums">
              <div>
                <div className="text-[10px] text-[#94a3b8]">{t(locale, 'UI_STAT_ELIMS')}</div>
                <div className="text-xl font-bold text-white">{stats.eliminations}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#94a3b8]">{t(locale, 'UI_STAT_HEADSHOTS')}</div>
                <div className="text-xl font-bold text-[#f59e0b]">{stats.headshots}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#94a3b8]">{t(locale, 'UI_STAT_ACCURACY')}</div>
                <div className="text-xl font-bold text-[#2dd4bf]">{accuracy}%</div>
              </div>
              <div>
                <div className="text-[10px] text-[#94a3b8]">{t(locale, 'UI_STAT_DAMAGE')}</div>
                <div className="text-base font-semibold text-[#e2e8f0]">{stats.damageDealt}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#94a3b8]">{t(locale, 'UI_STAT_ROUNDS')}</div>
                <div className="text-base font-semibold text-[#e2e8f0]">
                  {stats.playerRounds} : {stats.enemyRounds}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#94a3b8]">{t(locale, 'UI_STAT_SURVIVED')}</div>
                <div className="text-base font-semibold text-[#e2e8f0]">{stats.elapsedSec}s</div>
              </div>
            </div>

            {rankInfo && lastMatchXp && (
              <div
                className="bg-[#090d13] border border-[#2dd4bf]/30 p-3.5 space-y-2 font-mono tabular-nums"
                data-testid="career-xp-summary"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-[#94a3b8]">{t(locale, 'UI_CAREER_RANK')}</span>
                    <span className="font-bold text-[#2dd4bf]">
                      LV.{rankInfo.level} ·{' '}
                      {locale === 'tr-TR' ? rankInfo.titleTr : rankInfo.titleEn}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {lastMatchXp.newBestScore && (
                      <span className="px-1.5 py-0.5 bg-[#f59e0b]/20 border border-[#f59e0b] text-[10px] font-bold text-[#fde68a]">
                        {t(locale, 'UI_CAREER_NEW_BEST')}
                      </span>
                    )}
                    <span className="text-[#f59e0b] font-bold">
                      +{lastMatchXp.totalXp} XP
                    </span>
                  </div>
                </div>
                <div className="h-1.5 bg-[#1e293b] overflow-hidden">
                  <div
                    className="h-full bg-[#2dd4bf]"
                    style={{ width: `${Math.round(rankInfo.progressRatio * 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#94a3b8]">
                  <span>
                    {t(locale, 'UI_CAREER_XP_GAINED')}: +{lastMatchXp.elimXp} / +{lastMatchXp.headshotXp} / +{lastMatchXp.victoryXp}
                  </span>
                  <span>
                    {rankInfo.currentXp}
                    {rankInfo.nextRankXp ? ` / ${rankInfo.nextRankXp} XP` : ' XP MAX'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2">
          {phase === 'paused' ? (
            <>
              <button
                type="button"
                onClick={onResume}
                className="tactical-cut w-full py-2.5 bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] font-bold tracking-wider text-sm cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {t(locale, 'UI_CTA_RESUME')}
              </button>
              <button
                type="button"
                onClick={onOpenGunsmith}
                className="tactical-cut-sm w-full py-2 bg-[#131a23] hover:bg-[#1b2430] border border-[#f59e0b]/60 text-[#f59e0b] font-semibold text-sm cursor-pointer"
              >
                {t(locale, 'UI_CTA_GUNSMITH')}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onRestart}
                  className="py-2 bg-[#131a23] hover:bg-[#1c2633] border border-white/15 text-xs font-mono text-white cursor-pointer"
                >
                  {t(locale, 'UI_CTA_RESTART')}
                </button>
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="py-2 bg-[#131a23] hover:bg-[#1c2633] border border-white/15 text-xs font-mono text-[#cbd5e1] cursor-pointer"
                >
                  {t(locale, 'UI_CTA_TITLE')}
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                data-start="true"
                onClick={onRestart}
                className="tactical-cut w-full py-3 bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] font-bold tracking-wider text-sm cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {t(locale, 'UI_CTA_PLAY_AGAIN')}
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="py-2.5 bg-[#131a23] hover:bg-[#1c2633] border border-white/15 text-xs font-mono text-[#cbd5e1] cursor-pointer"
              >
                {t(locale, 'UI_CTA_TITLE')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
