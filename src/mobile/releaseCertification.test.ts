import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();

describe('Phase 6 Store Certification & Global Launch Gates (AND-07 / IOS-07)', () => {
  it('verifies Android AAB, Target SDK 35, 16 KB page alignment, 4 PAD arena packs, and Baseline Profile', () => {
    const gradle = fs.readFileSync(path.join(ROOT, 'mobile/android/app/build.gradle.kts'), 'utf8');
    const settings = fs.readFileSync(path.join(ROOT, 'mobile/android/settings.gradle.kts'), 'utf8');
    const baseline = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/baseline-prof.txt'),
      'utf8'
    );

    assert.match(gradle, /targetSdk\s*=\s*35/);
    assert.match(gradle, /versionName\s*=\s*"1\.0\.0"/);
    assert.match(gradle, /arm64-v8a/);
    assert.match(gradle, /max-page-size=16384/);
    assert.match(gradle, /enableSplit\s*=\s*true/);

    const arenaPacks = [
      'arena_silk_citadel',
      'arena_caspian_rig',
      'arena_orkhon_valley',
      'arena_altai_vault',
    ];
    for (const pack of arenaPacks) {
      assert.ok(gradle.includes(`":${pack}"`), `Missing PAD pack ${pack} in build.gradle.kts`);
      assert.ok(settings.includes(`":${pack}"`), `Missing PAD pack ${pack} in settings.gradle.kts`);
    }

    assert.ok(baseline.includes('MainActivity;->onCreate'));
    assert.ok(baseline.includes('VulkanPipelineManager'));
    assert.ok(baseline.includes('PlayAssetDeliveryManager'));
  });

  it('verifies Android 20-device Firebase Test Lab QA matrix and Google Play listing & Data Safety', () => {
    const matrix = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'mobile/android/release/firebase-test-lab-matrix.json'), 'utf8')
    );
    const listing = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'mobile/android/release/play-store-listing.json'), 'utf8')
    );

    assert.equal(matrix.targetSdk, 35);
    assert.equal(matrix.pageAlignmentKb, 16);
    assert.equal(matrix.devices.length, 20);
    assert.ok(matrix.vitalsGates.maxInitialAabMb <= 140);
    assert.ok(matrix.vitalsGates.minCrashFreeSessionPercent >= 99.6);
    assert.ok(matrix.vitalsGates.maxAnrRatePercent <= 0.47);
    assert.ok(matrix.vitalsGates.maxSkinTempC <= 41.0);

    assert.equal(listing.applicationId, 'com.tonyukuk.sentinels');
    assert.deepEqual(listing.stagedRolloutPercentages, [10, 50, 100]);
    assert.equal(listing.dataSafety.collectsPiiOnPublicLeaderboard, false);
    assert.equal(listing.dataSafety.supportsInAppAccountDeletion, true);
    assert.equal(listing.dataSafety.playIntegrityRequiredForRanked, true);
    assert.ok(listing.storeListings['tr-TR'].title.length > 5);
    assert.ok(listing.storeListings['en-US'].title.length > 5);
  });

  it('verifies iOS Metal 3 capability, ATS strict TLS 1.3, PrivacyInfo.xcprivacy, ODR packs, and App Store release', () => {
    const plist = fs.readFileSync(path.join(ROOT, 'mobile/ios/Sources/Info.plist'), 'utf8');
    const privacy = fs.readFileSync(
      path.join(ROOT, 'mobile/ios/Sources/PrivacyInfo.xcprivacy'),
      'utf8'
    );
    const ciScript = fs.readFileSync(path.join(ROOT, 'mobile/ios/ci_scripts/ci_post_clone.sh'), 'utf8');
    const release = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'mobile/ios/release/app-store-release.json'), 'utf8')
    );

    // Strict ATS & Metal 3 capabilities in Info.plist
    assert.match(plist, /<key>NSAllowsArbitraryLoads<\/key>\s*<false\/>/);
    assert.ok(plist.includes('<string>metal</string>'));
    assert.ok(plist.includes('<string>arm64</string>'));

    // PrivacyInfo.xcprivacy declares zero tracking
    assert.match(privacy, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
    assert.ok(privacy.includes('NSPrivacyAccessedAPICategoryUserDefaults'));

    // Xcode Cloud script runs C++20 golden parity & plutil lint
    assert.ok(ciScript.includes('golden_parity_test.cpp'));
    assert.ok(ciScript.includes('PrivacyInfo.xcprivacy'));

    // App Store release & TestFlight gates
    assert.equal(release.bundleId, 'com.tonyukuk.sentinels');
    assert.ok(release.maxInitialIpaMb <= 180);
    assert.equal(release.odrArenaPacks.length, 4);
    assert.ok(release.testFlightGates.minCrashFreePercent >= 99.7);
    assert.ok(release.testFlightGates.maxSustainedPowerWatts <= 4.5);
    assert.equal(release.appReviewCompliance.signInWithAppleGuideline48, true);
    assert.equal(release.appReviewCompliance.inAppAccountDeletionGuideline511v, true);
    assert.deepEqual(release.stagedRolloutPercentages, [10, 50, 100]);
    assert.ok(release.localizations['tr-TR'].name.length > 5);
    assert.ok(release.localizations['en-US'].name.length > 5);
  });

  it('verifies C++20 explosion VFX, unified asset manifest, native Vulkan/Metal VFX, bridges, and Cloud CI workflows', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'mobile/shared-core/asset_manifest.json'), 'utf8')
    );
    assert.equal(manifest.arenas.length, 4);
    assert.equal(manifest.operators.length, 6);
    assert.equal(manifest.weapons.length, 6);
    assert.equal(manifest.skins.length, 4);
    assert.equal(manifest.vfxPools.maxConcurrentExplosions, 8);
    assert.equal(manifest.vfxPools.maxGroundScorchDecals, 12);
    assert.equal(manifest.vfxPools.maxSparkParticles, 280);

    const vfxHeader = fs.readFileSync(
      path.join(ROOT, 'mobile/shared-core/sentinels_explosion_vfx.hpp'),
      'utf8'
    );
    assert.ok(vfxHeader.includes('evaluateExplosionPhase'));
    assert.ok(vfxHeader.includes('selectExplosionPoolIndex'));

    // Android Vulkan VFX, surface view, ProGuard & JNI bridge
    const proguard = fs.readFileSync(path.join(ROOT, 'mobile/android/app/proguard-rules.pro'), 'utf8');
    const vkVert = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/shaders/explosion_vfx.vert'),
      'utf8'
    );
    const vkFrag = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/shaders/explosion_vfx.frag'),
      'utf8'
    );
    const surfaceView = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/java/com/tonyukuk/sentinels/VulkanGameSurfaceView.kt'),
      'utf8'
    );
    const vfxPool = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/java/com/tonyukuk/sentinels/ExplosionVfxPool.kt'),
      'utf8'
    );
    const jniCpp = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/cpp/sentinels_jni.cpp'),
      'utf8'
    );
    assert.ok(proguard.includes('com.tonyukuk.sentinels.NativeCoreBridge'));
    assert.ok(vkVert.includes('#version 450'));
    assert.ok(vkFrag.includes('#version 450'));
    assert.ok(surfaceView.includes('ExplosionVfxPool'));
    assert.ok(vfxPool.includes('NativeCoreBridge'));
    assert.ok(jniCpp.includes('nativeEvaluateExplosionPhase'));
    assert.ok(jniCpp.includes('nativeSelectExplosionPoolIndex'));

    // iOS Metal 3 VFX shader, Obj-C++ bridge & renderer pipelines
    const metalVfx = fs.readFileSync(
      path.join(ROOT, 'mobile/ios/Sources/Shaders/ExplosionVFX.metal'),
      'utf8'
    );
    const iosBridgeHeader = fs.readFileSync(
      path.join(ROOT, 'mobile/ios/Sources/SentinelsCoreBridge.h'),
      'utf8'
    );
    const iosBridgeImpl = fs.readFileSync(
      path.join(ROOT, 'mobile/ios/Sources/SentinelsCoreBridge.mm'),
      'utf8'
    );
    const metalRenderer = fs.readFileSync(
      path.join(ROOT, 'mobile/ios/Sources/MetalSceneRenderer.swift'),
      'utf8'
    );
    assert.ok(metalVfx.includes('explosionVfxVertex'));
    assert.ok(metalVfx.includes('explosionVfxFragment'));
    assert.ok(iosBridgeHeader.includes('st_evaluate_explosion_phase'));
    assert.ok(iosBridgeHeader.includes('st_select_explosion_pool_index'));
    assert.ok(iosBridgeImpl.includes('sentinels_explosion_vfx.hpp'));
    assert.ok(metalRenderer.includes('ExplosionVFX_Additive'));
    assert.ok(metalRenderer.includes('ExplosionVFX_Alpha'));

    // Cloud CI workflows
    const androidCi = fs.readFileSync(
      path.join(ROOT, '.github/workflows/android-release.yml'),
      'utf8'
    );
    const iosCi = fs.readFileSync(
      path.join(ROOT, '.github/workflows/ios-parity.yml'),
      'utf8'
    );
    assert.ok(androidCi.includes('golden_parity_test.cpp'));
    assert.ok(androidCi.includes('bundleRelease'));
    assert.ok(iosCi.includes('golden_parity_test.cpp'));
    assert.ok(iosCi.includes('ExplosionVFX.metal'));
  });
});
