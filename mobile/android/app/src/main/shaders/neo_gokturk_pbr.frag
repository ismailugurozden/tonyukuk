#version 450

layout(location = 0) in vec3 inWorldPos;
layout(location = 1) in vec3 inNormal;
layout(location = 2) in vec3 inTangent;
layout(location = 3) in vec2 inUv;
layout(location = 4) flat in uint inSkinIndex;
layout(location = 5) flat in float inBarrelHeat;

layout(set = 0, binding = 0) uniform FrameUniforms {
    mat4 viewProj;
    vec4 cameraPosAndTime;
    vec4 sunDirAndIntensity;
    vec4 ambientColorAndExposure;
} uFrame;

layout(set = 1, binding = 0) uniform sampler2D uAlbedoTamgaMap;
layout(set = 1, binding = 1) uniform sampler2D uOrmMap; // R=AO, G=Roughness, B=Metalness

layout(location = 0) out vec4 outColor;

const float PI = 3.14159265359;

struct SkinParams {
    vec3 bodyTint;
    vec3 edgeSheen;
    vec3 emissiveAccent;
    float metalness;
    float roughness;
    float clearcoat;
    float edgeSheenStrength;
    float emissiveIntensity;
};

// Exact material parity with src/game/weaponSkins.ts
SkinParams getSkinParams(uint idx) {
    if (idx == 1u) {
        // kultigin_gold
        return SkinParams(vec3(0.165, 0.176, 0.204), vec3(0.965, 0.788, 0.349), vec3(0.961, 0.620, 0.043), 0.92, 0.22, 0.56, 0.28, 2.10);
    } else if (idx == 2u) {
        // turquoise_tamga
        return SkinParams(vec3(0.769, 0.863, 0.894), vec3(0.176, 0.831, 0.749), vec3(0.176, 0.831, 0.749), 0.84, 0.28, 0.48, 0.34, 2.60);
    } else if (idx == 3u) {
        // bozkurt_obsidian
        return SkinParams(vec3(0.141, 0.161, 0.196), vec3(0.220, 0.847, 0.784), vec3(0.176, 0.831, 0.749), 0.88, 0.26, 0.62, 0.24, 2.25);
    }
    // 0: otuken_steel
    return SkinParams(vec3(0.847, 0.878, 0.918), vec3(0.404, 0.847, 0.800), vec3(0.176, 0.831, 0.749), 0.82, 0.34, 0.32, 0.16, 1.70);
}

float distributionGGX(vec3 N, vec3 H, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    return a2 / max(PI * denom * denom, 0.0001);
}

float geometrySchlickGGX(float NdotV, float roughness) {
    float r = roughness + 1.0;
    float k = (r * r) / 8.0;
    return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

void main() {
    SkinParams skin = getSkinParams(inSkinIndex);
    vec4 albedoSample = texture(uAlbedoTamgaMap, inUv);
    vec3 orm = texture(uOrmMap, inUv).rgb;

    vec3 N = normalize(inNormal);
    vec3 V = normalize(uFrame.cameraPosAndTime.xyz - inWorldPos);
    vec3 L = normalize(uFrame.sunDirAndIntensity.xyz);
    vec3 H = normalize(V + L);

    float roughness = clamp(skin.roughness * max(orm.g, 0.55), 0.08, 0.95);
    float metalness = clamp(skin.metalness * max(orm.b, 0.75), 0.0, 1.0);
    float ao = max(orm.r, 0.35);

    vec3 baseAlbedo = albedoSample.rgb * skin.bodyTint;
    vec3 F0 = mix(vec3(0.04), baseAlbedo, metalness);

    float NDF = distributionGGX(N, H, roughness);
    float G = geometrySchlickGGX(max(dot(N, V), 0.0), roughness) *
              geometrySchlickGGX(max(dot(N, L), 0.0), roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);

    float NdotL = max(dot(N, L), 0.0);
    vec3 specular = (NDF * G * F) / max(4.0 * max(dot(N, V), 0.0) * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metalness);

    // Clearcoat grazing sheen + Orkhon runic tamga glow
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 sheen = skin.edgeSheen * rim * (skin.edgeSheenStrength + skin.clearcoat * 0.25);
    float tamgaMask = albedoSample.a;
    vec3 emissive = skin.emissiveAccent * tamgaMask * skin.emissiveIntensity;

    // Sustained-fire incandescent barrel glow
    vec3 heatGlow = vec3(1.0, 0.38, 0.06) * clamp(inBarrelHeat, 0.0, 1.0) * 0.85;

    vec3 radiance = vec3(uFrame.sunDirAndIntensity.w);
    vec3 direct = (kD * baseAlbedo / PI + specular) * radiance * NdotL;
    vec3 ambient = uFrame.ambientColorAndExposure.rgb * baseAlbedo * ao;

    vec3 hdr = ambient + direct + sheen + emissive + heatGlow;
    // ACES filmic approximation
    vec3 mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14);
    outColor = vec4(clamp(mapped, 0.0, 1.0), 1.0);
}
