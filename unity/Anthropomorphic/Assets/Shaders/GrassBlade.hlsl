// One blade of grass, as Grass.compute writes it and Grass.shader draws it (32 bytes; the same in GrassField.cs).
#ifndef SANCTUARY_GRASS_BLADE_INCLUDED
#define SANCTUARY_GRASS_BLADE_INCLUDED

struct Blade
{
    float3 root;    // where it stands
    float turn;     // which way its flat side faces
    float height;   // metres
    float width;    // metres
    float lean;     // how far its tip bows over, for its height
    float dry;      // 0 fresh, 1 straw
};

#endif
