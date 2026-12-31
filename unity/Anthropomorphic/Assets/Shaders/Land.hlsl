// What every Sanctuary shader knows about the land: its heights, what covers it, the wind, and who walks in the grass.
// Set for all of them by Sanctuary.cs. Positions are Unity's (x runs the other way from the contract's maps).
#ifndef SANCTUARY_LAND_INCLUDED
#define SANCTUARY_LAND_INCLUDED

TEXTURE2D(_LandHeights);  // metres; one texel a point, as the server sent them
TEXTURE2D(_LandCover);    // r: path, g: shore sand, b: under trees, a: nothing grows
SAMPLER(sampler_LinearClamp_Land);
float4 _LandSize;         // metres a side, points a side, metres between points, lake level
float4 _Wind;             // direction x z, strength, gusts
float4 _Walkers[12];      // who pushes the grass aside: position, radius
float _WalkerCount;

float2 LandUV(float2 xz) { return float2(-xz.x, xz.y) / _LandSize.x + 0.5; }

/// The ground's height as drawn: two flat triangles a square, split from (i, j+1) to (i+1, j).
float LandHeight(float2 xz)
{
    float2 f = clamp(LandUV(xz) * (_LandSize.y - 1), 0, _LandSize.y - 1.001);
    int2 i = int2(f);
    float2 u = f - i;
    float right = LOAD_TEXTURE2D(_LandHeights, i + int2(1, 0)).r;
    float below = LOAD_TEXTURE2D(_LandHeights, i + int2(0, 1)).r;
    if (u.x + u.y <= 1)
    {
        float h = LOAD_TEXTURE2D(_LandHeights, i).r;
        return h + (right - h) * u.x + (below - h) * u.y;
    }
    float far = LOAD_TEXTURE2D(_LandHeights, i + int2(1, 1)).r;
    return far + (below - far) * (1 - u.x) + (right - far) * (1 - u.y);
}

float3 LandNormal(float2 xz)
{
    float s = _LandSize.z;
    float dx = LandHeight(xz + float2(s, 0)) - LandHeight(xz - float2(s, 0));
    float dz = LandHeight(xz + float2(0, s)) - LandHeight(xz - float2(0, s));
    return normalize(float3(-dx, 2 * s, -dz));
}

float4 LandCover(float2 xz) { return SAMPLE_TEXTURE2D_LOD(_LandCover, sampler_LinearClamp_Land, LandUV(xz), 0); }

float Hash(float2 p)
{
    float3 q = frac(float3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return frac((q.x + q.y) * q.z);
}

float Noise(float2 p)
{
    float2 i = floor(p);
    float2 f = frac(p);
    f = f * f * (3 - 2 * f);
    return lerp(lerp(Hash(i), Hash(i + float2(1, 0)), f.x), lerp(Hash(i + float2(0, 1)), Hash(i + float2(1, 1)), f.x), f.y);
}

/// The meadow's colour here: the same for the blades and for the ground under them, so far grass melts into it.
half3 MeadowColour(float2 xz, float wood)
{
    float broad = Noise(xz * 0.021);
    float patches = Noise(xz * 0.11 + 7);
    half3 colour = lerp(half3(0.105, 0.19, 0.035), half3(0.20, 0.265, 0.055), broad);
    colour = lerp(colour, half3(0.30, 0.29, 0.09), smoothstep(0.62, 0.95, patches) * 0.55);
    return lerp(colour, half3(0.065, 0.125, 0.035), wood * 0.7);
}

/// How the wind leans things here, in metres for something one metre tall: a steady lean, gusts that roll over the land, a flutter.
float2 WindAt(float3 position, float flutter)
{
    float along = dot(position.xz, _Wind.xy);
    float gust = Noise(position.xz * 0.045 - _Wind.xy * _Time.y * 0.55);
    float wave = sin(along * 0.35 - _Time.y * 1.9 + gust * 4);
    float lean = _Wind.z * (0.25 + 0.35 * wave * gust + _Wind.w * gust * gust);
    float shake = sin(_Time.y * 6.3 + position.x * 5.1 + position.z * 4.3) * flutter * (0.35 + gust);
    return _Wind.xy * lean + float2(-_Wind.y, _Wind.x) * shake;
}

#endif
