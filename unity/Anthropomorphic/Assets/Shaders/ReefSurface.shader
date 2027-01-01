// The Reef's surface from below: the sky through a round window straight up, bent by the ripples; further out the water mirrors itself.
Shader "Sanctuary/ReefSurface"
{
    Properties
    {
        [Normal] _Ripples ("Ripples", 2D) = "bump" {}
        _Bright ("The sky's strength", Range(0, 6)) = 2.2
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry+60" }
        Cull Off

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex SurfaceVertex
            #pragma fragment SurfaceFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"
            #include "Reef.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Ripples_ST;
                half _Bright;
            CBUFFER_END
            TEXTURE2D(_Ripples);
            SAMPLER(sampler_Ripples);

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
            };

            Varyings SurfaceVertex(float4 positionOS : POSITION)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                return o;
            }

            float2 Ripple(float2 xz, float2 drift, float size) { return UnpackNormal(SAMPLE_TEXTURE2D(_Ripples, sampler_Ripples, xz / size + drift * _Time.y)).xy; }

            half4 SurfaceFragment(Varyings i) : SV_Target
            {
                float3 eye = i.positionWS - _WorldSpaceCameraPos;
                float away = length(eye);
                float3 look = eye / away;
                float2 xz = i.positionWS.xz;
                float calm = 1 / (1 + away * 0.03);
                float2 slope = (Ripple(xz, float2(0.024, 0.015), 7.3) + Ripple(xz, float2(-0.019, 0.027), 3.1) * 0.6 + Ripple(xz, float2(0.007, -0.012), 17) * 0.9) * 0.16 * calm;
                float3 down = -normalize(float3(slope.x, 1, slope.y));
                float3 out_ = refract(look, down, 1.33);
                half3 under = unity_FogColor.rgb * (0.9 + 0.9 * LightNet(xz * 0.45, _Time.y * 1.3) * calm);
                half3 colour = under;
                if (dot(out_, out_) > 0.5)
                {
                    half mirrored = 0.02 + 0.98 * pow(1 - saturate(-dot(out_, down)), 5);
                    half3 sky = GlossyEnvironmentReflection(out_, i.positionWS, 0.1, 1, true) * _Bright;
                    Light sun = GetMainLight();
                    sky += sun.color * (pow(saturate(dot(out_, sun.direction)), 700) * 14 + pow(saturate(dot(out_, sun.direction)), 24) * 0.5);
                    colour = lerp(sky * half3(0.75, 0.97, 1), under, mirrored);
                }
                colour *= WaterBetween(away);
                return half4(ClampExposed(BlendDistanceFog(colour, i.positionCS)), 1);
            }
            ENDHLSL
        }
    }
}
