export type ThermalLevel = 'nominal' | 'fair' | 'serious' | 'critical';

export interface ThermalSample {
  skinTempC: number;
  powerWatts: number;
  avgFrameTimeMs: number;
  batteryPercent: number;
  lowPowerMode?: boolean;
}

export interface ThermalQualityProfile {
  level: ThermalLevel;
  renderScale: number; // 0.65..1.0
  targetFps: number; // 45 | 60 | 90 | 120
  volumetricSmokeScale: number; // 0..1
  shadowResolution: 2048 | 1024 | 512 | 0;
  maxParticleMultiplier: number; // 0.25..1.0
}

export const THERMAL_PROFILES: Record<ThermalLevel, ThermalQualityProfile> = {
  nominal: {
    level: 'nominal',
    renderScale: 1.0,
    targetFps: 120,
    volumetricSmokeScale: 1.0,
    shadowResolution: 2048,
    maxParticleMultiplier: 1.0,
  },
  fair: {
    level: 'fair',
    renderScale: 0.88,
    targetFps: 90,
    volumetricSmokeScale: 0.72,
    shadowResolution: 1024,
    maxParticleMultiplier: 0.75,
  },
  serious: {
    level: 'serious',
    renderScale: 0.76,
    targetFps: 60,
    volumetricSmokeScale: 0.35,
    shadowResolution: 512,
    maxParticleMultiplier: 0.45,
  },
  critical: {
    level: 'critical',
    renderScale: 0.65,
    targetFps: 45,
    volumetricSmokeScale: 0.0,
    shadowResolution: 0,
    maxParticleMultiplier: 0.25,
  },
};

const LEVEL_ORDER: ThermalLevel[] = ['nominal', 'fair', 'serious', 'critical'];

/**
 * Pure Thermal & Battery Power Governor (AND-01 / IOS-01 Phase 5 KPI: <= 41°C, < 4.5W).
 * Uses upward immediate protection and downward hysteresis to avoid visual oscillation
 * during sustained 20-minute mobile tactical matches.
 */
export class MobileThermalGovernor {
  private currentLevel: ThermalLevel = 'nominal';
  private coolDownTicks = 0;

  getLevel(): ThermalLevel {
    return this.currentLevel;
  }

  getProfile(): ThermalQualityProfile {
    return THERMAL_PROFILES[this.currentLevel];
  }

  evaluate(sample: ThermalSample): ThermalQualityProfile {
    const desired = this.computeRawLevel(sample);
    const curIdx = LEVEL_ORDER.indexOf(this.currentLevel);
    const desIdx = LEVEL_ORDER.indexOf(desired);

    if (desIdx > curIdx) {
      // Escalate immediately to protect skin temp <= 41°C & wattage < 4.5W
      this.currentLevel = desired;
      this.coolDownTicks = 0;
    } else if (desIdx < curIdx) {
      // Require 3 consecutive cool ticks (hysteresis) before stepping quality back up
      this.coolDownTicks += 1;
      if (this.coolDownTicks >= 3) {
        this.currentLevel = LEVEL_ORDER[Math.max(0, curIdx - 1)];
        this.coolDownTicks = 0;
      }
    } else {
      this.coolDownTicks = 0;
    }

    return this.getProfile();
  }

  reset(): void {
    this.currentLevel = 'nominal';
    this.coolDownTicks = 0;
  }

  private computeRawLevel(s: ThermalSample): ThermalLevel {
    const temp = Number.isFinite(s.skinTempC) ? s.skinTempC : 35;
    const watts = Number.isFinite(s.powerWatts) ? s.powerWatts : 3.2;
    const frameMs = Number.isFinite(s.avgFrameTimeMs) ? s.avgFrameTimeMs : 12;
    const batt = Number.isFinite(s.batteryPercent) ? s.batteryPercent : 80;

    if (temp >= 43.0 || watts >= 5.6 || frameMs >= 28) {
      return 'critical';
    }
    if (temp >= 40.5 || watts >= 4.5 || frameMs >= 20 || s.lowPowerMode || batt <= 12) {
      return 'serious';
    }
    if (temp >= 38.0 || watts >= 3.8 || frameMs >= 14 || batt <= 25) {
      return 'fair';
    }
    return 'nominal';
  }
}
