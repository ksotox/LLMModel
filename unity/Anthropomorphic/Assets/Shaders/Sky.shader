// The sky: a photographed day and the evening made from it (EveningSky.cs), mixed, and a night with stars and a moon made in code. Set by Daylight.cs.
Shader "Sanctuary/Sky"
{
    Properties
    {
        [NoScaleOffset] _Day ("Day", 2D) = "grey" {}
        [NoScaleOffset] _Evening ("Evening", 2D) = "grey" {}
        _Dusk ("Evening's share", Range(0, 1)) = 0
        _Night ("Night's share", Range(0, 1)) = 0
        _Moon ("Towards the moon", Vector) = (0.4, 0.6, 0.6, 0)
        _Exposure ("Brightness", Float) = 0.9
        _Veil ("The weather's colour; a: how much (over 1: nothing else)", Vector) = (1, 1, 1, 0)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Background" "RenderType" = "Background" "PreviewType" = "Skybox" }
        Cull Off
        ZWrite Off

        Pass
        {
            Name "Sky"

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex SkyVertex
            #pragma fragment SkyFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Moon;
                half4 _Veil;
                half _Dusk;
                half _Night;
                half _Exposure;
            CBUFFER_END

            TEXTURE2D(_Day);
            TEXTURE2D(_Evening);
            SAMPLER(sampler_Day);

            struct Attributes { float4 positionOS : POSITION; };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 way : TEXCOORD0;
            };

            Varyings SkyVertex(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.way = v.positionOS.xyz;
                return o;
            }

            float Random(float3 p)
            {
                p = frac(p * 0.1031);
                p += dot(p, p.zyx + 31.32);
                return frac((p.x + p.y) * p.z);
            }

            /// Some of the sky's small cells hold a star, each of its own brightness.
            half Stars(float3 way, float cells, half share)
            {
                float3 p = way * cells;
                float3 cell = floor(p);
                float luck = Random(cell);
                if (luck > share) return 0;
                float3 at = float3(Random(cell + 17), Random(cell + 43), Random(cell + 71)) * 0.6 + 0.2;
                float d = length(p - cell - at);
                half bright = 0.25 + 1.6 * pow(Random(cell + 5), 6);
                half flicker = 0.8 + 0.2 * sin(_Time.y * (2 + 5 * luck / share) + luck * 900);
                return smoothstep(0.16, 0.02, d) * bright * flicker;
            }

            half4 SkyFragment(Varyings i) : SV_Target
            {
                if (_Veil.a > 1) return half4(_Veil.rgb, 1);
                float3 way = normalize(i.way);
                float2 uv = float2(0.5 - atan2(way.z, way.x) / TWO_PI, 1 - acos(clamp(way.y, -1, 1)) / PI);
                // (Level 0: the jump in uv at the seam would otherwise pick the smallest copy there.)
                half3 day = SAMPLE_TEXTURE2D_LOD(_Day, sampler_Day, uv, 0).rgb;
                half3 evening = SAMPLE_TEXTURE2D_LOD(_Evening, sampler_Day, uv, 0).rgb;
                half3 colour = min(lerp(day, evening, _Dusk), 200) * _Exposure;
                if (_Night > 0)
                {
                    float up = saturate(way.y);
                    half3 night = lerp(half3(0.030, 0.042, 0.085), half3(0.004, 0.008, 0.026), pow(up, 0.45));
                    half clouds = dot(min(evening, 2), half3(0.3, 0.4, 0.3));
                    night += half3(0.010, 0.013, 0.022) * clouds;
                    half clear = smoothstep(0.02, 0.3, way.y) * saturate(1.25 - clouds * 0.5);
                    night += (Stars(way, 90, 0.05) + Stars(way, 190, 0.035) * 0.5) * clear * half3(0.85, 0.92, 1);
                    float moon = dot(way, normalize(_Moon.xyz));
                    half disc = smoothstep(0.99970, 0.99978, moon);
                    night = lerp(night, half3(2.6, 2.7, 2.9), disc);
                    night += half3(0.35, 0.42, 0.6) * (pow(saturate(moon), 900) * 0.5 + pow(saturate(moon), 60) * 0.06) * (1 - disc);
                    colour = lerp(colour, night, _Night);
                }
                half light = max(colour.r, max(colour.g, colour.b));
                colour = lerp(colour, _Veil.rgb * min(light, 1.2), _Veil.a);
                return half4(colour, 1);
            }
            ENDHLSL
        }
    }
}
