import type { CareerProfile } from './careerStats';

export type RankedLeagueId =
  | 'iron_nefer'
  | 'bronze_oguz'
  | 'silver_bozkurt'
  | 'gold_kultigin'
  | 'turquoise_gokboru'
  | 'otuken_guardian'
  | 'kagan_legend';

export interface RankedLeagueTier {
  id: RankedLeagueId;
  minRp: number;
  nameTr: string;
  nameEn: string;
  colorHex: string;
  glowHex: string;
}

export interface RankedLeagueStatus {
  tier: RankedLeagueTier;
  nextTier: RankedLeagueTier | null;
  rp: number;
  progressRatio: number; // 0..1
}

export const DEFAULT_RANKED_POINTS = 1000;
export const MAX_RANKED_POINTS = 9999;

export const RANKED_LEAGUE_TIERS: readonly RankedLeagueTier[] = [
  {
    id: 'iron_nefer',
    minRp: 0,
    nameTr: 'DEMİR NEFER',
    nameEn: 'IRON OPERATIVE',
    colorHex: '#94a3b8',
    glowHex: '#64748b',
  },
  {
    id: 'bronze_oguz',
    minRp: 1100,
    nameTr: 'TUNÇ OĞUZ',
    nameEn: 'BRONZE OGHUZ',
    colorHex: '#d97706',
    glowHex: '#b45309',
  },
  {
    id: 'silver_bozkurt',
    minRp: 1300,
    nameTr: 'GÜMÜŞ BOZKURT',
    nameEn: 'SILVER STEPPE WOLF',
    colorHex: '#cbd5e1',
    glowHex: '#94a3b8',
  },
  {
    id: 'gold_kultigin',
    minRp: 1550,
    nameTr: 'ALTIN KÜL TİGİN',
    nameEn: 'GOLD KUL TIGIN',
    colorHex: '#f59e0b',
    glowHex: '#fbbf24',
  },
  {
    id: 'turquoise_gokboru',
    minRp: 1850,
    nameTr: 'TURKUAZ GÖKBÖRÜ',
    nameEn: 'TURQUOISE SKY-WOLF',
    colorHex: '#2dd4bf',
    glowHex: '#5eead4',
  },
  {
    id: 'otuken_guardian',
    minRp: 2200,
    nameTr: 'ÖTÜKEN MUHAFIZI',
    nameEn: 'OTUKEN GUARDIAN',
    colorHex: '#38bdf8',
    glowHex: '#2dd4bf',
  },
  {
    id: 'kagan_legend',
    minRp: 2600,
    nameTr: 'KAĞAN EFSANESİ',
    nameEn: 'KHAGAN LEGEND',
    colorHex: '#fde047',
    glowHex: '#f59e0b',
  },
] as const;

export function clampRankedPoints(rp: number): number {
  if (!Number.isFinite(rp)) return DEFAULT_RANKED_POINTS;
  return Math.max(0, Math.min(MAX_RANKED_POINTS, Math.round(rp)));
}

export function computeRankedLeague(rpRaw: number): RankedLeagueStatus {
  const rp = clampRankedPoints(rpRaw);
  let idx = 0;
  for (let i = RANKED_LEAGUE_TIERS.length - 1; i >= 0; i--) {
    if (rp >= RANKED_LEAGUE_TIERS[i].minRp) {
      idx = i;
      break;
    }
  }
  const tier = RANKED_LEAGUE_TIERS[idx];
  const nextTier = RANKED_LEAGUE_TIERS[idx + 1] ?? null;
  const progressRatio = nextTier
    ? Math.max(0, Math.min(1, (rp - tier.minRp) / Math.max(1, nextTier.minRp - tier.minRp)))
    : 1;
  return { tier, nextTier, rp, progressRatio };
}

/**
 * Deterministic competitive RP delta after a completed match.
 * Public online PvP matches carry higher ranked weight than solo bot drills.
 */
