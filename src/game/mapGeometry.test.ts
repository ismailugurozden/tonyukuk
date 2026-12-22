import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { applyWorldBoxUVs, createSeededRng } from './mapGeometry';

test('applyWorldBoxUVs preserves uniform world-space masonry density across wall sizes', () => {
  const longWall = applyWorldBoxUVs(new THREE.BoxGeometry(76, 5.8, 2.2), 76, 5.8, 2.2, 4.0);
  const pillar = applyWorldBoxUVs(new THREE.BoxGeometry(2.0, 5.8, 2.0), 2.0, 5.8, 2.0, 4.0);

  const uvLong = longWall.attributes.uv;
  const uvPillar = pillar.attributes.uv;

  // Face 4 (+Z) spans vertices 16..19: U should equal width / tileMeters, V should equal height / tileMeters
  const maxULong = Math.max(uvLong.getX(16), uvLong.getX(17), uvLong.getX(18), uvLong.getX(19));
  const maxVLong = Math.max(uvLong.getY(16), uvLong.getY(17), uvLong.getY(18), uvLong.getY(19));
  const maxUPillar = Math.max(
    uvPillar.getX(16),
    uvPillar.getX(17),
    uvPillar.getX(18),
    uvPillar.getX(19)
  );
  const maxVPillar = Math.max(
    uvPillar.getY(16),
    uvPillar.getY(17),
    uvPillar.getY(18),
    uvPillar.getY(19)
  );

  assert.ok(Math.abs(maxULong - 19.0) < 1e-4, `expected 76/4 = 19 repeats, got ${maxULong}`);
  assert.ok(Math.abs(maxUPillar - 0.5) < 1e-4, `expected 2/4 = 0.5 repeats, got ${maxUPillar}`);
  assert.ok(Math.abs(maxVLong - maxVPillar) < 1e-4, 'equal heights must produce identical V tiling');

  // Face 0 (+X) spans vertices 0..3: U should equal depth / tileMeters
  const maxUXLong = Math.max(uvLong.getX(0), uvLong.getX(1), uvLong.getX(2), uvLong.getX(3));
  assert.ok(Math.abs(maxUXLong - 2.2 / 4.0) < 1e-4);

  longWall.dispose();
  pillar.dispose();
});

test('createSeededRng produces repeatable bounded sequences in [0, 1)', () => {
  const rngA = createSeededRng(2038);
  const rngB = createSeededRng(2038);
  for (let i = 0; i < 20; i++) {
    const a = rngA();
    const b = rngB();
    assert.equal(a, b);
    assert.ok(a >= 0 && a < 1);
  }
});
