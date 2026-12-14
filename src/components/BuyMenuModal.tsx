import React from 'react';
import { t, type LocaleCode } from '../localization/locales';
import { PRIMARY_WEAPON_IDS, WEAPONS } from '../game/weapons';
import type { WeaponId } from '../game/types';

interface BuyMenuModalProps {
  locale: LocaleCode;
  credits: number;
  activePrimary: WeaponId;
  armorTier: number;
  hasDefuseKit: boolean;
  smokes: number;
  flashes: number;
  onBuy: (itemId: string) => void;
  onClose: () => void;
}

export const BuyMenuModal: React.FC<BuyMenuModalProps> = ({
  locale,
  credits,
  activePrimary,
  armorTier,
  hasDefuseKit,
  smokes,
  flashes,
  onBuy,
  onClose,
}) => {
  const gear = [
    { id: 'armor_lv2', label: t(locale, 'BUY_ARMOR_LV2'), cost: 650, owned: armorTier >= 2 },
    { id: 'armor_lv4', label: t(locale, 'BUY_ARMOR_LV4'), cost: 1000, owned: armorTier >= 4 },
    { id: 'defuse_kit', label: t(locale, 'BUY_DEFUSE_KIT'), cost: 400, owned: hasDefuseKit },
    { id: 'smoke', label: `${t(locale, 'BUY_SMOKE')} (${smokes}/3)`, cost: 300, owned: smokes >= 3 },
    { id: 'flash', label: `${t(locale, 'BUY_FLASH')} (${flashes}/3)`, cost: 200, owned: flashes >= 3 },
  ];

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, 'UI_MODAL_BUY_TITLE')}
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="tactical-cut w-full max-w-[740px] bg-[#0c1219] border border-[#f59e0b]/50 p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h2
              className="text-lg font-bold tracking-wider text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_MODAL_BUY_TITLE')}
            </h2>
            <p className="text-xs font-mono text-[#f59e0b] tabular-nums mt-0.5">
              {t(locale, 'UI_HUD_CREDITS')}: {credits} CR
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#16202b] hover:bg-[#1e2c3b] border border-white/15 text-xs font-mono text-white cursor-pointer"
          >
            {t(locale, 'UI_CTA_CLOSE')} [B]
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Primary Weapons */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#2dd4bf] tracking-wider">
              {t(locale, 'UI_WEAPON_SECTION')}
            </div>
            {PRIMARY_WEAPON_IDS.map((id) => {
              const w = WEAPONS[id];
              const owned = activePrimary === id;
              const affordable = credits >= w.cost;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={owned || !affordable}
                  onClick={() => onBuy(id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 border text-left transition-colors ${
                    owned
                      ? 'bg-[#13252a] border-[#2dd4bf] text-white cursor-default'
                      : affordable
                      ? 'bg-[#101720] border-white/15 text-white hover:border-[#f59e0b] cursor-pointer'
                      : 'bg-[#0b1017] border-white/5 text-[#64748b] cursor-not-allowed'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                      {t(locale, w.nameKey)}
                    </div>
                    <div className="text-[10px] font-mono text-[#94a3b8]">
                      {t(locale, w.classKey)} · DMG {w.damage}
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-[#f59e0b]">
                    {owned ? t(locale, 'UI_CTA_OWNED') : `${w.cost} CR`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Armor, Defuse Kit & Throwables */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#f59e0b] tracking-wider">
              {t(locale, 'UI_HUD_ARMOR')} / {t(locale, 'UI_HUD_SMOKE')}
            </div>
            {gear.map((item) => {
              const affordable = credits >= item.cost;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.owned || !affordable}
                  onClick={() => onBuy(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 border text-left transition-colors ${
                    item.owned
                      ? 'bg-[#13252a] border-[#2dd4bf] text-white cursor-default'
                      : affordable
                      ? 'bg-[#101720] border-white/15 text-white hover:border-[#2dd4bf] cursor-pointer'
                      : 'bg-[#0b1017] border-white/5 text-[#64748b] cursor-not-allowed'
                  }`}
                >
                  <span className="text-xs font-medium">{item.label}</span>
                  <span className="text-xs font-mono tabular-nums text-[#f59e0b]">
                    {item.owned ? t(locale, 'UI_CTA_OWNED') : `${item.cost} CR`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
