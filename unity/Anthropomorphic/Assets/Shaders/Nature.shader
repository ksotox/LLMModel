// Trees, bushes, plants and rocks: they sway in the wind (leaves flutter), and light comes through leaves.
Shader "Sanctuary/Nature"
{
    Properties
    {
        _BaseMap ("Colour", 2D) = "white" {}
        [Normal] _BumpMap ("Normal", 2D) = "bump" {}
        _BaseColor ("Tint", Color) = (1, 1, 1, 1)
        _Cutoff ("Cut-out", Range(0, 1)) = 0.45
        _Smoothness ("Smoothness", Range(0, 1)) = 0.15
        _Sway ("Sway", Range(0, 1)) = 0
        _Flutter ("Flutter", Range(0, 1)) = 0
        _Through ("Light through", Range(0, 1)) = 0
        _Puff ("Round shading", Range(0, 1)) = 0
        [Toggle(_CUTOUT)] _UseCutout ("Leaves (cut out)", Float) = 0
        [Toggle(_BUMP)] _UseBump ("Has a normal map", Float) = 0
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
        _AlphaToMask ("Smooth cut-out edges", Float) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        Cull [_Cull]

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/LODCrossFade.hlsl"
        #include "Land.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            half4 _BaseColor;
            half _Cutoff;
            half _Smoothness;
            half _Sway;
            half _Flutter;
            half _Through;
            half _Puff;
            half _UseCutout;
            half _UseBump;
            half _Cull;
            half _AlphaToMask;
        CBUFFER_END

        TEXTURE2D(_BaseMap);
        SAMPLER(sampler_BaseMap);
        TEXTURE2D(_BumpMap);

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            float2 uv : TEXCOORD0;
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        struct Varyings
        {
            float4 positionCS : SV_POSITION;
            float2 uv : TEXCOORD0;
            float3 positionWS : TEXCOORD1;
            half3 normalWS : TEXCOORD2;
            half height : TEXCOORD3; // metres above its own foot
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        /// Where the wind has moved this point: trunks lean a little, more towards the top; leaves shake as well.
        Varyings Move(Attributes v)
        {
            Varyings o = (Varyings)0;
            UNITY_SETUP_INSTANCE_ID(v);
            UNITY_TRANSFER_INSTANCE_ID(v, o);
            float3 world = TransformObjectToWorld(v.positionOS.xyz);
            float3 foot = TransformObjectToWorld(float3(0, 0, 0));
            float up = max(0, world.y - foot.y);
            float2 lean = WindAt(foot, 0) * _Sway * up * up * 0.012;
            world.xz += lean;
            world.y -= dot(lean, lean) / max(1, up) * 0.5; // (it bends, it doesn't stretch)
            float2 shake = WindAt(world, 1) * _Flutter * 0.06;
            world += float3(shake.x, shake.y * 0.5, shake.y);
            o.positionWS = world;
            o.normalWS = TransformObjectToWorldNormal(v.normalOS);
            // Leaves lit as one round crown, not card by card.
            float3 crown = normalize(world - (foot + float3(0, up * 0.55 + 0.2, 0)) + float3(0, 0.35, 0));
            o.normalWS = normalize(lerp(o.normalWS, crown, _Puff));
            o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
            o.height = up;
            return o;
        }

        Varyings NatureVertex(Attributes v)
        {
            Varyings o = Move(v);
            o.positionCS = TransformWorldToHClip(o.positionWS);
            return o;
        }

        /// The leaf's colour, or nothing where the picture is see-through.
        half4 Leaf(Varyings i)
        {
            UNITY_SETUP_INSTANCE_ID(i);
            half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _BaseColor;
            #if defined(_CUTOUT)
                clip(c.a - _Cutoff);
            #endif
            #if defined(LOD_FADE_CROSSFADE)
                LODFadeCrossFade(i.positionCS);
            #endif
            return c;
        }
        ENDHLSL

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }
            AlphaToMask [_AlphaToMask]

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex NatureVertex
            #pragma fragment NatureFragment
            #pragma shader_feature_local_fragment _CUTOUT
            #pragma shader_feature_local_fragment _BUMP
            #pragma multi_compile_fragment _ LOD_FADE_CROSSFADE
            #pragma multi_compile_instancing
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DOTS.hlsl"
            #include "Lit.hlsl"

            half4 NatureFragment(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(i);
                half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _BaseColor;
                half alpha = 1;
                #if defined(_CUTOUT)
                    // As sharp as one pixel at any distance; the anti-aliasing then smooths it.
                    alpha = saturate((c.a - _Cutoff) / max(fwidth(c.a), 0.0001) + 0.5);
                    clip(alpha - 0.01);
                #endif
                #if defined(LOD_FADE_CROSSFADE)
                    LODFadeCrossFade(i.positionCS);
                #endif
                half3 normal = normalize(i.normalWS);
                if (!front) normal = lerp(-normal, normal, _Puff);
                #if defined(_BUMP)
                    normal = PerturbNormal(normal, i.positionWS, i.uv, UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BaseMap, i.uv)));
                #endif
                half occlusion = lerp(1, saturate(0.45 + i.height * 0.14), _Puff); // darker low in the crown
                half3 through = c.rgb * _Through * half3(1.15, 1.25, 0.55);
                half4 lit = Shade(i.positionCS, i.positionWS, normal, c.rgb, _Smoothness, occlusion, through);
                lit.a = alpha;
                return lit;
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
            #pragma shader_feature_local_fragment _CUTOUT
            #pragma multi_compile_fragment _ LOD_FADE_CROSSFADE
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            #pragma multi_compile_instancing
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DOTS.hlsl"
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

            half4 ShadowFragment(Varyings i) : SV_Target { Leaf(i); return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ColorMask R

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex NatureVertex
            #pragma fragment Depth
            #pragma shader_feature_local_fragment _CUTOUT
            #pragma multi_compile_fragment _ LOD_FADE_CROSSFADE
            #pragma multi_compile_instancing
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DOTS.hlsl"
            half Depth(Varyings i) : SV_Target { Leaf(i); return i.positionCS.z; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex NatureVertex
            #pragma fragment Normals
            #pragma shader_feature_local_fragment _CUTOUT
            #pragma multi_compile_fragment _ LOD_FADE_CROSSFADE
            #pragma multi_compile_instancing
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DOTS.hlsl"
            half4 Normals(Varyings i) : SV_Target { Leaf(i); return half4(NormalizeNormalPerPixel(i.normalWS), 0); }
            ENDHLSL
        }
    }
}
