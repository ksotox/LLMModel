// The meadow's blades, one instance each (Grass.compute decides where): bowed, leaning with the wind, pushed aside by whoever walks by.
Shader "Sanctuary/Grass"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry+10" }
        Cull Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Land.hlsl"
        #include "GrassBlade.hlsl"

        StructuredBuffer<Blade> _Blades;

        struct Attributes
        {
            float4 positionOS : POSITION; // x: -1 to 1 across, y: 0 to 1 up
            uint id : SV_InstanceID;
        };

        struct Varyings
        {
            float4 positionCS : SV_POSITION;
            float3 positionWS : TEXCOORD0;
            half3 normalWS : TEXCOORD1;
            half4 up : TEXCOORD2; // how far up the blade, dryness, under trees, across
        };

        Varyings GrassVertex(Attributes v)
        {
            Blade b = _Blades[v.id];
            float t = v.positionOS.y;
            float2 face = float2(sin(b.turn), cos(b.turn));
            float2 across = float2(face.y, -face.x);

            // How far the tip is pushed: its own bow, the wind, and feet.
            float2 push = face * b.lean * 0.8 + WindAt(b.root, 0.22) * 0.9;
            float flat = 1;
            for (int w = 0; w < _WalkerCount; w++)
            {
                float2 away = b.root.xz - _Walkers[w].xz;
                float d = length(away);
                float near = saturate(1 - d / max(_Walkers[w].w, 0.01)) * saturate(1 - abs(b.root.y - _Walkers[w].y) * 1.2);
                push += away / max(d, 0.05) * near * 1.6;
                flat -= near * 0.35;
            }
            float bend = min(length(push), 1.5);
            float2 way = bend > 0.001 ? push / length(push) : face;

            // The blade's middle line: a curve of the same length however far it bends.
            float h = b.height * max(flat, 0.4);
            float angle = bend * t;
            float2 curve = bend > 0.01 ? float2(1 - cos(angle), sin(angle)) / bend : float2(0, t);
            float width = b.width * (1 - t * t * 0.92);

            Varyings o;
            o.positionWS = b.root + float3(way.x * curve.x, curve.y, way.y * curve.x) * h;
            o.positionWS.xz += across * v.positionOS.x * width;
            float3 along = float3(way.x * sin(angle), cos(angle), way.y * sin(angle));
            float3 n = normalize(cross(float3(across.x, 0, across.y), along));
            n = n.y < 0 ? -n : n;
            // Rounded across the blade, and mostly the meadow's own normal: a field, not a million mirrors.
            n = normalize(n + float3(across.x, 0, across.y) * v.positionOS.x * 0.45);
            o.normalWS = normalize(lerp(LandNormal(b.root.xz), n, 0.38));
            o.positionCS = TransformWorldToHClip(o.positionWS);
            o.up = half4(t, b.dry, LandCover(b.root.xz).b, v.positionOS.x);
            return o;
        }
        ENDHLSL

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex GrassVertex
            #pragma fragment GrassFragment
            #include_with_pragmas "LitKeywords.hlsl"
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Lit.hlsl"

            half4 GrassFragment(Varyings i) : SV_Target
            {
                half t = i.up.x;
                half3 meadow = MeadowColour(i.positionWS.xz, i.up.z);
                half3 straw = half3(0.42, 0.36, 0.14);
                half3 colour = lerp(meadow, straw, i.up.y * smoothstep(0.1, 0.9, t));
                colour *= lerp(0.62, 1.45, t) * (1 - 0.12 * (1 - abs(i.up.w))); // darker at the root and along the middle rib
                half occlusion = lerp(0.42, 1, smoothstep(0, 0.65, t));
                half far = saturate(distance(i.positionWS, _WorldSpaceCameraPos) / 60);
                return Shade(i.positionCS, i.positionWS, normalize(i.normalWS), colour, lerp(0.32 * t, 0.08, far), lerp(occlusion, 0.9, far * 0.6),
                    colour * half3(1.1, 1.2, 0.5) * 0.9 * t);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ColorMask R

            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex GrassVertex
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
            #pragma vertex GrassVertex
            #pragma fragment Normals
            half4 Normals(Varyings i) : SV_Target { return half4(NormalizeNormalPerPixel(i.normalWS), 0); }
            ENDHLSL
        }
    }
}
