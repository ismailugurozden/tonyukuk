import type { GameModeId, MatchStatsSnapshot } from './types';

export interface CareerProfile {
  xp: number;
  rankedPoints: number;
  matchesPlayed: number;
  matchesWon: number;
  totalElims: number;
  totalHeadshots: number;
  bestScoreByMode: Partial<Record<GameModeId, number>>;
}

export interface RankTierInfo {
  level: number;
  titleTr: string;
  titleEn: string;
  currentXp: number;
  nextRankXp: number | null;
  progressRatio: number; // 0..1
}

export interface MatchXpBreakdown {
  totalXp: number;
  elimXp: number;
  headshotXp: number;
  victoryXp: number;
  newBestScore: boolean;
}

const RANK_THRESHOLDS: ReadonlyArray<{ minXp: number; titleTr: string; titleEn: string }> = [
  { minXp: 0, titleTr: 'NEFER', titleEn: 'OPERATIVE' },
  { minXp: 500, titleTr: 'ONBAŞI', titleEn: 'CORPORAL' },
  { minXp: 1300, titleTr: 'ÇAVUŞ', titleEn: 'SERGEANT' },
  { minXp: 2500, titleTr: 'YÜZBAŞI', titleEn: 'CAPTAIN' },
  { minXp: 4200, titleTr: 'BİNBAŞI', titleEn: 'MAJOR' },
  { minXp: 6500, titleTr: 'GÖKBÖRÜ', titleEn: 'SKY-WOLF' },
  { minXp: 9500, titleTr: 'TONYUKUK FEDAİSİ', titleEn: 'SENTINEL PRIME' },
];

export const CAREER_STORAGE_KEY = 'sentinels_tonyukuk_career_v1';

export function createEmptyCareerProfile(): CareerProfile {
  return {
    xp: 0,
    rankedPoints: 1000,
    matchesPlayed: 0,
    matchesWon: 0,
    totalElims: 0,
    totalHeadshots: 0,
    bestScoreByMode: {},
  };
}

export function computeRankInfo(totalXp: number): RankTierInfo {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let idx = 0;
  for (let i = RANK_THRESHOLDS.length - 1; i >= 0; i--) {
    if (safeXp >= RANK_THRESHOLDS[i].minXp) {
      idx = i;
      break;
    }
  }
  const curr = RANK_THRESHOLDS[idx];
  const next = RANK_THRESHOLDS[idx + 1] ?? null;
  const progressRatio = next
    ? Math.max(0, Math.min(1, (safeXp - curr.minXp) / Math.max(1, next.minXp - curr.minXp)))
    : 1;

  return {
    level: idx + 1,
    titleTr: curr.titleTr,
    titleEn: curr.titleEn,
    currentXp: safeXp,
    nextRankXp: next ? next.minXp : null,
    progressRatio,
  };
}

export function evaluateMatchXp(
  stats: MatchStatsSnapshot,
  prevBestForMode = 0
): MatchXpBreakdown {
  const elimXp = Math.max(0, stats.eliminations) * 65;
  const headshotXp = Math.max(0, stats.headshots) * 40;
  const victoryXp = stats.victory ? 250 : 75;
  const totalXp = elimXp + headshotXp + victoryXp;
  const newBestScore = stats.score > prevBestForMode && stats.score > 0;
  return {
    totalXp,
    elimXp,
    headshotXp,
    victoryXp,
    newBestScore,
  };
}

export function applyMatchToCareer(
  profile: CareerProfile,
  stats: MatchStatsSnapshot,
  rpDelta = 0
): { nextProfile: CareerProfile; breakdown: MatchXpBreakdown } {
  const prevBest = profile.bestScoreByMode[stats.mode] ?? 0;
  const breakdown = evaluateMatchXp(stats, prevBest);
  const currentRp = typeof profile.rankedPoints === 'number' && Number.isFinite(profile.rankedPoints)
    ? profile.rankedPoints
    : 1000;
  const nextProfile: CareerProfile = {
    xp: profile.xp + breakdown.totalXp,
    rankedPoints: Math.max(0, Math.min(9999, Math.round(currentRp + rpDelta))),
    matchesPlayed: profile.matchesPlayed + 1,
    matchesWon: profile.matchesWon + (stats.victory ? 1 : 0),
    totalElims: profile.totalElims + Math.max(0, stats.eliminations),
    totalHeadshots: profile.totalHeadshots + Math.max(0, stats.headshots),
    bestScoreByMode: {
      ...profile.bestScoreByMode,
      [stats.mode]: Math.max(prevBest, stats.score),
    },
  };
  return { nextProfile, breakdown };
}

export function loadCareerProfile(): CareerProfile {
  try {
    if (typeof window === 'undefined') return createEmptyCareerProfile();
    const raw = window.localStorage.getItem(CAREER_STORAGE_KEY);
    if (!raw) return createEmptyCareerProfile();
    const parsed = JSON.parse(raw) as Partial<CareerProfile>;
    return {
      xp: typeof parsed.xp === 'number' && parsed.xp >= 0 ? Math.floor(parsed.xp) : 0,
      rankedPoints:
        typeof parsed.rankedPoints === 'number' && Number.isFinite(parsed.rankedPoints)
          ? Math.max(0, Math.min(9999, Math.floor(parsed.rankedPoints)))
          : 1000,
      matchesPlayed:
        typeof parsed.matchesPlayed === 'number' && parsed.matchesPlayed >= 0
          ? Math.floor(parsed.matchesPlayed)
          : 0,
      matchesWon:
        typeof parsed.matchesWon === 'number' && parsed.matchesWon >= 0
          ? Math.floor(parsed.matchesWon)
          : 0,
      totalElims:
        typeof parsed.totalElims === 'number' && parsed.totalElims >= 0
          ? Math.floor(parsed.totalElims)
          : 0,
      totalHeadshots:
        typeof parsed.totalHeadshots === 'number' && parsed.totalHeadshots >= 0
          ? Math.floor(parsed.totalHeadshots)
          : 0,
      bestScoreByMode:
        parsed.bestScoreByMode && typeof parsed.bestScoreByMode === 'object'
          ? { ...parsed.bestScoreByMode }
          : {},
    };
  } catch {
    return createEmptyCareerProfile();
  }
}

export function saveCareerProfile(profile: CareerProfile): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota failures
  }
}
