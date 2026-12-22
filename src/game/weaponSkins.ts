/**
 * Neo-Göktürk procedural weapon finish definitions and guest-first persistence.
 * Pure module (zero Three.js imports) so skin specs and storage sanitization are
 * directly unit-testable and ready for optional Phase 2 Firebase cloud sync.
 */
import type { LocalizationKey } from '../localization/locales';
import type { WeaponId } from './types';

export type WeaponSkinId =
  | 'otuken_steel'
  | 'kultigin_gold'
  | 'turquoise_tamga'
  | 'bozkurt_obsidian';

export interface WeaponSkinSpec {
  id: WeaponSkinId;
  nameKey: LocalizationKey;
  subtitleKey: LocalizationKey;
  /** UI swatch preview colors (no external images required) */
  swatchPrimary: string;
  swatchAccent: string;
  swatchGlow: string;
  /** Procedural PBR texture & TSL shader material parameters */
  bodyBaseHex: string;
  bodyHighlightHex: string;
  tamgaInkHex: string;
  tamgaGlowHex: string;
  tamgaGlowAlpha: number;
  bodyTint: number;
  furnitureTint: number;
  trimTint: number;
  barrelTint: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  edgeSheenHex: number;
  edgeSheenStrength: number;
  emissiveAccentHex: number;
  emissiveAccentIntensity: number;
}

export const WEAPON_SKIN_IDS: readonly WeaponSkinId[] = [
  'otuken_steel',
  'kultigin_gold',
  'turquoise_tamga',
  'bozkurt_obsidian',
] as const;

export const WEAPON_SKINS: Record<WeaponSkinId, WeaponSkinSpec> = {
  otuken_steel: {
    id: 'otuken_steel',
    nameKey: 'UI_SKIN_OTUKEN_STEEL',
    subtitleKey: 'UI_SKIN_OTUKEN_STEEL_SUB',
    swatchPrimary: '#2a3340',
    swatchAccent: '#b88a44',
    swatchGlow: '#2dd4bf',
    bodyBaseHex: '#252c36',
    bodyHighlightHex: '#8fa1b5',
    tamgaInkHex: '#c69a52',
    tamgaGlowHex: '#2dd4bf',
    tamgaGlowAlpha: 0.28,
    bodyTint: 0xd8e0ea,
    furnitureTint: 0x3b4450,
    trimTint: 0xc89446,
    barrelTint: 0x626f80,
    metalness: 0.82,
    roughness: 0.34,
    clearcoat: 0.32,
    edgeSheenHex: 0x67d8cc,
    edgeSheenStrength: 0.16,
    emissiveAccentHex: 0x2dd4bf,
    emissiveAccentIntensity: 1.7,
  },
  kultigin_gold: {
    id: 'kultigin_gold',
    nameKey: 'UI_SKIN_KULTIGIN_GOLD',
    subtitleKey: 'UI_SKIN_KULTIGIN_GOLD_SUB',
    swatchPrimary: '#1a1d24',
    swatchAccent: '#eab308',
    swatchGlow: '#f59e0b',
    bodyBaseHex: '#181b22',
    bodyHighlightHex: '#f5cc64',
    tamgaInkHex: '#f4c14e',
    tamgaGlowHex: '#fbbf24',
    tamgaGlowAlpha: 0.62,
    bodyTint: 0x2a2d34,
    furnitureTint: 0x221f1c,
    trimTint: 0xf4c14e,
    barrelTint: 0xd6a542,
    metalness: 0.92,
    roughness: 0.22,
    clearcoat: 0.56,
    edgeSheenHex: 0xf6c959,
    edgeSheenStrength: 0.28,
    emissiveAccentHex: 0xf59e0b,
    emissiveAccentIntensity: 2.1,
  },
  turquoise_tamga: {
    id: 'turquoise_tamga',
    nameKey: 'UI_SKIN_TURQUOISE_TAMGA',
    subtitleKey: 'UI_SKIN_TURQUOISE_TAMGA_SUB',
    swatchPrimary: '#16242d',
    swatchAccent: '#2dd4bf',
    swatchGlow: '#5eead4',
    bodyBaseHex: '#18252e',
    bodyHighlightHex: '#6ee7d8',
    tamgaInkHex: '#2dd4bf',
    tamgaGlowHex: '#38e8d4',
    tamgaGlowAlpha: 0.85,
    bodyTint: 0xc4dce4,
    furnitureTint: 0x192c34,
    trimTint: 0x38e2ce,
    barrelTint: 0x456372,
    metalness: 0.84,
    roughness: 0.28,
    clearcoat: 0.48,
    edgeSheenHex: 0x2dd4bf,
    edgeSheenStrength: 0.34,
    emissiveAccentHex: 0x2dd4bf,
    emissiveAccentIntensity: 2.6,
  },
  bozkurt_obsidian: {
    id: 'bozkurt_obsidian',
    nameKey: 'UI_SKIN_BOZKURT_OBSIDIAN',
    subtitleKey: 'UI_SKIN_BOZKURT_OBSIDIAN_SUB',
    swatchPrimary: '#101318',
    swatchAccent: '#d97706',
    swatchGlow: '#2dd4bf',
    bodyBaseHex: '#12151b',
    bodyHighlightHex: '#718096',
    tamgaInkHex: '#d9963b',
    tamgaGlowHex: '#2dd4bf',
    tamgaGlowAlpha: 0.55,
    bodyTint: 0x242932,
    furnitureTint: 0x171a20,
    trimTint: 0xd9963b,
    barrelTint: 0x3b434f,
    metalness: 0.88,
    roughness: 0.26,
    clearcoat: 0.62,
    edgeSheenHex: 0x38d8c8,
    edgeSheenStrength: 0.24,
    emissiveAccentHex: 0x2dd4bf,
    emissiveAccentIntensity: 2.25,
  },
};

