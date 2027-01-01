// The Sanctuary's lighting: Unity's own physically based lighting, its shadows, occlusion and fog, for shaders that make their
// surface in code. A pass includes this after Core.hlsl.
#ifndef SANCTUARY_LIT_INCLUDED
#define SANCTUARY_LIT_INCLUDED

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DistanceFog.hlsl"

/// `through`: how much light comes through from behind (leaves and grass), in that colour. `glow`: light it gives off.
half4 Shade(float4 positionCS, float3 positionWS, half3 normalWS, half3 albedo, half smoothness, half occlusion, half3 through, half3 glow)
{
    InputData input = (InputData)0;
    input.positionWS = positionWS;
    input.positionCS = positionCS;
    input.normalWS = normalWS;
    input.viewDirectionWS = GetWorldSpaceNormalizeViewDir(positionWS);
    input.shadowCoord = TransformWorldToShadowCoord(positionWS);
    input.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(positionCS);
    input.bakedGI = SampleSH(normalWS);
    input.shadowMask = half4(1, 1, 1, 1);
    input.preExposureMultiplier = GetPreExposureMultiplier();

    SurfaceData surface = (SurfaceData)0;
    surface.albedo = albedo;
    surface.alpha = 1;
    surface.smoothness = smoothness;
    surface.occlusion = occlusion;
    surface.emission = glow;
    surface.normalTS = half3(0, 0, 1);

    half4 colour = UniversalFragmentPBR(input, surface, false, true, false, false, true, false, true);
    if (any(through > 0))
    {
        Light sun = GetMainLight(input.shadowCoord, positionWS, input.shadowMask);
        // Strongest looking towards the sun, as real leaves are; a little from every side.
        half facing = pow(saturate(dot(input.viewDirectionWS, -normalize(sun.direction + normalWS * 0.35))), 3);
        half behind = saturate(-dot(normalWS, sun.direction)) * 0.5;
        colour.rgb += through * sun.color * (sun.shadowAttenuation * sun.distanceAttenuation * (facing * 1.3 + behind) * occlusion);
    }
    colour.rgb = ClampExposed(input.preExposureMultiplier * BlendDistanceFog(colour.rgb, positionCS));
    colour.a = 1;
    return colour;
}

half4 Shade(float4 positionCS, float3 positionWS, half3 normalWS, half3 albedo, half smoothness, half occlusion, half3 through)
{
    return Shade(positionCS, positionWS, normalWS, albedo, smoothness, occlusion, through, 0);
}

/// A normal map on a surface without tangents: its directions worked out from how the picture lies on the screen.
half3 PerturbNormal(half3 normalWS, float3 positionWS, float2 uv, half3 normalTS)
{
    float3 dp1 = ddx(positionWS);
    float3 dp2 = ddy(positionWS);
    float2 duv1 = ddx(uv);
    float2 duv2 = ddy(uv);
    float3 dp2perp = cross(dp2, normalWS);
    float3 dp1perp = cross(normalWS, dp1);
    float3 t = dp2perp * duv1.x + dp1perp * duv2.x;
    float3 b = dp2perp * duv1.y + dp1perp * duv2.y;
    float scale = rsqrt(max(max(dot(t, t), dot(b, b)), 1e-12)) * (_ProjectionParams.x < 0 ? -1 : 1);
    return normalize(t * scale * normalTS.x + b * scale * normalTS.y + normalWS * normalTS.z);
}

#endif
