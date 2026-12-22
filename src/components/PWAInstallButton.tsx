import React, { useState } from 'react';
import type { LocaleCode } from '../localization/locales';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  locale: LocaleCode;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ locale }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const isTr = locale === 'tr-TR';

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => void install()}
        className="tactical-cut-sm px-3 py-2 text-xs font-mono font-semibold tracking-wider bg-[#1a1f28]/95 border border-[#f59e0b]/70 text-[#fde68a] hover:bg-[#242b38] transition-colors cursor-pointer whitespace-nowrap"
      >
        {isTr ? 'UYGULAMAYI KUR' : 'INSTALL APP'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          data-testid="pwa-ios-install-btn"
          onClick={() => setShowIOSGuide(true)}
          className="tactical-cut-sm px-3 py-2 text-xs font-mono font-semibold tracking-wider bg-[#1a1f28]/95 border border-[#f59e0b]/70 text-[#fde68a] hover:bg-[#242b38] transition-colors cursor-pointer whitespace-nowrap"
        >
          {isTr ? 'iOS ANA EKRANA EKLE' : 'INSTALL ON iOS'}
        </button>

        {showIOSGuide && (
          <div
            data-modal="true"
            role="dialog"
            aria-modal="true"
            aria-label={isTr ? 'iOS Kurulum Rehberi' : 'iOS Install Guide'}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 pointer-events-auto"
          >
            <div className="tactical-cut w-full max-w-[380px] bg-[#0c1219] border border-[#f59e0b]/55 p-5 space-y-4">
              <h3
                className="text-base font-bold text-white tracking-wide"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {isTr ? 'iPhone / iPad Kurulumu' : 'Install on iPhone / iPad'}
              </h3>
              <ol className="text-xs text-[#cbd5e1] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  {isTr
                    ? 'Safari alt araç çubuğundaki Paylaş düğmesine dokunun.'
                    : 'Tap the Share button in the Safari toolbar.'}
                </li>
                <li>
                  {isTr
                    ? 'Aşağı kaydırın ve Ana Ekrana Ekle seçeneğini seçin.'
                    : 'Scroll down and tap Add to Home Screen.'}
                </li>
                <li>
                  {isTr
                    ? 'Tam ekran yatay mobil modda başlatmak için Ekle deyin.'
                    : 'Tap Add to launch in full-screen landscape mobile mode.'}
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 text-xs font-mono font-bold bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] cursor-pointer"
              >
                {isTr ? 'Anladım' : 'Got It'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
