import React from 'react';
import { t, type LocaleCode, type LocalizationKey } from '../localization/locales';
import {
  ATTACHMENTS_BY_SLOT,
  PRIMARY_WEAPON_IDS,
  WEAPONS,
  computeWeaponStats,
} from '../game/weapons';
import type { AttachmentSlot, WeaponId, WeaponLoadout } from '../game/types';

interface GunsmithModalProps {
  locale: LocaleCode;
  weaponId: WeaponId;
  loadouts: Record<WeaponId, WeaponLoadout>;
  onSelectWeapon: (id: WeaponId) => void;
  onUpdateLoadout: (weaponId: WeaponId, next: WeaponLoadout) => void;
  onClose: () => void;
}

const SLOTS: Array<{ key: AttachmentSlot; labelKey: LocalizationKey }> = [
  { key: 'muzzle', labelKey: 'UI_GUNSMITH_SLOT_MUZZLE' },
  { key: 'optic', labelKey: 'UI_GUNSMITH_SLOT_OPTIC' },
  { key: 'stock', labelKey: 'UI_GUNSMITH_SLOT_STOCK' },
  { key: 'magazine', labelKey: 'UI_GUNSMITH_SLOT_MAGAZINE' },
  { key: 'underbarrel', labelKey: 'UI_GUNSMITH_SLOT_UNDERBARREL' },
];

