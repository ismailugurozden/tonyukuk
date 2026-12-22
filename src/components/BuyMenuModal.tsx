import React, { useState } from 'react';
import { t, type LocaleCode } from '../localization/locales';
import { PRIMARY_WEAPON_IDS, WEAPONS } from '../game/weapons';
import type { GameModeId, RoundPhase, WeaponId } from '../game/types';
import { triggerMobileHaptic, type BuyMenuViewMode } from '../game/mobileControls';

interface BuyMenuModalProps {
  locale: LocaleCode;
  mode: GameModeId;
  roundPhase: RoundPhase;
  credits: number;
  activePrimary: WeaponId;
  armorTier: number;
  armor: number;
  hasDefuseKit: boolean;
  smokes: number;
  flashes: number;
  defaultViewMode?: BuyMenuViewMode;
  hapticsEnabled?: boolean;
  onChangeViewMode?: (mode: BuyMenuViewMode) => void;
  onBuy: (itemId: string) => void;
  onClose: () => void;
}

interface RadialSectorItem {
  id: string;
  title: string;
  shortLabel: string;
  subtitle: string;
  cost: number;
  owned: boolean;
  disabled: boolean;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildAnnularSectorPath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, endDeg);
  const p3 = polarToCartesian(cx, cy, innerR, endDeg);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const BuyMenuModal: React.FC<BuyMenuModalProps> = ({
  locale,
  mode,
  roundPhase,
  credits,
  activePrimary,
  armorTier,
  armor,
  hasDefuseKit,
  smokes,
  flashes,
  defaultViewMode = 'list',
  hapticsEnabled = true,
  onChangeViewMode,
  onBuy,
  onClose,
}) => {
  const isTr = locale === 'tr-TR';
  const [viewMode, setViewMode] = useState<BuyMenuViewMode>(defaultViewMode);
  const [radialRing, setRadialRing] = useState<'weapons' | 'gear'>('weapons');

  const buyLocked = mode === 'otuken_5v5' && roundPhase !== 'buy';

  const weaponItems: RadialSectorItem[] = PRIMARY_WEAPON_IDS.map((id) => {
    const w = WEAPONS[id];
    const owned = activePrimary === id;
    const affordable = credits >= w.cost;
    const name = t(locale, w.nameKey);
    return {
      id,
      title: name,
      shortLabel: name,
      subtitle: `DMG ${w.damage}`,
      cost: w.cost,
      owned,
      disabled: buyLocked || owned || !affordable,
    };
  });

  const gearItems: RadialSectorItem[] = [
    {
      id: 'armor_lv2',
      title: t(locale, 'BUY_ARMOR_LV2'),
      shortLabel: isTr ? 'Sv 2 Zırh' : 'Lv.2 Armor',
      subtitle: '50 AP',
      cost: 650,
      owned: armorTier >= 4 || (armorTier >= 2 && armor >= 50),
      disabled: false,
    },
    {
      id: 'armor_lv4',
      title: t(locale, 'BUY_ARMOR_LV4'),
      shortLabel: isTr ? 'Sv 4 Zırh' : 'Lv.4 Armor',
      subtitle: '100 AP',
      cost: 1000,
      owned: armorTier >= 4 && armor >= 100,
      disabled: false,
    },
    {
      id: 'defuse_kit',
      title: t(locale, 'BUY_DEFUSE_KIT'),
      shortLabel: isTr ? 'İmha Kiti' : 'Defuse Kit',
      subtitle: '3.5s',
      cost: 400,
      owned: hasDefuseKit,
      disabled: false,
    },
    {
      id: 'smoke',
      title: t(locale, 'BUY_SMOKE'),
      shortLabel: isTr ? '3B Sis' : '3D Smoke',
      subtitle: `${smokes}/3`,
      cost: 300,
      owned: smokes >= 3,
      disabled: false,
    },
    {
      id: 'flash',
      title: t(locale, 'BUY_FLASH'),
      shortLabel: isTr ? 'Flaş Bomb.' : 'Flashbang',
      subtitle: `${flashes}/3`,
      cost: 200,
      owned: flashes >= 3,
      disabled: false,
    },
  ].map((item) => ({
    ...item,
    disabled: buyLocked || item.owned || credits < item.cost,
  }));

  const switchViewMode = (next: BuyMenuViewMode) => {
    setViewMode(next);
    onChangeViewMode?.(next);
    triggerMobileHaptic('ui_detent', hapticsEnabled);
  };

  const handleBuyItem = (item: RadialSectorItem) => {
    if (item.disabled) return;
    triggerMobileHaptic('ui_detent', hapticsEnabled);
    onBuy(item.id);
  };

  const activeWheelItems = radialRing === 'weapons' ? weaponItems : gearItems;
  const cx = 200;
  const cy = 200;
  const innerR = 78;
  const outerR = 186;
  const gapDeg = 3.2;
  const stepDeg = 360 / activeWheelItems.length;

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, 'UI_MODAL_BUY_TITLE')}
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-4 overflow-y-auto"
    >
      <div className="tactical-cut w-full max-w-[740px] max-h-[96vh] overflow-y-auto bg-[#0c1219] border border-[#f59e0b]/50 p-3 sm:p-4 lg:p-6 space-y-2.5 sm:space-y-3.5">
        {/* Header with Radial / List switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div>
            <h2
              className="text-base sm:text-lg font-bold tracking-wider text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_MODAL_BUY_TITLE')}
            </h2>
            <p className="text-xs font-mono text-[#f59e0b] tabular-nums mt-0.5">
              {t(locale, 'UI_HUD_CREDITS')}: {credits} CR
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-white/15 bg-[#090e14]">
              <button
                type="button"
                data-testid="buy-mode-radial"
                aria-pressed={viewMode === 'radial'}
                onClick={() => switchViewMode('radial')}
                className={`min-h-[36px] px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                  viewMode === 'radial'
                    ? 'bg-[#13252a] text-[#2dd4bf] font-bold'
                    : 'text-[#94a3b8] hover:text-white'
                }`}
              >
                {isTr ? 'Radyal Çark' : 'Radial Wheel'}
              </button>
              <button
                type="button"
                data-testid="buy-mode-list"
                aria-pressed={viewMode === 'list'}
                onClick={() => switchViewMode('list')}
                className={`min-h-[36px] px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[#13252a] text-[#2dd4bf] font-bold'
                    : 'text-[#94a3b8] hover:text-white'
                }`}
              >
                {isTr ? 'Liste' : 'List'}
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] px-3.5 py-1.5 bg-[#16202b] hover:bg-[#1e2c3b] border border-white/15 text-xs font-mono text-white cursor-pointer"
            >
              {t(locale, 'UI_CTA_CLOSE')} [B]
            </button>
          </div>
        </div>

        {buyLocked && (
          <div
            data-testid="buy-phase-locked"
            className="px-3.5 py-2.5 bg-[#f59e0b]/15 border border-[#f59e0b]/50 text-xs font-mono text-[#fcd34d]"
          >
            {t(locale, 'UI_BUY_PHASE_CLOSED')}
          </div>
        )}

        {viewMode === 'radial' ? (
          /* Phase 3 (IOS-03): 5v5 Neo-Göktürk Radial Buy Wheel */
          <div
            data-testid="radial-buy-wheel"
            className="flex flex-col md:flex-row items-center justify-center gap-4 py-1"
          >
            {/* Ring Switcher */}
            <div className="flex md:flex-col gap-2 w-full md:w-44">
              <button
                type="button"
                data-testid="radial-ring-weapons"
                aria-pressed={radialRing === 'weapons'}
                onClick={() => {
                  setRadialRing('weapons');
                  triggerMobileHaptic('ui_detent', hapticsEnabled);
                }}
                className={`flex-1 min-h-[44px] px-3 py-2 border text-left text-xs font-mono cursor-pointer transition-colors ${
                  radialRing === 'weapons'
                    ? 'bg-[#13252a] border-[#2dd4bf] text-[#2dd4bf] font-bold'
                    : 'bg-[#101720] border-white/15 text-[#94a3b8] hover:text-white'
                }`}
              >
                <div>{t(locale, 'UI_WEAPON_SECTION')}</div>
                <div className="text-[10px] text-[#64748b] mt-0.5">
                  {weaponItems.length} {isTr ? 'Sektör' : 'Sectors'}
                </div>
              </button>
              <button
                type="button"
                data-testid="radial-ring-gear"
                aria-pressed={radialRing === 'gear'}
                onClick={() => {
                  setRadialRing('gear');
                  triggerMobileHaptic('ui_detent', hapticsEnabled);
                }}
                className={`flex-1 min-h-[44px] px-3 py-2 border text-left text-xs font-mono cursor-pointer transition-colors ${
                  radialRing === 'gear'
                    ? 'bg-[#21190b] border-[#f59e0b] text-[#fde68a] font-bold'
                    : 'bg-[#101720] border-white/15 text-[#94a3b8] hover:text-white'
                }`}
              >
                <div>{t(locale, 'UI_HUD_ARMOR')} / {t(locale, 'UI_HUD_SMOKE')}</div>
                <div className="text-[10px] text-[#64748b] mt-0.5">
                  {gearItems.length} {isTr ? 'Sektör' : 'Sectors'}
                </div>
              </button>
              <div className="hidden md:block p-2.5 bg-[#090e15] border border-white/10 text-[10px] font-mono text-[#94a3b8] leading-relaxed">
                {isTr
                  ? 'Dokunmatik satın alma: Çarktaki dilime dokunarak anında donan.'
                  : 'Touch buy: Tap any sector on the wheel to equip immediately.'}
              </div>
            </div>

            {/* Interactive SVG Radial Wheel (sized to fit both 390px landscape & desktop unclipped) */}
            <div className="relative w-[min(260px,64vh)] h-[min(260px,64vh)] lg:w-[320px] lg:h-[320px] shrink-0 select-none">
              <svg
                viewBox="0 0 400 400"
                className="w-full h-full"
                role="group"
                aria-label={isTr ? 'Radyal Satın Alma Çarkı' : 'Radial Buy Wheel'}
              >
                {/* Outer Orkhon accent ring */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={193}
                  fill="none"
                  stroke="rgba(45,212,191,0.22)"
                  strokeWidth="1.5"
                  strokeDasharray="6 6"
                />

                {activeWheelItems.map((item, idx) => {
                  const startDeg = idx * stepDeg + gapDeg / 2;
                  const endDeg = (idx + 1) * stepDeg - gapDeg / 2;
                  const midDeg = (startDeg + endDeg) / 2;
                  const labelPos = polarToCartesian(cx, cy, (innerR + outerR) / 2, midDeg);
                  const pathD = buildAnnularSectorPath(cx, cy, innerR, outerR, startDeg, endDeg);

                  const fillColor = item.owned
                    ? '#132a2e'
                    : !item.disabled
                    ? '#111924'
                    : '#0a0f16';
                  const strokeColor = item.owned
                    ? '#2dd4bf'
                    : !item.disabled
                    ? '#f59e0b'
                    : 'rgba(255,255,255,0.12)';
                  const textColor = item.owned
                    ? '#5eead4'
                    : !item.disabled
                    ? '#f8fafc'
                    : '#64748b';

                  return (
                    <g
                      key={item.id}
                      role="button"
                      tabIndex={item.disabled ? -1 : 0}
                      aria-disabled={item.disabled}
                      aria-label={`${item.title} ${item.owned ? t(locale, 'UI_CTA_OWNED') : `${item.cost} CR`}`}
                      data-testid={`radial-sector-${item.id}`}
                      onClick={() => handleBuyItem(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleBuyItem(item);
                        }
                      }}
                      className={item.disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:opacity-95'}
                    >
                      <path
                        d={pathD}
                        fill={fillColor}
                        stroke={strokeColor}
                        strokeWidth={item.owned ? 2.4 : 1.6}
                      />
                      <text
                        x={labelPos.x}
                        y={labelPos.y - 7}
                        textAnchor="middle"
                        fill={textColor}
                        fontSize="12"
                        fontWeight="700"
                        fontFamily="monospace"
                      >
                        {item.shortLabel}
                      </text>
                      <text
                        x={labelPos.x}
                        y={labelPos.y + 8}
                        textAnchor="middle"
                        fill={item.owned ? '#2dd4bf' : '#f59e0b'}
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="monospace"
                      >
                        {item.owned ? t(locale, 'UI_CTA_OWNED') : `${item.cost} CR`}
                      </text>
                      <text
                        x={labelPos.x}
                        y={labelPos.y + 22}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="9.5"
                        fontFamily="monospace"
                      >
                        {item.subtitle}
                      </text>
                    </g>
                  );
                })}

                {/* Center Credits & Category Hub */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={68}
                  fill="#090e15"
                  stroke="#f59e0b"
                  strokeOpacity="0.65"
                  strokeWidth="2"
                />
                <text
                  x={cx}
                  y={cy - 12}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {t(locale, 'UI_HUD_CREDITS')}
                </text>
                <text
                  x={cx}
                  y={cy + 10}
                  textAnchor="middle"
                  fill="#fde68a"
                  fontSize="20"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  {credits}
                </text>
                <text
                  x={cx}
                  y={cy + 27}
                  textAnchor="middle"
                  fill="#2dd4bf"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  CR · {radialRing === 'weapons' ? (isTr ? 'SİLAH' : 'GUNS') : (isTr ? 'EKİPMAN' : 'GEAR')}
                </text>
              </svg>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Primary Weapons */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#2dd4bf] tracking-wider">
                {t(locale, 'UI_WEAPON_SECTION')}
              </div>
              {weaponItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => handleBuyItem(item)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 border text-left transition-colors ${
                    item.owned
                      ? 'bg-[#13252a] border-[#2dd4bf] text-white cursor-default'
                      : !item.disabled
                      ? 'bg-[#101720] border-white/15 text-white hover:border-[#f59e0b] cursor-pointer'
                      : 'bg-[#0b1017] border-white/5 text-[#64748b] cursor-not-allowed'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                      {item.title}
                    </div>
                    <div className="text-[10px] font-mono text-[#94a3b8]">{item.subtitle}</div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-[#f59e0b]">
                    {item.owned ? t(locale, 'UI_CTA_OWNED') : `${item.cost} CR`}
                  </span>
                </button>
              ))}
            </div>

            {/* Armor, Defuse Kit & Throwables */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#f59e0b] tracking-wider">
                {t(locale, 'UI_HUD_ARMOR')} / {t(locale, 'UI_HUD_SMOKE')}
              </div>
              {gearItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => handleBuyItem(item)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 border text-left transition-colors ${
                    item.owned
                      ? 'bg-[#13252a] border-[#2dd4bf] text-white cursor-default'
                      : !item.disabled
                      ? 'bg-[#101720] border-white/15 text-white hover:border-[#2dd4bf] cursor-pointer'
                      : 'bg-[#0b1017] border-white/5 text-[#64748b] cursor-not-allowed'
                  }`}
                >
                  <span className="text-xs font-medium">
                    {item.title} <span className="text-[10px] text-[#94a3b8]">({item.subtitle})</span>
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[#f59e0b]">
                    {item.owned ? t(locale, 'UI_CTA_OWNED') : `${item.cost} CR`}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
