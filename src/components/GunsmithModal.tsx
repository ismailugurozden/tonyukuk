import React, { useState } from 'react';
import { t, type LocaleCode, type LocalizationKey } from '../localization/locales';
import {
  ATTACHMENTS_BY_SLOT,
  PRIMARY_WEAPON_IDS,
  WEAPONS,
  computeWeaponStats,
} from '../game/weapons';
import { WEAPON_SKINS, WEAPON_SKIN_IDS, type WeaponSkinId } from '../game/weaponSkins';
import type { AttachmentSlot, WeaponId, WeaponLoadout } from '../game/types';
import { GunsmithPreview3D } from './GunsmithPreview3D';

interface GunsmithModalProps {
  locale: LocaleCode;
  weaponId: WeaponId;
  loadouts: Record<WeaponId, WeaponLoadout>;
  weaponSkins: Record<WeaponId, WeaponSkinId>;
  lockWeaponSwitch?: boolean;
  onSelectWeapon: (id: WeaponId) => void;
  onUpdateLoadout: (weaponId: WeaponId, next: WeaponLoadout) => void;
  onSelectSkin: (weaponId: WeaponId, skinId: WeaponSkinId) => void;
  onClose: () => void;
}

const SLOTS: Array<{ key: AttachmentSlot; labelKey: LocalizationKey }> = [
  { key: 'muzzle', labelKey: 'UI_GUNSMITH_SLOT_MUZZLE' },
  { key: 'optic', labelKey: 'UI_GUNSMITH_SLOT_OPTIC' },
  { key: 'stock', labelKey: 'UI_GUNSMITH_SLOT_STOCK' },
  { key: 'magazine', labelKey: 'UI_GUNSMITH_SLOT_MAGAZINE' },
  { key: 'underbarrel', labelKey: 'UI_GUNSMITH_SLOT_UNDERBARREL' },
];

const SHOWCASE_WEAPON_IDS: WeaponId[] = [...PRIMARY_WEAPON_IDS, 'sarsilmaz9x', 'kama'];

export const GunsmithModal: React.FC<GunsmithModalProps> = ({
  locale,
  weaponId,
  loadouts,
  weaponSkins,
  lockWeaponSwitch = false,
  onSelectWeapon,
  onUpdateLoadout,
  onSelectSkin,
  onClose,
}) => {
  // Allow inspecting Sidearm / Kama skins inside the 3D Armory without altering primary slot
  const [inspectedSubWeapon, setInspectedSubWeapon] = useState<'sarsilmaz9x' | 'kama' | null>(null);
  const activePrimary: WeaponId = PRIMARY_WEAPON_IDS.includes(weaponId) ? weaponId : 'mpt76x';
  const activeWeaponId: WeaponId = inspectedSubWeapon ?? activePrimary;
  const activeSkinId: WeaponSkinId = weaponSkins[activeWeaponId] ?? 'otuken_steel';
  const currentLoadout = loadouts[activeWeaponId];
  const isMelee = activeWeaponId === 'kama';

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

  const handleSelectTab = (id: WeaponId) => {
    if (id === 'sarsilmaz9x' || id === 'kama') {
      setInspectedSubWeapon(id);
      return;
    }
    setInspectedSubWeapon(null);
    onSelectWeapon(id);
  };

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label="Gunsmith"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
    >
      <div className="tactical-cut w-full max-w-[980px] max-h-[92vh] overflow-y-auto bg-[#0c1219] border border-[#2dd4bf]/40 p-5 space-y-4">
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
              {t(locale, WEAPONS[activeWeaponId].nameKey)} · {t(locale, WEAPONS[activeWeaponId].classKey)}
              {!isMelee && ` · ${stats.magSize} / ${WEAPONS[activeWeaponId].reserveMax}`}
              {' · '}
              <span className="text-[#f59e0b]">{t(locale, WEAPON_SKINS[activeSkinId].nameKey)}</span>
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
        <div className="flex flex-wrap items-center gap-1.5">
          {SHOWCASE_WEAPON_IDS.map((id) => {
            const isSub = id === 'sarsilmaz9x' || id === 'kama';
            const active = id === activeWeaponId;
            const disabled = !isSub && lockWeaponSwitch && id !== activePrimary;
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                onClick={() => handleSelectTab(id)}
                className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#13252a] border-[#2dd4bf] text-[#2dd4bf] font-bold cursor-default'
                    : disabled
                    ? 'bg-[#0b1017] border-white/5 text-[#475569] cursor-not-allowed'
                    : 'bg-[#10161f] border-white/10 text-[#94a3b8] hover:text-white cursor-pointer'
                }`}
              >
                {t(locale, WEAPONS[id].nameKey)}
              </button>
            );
          })}
          {lockWeaponSwitch && (
            <span className="text-[11px] font-mono text-[#f59e0b] ml-1">
              {locale === 'tr-TR' ? 'Ana silah değişimi: Market [B]' : 'Primary switch: Buy Menu [B]'}
            </span>
          )}
        </div>

        {/* Interactive 3D Weapon Showcase + Live Ballistic Telemetry */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch bg-[#090d13] border border-white/10 p-3.5">
          <div className="md:col-span-7 flex flex-col gap-2.5">
            <GunsmithPreview3D
              locale={locale}
              weaponId={activeWeaponId}
              loadout={currentLoadout}
              skinId={activeSkinId}
            />

            {/* Neo-Göktürk Procedural PBR+TSL Finish Swatch Selector */}
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#f59e0b]">
                  {t(locale, 'UI_GUNSMITH_FINISHES')}
                </span>
                <span className="text-[11px] font-mono text-[#2dd4bf]">
                  {t(locale, WEAPON_SKINS[activeSkinId].nameKey)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {WEAPON_SKIN_IDS.map((sId) => {
                  const spec = WEAPON_SKINS[sId];
                  const selected = sId === activeSkinId;
                  return (
                    <button
                      key={sId}
                      type="button"
                      data-testid={`skin-swatch-${sId}`}
                      data-selected={selected ? 'true' : 'false'}
                      aria-pressed={selected}
                      onClick={() => onSelectSkin(activeWeaponId, sId)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-left border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#13252a] border-[#2dd4bf] text-white font-semibold'
                          : 'bg-[#0d131c] border-white/10 text-[#94a3b8] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-4 h-4 shrink-0 border border-white/30"
                          style={{
                            background: `linear-gradient(135deg, ${spec.swatchPrimary} 38%, ${spec.swatchAccent} 78%, ${spec.swatchGlow} 100%)`,
                          }}
                        />
                        <span className="text-xs font-mono whitespace-nowrap">
                          {t(locale, spec.nameKey)}
                        </span>
                      </span>
                      {selected && (
                        <span
                          className="w-1.5 h-1.5 shrink-0 bg-[#2dd4bf]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Computed Trade-off Metrics */}
          <div className="md:col-span-5 flex flex-col justify-between bg-[#0c121a] border border-white/5 p-3.5 space-y-2.5">
            <div className="space-y-2.5">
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

            <div className="border-t border-white/10 pt-2.5 text-[11px] text-[#94a3b8] leading-snug">
              <span className="text-[#2dd4bf] font-mono">{t(locale, WEAPON_SKINS[activeSkinId].nameKey)}:</span>{' '}
              {t(locale, WEAPON_SKINS[activeSkinId].subtitleKey)}
            </div>
          </div>
        </div>

        {/* 5 Attachment Sockets (hidden only for Kama melee dagger) */}
        {!isMelee && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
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
        )}
      </div>
    </div>
  );
};

