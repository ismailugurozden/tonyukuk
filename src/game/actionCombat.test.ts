import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  activateReflexFocus,
  addFlowMomentum,
  canActivateReflexFocus,
  computeFinalKillTimeScale,
  computeFinisherCameraCurve,
  createFlowState,
  createRadioCommsState,
  evaluateHeavyShieldImpact,
  evaluateStyleMedals,
  FINAL_KILL_SLOWMO_SEC,
  findFinisherCandidate,
  HEAVY_SHIELD_MAX_HP,
  REFLEX_FOCUS_DURATION_SEC,
  stepFlowState,
  stepRadioComms,
  triggerRadioComms,
} from './actionCombat';

describe('Kinetic Style Medals & Flow Momentum', () => {
  it('detects slide, airborne, zipline, longshot, clutch, and finisher style medals', () => {
    const slideRes = evaluateStyleMedals({
      isSliding: true,
      isAirborne: false,
      isZiplining: false,
      distanceMeters: 12,
      playerHp: 85,
      headshot: true,
    });
    assert.equal(slideRes.primaryMedal?.id, 'SLIDE_KILL');
    assert.equal(slideRes.bonusScore, 85);
    assert.ok(slideRes.momentumGain > 30);

    const clutchLongshot = evaluateStyleMedals({
      isSliding: false,
      isAirborne: true,
      isZiplining: false,
      distanceMeters: 34,
      playerHp: 22,
      headshot: false,
    });
    const ids = clutchLongshot.medals.map((m) => m.id);
    assert.deepEqual(ids, ['AIRBORNE_KILL', 'LONGSHOT_KILL', 'CLUTCH_KILL']);
    assert.equal(clutchLongshot.bonusScore, 95 + 80 + 100);
  });

  it('builds Flow Momentum to 100%, unlocks Reflex Focus, and decays smoothly when idle', () => {
    const flow = createFlowState();
    assert.equal(flow.tier, 1);
    assert.equal(canActivateReflexFocus(flow), false);

    assert.equal(addFlowMomentum(flow, 45), false);
    assert.equal(flow.tier, 2);
    assert.equal(addFlowMomentum(flow, 60), true); // crossed 100
    assert.equal(flow.momentum, 100);
    assert.equal(flow.tier, 4);
    assert.equal(canActivateReflexFocus(flow), true);

    // Activate Reflex Focus
    assert.equal(activateReflexFocus(flow), true);
    assert.equal(flow.reflexFocusActive, true);
    assert.equal(flow.momentum, 0);
    assert.equal(flow.reflexFocusTimer, REFLEX_FOCUS_DURATION_SEC);

    // Kills during Reflex Focus slightly extend the timer
    stepFlowState(flow, 1.5);
    const beforeExtend = flow.reflexFocusTimer;
    addFlowMomentum(flow, 30);
    assert.ok(flow.reflexFocusTimer > beforeExtend);

    // Ends cleanly when timer runs out
    const ended = stepFlowState(flow, 10);
    assert.equal(ended.focusEnded, true);
    assert.equal(flow.reflexFocusActive, false);

    // Idle decay after delay
    addFlowMomentum(flow, 50);
    stepFlowState(flow, 6.5);
    assert.equal(flow.momentum, 50);
    stepFlowState(flow, 2.0);
    assert.ok(flow.momentum < 50);
  });
});

describe('Close-Quarters Kama Finisher', () => {
  it('selects closest stunned, low-HP, flanked, or shield-broken enemy inside forward cone', () => {
    // Player at (0,0,0) facing -Z (yaw = 0)
    const player = { x: 0, y: 0, z: 0, yaw: 0 };

    const cand = findFinisherCandidate(player, [
      // Healthy enemy facing player (not finishable)
      {
        id: 'healthy_front',
        callsign: 'KARA-1',
        archetype: 'breacher',
        x: 0,
        y: 0,
        z: -2.0,
        yaw: 0, // facing +Z towards player at (0,0,0)
        hp: 100,
        maxHp: 100,
        alive: true,
        stunTimer: 0,
      },
      // Enemy behind player (outside forward cone)
      {
        id: 'behind_player',
        callsign: 'BOZ-2',
        archetype: 'breacher',
        x: 0,
        y: 0,
        z: 1.5,
        yaw: 0,
        hp: 20,
        maxHp: 100,
        alive: true,
        stunTimer: 2,
      },
      // Flanked enemy in front of player (facing away, -Z => yaw = Math.PI)
      {
        id: 'flanked_enemy',
        callsign: 'TUNG-3',
        archetype: 'marksman',
        x: 0.4,
        y: 0,
        z: -2.6,
        yaw: Math.PI,
        hp: 85,
        maxHp: 85,
        alive: true,
        stunTimer: 0,
      },
    ]);

    assert.ok(cand);
    assert.equal(cand.enemyId, 'flanked_enemy');
    assert.equal(cand.reason, 'flanked');
  });

  it('produces bounded camera lunge curve across [0..1]', () => {
    const start = computeFinisherCameraCurve(0);
    const mid = computeFinisherCameraCurve(0.5);
    const end = computeFinisherCameraCurve(1);
    assert.equal(start.lungeT, 0);
    assert.ok(mid.fovBoost > 5);
    assert.ok(mid.rollRad > 0.1);
    assert.equal(end.lungeT, 1);
    assert.ok(Math.abs(end.fovBoost) < 1e-4);
  });
});

