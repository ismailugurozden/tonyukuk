import fs from 'node:fs';
import path from 'node:path';
import { generateMobileLocalizationArtifacts } from '../src/mobile/mobileL10nBridge';

const root = process.cwd();
const { keyCount, iosXcstringsJson, androidEnXml, androidTrXml } =
  generateMobileLocalizationArtifacts();

const targets: Array<{ relPath: string; content: string }> = [
  {
    relPath: 'mobile/ios/Sources/Localizable.xcstrings',
    content: iosXcstringsJson,
  },
  {
    relPath: 'mobile/android/app/src/main/res/values/strings.xml',
    content: androidEnXml,
  },
  {
    relPath: 'mobile/android/app/src/main/res/values-tr/strings.xml',
    content: androidTrXml,
  },
];

for (const target of targets) {
  const fullPath = path.join(root, target.relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, target.content, 'utf8');
  console.log(`Generated ${target.relPath} (${keyCount} keys)`);
}
