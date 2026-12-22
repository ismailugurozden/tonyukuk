import { deleteUser, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { CareerProfile } from '../game/careerStats';
import { sanitizeCallsign, sanitizeOperatorId, sanitizeWeaponId } from '../game/multiplayerProtocol';
import { sanitizeCareerInvariants } from '../game/rankedLeague';
import type { OperatorId, WeaponId } from '../game/types';
import { sanitizeWeaponSkinId, sanitizeWeaponSkins, type WeaponSkinId } from '../game/weaponSkins';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';

export interface CloudPlayerDocument {
  uid: string;
  callsign: string;
  xp: number;
  rankedPoints: number;
  matchesPlayed: number;
  matchesWon: number;
  totalElims: number;
  totalHeadshots: number;
  preferredOperator: OperatorId;
  preferredWeapon: WeaponId;
  weaponSkins: Record<WeaponId, WeaponSkinId>;
}

export interface LeaderboardEntryRecord {
  uid: string;
  callsign: string;
  rankedPoints: number;
  xp: number;
  matchesWon: number;
  totalElims: number;
  favoriteSkin: WeaponSkinId;
}

const PRIMARY_WEAPONS_SET = new Set<WeaponId>(['mpt76x', 'ak38', 'kirgiz9', 'bora338', 'turan12']);

function sanitizePrimaryWeapon(raw: unknown): WeaponId {
  const id = sanitizeWeaponId(raw);
  return PRIMARY_WEAPONS_SET.has(id) ? id : 'mpt76x';
}

export async function signInWithGoogleCloud(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutGoogleCloud(): Promise<void> {
  await signOut(auth);
}

export interface AccountDeletionResult {
  ok: boolean;
  requiresRecentLogin?: boolean;
  errorCode?: string;
}

/**
 * In-app cloud account & Firestore data deletion (Apple Guideline 5.1.1(v) & Google Play Data Safety).
 * Deletes owner-scoped players/{uid} and leaderboard/{uid} documents, then removes the Firebase Auth user.
 */
export async function deleteCloudAccountAndData(uid: string): Promise<AccountDeletionResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) {
    return { ok: false, errorCode: 'NOT_SIGNED_IN' };
  }

  const playerPath = `players/${uid}`;
  try {
    await deleteDoc(doc(db, 'players', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, playerPath);
  }

  const lbPath = `leaderboard/${uid}`;
  try {
    await deleteDoc(doc(db, 'leaderboard', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, lbPath);
  }

  try {
    await deleteUser(currentUser);
    return { ok: true };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (code === 'auth/requires-recent-login') {
      return { ok: false, requiresRecentLogin: true, errorCode: code };
    }
    await signOut(auth);
    return { ok: true };
  }
}

export async function fetchCloudPlayerProfile(uid: string): Promise<CloudPlayerDocument | null> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return null;
  const path = `players/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'players', uid));
    if (!snap.exists()) return null;
    const raw = snap.data();
    const career = sanitizeCareerInvariants({
      xp: Number(raw.xp ?? 0),
      rankedPoints: Number(raw.rankedPoints ?? 1000),
      matchesPlayed: Number(raw.matchesPlayed ?? 0),
      matchesWon: Number(raw.matchesWon ?? 0),
      totalElims: Number(raw.totalElims ?? 0),
      totalHeadshots: Number(raw.totalHeadshots ?? 0),
      bestScoreByMode: {},
    });

    return {
      uid,
      callsign: sanitizeCallsign(raw.callsign, 'FEDAI'),
      xp: career.xp,
      rankedPoints: career.rankedPoints,
      matchesPlayed: career.matchesPlayed,
      matchesWon: career.matchesWon,
      totalElims: career.totalElims,
      totalHeadshots: career.totalHeadshots,
      preferredOperator: sanitizeOperatorId(raw.preferredOperator),
      preferredWeapon: sanitizePrimaryWeapon(raw.preferredWeapon),
      weaponSkins: sanitizeWeaponSkins(raw.weaponSkins),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncCloudProfileAndLeaderboard(params: {
  uid: string;
  callsign: string;
  career: CareerProfile;
  preferredOperator: OperatorId;
  preferredWeapon: WeaponId;
  weaponSkins: Record<WeaponId, WeaponSkinId>;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.uid || !currentUser.emailVerified) {
    return;
  }

  const safeCareer = sanitizeCareerInvariants(params.career);
  const safeCallsign = sanitizeCallsign(params.callsign, 'FEDAI');
  const safeOperator = sanitizeOperatorId(params.preferredOperator);
  const safePrimary = sanitizePrimaryWeapon(params.preferredWeapon);
  const safeSkins = sanitizeWeaponSkins(params.weaponSkins);
  const favoriteSkin = sanitizeWeaponSkinId(safeSkins[safePrimary], 'otuken_steel');

  const playerPath = `players/${params.uid}`;
  const playerRef = doc(db, 'players', params.uid);
  try {
    const existingPlayer = await getDoc(playerRef);
    if (!existingPlayer.exists()) {
      await setDoc(playerRef, {
        uid: params.uid,
        callsign: safeCallsign,
        xp: safeCareer.xp,
        rankedPoints: safeCareer.rankedPoints,
        matchesPlayed: safeCareer.matchesPlayed,
        matchesWon: safeCareer.matchesWon,
        totalElims: safeCareer.totalElims,
        totalHeadshots: safeCareer.totalHeadshots,
        preferredOperator: safeOperator,
        preferredWeapon: safePrimary,
        weaponSkins: safeSkins,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(playerRef, {
        callsign: safeCallsign,
        xp: safeCareer.xp,
        rankedPoints: safeCareer.rankedPoints,
        matchesPlayed: safeCareer.matchesPlayed,
        matchesWon: safeCareer.matchesWon,
        totalElims: safeCareer.totalElims,
        totalHeadshots: safeCareer.totalHeadshots,
        preferredOperator: safeOperator,
        preferredWeapon: safePrimary,
        weaponSkins: safeSkins,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, playerPath);
  }

  const lbPath = `leaderboard/${params.uid}`;
  const lbRef = doc(db, 'leaderboard', params.uid);
  try {
    const existingLb = await getDoc(lbRef);
    if (!existingLb.exists()) {
      await setDoc(lbRef, {
        uid: params.uid,
        callsign: safeCallsign,
        rankedPoints: safeCareer.rankedPoints,
        xp: safeCareer.xp,
        matchesWon: safeCareer.matchesWon,
        totalElims: safeCareer.totalElims,
        favoriteSkin,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(lbRef, {
        callsign: safeCallsign,
        rankedPoints: safeCareer.rankedPoints,
        xp: safeCareer.xp,
        matchesWon: safeCareer.matchesWon,
        totalElims: safeCareer.totalElims,
        favoriteSkin,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, lbPath);
  }
}

export async function fetchGlobalLeaderboard(maxEntries = 20): Promise<LeaderboardEntryRecord[]> {
  const path = 'leaderboard';
  const boundedLimit = Math.min(50, Math.max(10, maxEntries));
  try {
    let snap;
    try {
      const orderedQuery = query(
        collection(db, path),
        where('isPublic', '==', true),
        orderBy('rankedPoints', 'desc'),
        orderBy(documentId(), 'asc'),
        limit(boundedLimit)
      );
      snap = await getDocs(orderedQuery);
    } catch (orderErr) {
      const code =
        typeof orderErr === 'object' && orderErr !== null && 'code' in orderErr
          ? String((orderErr as { code?: unknown }).code ?? '')
          : '';
      if (code !== 'failed-precondition') {
        throw orderErr;
      }
      const fallbackQuery = query(
        collection(db, path),
        where('isPublic', '==', true),
        limit(100)
      );
      snap = await getDocs(fallbackQuery);
    }
    const rows: LeaderboardEntryRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      rows.push({
        uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
        callsign: sanitizeCallsign(d.callsign, 'FEDAI'),
        rankedPoints: Number.isFinite(Number(d.rankedPoints)) ? Math.round(Number(d.rankedPoints)) : 1000,
        xp: Number.isFinite(Number(d.xp)) ? Math.round(Number(d.xp)) : 0,
        matchesWon: Number.isFinite(Number(d.matchesWon)) ? Math.round(Number(d.matchesWon)) : 0,
        totalElims: Number.isFinite(Number(d.totalElims)) ? Math.round(Number(d.totalElims)) : 0,
        favoriteSkin: sanitizeWeaponSkinId(d.favoriteSkin, 'otuken_steel'),
      });
    });
    rows.sort((a, b) => b.rankedPoints - a.rankedPoints || b.xp - a.xp);
    return rows.slice(0, maxEntries);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
