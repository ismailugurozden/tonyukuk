#version 450

layout(location = 0) in vec3 inPos;
layout(location = 1) in vec3 inNormal;
layout(location = 2) in vec2 inUv;

layout(set = 0, binding = 0) uniform FrameUniforms {
    mat4 viewProj;
    vec4 cameraPosAndTime;
} uFrame;

layout(push_constant) uniform ExplosionPush {
    mat4 model;
    vec4 primaryColorAndOpacity; // rgb = hot core/ring/base, a = opacity
    vec4 secondaryColorAndProg;  // rgb = mid/heat color, a = normalized progress
    vec4 params;                 // x = layerType (0..6), y = time+seed, z = heatGlow, w = scale
} uPush;

layout(location = 0) out vec3 outLocalPos;
layout(location = 1) out vec3 outViewNormal;
layout(location = 2) out vec2 outUv;

void main() {
    vec4 worldPos = uPush.model * vec4(inPos, 1.0);
    mat3 normalMat = mat3(uPush.model);
    outLocalPos = inPos;
    outViewNormal = normalize(normalMat * inNormal);
    outUv = inUv;
    gl_Position = uFrame.viewProj * worldPos;
}
