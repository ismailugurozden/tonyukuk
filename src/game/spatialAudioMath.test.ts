import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAzimuthElevation,
  computeInverseDistanceGain,
  dirFromAzimuthElevation,
  listenerForward,
} from './spatialAudioMath';

test('Inverse distance gain decays monotonically and equals unity inside refDistance', () => {
  assert.equal(computeInverseDistanceGain(0), 1);
  assert.equal(computeInverseDistanceGain(1.5, 3, 1), 1);
  assert.equal(computeInverseDistanceGain(3, 3, 1), 1);

  let prev = computeInverseDistanceGain(3, 3, 1);
  for (const d of [5, 10, 20, 40, 68]) {
    const g = computeInverseDistanceGain(d, 3, 1);
    assert.ok(g < prev, `gain at ${d}m (${g}) must be below previous ${prev}`);
    assert.ok(g >= 0 && g <= 1);
    prev = g;
  }
});

test('Zero rolloff keeps gain at 1 so callers can keep their own attenuation curve', () => {
  for (const d of [0, 1, 10, 50, 200]) {
    assert.equal(computeInverseDistanceGain(d, 3, 0), 1);
  }
});

test('Non-finite or degenerate distances never produce NaN', () => {
  assert.equal(computeInverseDistanceGain(Number.NaN), 1);
  assert.equal(computeInverseDistanceGain(Number.POSITIVE_INFINITY), 0);
  assert.equal(computeInverseDistanceGain(10, 0, 1), 0);

  const a = computeAzimuthElevation(Number.NaN, Number.NaN, Number.NaN);
  assert.equal(a.distance, 0);
  assert.equal(a.azimuthDeg, 0);
  assert.equal(a.elevationDeg, 0);
});

test('Azimuth quadrants follow the engine camera convention (0 ahead, +90 right, 180 behind)', () => {
  // Ahead = -Z
  assert.ok(Math.abs(computeAzimuthElevation(0, 0, -5).azimuthDeg) < 1e-9);
  // Right = +X
  assert.ok(Math.abs(computeAzimuthElevation(5, 0, 0).azimuthDeg - 90) < 1e-9);
  // Left = -X
  assert.ok(Math.abs(computeAzimuthElevation(-5, 0, 0).azimuthDeg + 90) < 1e-9);
  // Behind = +Z
  assert.ok(Math.abs(Math.abs(computeAzimuthElevation(0, 0, 5).azimuthDeg) - 180) < 1e-9);
  // Behind-right diagonal
  const diag = computeAzimuthElevation(5, 0, 5).azimuthDeg;
  assert.ok(diag > 90 && diag < 180, `behind-right azimuth ${diag} should sit between 90 and 180`);
});

test('Elevation sign tracks height above/below the listener and distance is 3D', () => {
  assert.ok(computeAzimuthElevation(0, 3, 0).elevationDeg > 89);
  assert.ok(computeAzimuthElevation(0, -3, 0).elevationDeg < -89);

  const level = computeAzimuthElevation(4, 0, -3);
  assert.ok(Math.abs(level.elevationDeg) < 1e-9);
  assert.ok(Math.abs(level.distance - 5) < 1e-9);

  const raised = computeAzimuthElevation(3, 4, 0);
  assert.ok(raised.elevationDeg > 0 && raised.elevationDeg < 90);
  assert.ok(Math.abs(raised.distance - 5) < 1e-9);
});

test('dirFromAzimuthElevation round-trips through computeAzimuthElevation', () => {
  const cases: Array<[number, number]> = [
    [0, 0],
    [90, 0],
    [-90, 0],
    [180, 0],
    [45, 30],
    [-135, -20],
  ];
  for (const [azDeg, elDeg] of cases) {
    const dir = dirFromAzimuthElevation(azDeg, elDeg, 2);
    const back = computeAzimuthElevation(dir.x, dir.y, dir.z);
    const azDiff = Math.abs(((back.azimuthDeg - azDeg + 540) % 360) - 180);
    assert.ok(azDiff < 1e-6, `azimuth ${azDeg} -> ${back.azimuthDeg}`);
    assert.ok(Math.abs(back.elevationDeg - elDeg) < 1e-6, `elevation ${elDeg} -> ${back.elevationDeg}`);
    assert.ok(Math.abs(back.distance - 2) < 1e-6);
  }
});

test('Listener forward rotates with yaw and pitches with pitch (engine convention)', () => {
  const fwd0 = listenerForward(0, 0);
  assert.ok(Math.abs(fwd0.x) < 1e-9);
  assert.ok(Math.abs(fwd0.z + 1) < 1e-9);

  const fwdRightTurn = listenerForward(-Math.PI / 2, 0);
  assert.ok(Math.abs(fwdRightTurn.x - 1) < 1e-9);
  assert.ok(Math.abs(fwdRightTurn.z) < 1e-9);

  const lookUp = listenerForward(0, Math.PI / 4);
  assert.ok(lookUp.y > 0.7 && lookUp.y < 0.71);

  // Forward must stay a unit vector for any yaw/pitch pair.
  for (const yaw of [0, 0.4, Math.PI / 2, -2.2, Math.PI]) {
    for (const pitch of [-0.8, 0, 0.5]) {
      const f = listenerForward(yaw, pitch);
      const len = Math.hypot(f.x, f.y, f.z);
      assert.ok(Math.abs(len - 1) < 1e-9, `forward length ${len} at yaw=${yaw} pitch=${pitch}`);
    }
  }

  // Right-hand basis: forward × up lands on the engine's right vector (cos yaw, 0, -sin yaw).
  const yaw = 0.75;
  const f = listenerForward(yaw, 0);
  const rightFromForward = { x: -f.z, z: f.x };
  assert.ok(Math.abs(rightFromForward.x - Math.cos(yaw)) < 1e-9);
  assert.ok(Math.abs(rightFromForward.z + Math.sin(yaw)) < 1e-9);
});
