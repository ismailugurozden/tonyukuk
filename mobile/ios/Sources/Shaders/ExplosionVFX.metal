#include <metal_stdlib>
using namespace metal;

struct ExplosionFrameUniforms {
    float4x4 viewProj;
    float4 cameraPosAndTime;
};

struct ExplosionLayerUniforms {
    float4x4 model;
    float4 primaryColorAndOpacity; // rgb = core/ring/smoke base, a = opacity
    float4 secondaryColorAndProg;  // rgb = mid/heat color, a = normalized progress
    float4 params;                 // x = layerType (0..7), y = time+seed, z = heatGlow, w = scale
};

struct ExplosionVertexIn {
    float3 position [[attribute(0)]];
    float3 normal   [[attribute(1)]];
    float2 texCoord [[attribute(2)]];
};

struct ExplosionVertexOut {
    float4 position [[position]];
    float3 localPos;
    float3 viewNormal;
    float2 uv;
};

vertex ExplosionVertexOut explosionVfxVertex(
    ExplosionVertexIn in [[stage_in]],
    constant ExplosionFrameUniforms& frame [[buffer(1)]],
    constant ExplosionLayerUniforms& layer [[buffer(2)]]
) {
    ExplosionVertexOut out;
    float4 worldPos = layer.model * float4(in.position, 1.0);
    float3x3 normalMat = float3x3(layer.model[0].xyz, layer.model[1].xyz, layer.model[2].xyz);
    out.localPos = in.position;
    out.viewNormal = normalize(normalMat * in.normal);
    out.uv = in.texCoord;
    out.position = frame.viewProj * worldPos;
    return out;
}

fragment float4 explosionVfxFragment(
    ExplosionVertexOut in [[stage_in]],
    constant ExplosionLayerUniforms& layer [[buffer(2)]]
) {
    float kind = layer.params.x;
    float t = layer.params.y;
    float heatGlow = layer.params.z;
    float prog = layer.secondaryColorAndProg.a;
    float opacity = layer.primaryColorAndOpacity.a;
    float3 colA = layer.primaryColorAndOpacity.rgb;
    float3 colB = layer.secondaryColorAndProg.rgb;
    float facing = clamp(abs(normalize(in.viewNormal).z), 0.0, 1.0);

    // 0: White-hot flash core
    if (kind < 0.5) {
        float mask = smoothstep(0.05, 0.85, facing);
        return float4(colA * (2.4 + facing * 1.8), opacity * mask);
    }

    // 1: Inner turbulent plasma fireball
    if (kind < 1.5) {
        float n = sin(in.localPos.x * 6.4 + t * 7.5)
                * cos(in.localPos.y * 5.8 - t * 6.8)
                + sin(in.localPos.z * 7.2 + t * 6.0);
        n = n * 0.36 + 0.46;
        float fresnel = pow(1.0 - facing, 1.4);
        float erode = smoothstep(prog * 0.92 - 0.1, prog * 0.92 + 0.28, n);
        float3 col = mix(colA, colB, clamp(prog * 1.2 + fresnel * 0.5, 0.0, 1.0));
        return float4(col * (2.2 + fresnel * 1.35), opacity * erode);
    }

    // 2: Outer rolling fire-to-soot shell (daylight contrast)
    if (kind < 2.5) {
        float n = sin(in.localPos.x * 4.8 - t * 4.8)
                * sin(in.localPos.y * 5.4 + t * 4.2)
                + cos(in.localPos.z * 5.1 - t * 3.6);
        n = n * 0.38 + 0.48;
        float heat = clamp(n + 0.38 - prog * 1.15, 0.0, 1.0);
        float3 soot = float3(0.122, 0.075, 0.055);
        float3 col = mix(soot, mix(colB, colA, smoothstep(0.45, 0.95, heat)), smoothstep(0.12, 0.65, heat));
        float erode = smoothstep(prog * 0.95 - 0.14, prog * 0.95 + 0.24, n);
        return float4(col * (1.15 + heat * 1.45), opacity * erode);
    }

    // 3: Flat ground shockwave ring
    if (kind < 3.5) {
        float rad = length(in.uv - 0.5) * 2.0;
        float edge = smoothstep(0.5, 0.84, rad) * (1.0 - smoothstep(0.92, 1.0, rad));
        return float4(colA * 2.6, opacity * edge);
    }

    // 4: Vertical Fresnel pressure dome
    if (kind < 4.5) {
        float fresnel = pow(1.0 - facing, 2.6);
        return float4(colA * 1.9, opacity * fresnel);
    }

    // 5: Jagged multi-tongue vertical flame plume
    if (kind < 5.5) {
        float cx = abs(in.uv.x - 0.5) * 2.0;
        float warp = sin(in.uv.y * 14.0 - t * 14.0) * 0.24
                   + cos(in.uv.x * 18.0 + t * 9.0) * 0.22;
        float fingers = abs(sin(in.uv.x * 9.4 + t * 3.5)) * 0.42;
        float env = (1.0 - smoothstep(0.0, 1.0, in.uv.y)) + fingers * in.uv.y;
        float shape = smoothstep(env + warp + 0.05, env + warp - 0.26, cx * 1.18)
                    * smoothstep(0.0, 0.12, in.uv.y)
                    * (1.0 - smoothstep(0.68, 0.98, in.uv.y));
        float3 col = mix(colA, colB, smoothstep(0.1, 0.82, in.uv.y));
        return float4(col * (2.0 - in.uv.y * 0.9), opacity * shape);
    }

    // 6: Wispy billowing dark soot smoke puff (warm under-lit early)
    if (kind < 6.5) {
        float smNoise = sin(in.localPos.x * 3.4 + in.localPos.z * 2.9)
                      * cos(in.localPos.y * 3.1 - in.localPos.x * 2.2) * 0.28 + 0.84;
        float bottom = clamp(0.65 - in.localPos.y * 0.58, 0.0, 1.0);
        float rim = pow(1.0 - facing, 1.35);
        float3 shaded = mix(colA * 0.6, colA * 1.42, clamp(in.localPos.y * 0.45 + 0.45, 0.0, 1.0));
        float3 lit = mix(shaded, colB * 1.55, heatGlow * (bottom * 0.8 + rim * 0.42));
        return float4(lit, opacity * smoothstep(0.08, 0.72, facing * smNoise));
    }

    // 7: Persistent charred ground scorch crater decal
    float2 suv = in.uv - 0.5;
    float sRad = length(suv) * 2.0;
    float sStreak = sin(suv.x * 22.0) * cos(suv.y * 22.0) * 0.14
                  + sin(suv.x * 36.0 + suv.y * 18.0) * cos(suv.y * 32.0 - suv.x * 15.0) * 0.12;
    float sDist = sRad + sStreak;
    float sCore = 1.0 - smoothstep(0.08, 0.42, sDist);
    float sOuter = 1.0 - smoothstep(0.32, 0.96, sDist);
    float3 scorchCol = mix(float3(0.165, 0.129, 0.106), float3(0.027, 0.024, 0.020), sCore);
    return float4(scorchCol, sOuter * 0.82 * opacity);
}
