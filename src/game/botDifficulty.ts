import type { GameModeId } from './types';

export type BotDifficultyId = 'recruit' | 'veteran' | 'elite';

export interface BotDifficultyProfile {
  id: BotDifficultyId;
  accuracyMult: number;
  damageMult: number;
  telegraphMult: number;
  grenadeCooldownMult: number;
  maxAttackers: number;
  allyAccuracyMult: number;
}

export const BOT_DIFFICULTY_PROFILES: Record<BotDifficultyId, BotDifficultyProfile> = {
  recruit: {
    id: 'recruit',
    accuracyMult: 0.7,
    damageMult: 0.72,
    telegraphMult: 1.38,
    grenadeCooldownMult: 1.55,
    maxAttackers: 2,
    allyAccuracyMult: 1.12,
  },
  veteran: {
    id: 'veteran',
    accuracyMult: 1.0,
    damageMult: 1.0,
    telegraphMult: 1.0,
    grenadeCooldownMult: 1.0,
    maxAttackers: 3,
    allyAccuracyMult: 1.0,
  },
  elite: {
    id: 'elite',
    accuracyMult: 1.28,
    damageMult: 1.24,
    telegraphMult: 0.74,
    grenadeCooldownMult: 0.72,
    maxAttackers: 4,
    allyAccuracyMult: 0.9,
  },
};

export function sanitizeBotDifficulty(value: unknown): BotDifficultyId {
  if (value === 'recruit' || value === 'veteran' || value === 'elite') {
    return value;
  }
  return 'veteran';
}

export function getBotDifficultyProfile(difficulty?: BotDifficultyId): BotDifficultyProfile {
  return BOT_DIFFICULTY_PROFILES[sanitizeBotDifficulty(difficulty)];
}

/**
 * Team modes (5v5 Otuken Guard & 6v6 Raid) deploy 2 allied Fedai squadmates alongside the player
 * when allied bots are enabled. Solo survival modes (BR & Extraction) stay lone-wolf.
 */
export function getAlliedSquadCount(mode: GameModeId, alliesEnabled: boolean): number {
  if (!alliesEnabled) return 0;
  if (mode === 'otuken_5v5' || mode === 'raid_6v6') return 2;
  return 0;
}

/**
 * Computes left/right rear-flank tactical formation anchor relative to the player's facing yaw
 * so allied squadmates hold clear firing lanes without blocking the player's crosshair.
 */
export function computeAllyFormationSlot(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  slotIndex: number
): { x: number; z: number } {
  const side = slotIndex % 2 === 0 ? -1 : 1;
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);

  const lateralOffset = 3.0 + Math.floor(slotIndex / 2) * 1.6;
  const rearOffset = -2.2 - Math.floor(slotIndex / 2) * 1.4;

  return {
    x: playerX + rightX * side * lateralOffset + fwdX * rearOffset,
    z: playerZ + rightZ * side * lateralOffset + fwdZ * rearOffset,
  };
}