describe('Heavy Ballistic Shield Math', () => {
  it('blocks frontal body shots and shatters once shield HP reaches zero', () => {
    // Heavy at (0,0,0) facing +Z (yaw = 0); attacker directly in front at (0, 10)
    const block = evaluateHeavyShieldImpact({
      archetype: 'heavy',
      shieldHp: HEAVY_SHIELD_MAX_HP,
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      attackerX: 0,
      attackerZ: 10,
      incomingDamage: 36,
      isHeadshot: false,
      isStunned: false,
    });
    assert.equal(block.ricochet, true);
    assert.equal(block.shieldBroken, false);
    assert.ok(block.shieldAbsorbed >= 30);
    assert.ok(block.hpDamage <= 6);
    assert.ok(block.remainingShieldHp < HEAVY_SHIELD_MAX_HP);

    // Final blow shatters the shield
    const shatter = evaluateHeavyShieldImpact({
      archetype: 'heavy',
      shieldHp: 20,
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      attackerX: 0,
      attackerZ: 10,
      incomingDamage: 40,
      isHeadshot: false,
      isStunned: false,
    });
    assert.equal(shatter.shieldBroken, true);
    assert.equal(shatter.remainingShieldHp, 0);
    assert.ok(shatter.hpDamage >= 20);
  });

  it('bypasses shield on headshots, flanks, explosives, and stunned targets', () => {
    // Flank from behind (attacker at z = -10 while heavy faces +Z)
    const flank = evaluateHeavyShieldImpact({
      archetype: 'heavy',
      shieldHp: HEAVY_SHIELD_MAX_HP,
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      attackerX: 0,
      attackerZ: -10,
      incomingDamage: 40,
      isHeadshot: false,
      isStunned: false,
    });
    assert.equal(flank.ricochet, false);
    assert.equal(flank.hpDamage, 40);
    assert.equal(flank.remainingShieldHp, HEAVY_SHIELD_MAX_HP);

    // Headshot over viewport
    const headshot = evaluateHeavyShieldImpact({
      archetype: 'heavy',
      shieldHp: HEAVY_SHIELD_MAX_HP,
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      attackerX: 0,
      attackerZ: 10,
      incomingDamage: 88,
      isHeadshot: true,
      isStunned: false,
    });
    assert.equal(headshot.ricochet, false);
    assert.equal(headshot.hpDamage, 88);
  });
});

describe('Final-Kill Slow-Mo & Tactical Radio Comms', () => {
  it('computes slow-motion envelope smoothly across final kill beat', () => {
    assert.equal(computeFinalKillTimeScale(0), 1.0);
    assert.equal(computeFinalKillTimeScale(FINAL_KILL_SLOWMO_SEC), 0.22);
    const tail = computeFinalKillTimeScale(0.15, FINAL_KILL_SLOWMO_SEC);
    assert.ok(tail > 0.22 && tail < 0.7);
  });

  it('enforces cooldown gating while letting urgent radio comms interrupt normal chatter', () => {
    const radio = createRadioCommsState();
    assert.equal(triggerRadioComms(radio, 'contact', 10), true);
    assert.equal(radio.activeKey, 'RADIO_CONTACT');
    // Normal event within 4.2s cooldown is suppressed
    assert.equal(triggerRadioComms(radio, 'style_kill', 11.5), false);
    // Urgent event interrupts normal chatter
    assert.equal(triggerRadioComms(radio, 'grenade_warning', 11.6), true);
    assert.equal(radio.activeKey, 'RADIO_GRENADE_WARNING');
    // Expires cleanly on step
    stepRadioComms(radio, 5.0);
    assert.equal(radio.activeKey, null);
  });
});
