import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyRadialDeadzone,
  computeGamepadLookDelta,
  evaluateStandardGamepadFrame,
} from './gamepadController';

describe('Gamepad Controller Mapping & Aim Curves (IOS-02 / AND-02)', () => {
  it('filters inner stick drift and rescales outer ring cleanly', () => {
    const inside = applyRadialDeadzone(0.06, -0.05, 0.12, 0.96);
    assert.equal(inside.magnitude, 0);
    assert.equal(inside.x, 0);
    assert.equal(inside.y, 0);

    const edge = applyRadialDeadzone(1.0, 0, 0.12, 0.96);
    assert.equal(edge.magnitude, 1);
    assert.ok(Math.abs(edge.x - 1) < 1e-6);
  });

  it('shapes exponential and dynamic_s_curve aiming with ADS dampening', () => {
    const slowLinear = computeGamepadLookDelta(
      { x: 0.4, y: 0 },
      { curve: 'linear', isAds: false, sensitivity: 1.0, dtSec: 1 / 60 }
    );
    const slowExp = computeGamepadLookDelta(
      { x: 0.4, y: 0 },
      { curve: 'exponential', isAds: false, sensitivity: 1.0, dtSec: 1 / 60 }
    );
    const slowAds = computeGamepadLookDelta(
      { x: 0.4, y: 0 },
      { curve: 'linear', isAds: true, sensitivity: 1.0, dtSec: 1 / 60 }
    );

    // Exponential produces finer micro-aim than linear at low deflection
    assert.ok(Math.abs(slowExp.dYaw) < Math.abs(slowLinear.dYaw));
    // ADS noticeably dampens turn speed
    assert.ok(Math.abs(slowAds.dYaw) < Math.abs(slowLinear.dYaw) * 0.65);

    // Dynamic S-curve boosts outer ring above 0.85 deflection for quick 180 flicks
    const flickS = computeGamepadLookDelta(
      { x: 1.0, y: 0 },
      { curve: 'dynamic_s_curve', isAds: false, sensitivity: 1.0, dtSec: 1 / 60 }
    );
    const flickLin = computeGamepadLookDelta(
      { x: 1.0, y: 0 },
      { curve: 'linear', isAds: false, sensitivity: 1.0, dtSec: 1 / 60 }
    );
    assert.ok(Math.abs(flickS.dYaw) > Math.abs(flickLin.dYaw) * 1.25);
  });

  it('maps DualSense/Backbone buttons on rising edge and converts forward-sprint crouch into slide', () => {
    const emptyButtons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    const pressedButtons = emptyButtons.map((b) => ({ ...b }));
    pressedButtons[1] = { pressed: true, value: 1 }; // Circle/B
    pressedButtons[4] = { pressed: true, value: 1 }; // L1 (Ability)
    pressedButtons[6] = { pressed: false, value: 0.8 }; // L2 (ADS)
    pressedButtons[7] = { pressed: false, value: 0.9 }; // R2 (Fire)
    pressedButtons[11] = { pressed: true, value: 1 }; // R3 (Kama Finisher)

    // Pushing left stick forward (axes[1] = -0.95) + pressing B -> triggers tactical slide
    const frame1 = evaluateStandardGamepadFrame([0, -0.95, 0, 0], pressedButtons, []);
    assert.equal(frame1.state.ads, true);
    assert.equal(frame1.state.firing, true);
    assert.ok(frame1.state.moveForward > 0.9);
    assert.deepEqual(frame1.state.triggeredActions, ['slide', 'ability', 'finisher']);

    // Holding same buttons on frame 2 should NOT re-fire rising-edge actions
    const frame2 = evaluateStandardGamepadFrame([0, -0.95, 0, 0], pressedButtons, frame1.nextPressed);
    assert.deepEqual(frame2.state.triggeredActions, []);
  });
});
