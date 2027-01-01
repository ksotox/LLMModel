// A stadium's crowd: one mesh, each of its people jumping in their own time (Spectators.cs).
Shader "Sanctuary/Crowd"
{
    Properties
    {
        _BaseColor ("Tint", Color) = (1, 1, 1, 1)
        _Cheer ("How wild, 0 to 1", Range(0, 1)) = 0.4
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex CrowdVertex
            #pragma fragment CrowdFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half _Cheer;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                half4 colour : COLOR;
                float2 beat : TEXCOORD0; // when, and how high (metres)
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                half3 colour : TEXCOORD2;
            };

            Varyings CrowdVertex(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                float speed = lerp(2.4, 7, _Cheer) * (0.85 + 0.3 * frac(v.beat.x * 7.3));
                float jump = abs(sin(_Time.y * speed + v.beat.x));
                // When calm, most of them sit still for a while.
                float up = smoothstep(0.75 - _Cheer, 1, sin(_Time.y * 0.5 + v.beat.x * 5) * 0.5 + 0.5);
                o.positionWS.y += jump * v.beat.y * lerp(0.35, 1.7, _Cheer) * up;
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                half3 c = v.colour.rgb;
                o.colour = c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878) * _BaseColor.rgb; // (from screen colours to light)
                return o;
            }

            half4 CrowdFragment(Varyings i) : SV_Target
            {
                return Shade(i.positionCS, i.positionWS, normalize(i.normalWS), i.colour, 0.1, 1, 0);
            }
            ENDHLSL
        }
    }
}
