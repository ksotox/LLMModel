// A shaft of sunlight coming down through the water: a cone of light in moving stripes, gone at its foot, at its edges and close to the eye.
Shader "Sanctuary/LightShaft"
{
    Properties
    {
        [HDR] _Light ("Its light", Color) = (0.12, 0.16, 0.17, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent" }

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }
            Blend One One
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex ShaftVertex
            #pragma fragment ShaftFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DistanceFog.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Light;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0; // round it, and up it
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
            };

            Varyings ShaftVertex(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = v.uv;
                return o;
            }

            half4 ShaftFragment(Varyings i) : SV_Target
            {
                float3 look = normalize(i.positionWS - _WorldSpaceCameraPos);
                half facing = abs(dot(normalize(i.normalWS), look));
                half stripes = 0.55 + 0.45 * sin(i.uv.x * 44 + _Time.y * 0.6) * sin(i.uv.x * 19 - _Time.y * 0.4);
                half up = saturate(i.uv.y);
                half strength = pow(up, 1.6) * smoothstep(0, 0.1, up) * stripes * facing * facing * saturate((i.positionCS.w - 1) / 5);
                return half4(BlendDistanceFogColor(_Light.rgb * strength, i.positionCS, half3(0, 0, 0)), 0);
            }
            ENDHLSL
        }
    }
}
