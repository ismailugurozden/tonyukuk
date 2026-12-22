#version 450

layout(location = 0) in vec3 inPosition;
layout(location = 1) in vec3 inNormal;
layout(location = 2) in vec4 inTangent;
layout(location = 3) in vec2 inTexCoord;

layout(set = 0, binding = 0) uniform FrameUniforms {
    mat4 viewProj;
    vec4 cameraPosAndTime;
    vec4 sunDirAndIntensity;
    vec4 ambientColorAndExposure;
} uFrame;

layout(push_constant) uniform ObjectPush {
    mat4 model;
    uint skinIndex; // 0=otuken_steel, 1=kultigin_gold, 2=turquoise_tamga, 3=bozkurt_obsidian
    float thermalScale;
    float barrelHeat;
    float pad0;
} uObj;

layout(location = 0) out vec3 outWorldPos;
layout(location = 1) out vec3 outNormal;
layout(location = 2) out vec3 outTangent;
layout(location = 3) out vec2 outUv;
layout(location = 4) flat out uint outSkinIndex;
layout(location = 5) flat out float outBarrelHeat;

void main() {
    vec4 worldPos = uObj.model * vec4(inPosition, 1.0);
    mat3 normalMat = transpose(inverse(mat3(uObj.model)));
    outWorldPos = worldPos.xyz;
    outNormal = normalize(normalMat * inNormal);
    outTangent = normalize(normalMat * inTangent.xyz);
    outUv = inTexCoord;
    outSkinIndex = uObj.skinIndex;
    outBarrelHeat = uObj.barrelHeat;
    gl_Position = uFrame.viewProj * worldPos;
}
