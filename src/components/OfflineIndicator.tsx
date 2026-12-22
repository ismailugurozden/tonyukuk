import React from 'react';
import type { LocaleCode } from '../localization/locales';
import { useOnlineStatus } from '../hooks/usePWAInstall';

interface OfflineIndicatorProps {
  locale: LocaleCode;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ locale }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 px-3.5 py-2 bg-[#1c1409]/95 border border-[#f59e0b]/70 text-xs font-mono text-[#fde68a]"
    >
      {locale === 'tr-TR'
        ? 'Çevrimdışı Mod · Bot antrenmanı ve yerel kayıt aktif'
        : 'Offline Mode · Bot training & local save active'}
    </div>
  );
};
