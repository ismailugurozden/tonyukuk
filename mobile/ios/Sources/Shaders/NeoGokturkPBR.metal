#include <metal_stdlib>
using namespace metal;

struct FrameUniforms {
    float4x4 viewProj;
    float4 cameraPosAndTime;
    float4 sunDirAndIntensity;
    float4 ambientColorAndExposure;
};

struct ObjectUniforms {
    float4x4 model;
    uint skinIndex;     // 0=otuken_steel, 1=kultigin_gold, 2=turquoise_tamga, 3=bozkurt_obsidian
    float thermalScale;
    float barrelHeat;
    float pad0;
};

struct VertexIn {
    float3 position [[attribute(0)]];
    float3 normal   [[attribute(1)]];
    float4 tangent  [[attribute(2)]];
    float2 texCoord [[attribute(3)]];
};

struct VertexOut {
    float4 position [[position]];
    float3 worldPos;
    float3 normal;
    float3 tangent;
    float2 uv;
    uint skinIndex [[flat]];
    float barrelHeat [[flat]];
};

struct NeoGokturkSkin {
    float3 bodyTint;
    float3 edgeSheen;
    float3 emissiveAccent;
    float metalness;
    float roughness;
    float clearcoat;
    float edgeSheenStrength;
    float emissiveIntensity;
};

static inline NeoGokturkSkin fetchSkin(uint idx) {
    if (idx == 1u) {
        return { float3(0.165, 0.176, 0.204), float3(0.965, 0.788, 0.349), float3(0.961, 0.620, 0.043), 0.92, 0.22, 0.56, 0.28, 2.10 };
    } else if (idx == 2u) {
        return { float3(0.769, 0.863, 0.894), float3(0.176, 0.831, 0.749), float3(0.176, 0.831, 0.749), 0.84, 0.28, 0.48, 0.34, 2.60 };
    } else if (idx == 3u) {
        return { float3(0.141, 0.161, 0.196), float3(0.220, 0.847, 0.784), float3(0.176, 0.831, 0.749), 0.88, 0.26, 0.62, 0.24, 2.25 };
    }
    return { float3(0.847, 0.878, 0.918), float3(0.404, 0.847, 0.800), float3(0.176, 0.831, 0.749), 0.82, 0.34, 0.32, 0.16, 1.70 };
}

vertex VertexOut neoGokturkVertex(
    VertexIn in [[stage_in]],
    constant FrameUniforms& frame [[buffer(1)]],
    constant ObjectUniforms& obj [[buffer(2)]]
) {
    VertexOut out;
    float4 worldPos = obj.model * float4(in.position, 1.0);
    float3x3 normalMat = float3x3(obj.model[0].xyz, obj.model[1].xyz, obj.model[2].xyz);
    out.worldPos = worldPos.xyz;
    out.normal = normalize(normalMat * in.normal);
    out.tangent = normalize(normalMat * in.tangent.xyz);
    out.uv = in.texCoord;
    out.skinIndex = obj.skinIndex;
    out.barrelHeat = obj.barrelHeat;
    out.position = frame.viewProj * worldPos;
    return out;
}

fragment float4 neoGokturkFragment(
    VertexOut in [[stage_in]],
    constant FrameUniforms& frame [[buffer(1)]],
    texture2d<float> albedoTamgaTex [[texture(0)]],
    texture2d<float> ormTex [[texture(1)]],
    sampler linearSampler [[sampler(0)]]
) {
    constexpr float PI = 3.14159265359;
    NeoGokturkSkin skin = fetchSkin(in.skinIndex);

    float4 albedoSample = albedoTamgaTex.sample(linearSampler, in.uv);
    float3 orm = ormTex.sample(linearSampler, in.uv).rgb;

    float3 N = normalize(in.normal);
    float3 T = normalize(in.tangent - N * dot(in.tangent, N));
    float3 B = cross(N, T);
    float3 V = normalize(frame.cameraPosAndTime.xyz - in.worldPos);
    float3 L = normalize(frame.sunDirAndIntensity.xyz);
    float3 H = normalize(V + L);

    float roughness = clamp(skin.roughness * max(orm.g, 0.55), 0.08, 0.95);
    float metalness = clamp(skin.metalness * max(orm.b, 0.75), 0.0, 1.0);
    float ao = max(orm.r, 0.35);

    // Anisotropic brushed Damascus micro-highlight along weapon receiver tangent
    float anisoRoughT = max(0.06, roughness * 0.78);
    float anisoRoughB = min(0.95, roughness * 1.24);
    float TdotH = dot(T, H);
    float BdotH = dot(B, H);
    float NdotH = max(dot(N, H), 0.0001);
    float anisoTerm = (TdotH * TdotH) / (anisoRoughT * anisoRoughT) +
                      (BdotH * BdotH) / (anisoRoughB * anisoRoughB) +
                      NdotH * NdotH;
    float D = 1.0 / max(PI * anisoRoughT * anisoRoughB * anisoTerm * anisoTerm, 0.0001);

    float3 baseAlbedo = albedoSample.rgb * skin.bodyTint;
    float3 F0 = mix(float3(0.04), baseAlbedo, metalness);
    float3 F = F0 + (1.0 - F0) * pow(clamp(1.0 - max(dot(H, V), 0.0), 0.0, 1.0), 5.0);

    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.001);
    float3 specular = (D * F) / max(4.0 * NdotV * max(NdotL, 0.001), 0.001);
    float3 kD = (float3(1.0) - F) * (1.0 - metalness);

    float rim = pow(1.0 - NdotV, 3.2);
    float3 sheen = skin.edgeSheen * rim * (skin.edgeSheenStrength + skin.clearcoat * 0.25);
    float3 emissive = skin.emissiveAccent * albedoSample.a * skin.emissiveIntensity;
    float3 heatGlow = float3(1.0, 0.38, 0.06) * clamp(in.barrelHeat, 0.0, 1.0) * 0.85;

    float3 direct = (kD * baseAlbedo / PI + specular) * frame.sunDirAndIntensity.w * NdotL;
    float3 ambient = frame.ambientColorAndExposure.rgb * baseAlbedo * ao;
    float3 hdr = ambient + direct + sheen + emissive + heatGlow;

    float3 mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14);
    return float4(clamp(mapped, 0.0, 1.0), 1.0);
}
