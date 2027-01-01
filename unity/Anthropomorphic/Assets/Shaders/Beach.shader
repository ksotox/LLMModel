// The Tropical Beach's sand: pale and dry, dark and shining where the waves have just been.
Shader "Sanctuary/Beach"
{
    Properties
    {
        _SandMap ("Sand", 2D) = "white" {}
        [Normal] _SandNormal ("Sand normal", 2D) = "bump" {}
        _Tint ("Tint", Color) = (1, 1, 1, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            half4 _Tint;
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
        };

        struct Varyings
        {
            float4 positionCS : SV_POSITION;
            float3 positionWS : TEXCOORD0;
            float3 normalWS : TEXCOORD1;
        };

        Varyings SandVertex(Attributes v)
        {
            Varyings o;
            o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
            o.normalWS = TransformObjectToWorldNormal(v.normalOS);
            o.positionCS = TransformWorldToHClip(o.positionWS);
            return o;
        }
        ENDHLSL

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex SandVertex
            #pragma fragment SandFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"
            #include "Land.hlsl"
            #include "Beach.hlsl"

            TEXTURE2D(_SandMap); TEXTURE2D(_SandNormal);
            SAMPLER(sampler_SandMap);

            half4 SandFragment(Varyings i) : SV_Target
            {
                float2 xz = i.positionWS.xz;
                float far = saturate(distance(i.positionWS, _WorldSpaceCameraPos) / 50);
                // Two sizes of the same picture mixed, so it never shows its tiles.
                half3 sand = lerp(SAMPLE_TEXTURE2D(_SandMap, sampler_SandMap, xz * 0.35).rgb, SAMPLE_TEXTURE2D(_SandMap, sampler_SandMap, xz * -0.081 + 0.37).rgb, lerp(0.35, 0.75, far));
                sand = sand * _Tint.rgb * lerp(0.9, 1.08, Noise(xz * 0.23 + 5));
                half2 bump = UnpackNormal(SAMPLE_TEXTURE2D(_SandNormal, sampler_SandMap, xz * 0.35)).xy * 0.7;
                // The wind's ripples, where nobody walks.
                float from = length(xz - _BeachAt.xz);
                float lines = (xz.x * 0.8 + xz.y * 0.6) * 21 + Noise(xz * 0.9) * 7;
                bump += half2(0.8, -0.6) * cos(lines) * 0.16 * smoothstep(6.5, 9, from) * (1 - far);

                float above = i.positionWS.y - _BeachAt.w;
                float lap = sin(_Time.y * 0.7 + Noise(xz * 0.35) * 6) * 0.05;
                float wet = smoothstep(0.34, 0.1, above + lap * 0.5 + (Noise(xz * 2.3) - 0.5) * 0.08);
                float shining = smoothstep(0.16, 0.05, above + lap);
                sand *= 1 - 0.42 * wet;
                bump *= 1 - 0.7 * wet;
                half3 normal = normalize(normalize(i.normalWS) + half3(-bump.x, 0, bump.y) * (1 - 0.6 * far));
                return Shade(i.positionCS, i.positionWS, normal, sand, lerp(0.08, 0.5, wet) + 0.35 * shining, 1, 0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ColorMask 0

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex ShadowVertex
            #pragma fragment Empty
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;

            float4 ShadowVertex(Attributes v) : SV_POSITION
            {
                float4 p = TransformWorldToHClip(ApplyShadowBias(TransformObjectToWorld(v.positionOS.xyz), TransformObjectToWorldNormal(v.normalOS), _LightDirection));
                return ApplyShadowClamping(p);
            }

            half4 Empty() : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ColorMask R

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex SandVertex
            #pragma fragment Depth
            half Depth(Varyings i) : SV_Target { return i.positionCS.z; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex SandVertex
            #pragma fragment Normals
            half4 Normals(Varyings i) : SV_Target { return half4(NormalizeNormalPerPixel(i.normalWS), 0); }
            ENDHLSL
        }
    }
}
