// The light under water, for the Reef's shaders.
#ifndef SANCTUARY_REEF_INCLUDED
#define SANCTUARY_REEF_INCLUDED

/// The net of bright lines waves throw on the seabed: 0 to about 1. The web game's (public/js/reef/reef.js).
float LightNet(float2 p, float t)
{
    float net = 0;
    for (int i = 0; i < 2; i++)
    {
        float2 q = p * (0.55 + i * 0.37) + float2(t * 0.21, -t * 0.17) * (1 + i);
        float a = sin(q.x + sin(q.y * 1.3 + t * 0.6));
        float b = sin(q.y + sin(q.x * 1.1 - t * 0.5));
        net += pow(saturate(1 - abs(a * b)), 7);
    }
    return net * 0.5;
}

/// What is left of each colour after this much water: red goes first.
half3 WaterBetween(float metres)
{
    return exp(-metres * half3(0.05, 0.008, 0.004));
}

#endif
