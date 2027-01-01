// A part of a Pokémon that is fire: it isn't lit, it glows, ripples and flickers. Set up by CreatureLife.cs.
Shader "Sanctuary/Flame"
{
    Properties
    {
        _BaseMap ("Picture", 2D) = "white" {}
        _BaseColor ("Tint", Color) = (1, 1, 1, 1)
        _Shape ("The picture is only the flame's shape", Range(0, 1)) = 0
        _Cutoff ("Cut-out", Range(0, 1)) = 0
        _Ripple ("Ripple, metres", Float) = 0.01
        _Glow ("Brightness", Float) = 1.6
        _ZWrite ("Hides what is behind it", Float) = 1
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent" }
        Cull Off
        ZWrite [_ZWrite]
        Blend One OneMinusSrcAlpha

        Pass
        {
            Name "Fire"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex FlameVertex
            #pragma fragment FlameFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                float _Ripple;
                half _Shape;
                half _Cutoff;
                half _Glow;
                half _ZWrite;
            CBUFFER_END

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
            };

            Varyings FlameVertex(Attributes v)
            {
                Varyings o;
                float3 world = TransformObjectToWorld(v.positionOS.xyz);
                float3 p = (world - TransformObjectToWorld(float3(0, 0, 0))) / max(_Ripple, 1e-4);
                float wave = sin(_Time.y * 13 + p.y * 0.3) * 0.5 + sin(_Time.y * 7.3 + p.x * 0.4) * 0.5;
                world += TransformObjectToWorldNormal(v.normalOS) * wave * _Ripple;
                o.positionCS = TransformWorldToHClip(world);
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                return o;
            }

            half4 FlameFragment(Varyings i) : SV_Target
            {
                half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                half flicker = _Glow * (0.85 + 0.25 * sin(_Time.y * 17) * sin(_Time.y * 5.1 + 1.3));
                // Only its shape: fire in that shape, added to what is behind it.
                half3 shape = half3(1, 0.195, 0.01) * c.g;
                half4 full = c * _BaseColor;
                clip(lerp(full.a, 1, _Shape) - _Cutoff);
                full.a = lerp(full.a, 1, _ZWrite);
                return half4(lerp(full.rgb * full.a, shape, _Shape) * flicker, full.a * (1 - _Shape));
            }
            ENDHLSL
        }
    }
}