export function computeRankedDelta(params: {
  victory: boolean;
  eliminations: number;
  headshots: number;
  isOnlineMatch: boolean;
}): number {
  const elims = Math.max(0, Math.min(40, Math.floor(params.eliminations)));
  const hs = Math.max(0, Math.min(elims, Math.floor(params.headshots)));
  const onlineMult = params.isOnlineMatch ? 1.35 : 1.0;

  if (params.victory) {
    const raw = 28 + Math.min(18, elims * 1.5) + Math.min(8, hs * 1.2);
    return Math.round(raw * onlineMult);
  }
  // Defeat loses fewer RP if player performed strongly in combat
  const mitigation = Math.min(10, Math.floor(elims * 0.8 + hs * 0.5));
  const rawLoss = Math.max(8, 22 - mitigation);
  return -Math.round(rawLoss * (params.isOnlineMatch ? 1.15 : 0.85));
}

/**
 * Lossless Guest -> Cloud account merge.
 * Preserves the stronger progression across local guest storage and Firestore cloud save
 * while guaranteeing strict schema invariants (matchesWon <= matchesPlayed, totalHeadshots <= totalElims).
 */
export function mergeGuestAndCloudCareer(
  local: CareerProfile,
  cloud: Partial<CareerProfile> | null
): CareerProfile {
  if (!cloud) return sanitizeCareerInvariants(local);

  const xp = Math.max(local.xp, cloud.xp ?? 0);
  const rankedPoints = Math.max(
    local.rankedPoints ?? DEFAULT_RANKED_POINTS,
    cloud.rankedPoints ?? DEFAULT_RANKED_POINTS
  );
  const matchesPlayed = Math.max(local.matchesPlayed, cloud.matchesPlayed ?? 0);
  const matchesWon = Math.min(matchesPlayed, Math.max(local.matchesWon, cloud.matchesWon ?? 0));
  const totalElims = Math.max(local.totalElims, cloud.totalElims ?? 0);
  const totalHeadshots = Math.min(
    totalElims,
    Math.max(local.totalHeadshots, cloud.totalHeadshots ?? 0)
  );

  const mergedBestScoreByMode: CareerProfile['bestScoreByMode'] = {};
  const cloudScores = cloud.bestScoreByMode ?? {};
  const localScores = local.bestScoreByMode ?? {};
  const modeKeys = new Set<keyof CareerProfile['bestScoreByMode']>([
    ...(Object.keys(cloudScores) as Array<keyof CareerProfile['bestScoreByMode']>),
    ...(Object.keys(localScores) as Array<keyof CareerProfile['bestScoreByMode']>),
  ]);
  for (const key of modeKeys) {
    const cVal = typeof cloudScores[key] === 'number' && Number.isFinite(cloudScores[key]) ? cloudScores[key]! : 0;
    const lVal = typeof localScores[key] === 'number' && Number.isFinite(localScores[key]) ? localScores[key]! : 0;
    mergedBestScoreByMode[key] = Math.max(0, cVal, lVal);
  }

  return sanitizeCareerInvariants({
    xp,
    rankedPoints,
    matchesPlayed,
    matchesWon,
    totalElims,
    totalHeadshots,
    bestScoreByMode: mergedBestScoreByMode,
  });
}

export function sanitizeCareerInvariants(profile: CareerProfile): CareerProfile {
  const matchesPlayed = Math.max(0, Math.min(100000, Math.floor(profile.matchesPlayed || 0)));
  const matchesWon = Math.max(0, Math.min(matchesPlayed, Math.floor(profile.matchesWon || 0)));
  const totalElims = Math.max(0, Math.min(1000000, Math.floor(profile.totalElims || 0)));
  const totalHeadshots = Math.max(0, Math.min(totalElims, Math.floor(profile.totalHeadshots || 0)));
  return {
    xp: Math.max(0, Math.min(10000000, Math.floor(profile.xp || 0))),
    rankedPoints: clampRankedPoints(profile.rankedPoints ?? DEFAULT_RANKED_POINTS),
    matchesPlayed,
    matchesWon,
    totalElims,
    totalHeadshots,
    bestScoreByMode: { ...(profile.bestScoreByMode ?? {}) },
  };
}
