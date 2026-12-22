import React, { useEffect, useState } from 'react';
import { t, type LocaleCode } from '../localization/locales';
import type { CareerProfile } from '../game/careerStats';
import { computeRankedLeague } from '../game/rankedLeague';
import { WEAPON_SKINS } from '../game/weaponSkins';
import {
  fetchGlobalLeaderboard,
  type LeaderboardEntryRecord,
} from '../services/cloudProfile';

interface LeaderboardModalProps {
  locale: LocaleCode;
  careerProfile: CareerProfile;
  callsign: string;
  cloudUser: { uid: string; displayName: string | null } | null;
  authBusy: boolean;
  onSignInCloud: () => void;
  onSignOutCloud: () => void;
  onDeleteCloudAccount?: () => Promise<{ ok: boolean; requiresRecentLogin?: boolean }>;
  onClose: () => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  locale,
  careerProfile,
  callsign,
  cloudUser,
  authBusy,
  onSignInCloud,
  onSignOutCloud,
  onDeleteCloudAccount,
  onClose,
}) => {
  const [rows, setRows] = useState<LeaderboardEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

  const league = computeRankedLeague(careerProfile.rankedPoints ?? 1000);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await fetchGlobalLeaderboard(20);
        if (active) setRows(list);
      } catch {
        if (active) setErrorMsg(t(locale, 'UI_LB_LOAD_ERROR'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [locale, cloudUser?.uid, careerProfile.rankedPoints]);

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label="Ranked League Leaderboard"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="tactical-cut w-full max-w-[780px] max-h-[88vh] overflow-y-auto bg-[#0c1219] border border-[#f59e0b]/45 p-5 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2
              className="text-xl font-bold tracking-wider text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_LB_TITLE')}
            </h2>
            <p className="text-xs text-[#94a3b8] mt-0.5">
              {t(locale, 'UI_LB_SUBTITLE')}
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

        {/* Player Ranked League Card + Optional Cloud Sync */}
        <div className="bg-[#090e15] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 flex-1">
            <div className="flex items-center gap-2.5">
              <span
                className="text-sm font-bold tracking-wider"
                style={{ fontFamily: 'var(--font-display)', color: league.tier.colorHex }}
              >
                {locale === 'tr-TR' ? league.tier.nameTr : league.tier.nameEn}
              </span>
              <span className="text-xs font-mono text-white tabular-nums">
                {league.rp} RP
              </span>
              <span className="text-[11px] font-mono text-[#94a3b8]">
                · {callsign}
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#1a2433]">
              <div
                className="h-full transition-all duration-200"
                style={{
                  width: `${Math.max(6, Math.round(league.progressRatio * 100))}%`,
                  backgroundColor: league.tier.colorHex,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[#94a3b8] tabular-nums">
              <span>
                {careerProfile.matchesWon}W / {careerProfile.matchesPlayed}M · {careerProfile.totalElims}{' '}
                {t(locale, 'UI_STAT_ELIMS')}
              </span>
              {league.nextTier && (
                <span>
                  → {locale === 'tr-TR' ? league.nextTier.nameTr : league.nextTier.nameEn} ({league.nextTier.minRp} RP)
                </span>
              )}
            </div>
          </div>

          <div className="shrink-0">
            {cloudUser ? (
              <div className="flex flex-col items-end gap-1.5">
                <span className="text-[11px] font-mono text-[#2dd4bf]">
                  {t(locale, 'UI_CLOUD_SYNCED')} · {cloudUser.displayName ?? callsign}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={onSignOutCloud}
                    className="px-3 py-1.5 text-[11px] font-mono border border-white/15 text-[#94a3b8] hover:text-white cursor-pointer"
                  >
                    {t(locale, 'UI_CLOUD_SIGNOUT')}
                  </button>
                  {onDeleteCloudAccount && !confirmDeleteStep && (
                    <button
                      type="button"
                      data-testid="lb-delete-account-btn"
                      disabled={authBusy}
                      onClick={() => {
                        setDeleteNotice(null);
                        setConfirmDeleteStep(true);
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-mono border border-[#ef4444]/40 text-[#f87171] hover:bg-[#ef4444]/15 cursor-pointer"
                    >
                      {locale === 'tr-TR' ? 'Hesabı Sil' : 'Delete Account'}
                    </button>
                  )}
                </div>
                {onDeleteCloudAccount && confirmDeleteStep && (
                  <div className="flex items-center gap-1.5 bg-[#1b0e12] border border-[#ef4444]/50 px-2.5 py-1.5">
                    <span className="text-[10px] font-mono text-[#fca5a5]">
                      {locale === 'tr-TR'
                        ? 'Bulut verileri kalıcı silinsin mi?'
                        : 'Permanently erase cloud data?'}
                    </span>
                    <button
                      type="button"
                      data-testid="lb-confirm-delete-btn"
                      disabled={authBusy}
                      onClick={async () => {
                        const res = await onDeleteCloudAccount();
                        setConfirmDeleteStep(false);
                        if (res.requiresRecentLogin) {
                          setDeleteNotice(
                            locale === 'tr-TR'
                              ? 'Güvenlik için yeniden giriş yapıp tekrar deneyin.'
                              : 'Please sign in again recently to confirm deletion.'
                          );
                        } else if (res.ok) {
                          setDeleteNotice(
                            locale === 'tr-TR'
                              ? 'Bulut hesabı ve kayıtları silindi.'
                              : 'Cloud account and records deleted.'
                          );
                        }
                      }}
                      className="px-2 py-0.5 bg-[#ef4444] text-white text-[10px] font-mono font-bold cursor-pointer"
                    >
                      {locale === 'tr-TR' ? 'EVET, SİL' : 'CONFIRM'}
                    </button>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => setConfirmDeleteStep(false)}
                      className="px-2 py-0.5 border border-white/20 text-[#cbd5e1] text-[10px] font-mono cursor-pointer"
                    >
                      {locale === 'tr-TR' ? 'İPTAL' : 'CANCEL'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                data-testid="lb-cloud-signin-btn"
                disabled={authBusy}
                onClick={onSignInCloud}
                className="tactical-cut-sm px-4 py-2.5 bg-[#13252a] hover:bg-[#193239] border border-[#2dd4bf] text-xs font-mono text-[#2dd4bf] font-semibold cursor-pointer whitespace-nowrap"
              >
                {authBusy ? '...' : t(locale, 'UI_CLOUD_SIGNIN_CTA')}
              </button>
            )}
            {deleteNotice && (
              <div className="mt-1.5 text-right text-[10px] font-mono text-[#fbbf24]">
                {deleteNotice}
              </div>
            )}
          </div>
        </div>

        {/* Global Ranked Leaderboard Table */}
        <div className="bg-[#090e15] border border-white/10 overflow-hidden">
          <div className="grid grid-cols-12 px-3.5 py-2 border-b border-white/10 text-[11px] font-mono uppercase text-[#94a3b8]">
            <span className="col-span-1">#</span>
            <span className="col-span-4">{t(locale, 'UI_MP_CALLSIGN')}</span>
            <span className="col-span-3">{t(locale, 'UI_LB_LEAGUE')}</span>
            <span className="col-span-2 text-right">RP</span>
            <span className="col-span-2 text-right">{t(locale, 'UI_LB_WINS')}</span>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs font-mono text-[#64748b]">
              {t(locale, 'UI_LB_LOADING')}
            </div>
          ) : errorMsg ? (
            <div className="py-8 text-center text-xs font-mono text-[#f59e0b]">
              {errorMsg}
            </div>
          ) : rows.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#64748b]">
              {t(locale, 'UI_LB_EMPTY')}
            </div>
          ) : (
            <div className="divide-y divide-white/5 max-h-[320px] overflow-y-auto">
              {rows.map((row, idx) => {
                const rowLeague = computeRankedLeague(row.rankedPoints);
                const skinSpec = WEAPON_SKINS[row.favoriteSkin] ?? WEAPON_SKINS.otuken_steel;
                const isSelf = cloudUser?.uid === row.uid;
                return (
                  <div
                    key={row.uid}
                    className={`grid grid-cols-12 items-center px-3.5 py-2 text-xs font-mono tabular-nums ${
                      isSelf ? 'bg-[#13252a]/70 text-white' : 'text-[#cbd5e1]'
                    }`}
                  >
                    <span className="col-span-1 text-[#f59e0b] font-bold">{idx + 1}</span>
                    <span className="col-span-4 flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 shrink-0 border border-white/25"
                        style={{
                          background: `linear-gradient(135deg, ${skinSpec.swatchPrimary} 40%, ${skinSpec.swatchAccent} 100%)`,
                        }}
                      />
                      <span className="truncate">{row.callsign}</span>
                    </span>
                    <span
                      className="col-span-3 text-[11px] truncate"
                      style={{ color: rowLeague.tier.colorHex }}
                    >
                      {locale === 'tr-TR' ? rowLeague.tier.nameTr : rowLeague.tier.nameEn}
                    </span>
                    <span className="col-span-2 text-right font-semibold text-white">
                      {row.rankedPoints}
                    </span>
                    <span className="col-span-2 text-right text-[#94a3b8]">
                      {row.matchesWon}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
