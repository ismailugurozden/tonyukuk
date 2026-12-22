#version 450

layout(location = 0) in vec3 inLocalPos;
layout(location = 1) in vec3 inViewNormal;
layout(location = 2) in vec2 inUv;

layout(push_constant) uniform ExplosionPush {
    mat4 model;
    vec4 primaryColorAndOpacity; // rgb = hot core/ring/base, a = opacity
    vec4 secondaryColorAndProg;  // rgb = mid/heat color, a = normalized progress
    vec4 params;                 // x = layerType (0=flash,1=inner,2=outer,3=ring,4=dome,5=plume,6=smoke,7=scorch), y = time+seed, z = heatGlow, w = scale
} uPush;

layout(location = 0) out vec4 outColor;

void main() {
    float layer = uPush.params.x;
    float t = uPush.params.y;
    float heatGlow = uPush.params.z;
    float prog = uPush.secondaryColorAndProg.a;
    float opacity = uPush.primaryColorAndOpacity.a;
    vec3 colA = uPush.primaryColorAndOpacity.rgb;
    vec3 colB = uPush.secondaryColorAndProg.rgb;
    float facing = clamp(abs(normalize(inViewNormal).z), 0.0, 1.0);

    // 0: White-hot incandescent flash core
    if (layer < 0.5) {
        float mask = smoothstep(0.05, 0.85, facing);
        outColor = vec4(colA * (2.4 + facing * 1.8), opacity * mask);
        return;
    }

    // 1: Inner turbulent plasma fireball
    if (layer < 1.5) {
        float n = sin(inLocalPos.x * 6.4 + t * 7.5)
                * cos(inLocalPos.y * 5.8 - t * 6.8)
                + sin(inLocalPos.z * 7.2 + t * 6.0);
        n = n * 0.36 + 0.46;
        float fresnel = pow(1.0 - facing, 1.4);
        float erode = smoothstep(prog * 0.92 - 0.1, prog * 0.92 + 0.28, n);
        vec3 col = mix(colA, colB, clamp(prog * 1.2 + fresnel * 0.5, 0.0, 1.0));
        outColor = vec4(col * (2.2 + fresnel * 1.35), opacity * erode);
        return;
    }

    // 2: Outer rolling fire-to-soot shell (daylight readable)
    if (layer < 2.5) {
        float n = sin(inLocalPos.x * 4.8 - t * 4.8)
                * sin(inLocalPos.y * 5.4 + t * 4.2)
                + cos(inLocalPos.z * 5.1 - t * 3.6);
        n = n * 0.38 + 0.48;
        float heat = clamp(n + 0.38 - prog * 1.15, 0.0, 1.0);
        vec3 soot = vec3(0.122, 0.075, 0.055);
        vec3 col = mix(soot, mix(colB, colA, smoothstep(0.45, 0.95, heat)), smoothstep(0.12, 0.65, heat));
        float erode = smoothstep(prog * 0.95 - 0.14, prog * 0.95 + 0.24, n);
        outColor = vec4(col * (1.15 + heat * 1.45), opacity * erode);
        return;
    }

    // 3: Ground shockwave ring
    if (layer < 3.5) {
        float rad = length(inUv - 0.5) * 2.0;
        float edge = smoothstep(0.5, 0.84, rad) * (1.0 - smoothstep(0.92, 1.0, rad));
        outColor = vec4(colA * 2.6, opacity * edge);
        return;
    }

    // 4: Vertical Fresnel pressure dome
    if (layer < 4.5) {
        float fresnel = pow(1.0 - facing, 2.6);
        outColor = vec4(colA * 1.9, opacity * fresnel);
        return;
    }

    // 5: Jagged multi-tongue vertical flame plume
    if (layer < 5.5) {
        float cx = abs(inUv.x - 0.5) * 2.0;
        float warp = sin(inUv.y * 14.0 - t * 14.0) * 0.24
                   + cos(inUv.x * 18.0 + t * 9.0) * 0.22;
        float fingers = abs(sin(inUv.x * 9.4 + t * 3.5)) * 0.42;
        float env = (1.0 - smoothstep(0.0, 1.0, inUv.y)) + fingers * inUv.y;
        float shape = smoothstep(env + warp + 0.05, env + warp - 0.26, cx * 1.18)
                    * smoothstep(0.0, 0.12, inUv.y)
                    * (1.0 - smoothstep(0.68, 0.98, inUv.y));
        vec3 col = mix(colA, colB, smoothstep(0.1, 0.82, inUv.y));
        outColor = vec4(col * (2.0 - inUv.y * 0.9), opacity * shape);
        return;
    }

    // 6: Wispy billowing dark soot smoke puff (warm under-lit early)
    if (layer < 6.5) {
        float smNoise = sin(inLocalPos.x * 3.4 + inLocalPos.z * 2.9)
                      * cos(inLocalPos.y * 3.1 - inLocalPos.x * 2.2) * 0.28 + 0.84;
        float bottom = clamp(0.65 - inLocalPos.y * 0.58, 0.0, 1.0);
        float rim = pow(1.0 - facing, 1.35);
        vec3 shaded = mix(colA * 0.6, colA * 1.42, clamp(inLocalPos.y * 0.45 + 0.45, 0.0, 1.0));
        vec3 lit = mix(shaded, colB * 1.55, heatGlow * (bottom * 0.8 + rim * 0.42));
        outColor = vec4(lit, opacity * smoothstep(0.08, 0.72, facing * smNoise));
        return;
    }

    // 7: Persistent charred ground scorch crater decal
    vec2 suv = inUv - 0.5;
    float sRad = length(suv) * 2.0;
    float sStreak = sin(suv.x * 22.0) * cos(suv.y * 22.0) * 0.14
                  + sin(suv.x * 36.0 + suv.y * 18.0) * cos(suv.y * 32.0 - suv.x * 15.0) * 0.12;
    float sDist = sRad + sStreak;
    float sCore = 1.0 - smoothstep(0.08, 0.42, sDist);
    float sOuter = 1.0 - smoothstep(0.32, 0.96, sDist);
    vec3 scorchCol = mix(vec3(0.165, 0.129, 0.106), vec3(0.027, 0.024, 0.020), sCore);
    outColor = vec4(scorchCol, sOuter * 0.82 * opacity);
}
