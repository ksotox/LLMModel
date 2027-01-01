// A Pokémon's eye while it blinks: an eyelid in the body's colour comes down over it. Worn only then (CreatureLife.cs).
Shader "Sanctuary/Eyelid"
{
    Properties
    {
        _BaseMap ("Eye", 2D) = "white" {}
        _BaseColor ("Tint", Color) = (1, 1, 1, 1)
        _LidColor ("Eyelid", Color) = (0.8, 0.7, 0.6, 1)
        _Shut ("How shut", Range(0, 1)) = 0
        _Cutoff ("Cut-out", Range(0, 1)) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        Cull Off

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex EyeVertex
            #pragma fragment EyeFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                half4 _LidColor;
                half _Shut;
                half _Cutoff;
            CBUFFER_END

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                float2 up : TEXCOORD3; // how high up the eye, 0 to 1
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                half3 normalWS : TEXCOORD2;
                float up : TEXCOORD3;
            };

            Varyings EyeVertex(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                o.up = v.up.x;
                return o;
            }

            half4 EyeFragment(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _BaseColor;
                clip(c.a - _Cutoff);
                if (i.up > 1 - _Shut * 1.04) c.rgb = _LidColor.rgb;
                half3 normal = normalize(i.normalWS);
                return Shade(i.positionCS, i.positionWS, front ? normal : -normal, c.rgb, 0.4, 1, 0);
            }
            ENDHLSL
        }
    }
}
