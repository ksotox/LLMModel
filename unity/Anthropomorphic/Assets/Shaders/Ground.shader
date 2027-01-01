// The Sanctuary's ground: meadow, dirt paths, shore sand, rock on the steep parts and snow on the ridge, blended by what stands up most.
Shader "Sanctuary/Ground"
{
    Properties
    {
        _GrassMap ("Grass", 2D) = "white" {}
        [Normal] _GrassNormal ("Grass normal", 2D) = "bump" {}
        _SoilMap ("Soil", 2D) = "white" {}
        [Normal] _SoilNormal ("Soil normal", 2D) = "bump" {}
        _SandMap ("Sand", 2D) = "white" {}
        [Normal] _SandNormal ("Sand normal", 2D) = "bump" {}
        _RockMap ("Rock", 2D) = "white" {}
        [Normal] _RockNormal ("Rock normal", 2D) = "bump" {}
        _SnowMap ("Snow", 2D) = "white" {}
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Land.hlsl"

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

        Varyings GroundVertex(Attributes v)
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
            #pragma vertex GroundVertex
            #pragma fragment GroundFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"

            TEXTURE2D(_GrassMap); TEXTURE2D(_GrassNormal);
            TEXTURE2D(_SoilMap); TEXTURE2D(_SoilNormal);
            TEXTURE2D(_SandMap); TEXTURE2D(_SandNormal);
            TEXTURE2D(_RockMap); TEXTURE2D(_RockNormal);
            TEXTURE2D(_SnowMap);
            SAMPLER(sampler_GrassMap);

            /// Two sizes of the same picture mixed, so it never shows its tiles.
            half3 Tile(TEXTURE2D_PARAM(map, s), float2 uv, half broad)
            {
                half3 near = SAMPLE_TEXTURE2D(map, s, uv).rgb;
                half3 wide = SAMPLE_TEXTURE2D(map, s, uv * -0.231 + 0.37).rgb;
                return lerp(near, wide, broad);
            }

            half2 Bump(TEXTURE2D_PARAM(map, s), float2 uv) { return UnpackNormal(SAMPLE_TEXTURE2D(map, s, uv)).xy; }

            half Brightness(half3 c) { return dot(c, half3(0.3, 0.59, 0.11)); }

            half4 GroundFragment(Varyings i) : SV_Target
            {
                float2 xz = i.positionWS.xz;
                half3 normal = normalize(i.normalWS);
                float far = saturate(distance(i.positionWS, _WorldSpaceCameraPos) / 70);
                half broad = lerp(0.35, 0.8, far);
                float4 cover = LandCover(xz);
                float ragged = Noise(xz * 1.7) * 0.6 + Noise(xz * 5.3) * 0.4; // (edges that wander, not the map's blur)

                half3 grass = Tile(TEXTURE2D_ARGS(_GrassMap, sampler_GrassMap), xz * 0.45, broad);
                half3 soil = Tile(TEXTURE2D_ARGS(_SoilMap, sampler_GrassMap), xz * 0.4, broad);
                half3 sand = Tile(TEXTURE2D_ARGS(_SandMap, sampler_GrassMap), xz * 0.35, broad);
                // Rock from the side it faces most, so cliffs aren't stretched.
                float3 side = abs(normal);
                float2 rockUV = (side.y > max(side.x, side.z) * 0.8 ? xz : side.x > side.z ? i.positionWS.zy : i.positionWS.xy) * 0.22;
                half3 rock = Tile(TEXTURE2D_ARGS(_RockMap, sampler_GrassMap), rockUV, broad);

                half3 meadow = MeadowColour(xz, cover.b);
                grass = meadow * lerp(0.75 + Brightness(grass) * 1.4, 1.05, far);

                float path = smoothstep(0.32, 0.62, cover.r + (ragged - 0.5) * 0.35);
                float shore = smoothstep(0.35, 0.65, cover.g + (ragged - 0.5) * 0.4);
                float steep = smoothstep(0.80, 0.66, normal.y + (ragged - 0.5) * 0.16);
                float snow = smoothstep(52, 66, i.positionWS.y + (ragged - 0.5) * 16) * smoothstep(0.62, 0.8, normal.y);
                // The forest floor shows between the grass under trees.
                float litter = smoothstep(0.55, 0.95, cover.b + (ragged - 0.5) * 0.5) * 0.6;

                half3 albedo = lerp(grass, soil * 0.9, max(path, litter));
                half2 bump = lerp(Bump(TEXTURE2D_ARGS(_GrassNormal, sampler_GrassMap), xz * 0.45), Bump(TEXTURE2D_ARGS(_SoilNormal, sampler_GrassMap), xz * 0.4), max(path, litter));
                albedo = lerp(albedo, sand, shore);
                bump = lerp(bump, Bump(TEXTURE2D_ARGS(_SandNormal, sampler_GrassMap), xz * 0.35) * 0.6, shore);
                albedo = lerp(albedo, rock, steep);
                bump = lerp(bump, Bump(TEXTURE2D_ARGS(_RockNormal, sampler_GrassMap), rockUV) * 1.2, steep);
                albedo = lerp(albedo, SAMPLE_TEXTURE2D(_SnowMap, sampler_GrassMap, xz * 0.2).rgb, snow);
                bump *= 1 - 0.7 * snow;

                // Wet at the water's edge: darker and shinier.
                float wet = smoothstep(0.35, 0.02, i.positionWS.y - _LandSize.w) * step(cover.g, 2) * smoothstep(0.02, 0.2, cover.g);
                albedo *= 1 - 0.45 * wet;
                half smooth = lerp(lerp(0.12, 0.3, steep), 0.75, wet);

                normal = normalize(normal + half3(-bump.x, 0, bump.y) * (1 - 0.6 * far));
                half under = lerp(1, 0.72, saturate(cover.b) * (1 - path)); // (shade that the sky gives under trees)
                return Shade(i.positionCS, i.positionWS, normal, albedo, smooth, under, 0);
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
            #pragma vertex GroundVertex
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
            #pragma vertex GroundVertex
            #pragma fragment Normals
            half4 Normals(Varyings i) : SV_Target { return half4(NormalizeNormalPerPixel(i.normalWS), 0); }
            ENDHLSL
        }
    }
}
