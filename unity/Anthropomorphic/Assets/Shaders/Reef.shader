// Everything solid in the Reef: sand, rock, wood, kelp, coral, fish. Nets of light from the waves move over it, and the water takes the
// red out of it with the distance. Kelp sways, mantas beat their wings and fish wag their tails here too.
Shader "Sanctuary/Reef"
{
    Properties
    {
        _BaseMap ("Colour", 2D) = "white" {}
        [Normal] _BumpMap ("Normal", 2D) = "bump" {}
        _RockMap ("The seabed's rock", 2D) = "white" {}
        [Normal] _RockBump ("Its normal", 2D) = "bump" {}
        _BaseColor ("Tint", Color) = (1, 1, 1, 1)
        _Glow ("Light it gives off", Color) = (0, 0, 0, 1)
        _Smoothness ("Smoothness", Range(0, 1)) = 0.1
        _Tile ("Pictures a metre, laid from every side (0: as the shape says)", Float) = 0
        _Seabed ("Seabed: vertex colours mix its parts", Range(0, 1)) = 0
        _Algae ("Algae on top", Range(0, 1)) = 0
        _Nets ("Nets of light", Range(0, 2)) = 1
        _Through ("Light through", Range(0, 1)) = 0
        _Sway ("Sways in the swell", Range(0, 1)) = 0
        _Flap ("Beats its wings", Range(0, 1)) = 0
        _Wag ("Wags its tail", Range(0, 1)) = 0
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        Cull [_Cull]

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            half4 _BaseColor;
            half4 _Glow;
            half _Smoothness;
            float _Tile;
            half _Seabed;
            half _Algae;
            half _Nets;
            half _Through;
            half _Sway;
            half _Flap;
            half _Wag;
            half _Cull;
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            half4 colour : COLOR;
            float2 uv : TEXCOORD0;
            float2 sway : TEXCOORD1; // metres above its foot, and its own time
        };

        struct Varyings
        {
            float4 positionCS : SV_POSITION;
            float3 positionWS : TEXCOORD0;
            half3 normalWS : TEXCOORD1;
            half4 colour : TEXCOORD2;
            float2 uv : TEXCOORD3;
        };

        Varyings Move(Attributes v)
        {
            Varyings o = (Varyings)0;
            float3 at = v.positionOS.xyz;
            float own = length(unity_ObjectToWorld._m00_m10_m20) * 37; // (no two are the same size, so none beat in step)
            float span = abs(at.x);
            at.y += sin(_Time.y * 1.6 - span * 2.2 + own) * 0.32 * span * span * _Flap;
            float tail = saturate(0.5 - at.z);
            at.x += sin(_Time.y * 10 + at.z * 4 + own) * 0.11 * tail * tail * _Wag;
            float3 world = TransformObjectToWorld(at);
            float swell = sin(_Time.y * 0.7 + world.x * 0.15 + world.z * 0.11) * 0.05 + sin(_Time.y * 1.9 + world.y * 0.6 + v.sway.y) * 0.012;
            world.xz += float2(1, 0.6) * swell * v.sway.x * _Sway;
            o.positionWS = world;
            o.normalWS = TransformObjectToWorldNormal(v.normalOS);
            o.colour = v.colour;
            o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
            return o;
        }

        Varyings ReefVertex(Attributes v)
        {
            Varyings o = Move(v);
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
            #pragma vertex ReefVertex
            #pragma fragment ReefFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"
            #include "Reef.hlsl"

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            TEXTURE2D(_BumpMap);
            TEXTURE2D(_RockMap);
            TEXTURE2D(_RockBump);

            /// A picture laid on from three sides, each where the surface faces it.
            half3 FromEverySide(TEXTURE2D_PARAM(map, smp), float3 p, half3 share)
            {
                return SAMPLE_TEXTURE2D(map, smp, p.zy).rgb * share.x + SAMPLE_TEXTURE2D(map, smp, p.xz).rgb * share.y + SAMPLE_TEXTURE2D(map, smp, p.xy).rgb * share.z;
            }

            half3 BentFromEverySide(TEXTURE2D_PARAM(map, smp), float3 p, half3 share, half3 n)
            {
                half3 x = UnpackNormal(SAMPLE_TEXTURE2D(map, smp, p.zy));
                half3 y = UnpackNormal(SAMPLE_TEXTURE2D(map, smp, p.xz));
                half3 z = UnpackNormal(SAMPLE_TEXTURE2D(map, smp, p.xy));
                x = half3(x.xy + n.zy, abs(x.z) * n.x);
                y = half3(y.xy + n.xz, abs(y.z) * n.y);
                z = half3(z.xy + n.xy, abs(z.z) * n.z);
                return normalize(x.zyx * share.x + y.xzy * share.y + z * share.z);
            }

            half4 ReefFragment(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                half3 normal = normalize(i.normalWS);
                if (!front) normal = -normal;
                half3 colour;
                UNITY_BRANCH
                if (_Tile > 0)
                {
                    half3 share = pow(abs(normal), 4);
                    share /= share.x + share.y + share.z;
                    float3 p = i.positionWS * _Tile;
                    colour = FromEverySide(TEXTURE2D_ARGS(_BaseMap, sampler_BaseMap), p, share);
                    half3 bent = BentFromEverySide(TEXTURE2D_ARGS(_BumpMap, sampler_BaseMap), p, share, normal);
                    if (_Seabed > 0)
                    {
                        // Red: rock. Green: the grotto's purple. Blue: lighter and darker patches.
                        float3 q = p * 0.5;
                        half3 rock = FromEverySide(TEXTURE2D_ARGS(_RockMap, sampler_BaseMap), q, share) * half3(0.62, 0.72, 0.72);
                        half3 rough = BentFromEverySide(TEXTURE2D_ARGS(_RockBump, sampler_BaseMap), q, share, normal);
                        half stone = smoothstep(0.25, 0.75, i.colour.r + (dot(rock, 1) - 0.8) * 0.35);
                        colour = lerp(colour * _BaseColor.rgb, rock, stone);
                        colour = lerp(colour, dot(colour, 0.33) * half3(0.62, 0.26, 0.9), i.colour.g) * (0.7 + 0.6 * i.colour.b);
                        bent = normalize(lerp(bent, rough, stone));
                    }
                    else colour *= _BaseColor.rgb * i.colour.rgb;
                    normal = bent;
                }
                else
                {
                    colour = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv).rgb * _BaseColor.rgb * i.colour.rgb;
                    if (_Algae + _Seabed > 0) normal = PerturbNormal(normal, i.positionWS, i.uv, UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BaseMap, i.uv)));
                }
                half green = saturate(normal.y * 1.6 - 0.5) * _Algae;
                colour = lerp(colour, dot(colour, 0.33) * half3(0.55, 1.15, 0.45), green);

                // Light nets, thrown along the sunlight, sharper near the surface.
                Light sun = GetMainLight(TransformWorldToShadowCoord(i.positionWS), i.positionWS, half4(1, 1, 1, 1));
                float2 thrown = i.positionWS.xz - sun.direction.xz / max(0.3, sun.direction.y) * i.positionWS.y;
                half net = LightNet(thrown * 0.9, _Time.y) * _Nets * lerp(0.45, 1.1, saturate(i.positionWS.y / 12)) * saturate(normal.y * 0.8 + 0.25);
                half3 water = WaterBetween(distance(i.positionWS, _WorldSpaceCameraPos));
                half3 glow = (colour * net * sun.color * sun.shadowAttenuation * half3(0.75, 0.95, 1) + _Glow.rgb * i.colour.rgb) * water;
                return Shade(i.positionCS, i.positionWS, normal, colour * water, _Smoothness, 1, colour * water * _Through, glow);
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
            #pragma fragment ShadowFragment
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            float3 _LightPosition;

            Varyings ShadowVertex(Attributes v)
            {
                Varyings o = Move(v);
                #if defined(_CASTING_PUNCTUAL_LIGHT_SHADOW)
                    float3 light = normalize(_LightPosition - o.positionWS);
                #else
                    float3 light = _LightDirection;
                #endif
                o.positionCS = ApplyShadowClamping(TransformWorldToHClip(ApplyShadowBias(o.positionWS, o.normalWS, light)));
                return o;
            }

            half4 ShadowFragment(Varyings i) : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ColorMask R

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex ReefVertex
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
            #pragma vertex ReefVertex
            #pragma fragment Normals
            half4 Normals(Varyings i, bool front : SV_IsFrontFace) : SV_Target { return half4(NormalizeNormalPerPixel(front ? i.normalWS : -i.normalWS), 0); }
            ENDHLSL
        }
    }
}
