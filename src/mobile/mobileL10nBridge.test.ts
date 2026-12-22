import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCALIZATION_TABLE } from '../localization/locales';
import {
  escapeAndroidXmlString,
  generateMobileLocalizationArtifacts,
  type XCStringsCatalog,
} from './mobileL10nBridge';

test('mobile localization bridge exports 100% of TR/EN keys into iOS String Catalog and Android XML', () => {
  const artifacts = generateMobileLocalizationArtifacts();
  const expectedKeys = Object.keys(LOCALIZATION_TABLE['en-US']);

  assert.equal(artifacts.keyCount, expectedKeys.length);
  assert.ok(artifacts.keyCount > 100, 'Expected full game localization catalog');

  const parsed = JSON.parse(artifacts.iosXcstringsJson) as XCStringsCatalog;
  assert.equal(parsed.sourceLanguage, 'tr');
  assert.equal(parsed.version, '1.0');
  assert.equal(Object.keys(parsed.strings).length, expectedKeys.length);

  // Spot check key Lobby, Mode, and Operator strings
  assert.equal(parsed.strings.GAME_TITLE.localizations.tr.stringUnit.value, LOCALIZATION_TABLE['tr-TR'].GAME_TITLE);
  assert.equal(parsed.strings.GAME_TITLE.localizations.en.stringUnit.value, LOCALIZATION_TABLE['en-US'].GAME_TITLE);
  assert.ok(artifacts.androidTrXml.includes('name="mode_otuken_name"'));
  assert.ok(artifacts.androidEnXml.includes('name="op_borte_name"'));
});

test('escapeAndroidXmlString safely escapes XML entities and Android apostrophes', () => {
  const escaped = escapeAndroidXmlString("Tonyukuk'un <A & B> \"Fedaileri\"");
  assert.equal(escaped, "Tonyukuk\\'un &lt;A &amp; B&gt; \\\"Fedaileri\\\"");
});
