import fs from 'node:fs';
import path from 'node:path';
import { resolveMobileAttestationConfig } from '../src/server/mobileAttestation';
import { resolveServerRegion, isSafeRedisRestUrl } from '../src/server/clusterCoordinator';

const root = process.cwd();

function exists(relPath: string): boolean {
  return fs.existsSync(path.join(root, relPath));
}

const checks = [
  { label: 'Android Gradle app config', ok: exists('mobile/android/app/build.gradle.kts') },
  { label: 'Android ProGuard rules', ok: exists('mobile/android/app/proguard-rules.pro') },
  { label: 'Android Play Store listing metadata', ok: exists('mobile/android/release/play-store-listing.json') },
  { label: 'Android CI release workflow', ok: exists('.github/workflows/android-release.yml') },
  { label: 'iOS Swift Package manifest', ok: exists('mobile/ios/Package.swift') },
  { label: 'iOS Info.plist & PrivacyInfo.xcprivacy', ok: exists('mobile/ios/Sources/Info.plist') && exists('mobile/ios/Sources/PrivacyInfo.xcprivacy') },
  { label: 'iOS Xcode Cloud post-clone script', ok: exists('mobile/ios/ci_scripts/ci_post_clone.sh') },
  { label: 'iOS CI parity workflow', ok: exists('.github/workflows/ios-parity.yml') },
  { label: 'C++20 shared core CMakeLists', ok: exists('mobile/shared-core/CMakeLists.txt') },
  { label: 'Shared asset manifest', ok: exists('mobile/shared-core/asset_manifest.json') },
];

const attest = resolveMobileAttestationConfig(process.env);
const redisUrl = process.env.CLUSTER_REDIS_REST_URL?.trim() ?? '';
const redisReady = Boolean(redisUrl && process.env.CLUSTER_REDIS_REST_TOKEN?.trim() && isSafeRedisRestUrl(redisUrl));
const region = resolveServerRegion(process.env.SERVER_REGION ?? process.env.REGION);

console.log('=== Sentinels Mobile & Cluster Readiness Report ===');
console.log(`Server region: ${region}`);
console.log(`Cluster adapter: ${redisReady ? 'redis-rest (configured)' : 'in-memory (single-node; set CLUSTER_REDIS_REST_URL + CLUSTER_REDIS_REST_TOKEN for horizontal scale)'}`);
console.log('');
console.log('Repository packaging assets:');
for (const c of checks) {
  console.log(`  [${c.ok ? 'OK' : 'MISSING'}] ${c.label}`);
}
console.log('');
console.log('Live store & signing credentials (runtime env):');
console.log(`  [${attest.androidConfigured ? 'CONFIGURED' : 'PENDING'}] Google Play Integrity (PLAY_INTEGRITY_SERVICE_ACCOUNT + PLAY_INTEGRITY_PACKAGE_NAME)`);
console.log(`  [${attest.iosConfigured && attest.appleRootCaPem ? 'CONFIGURED' : 'PENDING'}] Apple App Attest (APPLE_APP_ATTEST_KEY_ID + TEAM_ID + BUNDLE_ID + ROOT_CA_PEM)`);
console.log(`  [${process.env.ANDROID_KEYSTORE_BASE64 ? 'CONFIGURED' : 'PENDING'}] Android Release Keystore (external CI secret)`);
console.log(`  [${process.env.APPLE_SIGNING_IDENTITY ? 'CONFIGURED' : 'PENDING'}] iOS Code Signing / macOS Runner (external Xcode Cloud / macOS CI)`);

const missingAssets = checks.filter((c) => !c.ok).length;
if (missingAssets > 0) {
  process.exitCode = 1;
}
