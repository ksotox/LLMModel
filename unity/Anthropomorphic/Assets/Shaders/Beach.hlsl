// The Tropical Beach's island: how high its sand is. The same as StadiumBeach.cs (without its dunes, which are all above the water).
#ifndef SANCTUARY_BEACH_INCLUDED
#define SANCTUARY_BEACH_INCLUDED

float4 _BeachAt; // the island's middle; w: the sea's level

/// Metres from the island's middle to where the sea meets the sand, in this direction.
float ShoreRadius(float2 from)
{
    float a = atan2(from.y, -from.x);
    return 15.5 + sin(a * 3 + 0.6) * 1.6 + sin(a * 5 + 2.1) * 0.7;
}

/// The bed's height under the sea and along its edge.
float BeachHeight(float2 xz)
{
    float2 from = xz - _BeachAt.xz;
    float r = length(from);
    return _BeachAt.y + max(-6, -max(0, r - ShoreRadius(from) + 4) * 0.1125);
}

#endif