export const ALL_WEAPON_IDS: readonly WeaponId[] = [
  'mpt76x',
  'ak38',
  'kirgiz9',
  'bora338',
  'turan12',
  'sarsilmaz9x',
  'kama',
] as const;

export function createDefaultWeaponSkins(): Record<WeaponId, WeaponSkinId> {
  return {
    mpt76x: 'otuken_steel',
    ak38: 'kultigin_gold',
    kirgiz9: 'turquoise_tamga',
    bora338: 'bozkurt_obsidian',
    turan12: 'otuken_steel',
    sarsilmaz9x: 'otuken_steel',
    kama: 'kultigin_gold',
  };
}

export function sanitizeWeaponSkinId(value: unknown, fallback: WeaponSkinId = 'otuken_steel'): WeaponSkinId {
  if (typeof value === 'string' && (WEAPON_SKIN_IDS as readonly string[]).includes(value)) {
    return value as WeaponSkinId;
  }
  return fallback;
}

export function sanitizeWeaponSkins(
  raw: unknown
): Record<WeaponId, WeaponSkinId> {
  const defaults = createDefaultWeaponSkins();
  if (!raw || typeof raw !== 'object') return defaults;
  const record = raw as Record<string, unknown>;
  for (const wId of ALL_WEAPON_IDS) {
    defaults[wId] = sanitizeWeaponSkinId(record[wId], defaults[wId]);
  }
  return defaults;
}

const SKIN_STORAGE_KEY = 'sentinels_tonyukuk_skins_v1';

export function loadWeaponSkins(): Record<WeaponId, WeaponSkinId> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultWeaponSkins();
    }
    const raw = window.localStorage.getItem(SKIN_STORAGE_KEY);
    if (!raw) return createDefaultWeaponSkins();
    return sanitizeWeaponSkins(JSON.parse(raw));
  } catch {
    return createDefaultWeaponSkins();
  }
}

export function saveWeaponSkins(skins: Record<WeaponId, WeaponSkinId>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SKIN_STORAGE_KEY, JSON.stringify(sanitizeWeaponSkins(skins)));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}
