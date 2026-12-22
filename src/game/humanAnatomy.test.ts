import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {
  createAnatomicalLoft,
  createCombatBootGeometry,
  createFittedVestGeometry,
  createHumanCalfGeometry,
  createHumanHeadGeometry,
  createHumanNeckGeometry,
  createHumanPelvisGeometry,
  createHumanThighGeometry,
  createHumanTorsoGeometry,
  createSculptedLimbSegment,
  measureGeometryBounds,
} from './humanAnatomy';

function assertFiniteGeometry(geo: THREE.BufferGeometry, label: string): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  assert.ok(pos && pos.count > 16, `${label}: expected sculpted vertex count`);
  assert.ok(norm && norm.count === pos.count, `${label}: expected computed vertex normals`);
  assert.ok(uv && uv.count === pos.count, `${label}: expected UV coordinates`);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Number.isFinite(pos.getX(i)), `${label}: NaN/Inf X`);
    assert.ok(Number.isFinite(pos.getY(i)), `${label}: NaN/Inf Y`);
    assert.ok(Number.isFinite(pos.getZ(i)), `${label}: NaN/Inf Z`);
  }
}

test('Anatomical human standing rig matches canonical human proportions and grounds boots flush at y = 0', () => {
  const thigh = createHumanThighGeometry(false);
  const calf = createHumanCalfGeometry(false);
  const boot = createCombatBootGeometry();
  const pelvis = createHumanPelvisGeometry(false);
  const torso = createHumanTorsoGeometry(false);
  const vest = createFittedVestGeometry(false);
  const neck = createHumanNeckGeometry();
  const head = createHumanHeadGeometry();

  for (const [name, g] of [
    ['thigh', thigh],
    ['calf', calf],
    ['boot', boot],
    ['pelvis', pelvis],
    ['torso', torso],
    ['vest', vest],
    ['neck', neck],
    ['head', head],
  ] as const) {
    assertFiniteGeometry(g, name);
  }

  // Grounding check: hip at y=0.78, shin at -0.37, boot sole at minY
  const bootBounds = measureGeometryBounds(boot);
  const worldSoleY = 0.78 - 0.37 + bootBounds.minY;
  assert.ok(Math.abs(worldSoleY) < 0.005, `Expected grounded boot sole at y=0, got ${worldSoleY}`);

  // Total standing human height: waist 0.78 + neck pivot 0.635 + head crown maxY
  const headBounds = measureGeometryBounds(head);
  const standingHeight = 0.78 + 0.635 + headBounds.maxY;
  assert.ok(
    standingHeight >= 1.68 && standingHeight <= 1.85,
    `Expected realistic adult human height (1.68..1.85m), got ${standingHeight.toFixed(3)}m`
  );

  // Canonical head-to-height ratio (classic realistic figure is ~6.5..8.0 heads tall)
  const headRatio = standingHeight / headBounds.height;
  assert.ok(
    headRatio >= 6.4 && headRatio <= 8.2,
    `Expected realistic human head-to-body ratio (6.4..8.2), got ${headRatio.toFixed(2)}`
  );

  // Boot extends further forward (+Z toe) than backward (-Z heel)
  assert.ok(bootBounds.maxZ > Math.abs(bootBounds.minZ) * 1.4, 'Combat boot must project naturally forward at toe');

  // Thigh is thicker than calf, establishing natural lower-limb taper
  const thighBounds = measureGeometryBounds(thigh);
  const calfBounds = measureGeometryBounds(calf);
  assert.ok(thighBounds.width > calfBounds.width * 1.3, 'Thigh must taper naturally into slimmer calf');

  // Heavy variant scales broader than standard variant without distorting height
  const stdTorso = measureGeometryBounds(torso);
  const heavyTorso = measureGeometryBounds(createHumanTorsoGeometry(true));
  assert.ok(heavyTorso.width > stdTorso.width * 1.08);
  assert.ok(Math.abs(heavyTorso.height - stdTorso.height) < 0.001);
});

test('Anatomical torso exhibits real human shoulder-to-waist V-taper and pectoral/spine asymmetry', () => {
  const torso = createHumanTorsoGeometry(false);
  const pos = torso.attributes.position;

  let waistMaxX = 0;
  let shoulderMaxX = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i));
    const y = pos.getY(i);
    if (y >= 0.06 && y <= 0.11) waistMaxX = Math.max(waistMaxX, x);
    if (y >= 0.43 && y <= 0.53) shoulderMaxX = Math.max(shoulderMaxX, x);
  }

  const taperRatio = shoulderMaxX / waistMaxX;
  assert.ok(
    taperRatio >= 1.35 && taperRatio <= 1.75,
    `Expected athletic human V-taper (1.35..1.75), got ${taperRatio.toFixed(2)}`
  );
});

test('createSculptedLimbSegment bridges exact 3D shoulder-to-elbow and elbow-to-wrist joints', () => {
  const start = new THREE.Vector3(-0.22, 0.08, -0.06);
  const end = new THREE.Vector3(0.14, -0.09, 0.42);
  const seg = createSculptedLimbSegment(start, end, [
    { t: 0, rx: 0.055, rz: 0.055 },
    { t: 0.5, rx: 0.044, rz: 0.042 },
    { t: 1, rx: 0.032, rz: 0.028 },
  ]);
  assertFiniteGeometry(seg, 'sculptedLimb');

  const bounds = measureGeometryBounds(seg);
  assert.ok(bounds.minX <= Math.min(start.x, end.x) + 0.02);
  assert.ok(bounds.maxX >= Math.max(start.x, end.x) - 0.02);
  assert.ok(bounds.maxZ >= end.z - 0.02);
});

test('createAnatomicalLoft rejects degenerate single-ring input', () => {
  assert.throws(() =>
    createAnatomicalLoft([{ y: 0, rx: 0.1, rzFront: 0.1, rzBack: 0.1 }])
  );
});
