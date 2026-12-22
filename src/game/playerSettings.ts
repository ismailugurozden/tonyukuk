import { sanitizeBotDifficulty, type BotDifficultyId } from './botDifficulty';

export type CrosshairStyle = 'cross' | 'dot' | 'chevron';
export type CrosshairColorId = 'turquoise' | 'amber' | 'white' | 'emerald';

export interface PlayerCombatSettings {
  sensitivity: number; // 0.5 .. 2.0 multiplier
  baseFov: number; // 65 .. 100 degrees
  crosshairStyle: CrosshairStyle;
  crosshairColor: CrosshairColorId;
  musicEnabled: boolean;
  botDifficulty: BotDifficultyId;
  alliesEnabled: boolean;
}

export const DEFAULT_COMBAT_SETTINGS: PlayerCombatSettings = {
  sensitivity: 1.0,
  baseFov: 78,
  crosshairStyle: 'cross',
  crosshairColor: 'turquoise',
  musicEnabled: true,
  botDifficulty: 'veteran',
  alliesEnabled: true,
};

export const CROSSHAIR_COLOR_HEX: Record<CrosshairColorId, string> = {
  turquoise: '#2dd4bf',
  amber: '#f59e0b',
  white: '#f8fafc',
  emerald: '#22c55e',
};

/**
 * Validates and clamps partially loaded or user-edited combat settings safely.
 */
export function sanitizeCombatSettings(
  input?: Partial<PlayerCombatSettings> | null
): PlayerCombatSettings {
  if (!input || typeof input !== 'object') {
    return { ...DEFAULT_COMBAT_SETTINGS };
  }
  const sens =
    typeof input.sensitivity === 'number' && Number.isFinite(input.sensitivity)
      ? Math.round(Math.max(0.5, Math.min(2.0, input.sensitivity)) * 20) / 20
      : DEFAULT_COMBAT_SETTINGS.sensitivity;

  const fov =
    typeof input.baseFov === 'number' && Number.isFinite(input.baseFov)
      ? Math.round(Math.max(65, Math.min(100, input.baseFov)))
      : DEFAULT_COMBAT_SETTINGS.baseFov;

  const crosshairStyle: CrosshairStyle =
    input.crosshairStyle === 'cross' ||
    input.crosshairStyle === 'dot' ||
    input.crosshairStyle === 'chevron'
      ? input.crosshairStyle
      : DEFAULT_COMBAT_SETTINGS.crosshairStyle;

  const crosshairColor: CrosshairColorId =
    input.crosshairColor === 'turquoise' ||
    input.crosshairColor === 'amber' ||
    input.crosshairColor === 'white' ||
    input.crosshairColor === 'emerald'
      ? input.crosshairColor
      : DEFAULT_COMBAT_SETTINGS.crosshairColor;

  const musicEnabled =
    typeof input.musicEnabled === 'boolean'
      ? input.musicEnabled
      : DEFAULT_COMBAT_SETTINGS.musicEnabled;

  const botDifficulty = sanitizeBotDifficulty(input.botDifficulty);
  const alliesEnabled =
    typeof input.alliesEnabled === 'boolean'
      ? input.alliesEnabled
      : DEFAULT_COMBAT_SETTINGS.alliesEnabled;

  return {
    sensitivity: sens,
    baseFov: fov,
    crosshairStyle,
    crosshairColor,
    musicEnabled,
    botDifficulty,
    alliesEnabled,
  };
}
