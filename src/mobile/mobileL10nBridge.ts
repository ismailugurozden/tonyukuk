import { LOCALIZATION_TABLE, type LocalizationKey } from '../localization/locales';

export interface XCStringsCatalog {
  sourceLanguage: string;
  version: string;
  strings: Record<
    string,
    {
      extractionState: 'manual';
      localizations: {
        tr: { stringUnit: { state: 'translated'; value: string } };
        en: { stringUnit: { state: 'translated'; value: string } };
      };
    }
  >;
}

export function escapeAndroidXmlString(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n');
}

export function buildAndroidStringsXml(
  entries: Record<string, string>,
  localeComment: string
): string {
  const keys = Object.keys(entries).sort();
  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<!-- Auto-generated from src/localization/locales.ts (${localeComment}) -->`,
    '<resources>',
  ];
  for (const key of keys) {
    const androidKey = key.toLowerCase();
    lines.push(`    <string name="${androidKey}">${escapeAndroidXmlString(entries[key])}</string>`);
  }
  lines.push('</resources>', '');
  return lines.join('\n');
}

export function buildIosStringCatalog(
  trEntries: Record<string, string>,
  enEntries: Record<string, string>
): XCStringsCatalog {
  const keys = Object.keys(enEntries).sort();
  const strings: XCStringsCatalog['strings'] = {};

  for (const key of keys) {
    strings[key] = {
      extractionState: 'manual',
      localizations: {
        tr: {
          stringUnit: {
            state: 'translated',
            value: trEntries[key] ?? enEntries[key],
          },
        },
        en: {
          stringUnit: {
            state: 'translated',
            value: enEntries[key],
          },
        },
      },
    };
  }

  return {
    sourceLanguage: 'tr',
    version: '1.0',
    strings,
  };
}

export function generateMobileLocalizationArtifacts(): {
  keyCount: number;
  iosXcstringsJson: string;
  androidEnXml: string;
  androidTrXml: string;
} {
  const trTable = LOCALIZATION_TABLE['tr-TR'] as Record<LocalizationKey, string>;
  const enTable = LOCALIZATION_TABLE['en-US'] as Record<LocalizationKey, string>;
  const catalog = buildIosStringCatalog(trTable, enTable);

  return {
    keyCount: Object.keys(enTable).length,
    iosXcstringsJson: `${JSON.stringify(catalog, null, 2)}\n`,
    androidEnXml: buildAndroidStringsXml(enTable, 'en-US'),
    androidTrXml: buildAndroidStringsXml(trTable, 'tr-TR'),
  };
}