export const GunsmithModal: React.FC<GunsmithModalProps> = ({
  locale,
  weaponId,
  loadouts,
  onSelectWeapon,
  onUpdateLoadout,
  onClose,
}) => {
  const activeWeaponId: WeaponId = PRIMARY_WEAPON_IDS.includes(weaponId) ? weaponId : 'mpt76x';
  const currentLoadout = loadouts[activeWeaponId];
  const baseLoadout: WeaponLoadout = {
    muzzle: 'muz_none',
    optic: 'opt_none',
    stock: 'stk_none',
    magazine: 'mag_none',
    underbarrel: 'und_none',
  };

  const baseStats = computeWeaponStats(activeWeaponId, baseLoadout);
  const stats = computeWeaponStats(activeWeaponId, currentLoadout);

  const statRows = [
    {
      label: t(locale, 'UI_GUNSMITH_STAT_DMG'),
      val: stats.damage,
      base: baseStats.damage,
      max: 110,
      unit: '',
    },
    {
      label: t(locale, 'UI_GUNSMITH_STAT_RPM'),
      val: stats.rpm,
      base: baseStats.rpm,
      max: 950,
      unit: '',
    },
    {
      label: t(locale, 'UI_GUNSMITH_STAT_RECOIL'),
      val: stats.recoilControl,
      base: baseStats.recoilControl,
      max: 100,
      unit: '',
    },
    {
      label: t(locale, 'UI_GUNSMITH_STAT_VELOCITY'),
      val: stats.muzzleVelocity,
      base: baseStats.muzzleVelocity,
      max: 1200,
      unit: ' m/s',
    },
    {
      label: t(locale, 'UI_GUNSMITH_STAT_ADS'),
      val: Math.round(stats.adsTime * 1000),
      base: Math.round(baseStats.adsTime * 1000),
      max: 420,
      unit: ' ms',
      lowerIsBetter: true,
    },
    {
      label: t(locale, 'UI_GUNSMITH_STAT_STEALTH'),
      val: stats.stealth,
      base: baseStats.stealth,
      max: 100,
      unit: '',
    },
  ];

  const handleEquip = (slot: AttachmentSlot, attachmentId: string) => {
    onUpdateLoadout(activeWeaponId, {
      ...currentLoadout,
      [slot]: attachmentId,
    });
  };

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label="Gunsmith"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="tactical-cut w-full max-w-[940px] max-h-[90vh] overflow-y-auto bg-[#0c1219] border border-[#2dd4bf]/40 p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2
              className="text-xl font-bold tracking-wider text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_GUNSMITH_TITLE')}
            </h2>
            <p className="text-xs text-[#94a3b8] mt-0.5">
              {t(locale, WEAPONS[activeWeaponId].nameKey)} · {t(locale, WEAPONS[activeWeaponId].classKey)} · {stats.magSize} / {WEAPONS[activeWeaponId].reserveMax}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tactical-cut-sm px-4 py-2 bg-[#16202b] hover:bg-[#1e2c3b] border border-white/15 text-xs font-mono text-white cursor-pointer whitespace-nowrap"
          >
            {t(locale, 'UI_CTA_CLOSE')}
          </button>
        </div>

        {/* Weapon Selector Tabs */}
        <div className="flex flex-wrap gap-2">
          {PRIMARY_WEAPON_IDS.map((id) => {
            const active = id === activeWeaponId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectWeapon(id)}
                className={`px-3.5 py-2 text-xs font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#13252a] border-[#2dd4bf] text-[#2dd4bf] font-bold'
                    : 'bg-[#10161f] border-white/10 text-[#94a3b8] hover:text-white'
                }`}
              >
                {t(locale, WEAPONS[id].nameKey)}
              </button>
            );
          })}
        </div>

        {/* Blueprint Silhouette + Live Trade-off Ballistic Stats */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center bg-[#090d13] border border-white/10 p-4">
          <div className="md:col-span-7 flex flex-col items-center justify-center py-2">
            {/* Live Interactive SVG Weapon Blueprint tailored to each firearm class */}
            {(() => {
              const isSmg = activeWeaponId === 'kirgiz9';
              const isSniper = activeWeaponId === 'bora338';
              const isShotgun = activeWeaponId === 'turan12';
              const isAk = activeWeaponId === 'ak38';
              const muzzleX = isSniper ? 396 : isShotgun ? 386 : isSmg ? 320 : 382;
              const receiverW = isSmg ? 116 : isSniper ? 148 : 142;
              const handguardX = 108 + receiverW;
              const handguardW = isSmg ? 56 : isSniper ? 86 : isShotgun ? 94 : 88;
              const barrelX = handguardX + handguardW;
              const barrelW = Math.max(24, muzzleX - barrelX);

              return (
                <svg viewBox="0 0 460 150" className="w-full max-w-[440px] h-auto" aria-hidden="true">
                  {/* Stock Socket */}
                  <polygon
                    points={
                      currentLoadout.stock === 'stk_heavy'
                        ? '22,50 108,50 108,82 22,98'
                        : currentLoadout.stock === 'stk_folding'
                        ? '48,56 108,56 108,73 48,73'
                        : isSniper
                        ? '18,50 108,52 108,80 22,96'
                        : isSmg
                        ? '50,55 108,55 108,74 50,80'
                        : '32,54 108,54 108,78 32,88'
                    }
                    fill={isAk ? '#452b17' : '#1a222c'}
                    stroke={isAk ? '#a16207' : '#475569'}
                    strokeWidth="2"
                  />
                  {isSniper && (
                    <rect x="40" y="42" width="40" height="10" rx="2" fill="#0f172a" stroke="#2dd4bf" strokeWidth="1.5" />
                  )}

                  {/* Main Receiver */}
                  <rect
                    x="108"
                    y="48"
                    width={receiverW}
                    height={isSmg ? 32 : 36}
                    fill="#222b36"
                    stroke="#64748b"
                    strokeWidth="2"
                  />
                  <line
                    x1="118"
                    y1="62"
                    x2={108 + receiverW - 10}
                    y2="62"
                    stroke={isAk || isShotgun ? '#f59e0b' : '#2dd4bf'}
                    strokeWidth="2.5"
                  />
                  {isSniper && (
                    <circle cx="152" cy="64" r="5" fill="#94a3b8" stroke="#0f172a" strokeWidth="1.5" />
                  )}

                  {/* Pistol Grip */}
                  <polygon
                    points={
                      isShotgun
                        ? '114,82 146,82 126,112 102,106'
                        : '130,84 152,84 140,124 118,124'
                    }
                    fill={isAk ? '#452b17' : '#141a22'}
                    stroke="#475569"
                    strokeWidth="2"
                  />

                  {/* Handguard / Pump Forend */}
                  <rect
                    x={handguardX}
                    y={isShotgun ? 58 : 52}
                    width={handguardW}
                    height={isSmg ? 22 : isShotgun ? 24 : 26}
                    fill={isAk ? '#5c381c' : '#161d26'}
                    stroke={isAk ? '#b45309' : '#475569'}
                    strokeWidth="2"
                  />

                  {/* Barrel (+ Under-tube for Turan-12 Shotgun, Bipod for Bora-338 Sniper) */}
                  <rect
                    x={barrelX}
                    y={isShotgun ? 54 : 59}
                    width={barrelW}
                    height={isShotgun ? 11 : isSniper ? 8 : 10}
                    fill="#475569"
                  />
                  {isShotgun && (
                    <rect
                      x={handguardX + 8}
                      y="68"
                      width={handguardW + barrelW - 16}
                      height="9"
                      fill="#334155"
                      stroke="#64748b"
                      strokeWidth="1.2"
                    />
                  )}
                  {isSniper && (
                    <g stroke="#64748b" strokeWidth="2.5">
                      <line x1={handguardX + 64} y1="78" x2={handguardX + 84} y2="112" />
                      <line x1={handguardX + 58} y1="78" x2={handguardX + 46} y2="112" />
                    </g>
                  )}

                  {/* Socket 1: Muzzle */}
                  {currentLoadout.muzzle === 'muz_suppressor' && (
                    <rect
                      x={muzzleX}
                      y="54"
                      width={isSmg ? 48 : 58}
                      height="19"
                      rx="2"
                      fill="#0f172a"
                      stroke="#2dd4bf"
                      strokeWidth="2"
                    />
                  )}
                  {currentLoadout.muzzle === 'muz_compensator' && (
                    <rect
                      x={muzzleX}
                      y="55"
                      width="28"
                      height="17"
                      fill="#92400e"
                      stroke="#f59e0b"
                      strokeWidth="2"
                    />
                  )}
                  {currentLoadout.muzzle === 'muz_flash_hider' && (
                    <rect
                      x={muzzleX}
                      y="56"
                      width="20"
                      height="15"
                      fill="#334155"
                      stroke="#94a3b8"
                      strokeWidth="1.5"
                    />
                  )}

                  {/* Socket 2: Optic */}
                  {(currentLoadout.optic === 'opt_acog' || (isSniper && currentLoadout.optic === 'opt_none')) && (
                    <g>
                      <polygon
                        points="142,26 226,21 226,46 142,44"
                        fill="#111827"
                        stroke="#f59e0b"
                        strokeWidth="2"
                      />
                      <line x1="150" y1="35" x2="218" y2="35" stroke="#f59e0b" strokeWidth="1.2" />
                    </g>
                  )}
                  {currentLoadout.optic === 'opt_holo' && (
                    <g>
                      <rect x="158" y="28" width="44" height="20" fill="#111827" stroke="#2dd4bf" strokeWidth="2" />
                      <circle cx="180" cy="38" r="3" fill="#2dd4bf" />
                    </g>
                  )}
                  {currentLoadout.optic === 'opt_reflex' && (
                    <path d="M166 48 L172 30 L198 30 L198 48 Z" fill="#111827" stroke="#2dd4bf" strokeWidth="2" />
                  )}

                  {/* Socket 4: Magazine (hidden on tubular-fed Turan-12 unless extended) */}
                  {(!isShotgun || currentLoadout.magazine !== 'mag_none') && (
                    <polygon
                      points={
                        isSmg
                          ? currentLoadout.magazine === 'mag_extended'
                            ? '182,80 198,80 192,142 176,142'
                            : '182,80 198,80 194,126 178,126'
                          : isSniper
                          ? '182,84 214,84 214,108 182,108'
                          : currentLoadout.magazine === 'mag_extended'
                          ? '188,84 218,84 232,142 202,142'
                          : currentLoadout.magazine === 'mag_fast'
                          ? '190,84 214,84 220,120 196,120'
                          : '188,84 216,84 224,128 196,128'
                      }
                      fill={currentLoadout.magazine === 'mag_ap' ? '#78350f' : '#141a22'}
                      stroke={currentLoadout.magazine === 'mag_ap' ? '#f59e0b' : '#64748b'}
                      strokeWidth="2"
                    />
                  )}

                  {/* Socket 5: Underbarrel */}
                  {currentLoadout.underbarrel === 'und_angled' && (
                    <polygon
                      points={`${handguardX + 16},78 ${handguardX + 56},78 ${handguardX + 46},96 ${handguardX + 12},90`}
                      fill="#1e293b"
                      stroke="#2dd4bf"
                      strokeWidth="1.8"
                    />
                  )}
                  {currentLoadout.underbarrel === 'und_vertical' && (
                    <rect
                      x={handguardX + 24}
                      y="78"
                      width="16"
                      height="32"
                      fill="#1e293b"
                      stroke="#2dd4bf"
                      strokeWidth="1.8"
                    />
                  )}
                  {currentLoadout.underbarrel === 'und_laser' && (
                    <g>
                      <rect
                        x={handguardX + 22}
                        y="78"
                        width="32"
                        height="12"
                        fill="#1e293b"
                        stroke="#2dd4bf"
                        strokeWidth="1.8"
                      />
                      <line
                        x1={handguardX + 54}
                        y1="84"
                        x2="454"
                        y2="84"
                        stroke="#2dd4bf"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                      />
                    </g>
                  )}
                </svg>
              );
            })()}
          </div>

          {/* Live Computed Trade-off Metrics */}
          <div className="md:col-span-5 space-y-2.5">
            {statRows.map((row) => {
              const delta = row.val - row.base;
              const isImproved = row.lowerIsBetter ? delta < 0 : delta > 0;
              const pct = Math.min(100, Math.max(8, Math.round((row.val / row.max) * 100)));
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#94a3b8]">{row.label}</span>
                    <span className="text-white">
                      {row.val}
                      {row.unit}
                      {delta !== 0 && (
                        <span
                          className={`ml-1.5 text-[11px] ${
                            isImproved ? 'text-[#2dd4bf]' : 'text-[#f59e0b]'
                          }`}
                        >
                          ({delta > 0 ? '+' : ''}
                          {delta})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#1e293b]">
                    <div
                      className="h-full bg-[#2dd4bf] transition-all duration-150"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5 Attachment Sockets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {SLOTS.map(({ key, labelKey }) => (
            <div key={key} className="bg-[#101720] border border-white/10 p-3 space-y-2">
              <div className="text-xs font-semibold text-[#f59e0b] tracking-wider">
                {t(locale, labelKey)}
              </div>
              <div className="space-y-1.5">
                {ATTACHMENTS_BY_SLOT[key].map((att) => {
                  const selected = currentLoadout[key] === att.id;
                  return (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => handleEquip(key, att.id)}
                      className={`w-full text-left px-2.5 py-1.5 text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#13252a] border-[#2dd4bf] text-white font-semibold'
                          : 'bg-[#0b1017] border-white/10 text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {t(locale, att.nameKey)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
