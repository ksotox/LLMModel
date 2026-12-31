// Words painted on something in the world. (Unity's own text shader shows through walls.)
Shader "Sanctuary/Lettering"
{
    Properties
    {
        _MainTex ("Letters", 2D) = "white" {}
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent-60" }

        Pass
        {
            Name "Lettering"
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma vertex LetterVertex
            #pragma fragment LetterFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                half4 colour : COLOR;
            };

            Varyings LetterVertex(float4 positionOS : POSITION, float2 uv : TEXCOORD0, half4 colour : COLOR)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(positionOS.xyz);
                o.uv = uv;
                o.colour = colour;
                return o;
            }

            half4 LetterFragment(Varyings i) : SV_Target
            {
                return half4(i.colour.rgb * 0.8, i.colour.a * SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, i.uv).a);
            }
            ENDHLSL
        }
    }
}
