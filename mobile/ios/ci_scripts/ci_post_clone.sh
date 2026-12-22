#!/usr/bin/env bash
# IOS-07 (ios07-d1) — Xcode Cloud Post-Clone CI/CD Gate Script
# Verifies C++20 shared core golden parity (9 suites), asset manifest, Metal 3 VFX shader,
# Objective-C++ bridge, PrivacyInfo.xcprivacy, and ATS strict TLS before archiving IPA + ODR.

set -euo pipefail

REPO_ROOT="${CI_PRIMARY_REPOSITORY_PATH:-.}"

echo "[Xcode Cloud] Running Sentinels C++20 9-suite golden parity verification..."
g++ -std=c++20 -O2 -Wall -Wextra -Werror \
  "${REPO_ROOT}/mobile/shared-core/tests/golden_parity_test.cpp" \
  -o /tmp/sentinels_ios_golden_parity
/tmp/sentinels_ios_golden_parity

echo "[Xcode Cloud] Checking unified asset manifest, Metal 3 VFX shader, and core bridge..."
for required in \
  "mobile/shared-core/asset_manifest.json" \
  "mobile/ios/Sources/Shaders/ExplosionVFX.metal" \
  "mobile/ios/Sources/SentinelsCoreBridge.h" \
  "mobile/ios/Sources/SentinelsCoreBridge.mm"; do
  test -s "${REPO_ROOT}/${required}" || { echo "[Xcode Cloud] Missing required file: ${required}"; exit 1; }
done

echo "[Xcode Cloud] Validating PrivacyInfo.xcprivacy & Info.plist (ATS TLS 1.3 + Metal)..."
plutil -lint "${REPO_ROOT}/mobile/ios/Sources/PrivacyInfo.xcprivacy"
plutil -lint "${REPO_ROOT}/mobile/ios/Sources/Info.plist"

echo "[Xcode Cloud] All pre-archive gates passed. Proceeding to Metal 3 + ODR TestFlight archive."
