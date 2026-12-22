#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace sentinels {

/**
 * Shared C++20 3D Spatial Audio & Adaptive Music Director (AND-06 / IOS-06).
 * Bit-accurate mathematical parity with `src/game/spatialAudioMath.ts` and `src/game/dynamicMusic.ts`,
 * shared by Android Google Oboe (AAudio) and iOS Apple PHASE / AVAudioEngine.
 */
struct SpatialCue3D {
    float azimuth_deg;
    float elevation_deg;
    float distance;
    float gain;
};

enum class MusicTier : uint8_t {
    Silent = 0,
    Stealth = 1,
    Skirmish = 2,
    Climax = 3
};

struct MusicDirectorInput {
    bool is_playing;
    bool is_buy_phase;
    int alerted_enemies;
    float suppression;
    float hp;
    float max_hp;
    bool bomb_planted;
    float bomb_timer;
    float adrenaline_timer;
    float multi_kill_timer;
    bool grenade_threat;
};

struct MusicDirectorState {
    float intensity;
    MusicTier tier;
    int tempo_bpm;
};

inline float compute_inverse_distance_gain(float distance, float ref_distance = 3.0f, float rolloff = 1.0f) {
    if (!std::isfinite(distance) || distance <= 0.0f) return 1.0f;
    if (!std::isfinite(ref_distance) || ref_distance <= 0.0f) return 0.0f;
    if (distance <= ref_distance) return 1.0f;
    const float safe_rolloff = std::isfinite(rolloff) ? std::max(0.0f, rolloff) : 0.0f;
    if (safe_rolloff == 0.0f) return 1.0f;
    const float denom = ref_distance + safe_rolloff * (distance - ref_distance);
    if (denom <= 0.0f) return 0.0f;
    return std::min(1.0f, ref_distance / denom);
}

inline SpatialCue3D compute_spatial_cue(float dx, float dy, float dz, float ref_distance = 3.0f, float rolloff = 1.0f) {
    constexpr float kDeg = 180.0f / 3.14159265358979323846f;
    const float sdx = std::isfinite(dx) ? dx : 0.0f;
    const float sdy = std::isfinite(dy) ? dy : 0.0f;
    const float sdz = std::isfinite(dz) ? dz : 0.0f;
    const float horiz = std::hypot(sdx, sdz);
    const float dist = std::hypot(horiz, sdy);
    if (dist < 1e-6f) {
        return {0.0f, 0.0f, 0.0f, 1.0f};
    }
    const float az_deg = std::atan2(sdx, -sdz) * kDeg;
    const float el_deg = std::atan2(sdy, horiz) * kDeg;
    const float gain = compute_inverse_distance_gain(dist, ref_distance, rolloff);
    return {az_deg, el_deg, dist, gain};
}

inline MusicDirectorState evaluate_music_intensity(const MusicDirectorInput& in) {
    if (!in.is_playing) {
        return {0.0f, MusicTier::Silent, 92};
    }
    if (in.is_buy_phase) {
        return {0.14f, MusicTier::Stealth, 94};
    }

    float intensity = 0.18f;
    if (in.alerted_enemies > 0) {
        intensity += std::min(0.32f, 0.14f + static_cast<float>(in.alerted_enemies) * 0.06f);
    }
    intensity += std::clamp(in.suppression, 0.0f, 1.0f) * 0.34f;
    if (in.grenade_threat) {
        intensity += 0.20f;
    }
    const float hp_ratio = in.max_hp > 0.0f ? std::clamp(in.hp / in.max_hp, 0.0f, 1.0f) : 1.0f;
    if (hp_ratio <= 0.35f && in.hp > 0.0f) {
        intensity += (1.0f - hp_ratio / 0.35f) * 0.22f;
    }
    if (in.bomb_planted) {
        intensity += (in.bomb_timer <= 12.0f) ? 0.36f : 0.22f;
    }
    if (in.adrenaline_timer > 0.0f) {
        intensity += 0.18f;
    }
    if (in.multi_kill_timer > 0.0f) {
        intensity += 0.16f;
    }

    intensity = std::clamp(intensity, 0.0f, 1.0f);
    const MusicTier tier =
        intensity >= 0.66f ? MusicTier::Climax : (intensity >= 0.34f ? MusicTier::Skirmish : MusicTier::Stealth);
    const int bpm = static_cast<int>(std::lround(96.0f + intensity * 38.0f));
    return {intensity, tier, bpm};
}

} // namespace sentinels
