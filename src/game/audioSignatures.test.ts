import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSoftClipCurve,
  getFootstepAcousticProfile,
  getReloadFoleyEvents,
  getShellBounceSchedule,
  getWeaponAcousticProfile,
} from './audioSignatures';
import { ALL_WEAPON_IDS } from './weaponSkins';

describe('Procedural acoustic signature profiles', () => {
  it('differentiates firearm acoustics across classes and muffles suppressed shots', () => {
    const sniper = getWeaponAcousticProfile('bora338', false);
    const smg = getWeaponAcousticProfile('kirgiz9', false);
    const shotgun = getWeaponAcousticProfile('turan12', false);
    const rifle = getWeaponAcousticProfile('mpt76x', false);
    const rifleSup = getWeaponAcousticProfile('mpt76x', true);

    assert.ok(sniper.bodyFreqStart < smg.bodyFreqStart, 'Sniper chest punch must sit lower than SMG');
    assert.ok(sniper.reverbSend > smg.reverbSend, 'Sniper must drive heavier canyon echo tail');
    assert.equal(sniper.actionCycle, 'bolt');
    assert.equal(shotgun.actionCycle, 'pump');
    assert.ok(rifle.bodyGain > rifleSup.bodyGain, 'Suppressor must reduce body blast gain');
    assert.ok(rifle.blastCutoffStart > rifleSup.blastCutoffStart, 'Suppressor must lower cutoff');
    assert.ok(rifleSup.boltGain > rifle.boltGain, 'Mechanical bolt action stands out when suppressed');

    for (const wId of ALL_WEAPON_IDS) {
      const p = getWeaponAcousticProfile(wId, false);
      assert.ok(Number.isFinite(p.bodyFreqStart) && p.bodyFreqStart > 0);
      assert.ok(Number.isFinite(p.crackFreq) && p.crackFreq > p.bodyFreqStart);
      assert.ok(p.blastDur > 0 && p.drive > 0);
    }
  });

  it('generates an odd-symmetric bounded soft-clip saturation curve', () => {
    const curve = generateSoftClipCurve(1.6, 513);
    assert.equal(curve.length, 513);
    assert.ok(Math.abs(curve[256]) < 1e-6, 'Zero input must map cleanly to zero');
    assert.ok(Math.abs(curve[0] + 1) < 1e-4, 'Negative full-scale maps to -1');
    assert.ok(Math.abs(curve[512] - 1) < 1e-4, 'Positive full-scale maps to +1');
    assert.ok(Math.abs(curve[100] + curve[412]) < 1e-4, 'Transfer curve must be odd-symmetric');
  });

  it('computes decaying multi-bounce brass casing schedules only on hard surfaces', () => {
    assert.deepEqual(getShellBounceSchedule('snow'), []);
    assert.deepEqual(getShellBounceSchedule('sand'), []);
    assert.deepEqual(getShellBounceSchedule('water'), []);

    const stone = getShellBounceSchedule('stone', 0.4);
    const metal = getShellBounceSchedule('metal', 0.6);
    assert.equal(stone.length, 3);
    assert.equal(metal.length, 3);
    assert.ok(stone[0].gain > stone[1].gain && stone[1].gain > stone[2].gain);
    assert.ok(stone[0].timeOffset < stone[1].timeOffset && stone[1].timeOffset < stone[2].timeOffset);
    assert.ok(metal[0].freqPrimary > stone[0].freqPrimary);
    assert.ok(stone[0].freqSecondary > stone[0].freqPrimary);
  });

  it('provides distinct surface footstep profiles and ordered reload foley stages', () => {
    const metal = getFootstepAcousticProfile('metal', 'run');
    const wood = getFootstepAcousticProfile('wood', 'run');
    const snowSlide = getFootstepAcousticProfile('snow', 'slide');
    const snowRun = getFootstepAcousticProfile('snow', 'run');

    assert.ok(metal.ringFreq > wood.ringFreq, 'Metal deck ring partial must exceed wood knock');
    assert.ok(snowSlide.gritDur > snowRun.gritDur, 'Slide must sustain friction grit longer than step');

    for (const wId of ['mpt76x', 'sarsilmaz9x', 'turan12', 'bora338'] as const) {
      const events = getReloadFoleyEvents(wId, 1.8);
      assert.equal(events.length, 5);
      for (let i = 1; i < events.length; i++) {
        assert.ok(events[i].timeFrac > events[i - 1].timeFrac, `${wId} reload events must be ordered`);
        assert.ok(events[i].gain > 0 && events[i].dur > 0);
      }
    }
  });
});
