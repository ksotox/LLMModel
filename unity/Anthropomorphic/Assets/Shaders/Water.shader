// The lake, and the sea round the Tropical Beach: you see the bed through it, bluer the deeper it is; ripples bend the view, the shore and sky mirror in it, foam at the edge.
Shader "Sanctuary/Water"
{
    Properties
    {
        [Normal] _Ripples ("Ripples", 2D) = "bump" {}
        _Shallow ("Shallow colour", Color) = (0.20, 0.52, 0.48, 1)
        _Deep ("Deep colour", Color) = (0.012, 0.085, 0.12, 1)
        _Clear ("How far you see down (m)", Range(0.2, 6)) = 1.7
        _Sea ("The sea round the beach", Range(0, 1)) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent-50" }

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }
            ZWrite On
            Cull Off

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex WaterVertex
            #pragma fragment WaterFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"
            #include "Land.hlsl"
            #include "Beach.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Ripples_ST;
                half4 _Shallow;
                half4 _Deep;
                float _Clear;
                half _Sea;
            CBUFFER_END
            TEXTURE2D(_Ripples);
            SAMPLER(sampler_Ripples);

            struct Attributes { float4 positionOS : POSITION; };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
            };

            Varyings WaterVertex(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                return o;
            }

            float2 Ripple(float2 xz, float2 drift, float size) { return UnpackNormal(SAMPLE_TEXTURE2D(_Ripples, sampler_Ripples, xz / size + drift * _Time.y)).xy; }

            /// Where on the screen a mirrored ray meets something, and how sure that is (z; 0: nowhere).
            float3 Mirror(float3 from, float3 way, float jitter)
            {
                float step = 0.35;
                float gone = step * jitter;
                for (int n = 0; n < 28; n++)
                {
                    gone += step;
                    step *= 1.17;
                    float3 at = from + way * gone;
                    float4 clip = TransformWorldToHClip(at);
                    if (clip.w <= 0) break;
                    float2 uv = clip.xy / clip.w * float2(0.5, 0.5 * _ProjectionParams.x) + 0.5;
                    if (any(uv < 0) || any(uv > 1)) break;
                    float behind = clip.w - LinearEyeDepth(SampleSceneDepth(uv), _ZBufferParams);
                    if (behind > 0 && behind < step * 1.6 + 0.2)
                    {
                        // Back towards the surface it went through, for a sharp edge.
                        float back = 0;
                        float size = step / 1.17;
                        for (int k = 0; k < 5; k++)
                        {
                            size *= 0.5;
                            float4 c = TransformWorldToHClip(from + way * (gone - back - size));
                            float2 u = c.xy / c.w * float2(0.5, 0.5 * _ProjectionParams.x) + 0.5;
                            if (c.w > LinearEyeDepth(SampleSceneDepth(u), _ZBufferParams)) { back += size; uv = u; }
                        }
                        float2 edge = smoothstep(0, 0.12, uv) * smoothstep(0, 0.12, 1 - uv);
                        return float3(uv, edge.x * edge.y);
                    }
                }
                return 0;
            }

            half4 WaterFragment(Varyings i) : SV_Target
            {
                float3 eye = i.positionWS - _WorldSpaceCameraPos;
                float away = length(eye);
                float3 look = eye / away;
                float2 screen = GetNormalizedScreenSpaceUV(i.positionCS);
                float2 xz = i.positionWS.xz;

                float calm = 1 / (1 + away * 0.035);
                float2 slope = (Ripple(xz, float2(0.021, 0.013), 3.1) + Ripple(xz, float2(-0.017, 0.024), 1.7) * 0.7 + Ripple(xz, float2(0.006, -0.011), 9.0) * 0.8) * 0.075 * calm;
                slope += Ripple(xz, float2(0.009, 0.006), 34) * 0.07 * _Sea / (1 + away * 0.012); // (a swell)
                for (int w = 0; w < _WalkerCount; w++) // rings round whoever stands in it
                {
                    float2 d = xz - _Walkers[w].xz;
                    float r = length(d);
                    float here = saturate(1 - r / (2.2 + _Walkers[w].w)) * step(_Walkers[w].y, i.positionWS.y + 0.1) * step(i.positionWS.y - 3, _Walkers[w].y);
                    slope += d / max(r, 0.05) * sin(r * 9 - _Time.y * 6.5) * here * here * 0.09;
                }
                half3 normal = normalize(half3(slope.x, 1, slope.y));

                // What lies under the water, seen through the ripples.
                float surface = i.positionCS.w;
                float2 bent = screen + slope * 0.35 / max(1, surface * 0.35);
                float bed = LinearEyeDepth(SampleSceneDepth(bent), _ZBufferParams);
                if (bed < surface) { bent = screen; bed = LinearEyeDepth(SampleSceneDepth(screen), _ZBufferParams); }
                float through = (bed - surface) * away / surface;                     // metres of water looked through
                float down = max(0, i.positionWS.y - (_Sea > 0.5 ? BeachHeight(xz) : LandHeight(xz)));                  // metres to the bed straight below
                half3 under = SampleSceneColor(bent);

                Light sun = GetMainLight(TransformWorldToShadowCoord(i.positionWS), i.positionWS, half4(1, 1, 1, 1));
                half3 sky = SampleSH(half3(0, 1, 0));
                half3 day = sky + sun.color * sun.shadowAttenuation * saturate(sun.direction.y) * 0.32;
                // Light nets on the bed, in shallow water.
                float2 net = xz + slope * 6;
                float caustic = pow(saturate(1 - abs(Noise(net * 2.3 + _Time.y * 0.35) - Noise(net * 2.3 - _Time.y * 0.3 + 17)) * 3.4), 6);
                under += under * caustic * sun.color * sun.shadowAttenuation * 0.55 * smoothstep(0, 0.15, down) * exp(-down * 1.4);
                half3 clear = exp(-max(0, through) / _Clear * half3(1.9, 0.75, 0.62));
                half3 body = lerp(_Deep.rgb, _Shallow.rgb, exp(-down * 1.1)) * day;
                half3 water = under * clear + body * (1 - clear);

                // The mirror: what is on the screen, else the sky.
                float3 mirrored = reflect(look, normal);
                mirrored.y = max(mirrored.y, 0.02);
                half3 seen = GlossyEnvironmentReflection(mirrored, i.positionWS, 0.05, 1, true);
                float3 near = Mirror(i.positionWS, normalize(mirrored), InterleavedGradientNoise(i.positionCS.xy, 0));
                seen = lerp(seen, SampleSceneColor(near.xy), near.z);
                half fresnel = 0.02 + 0.98 * pow(1 - saturate(dot(normal, -look)), 5);
                half3 colour = lerp(water, seen, fresnel);

                // The sun glittering on the ripples.
                half3 middle = normalize(sun.direction - look);
                half3 crisp = normalize(half3(slope.x * 1.8, 1, slope.y * 1.8));
                colour += sun.color * sun.shadowAttenuation * pow(saturate(dot(crisp, middle)), 900) * 9 * fresnel * 6;

                // Foam where it laps the shore.
                float lap = sin(_Time.y * 0.9 + Noise(xz * 0.7) * 6) * 0.03 * (1 + _Sea * 1.5);
                float edge = 1 - smoothstep(0.0, 0.13 + lap, down);
                float line2 = smoothstep(0.03, 0, abs(down - 0.17 - lap * 1.5)) * 0.45;
                float foam = saturate(edge + line2) * smoothstep(0.3, 0.75, Noise(xz * 7 + _Time.y * 0.25) * 0.55 + Noise(xz * 17 - _Time.y * 0.2) * 0.55);
                colour = lerp(colour, half3(0.86, 0.9, 0.9) * day, foam * 0.75);

                // No hard line where the water meets the ground.
                colour = lerp(SampleSceneColor(screen), colour, smoothstep(0, 0.035, through));
                return half4(ClampExposed(BlendDistanceFog(colour, i.positionCS)), 1);
            }
            ENDHLSL
        }
    }
}
