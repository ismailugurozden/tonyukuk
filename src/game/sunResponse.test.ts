import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSunGlareTarget,
  createSunResponseState,
  isSunOccludedByAabbs,
  stepSunResponseState,
  type AabbLike,
} from './sunResponse';

const SUN_DIR = { x: 0.6, y: 0.4, z: 0.6928 };

test('sun glare is zero when looking away or sideways from the sun', () => {
  const away = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: { x: -SUN_DIR.x, y: -SUN_DIR.y, z: -SUN_DIR.z },
    sunDir: SUN_DIR,
    quality: 'ultra',
  });
  assert.equal(away.glare, 0);
  assert.equal(away.alignment, 0);
  assert.equal(away.exposureScale, 1.0);
});

test('direct unobstructed sun glare stays cinema-restrained with steady exposure', () => {
  const direct = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    quality: 'ultra',
  });
  assert.ok(direct.glare > 0.45 && direct.glare <= 0.55, `unexpected glare: ${direct.glare}`);
  assert.equal(direct.exposureScale, 1.0, 'exposure must stay steady without pumping/dimming');
  assert.equal(direct.occluded, false);
});

test('ADS aiming sharply attenuates solar glare for crisp target clarity', () => {
  const hip = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    isAds: false,
    quality: 'ultra',
  });
  const ads = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    isAds: true,
    quality: 'ultra',
  });
  assert.ok(ads.glare < hip.glare * 0.35, `ADS glare ${ads.glare} should be far below hip ${hip.glare}`);
});

test('solid walls/arches occlude sun glare while disabled or vaultable low crates do not', () => {
  const solidWall: AabbLike = {
    minX: 4,
    maxX: 10,
    minY: 0,
    maxY: 10,
    minZ: 4,
    maxZ: 10,
  };
  const lowCrate: AabbLike = {
    minX: 4,
    maxX: 10,
    minY: 0,
    maxY: 1.1,
    minZ: 4,
    maxZ: 10,
    vaultable: true,
  };
  const disabledWall: AabbLike = { ...solidWall, disabled: true };

  assert.equal(isSunOccludedByAabbs({ x: 0, y: 1.7, z: 0 }, SUN_DIR, [solidWall]), true);
  assert.equal(isSunOccludedByAabbs({ x: 0, y: 1.7, z: 0 }, SUN_DIR, [lowCrate]), false);
  assert.equal(isSunOccludedByAabbs({ x: 0, y: 1.7, z: 0 }, SUN_DIR, [disabledWall]), false);

  const occluded = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    colliders: [solidWall],
    quality: 'ultra',
  });
  assert.equal(occluded.occluded, true);
  assert.equal(occluded.glare, 0, `expected occluded glare to be 0, got ${occluded.glare}`);
  assert.equal(occluded.exposureScale, 1.0, 'occluded state should keep steady exposure');
});

test('indoor arenas (useSky: false) and non-ultra qualities keep solar glare at zero', () => {
  const indoor = computeSunGlareTarget({
    useSky: false,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    quality: 'ultra',
  });
  assert.equal(indoor.glare, 0);
  assert.equal(indoor.exposureScale, 1.0);

  const high = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    quality: 'high',
  });
  assert.equal(high.glare, 0);
  assert.equal(high.exposureScale, 1.0);
});

test('temporal eye adaptation ramps in smoothly and recovers more gently when turning away', () => {
  const base = createSunResponseState();
  const brightTarget = computeSunGlareTarget({
    useSky: true,
    cameraPos: { x: 0, y: 1.7, z: 0 },
    cameraForward: SUN_DIR,
    sunDir: SUN_DIR,
    quality: 'ultra',
  });
  const afterIn = stepSunResponseState(base, brightTarget, 0.1);
  assert.ok(afterIn.glare > 0.2 && afterIn.glare < brightTarget.glare);

  const darkTarget = { glare: 0, exposureScale: 1.0, alignment: 0, occluded: false };
  const afterOut = stepSunResponseState(
    { glare: brightTarget.glare, exposureScale: brightTarget.exposureScale, occluded: false },
    darkTarget,
    0.1
  );
  const deltaIn = afterIn.glare - base.glare;
  const deltaOut = brightTarget.glare - afterOut.glare;
  assert.ok(deltaIn > deltaOut, `expected faster glare rise (${deltaIn}) than fade (${deltaOut})`);
});
