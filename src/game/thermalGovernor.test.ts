import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MobileThermalGovernor } from './thermalGovernor';

describe('Mobile Thermal & Battery Power Governor (AND-01 / IOS-01)', () => {
  it('escalates immediately when skin temp exceeds 40.5C or sustained power hits 4.5W', () => {
    const gov = new MobileThermalGovernor();
    assert.equal(gov.getProfile().level, 'nominal');
    assert.equal(gov.getProfile().targetFps, 120);

    // Hit 41.0°C / 4.6W -> immediately drops to serious (60 FPS, 0.76 scale, reduced smoke)
    const serious = gov.evaluate({
      skinTempC: 41.0,
      powerWatts: 4.6,
      avgFrameTimeMs: 16.5,
      batteryPercent: 65,
    });
    assert.equal(serious.level, 'serious');
    assert.equal(serious.targetFps, 60);
    assert.equal(serious.renderScale, 0.76);
    assert.ok(serious.volumetricSmokeScale <= 0.4);

    // Extreme thermal spike -> critical disables volumetrics and caps at 45 FPS / 0.65x
    const crit = gov.evaluate({
      skinTempC: 43.5,
      powerWatts: 5.8,
      avgFrameTimeMs: 30,
      batteryPercent: 50,
    });
    assert.equal(crit.level, 'critical');
    assert.equal(crit.volumetricSmokeScale, 0);
    assert.equal(crit.renderScale, 0.65);
  });

  it('uses 3-tick hysteresis when cooling down to avoid visual quality flicker', () => {
    const gov = new MobileThermalGovernor();
    gov.evaluate({ skinTempC: 41.2, powerWatts: 4.7, avgFrameTimeMs: 15, batteryPercent: 70 });
    assert.equal(gov.getLevel(), 'serious');

    const coolSample = { skinTempC: 35.5, powerWatts: 2.8, avgFrameTimeMs: 9.5, batteryPercent: 70 };
    // Ticks 1 & 2 stay at serious
    assert.equal(gov.evaluate(coolSample).level, 'serious');
    assert.equal(gov.evaluate(coolSample).level, 'serious');
    // Tick 3 steps smoothly down one tier to fair (not jumping straight to nominal)
    assert.equal(gov.evaluate(coolSample).level, 'fair');
    assert.equal(gov.getProfile().targetFps, 90);
  });

  it('enforces power-saving profile in Low Power Mode or <= 12% battery', () => {
    const gov = new MobileThermalGovernor();
    const res = gov.evaluate({
      skinTempC: 34.0,
      powerWatts: 2.5,
      avgFrameTimeMs: 10,
      batteryPercent: 10,
      lowPowerMode: true,
    });
    assert.equal(res.level, 'serious');
    assert.equal(res.targetFps, 60);
  });
});
