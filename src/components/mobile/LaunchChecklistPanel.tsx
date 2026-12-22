import React, { useState } from 'react';
import { STORE_CHECKLIST_ITEMS } from '../../mobile/mobilePlanData';
import type { ReadinessSummary } from '../../mobile/mobilePlanLogic';

interface LaunchChecklistPanelProps {
  lang: 'tr' | 'en';
  storeChecks: Record<string, boolean>;
  summary: ReadinessSummary;
  onToggleStoreCheck: (itemId: string) => void;
  onExportMarkdown: () => void;
  onCopyMarkdown: () => Promise<boolean>;
  onResetPlan: () => void;
}

export const LaunchChecklistPanel: React.FC<LaunchChecklistPanelProps> = ({
  lang,
  storeChecks,
  summary,
  onToggleStoreCheck,
  onExportMarkdown,
  onCopyMarkdown,
  onResetPlan,
}) => {
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [confirmReset, setConfirmReset] = useState(false);

  const googleItems = STORE_CHECKLIST_ITEMS.filter((i) => i.store === 'google_play');
  const appleItems = STORE_CHECKLIST_ITEMS.filter((i) => i.store === 'app_store');

  const handleCopy = async () => {
    const ok = await onCopyMarkdown();
    setCopyFeedback(ok ? 'copied' : 'failed');
    window.setTimeout(() => setCopyFeedback('idle'), 2500);
  };

  return (
    <div className="space-y-5">
      {/* Export & Plan Controls Bar */}
      <div className="bg-[#090e15] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3
            className="text-sm font-bold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {lang === 'tr'
              ? 'Mağaza Yayın Onay Kapıları & Plan Dışa Aktarma'
              : 'Store Certification Gates & Blueprint Export'}
          </h3>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            {lang === 'tr'
              ? '14 ajanın tüm teslimatlarını, 16 haftalık yol haritasını ve mağaza maddelerini Markdown (.md) olarak indirin.'
              : 'Export all 14 agent specs, 16-week roadmap, and store readiness gates as Markdown (.md).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportMarkdown}
            className="px-3.5 py-2 text-xs font-mono font-bold bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] cursor-pointer whitespace-nowrap"
          >
            {lang === 'tr' ? 'Markdown (.md) İndir' : 'Download Markdown'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="px-3.5 py-2 text-xs font-mono bg-[#13252a] hover:bg-[#1a343b] border border-[#2dd4bf]/60 text-[#2dd4bf] cursor-pointer whitespace-nowrap"
          >
            {copyFeedback === 'copied'
              ? lang === 'tr'
                ? 'Kopyalandı ✓'
                : 'Copied ✓'
              : copyFeedback === 'failed'
              ? lang === 'tr'
                ? 'Kopyalanamadı'
                : 'Copy Failed'
              : lang === 'tr'
              ? 'Panoya Kopyala'
              : 'Copy Blueprint'}
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-2 text-xs font-mono border border-white/15 text-[#94a3b8] hover:text-white cursor-pointer whitespace-nowrap"
            >
              {lang === 'tr' ? 'Sıfırla' : 'Reset'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onResetPlan();
                setConfirmReset(false);
              }}
              className="px-3 py-2 text-xs font-mono bg-[#7f1d1d] border border-[#ef4444] text-white cursor-pointer whitespace-nowrap"
            >
              {lang === 'tr' ? 'Sıfırlamayı Onayla' : 'Confirm Reset'}
            </button>
          )}
        </div>
      </div>

      {/* Split Google Play & Apple App Store Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Google Play Console Column */}
        <section className="bg-[#090e15] border border-white/12 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div>
              <h4
                className="text-sm font-bold text-[#2dd4bf]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Google Play Console (Android)
              </h4>
              <p className="text-[11px] font-mono text-[#94a3b8] tabular-nums">
                {summary.googlePlayDone}/{summary.googlePlayTotal}{' '}
                {lang === 'tr' ? 'madde tamamlandı' : 'gates cleared'}
              </p>
            </div>
            <span className="text-base font-mono font-bold text-white tabular-nums">
              {summary.googlePlayPercent}%
            </span>
          </div>

          <div className="divide-y divide-white/8">
            {googleItems.map((item) => {
              const checked = Boolean(storeChecks[item.id]);
              return (
                <label
                  key={item.id}
                  className="flex items-start gap-3 py-2.5 cursor-pointer group"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleStoreCheck(item.id)}
                    className="mt-0.5 h-4 w-4 accent-[#2dd4bf] shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#64748b]">
                      <span className="text-[#2dd4bf]">{item.ownerAgentCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category[lang]}</span>
                      {item.mandatory && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#f59e0b]">
                            {lang === 'tr' ? 'Zorunlu' : 'Mandatory'}
                          </span>
                        </>
                      )}
                    </div>
                    <div
                      className={`text-xs font-medium leading-snug ${
                        checked ? 'line-through text-[#64748b]' : 'text-white group-hover:text-[#2dd4bf]'
                      }`}
                    >
                      {item.title[lang]}
                    </div>
                    <p className="text-[11px] text-[#94a3b8] leading-relaxed">
                      {item.detail[lang]}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </section>

        {/* Apple App Store Connect Column */}
        <section className="bg-[#090e15] border border-white/12 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div>
              <h4
                className="text-sm font-bold text-[#f59e0b]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Apple App Store Connect (iOS)
              </h4>
              <p className="text-[11px] font-mono text-[#94a3b8] tabular-nums">
                {summary.appStoreDone}/{summary.appStoreTotal}{' '}
                {lang === 'tr' ? 'madde tamamlandı' : 'gates cleared'}
              </p>
            </div>
            <span className="text-base font-mono font-bold text-white tabular-nums">
              {summary.appStorePercent}%
            </span>
          </div>

          <div className="divide-y divide-white/8">
            {appleItems.map((item) => {
              const checked = Boolean(storeChecks[item.id]);
              return (
                <label
                  key={item.id}
                  className="flex items-start gap-3 py-2.5 cursor-pointer group"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleStoreCheck(item.id)}
                    className="mt-0.5 h-4 w-4 accent-[#f59e0b] shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#64748b]">
                      <span className="text-[#f59e0b]">{item.ownerAgentCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category[lang]}</span>
                      {item.mandatory && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#f59e0b]">
                            {lang === 'tr' ? 'Zorunlu' : 'Mandatory'}
                          </span>
                        </>
                      )}
                    </div>
                    <div
                      className={`text-xs font-medium leading-snug ${
                        checked ? 'line-through text-[#64748b]' : 'text-white group-hover:text-[#f59e0b]'
                      }`}
                    >
                      {item.title[lang]}
                    </div>
                    <p className="text-[11px] text-[#94a3b8] leading-relaxed">
                      {item.detail[lang]}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
