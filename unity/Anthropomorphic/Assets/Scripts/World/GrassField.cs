using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    /// <summary>The meadow's grass: every frame the graphics card works out which blades are in view (Shaders/Grass.compute) and draws them.</summary>
    public sealed class GrassField : IDisposable
    {
        private const int MostBlades = 260_000, BladeBytes = 32, Rings = 4;
        private const float Spacing = 0.105f, FirstRing = 12, Growth = 1.12f; // each ring reaches 2^1.12 times as far as the one before
        private static readonly int Blades = Shader.PropertyToID("_Blades"), Planes = Shader.PropertyToID("_Planes"), CameraAt = Shader.PropertyToID("_Camera"),
            Ring = Shader.PropertyToID("_Ring"), Reach = Shader.PropertyToID("_Reach"), SpacingId = Shader.PropertyToID("_Spacing");

        private readonly ComputeShader growth;
        private readonly int kernel;
        private readonly Layer near, far;
        private readonly Plane[] planes = new Plane[6];
        private readonly Vector4[] planeNumbers = new Vector4[6];

        /// <summary>How thick the grass is, 0 (none) to 1.</summary>
        public float Density { get; set; } = 1;

        public GrassField(GameAssets assets)
        {
            growth = assets.GrassGrowth;
            kernel = growth.FindKernel("Grow");
            near = new Layer(assets.Grass, BladeMesh(5));
            far = new Layer(assets.Grass, BladeMesh(2));
        }

        public void Dispose()
        {
            near.Dispose();
            far.Dispose();
        }

        /// <summary>Grow and draw the grass this camera sees.</summary>
        public void Draw(Camera camera)
        {
            if (Density <= 0) return;
            GeometryUtility.CalculateFrustumPlanes(camera, planes);
            for (int i = 0; i < 6; i++) planeNumbers[i] = new Vector4(planes[i].normal.x, planes[i].normal.y, planes[i].normal.z, planes[i].distance);
            var eye = camera.transform.position;
            growth.SetVectorArray(Planes, planeNumbers);
            growth.SetVector(CameraAt, eye);
            growth.SetFloat(SpacingId, Spacing);
            near.Blades.SetCounterValue(0);
            far.Blades.SetCounterValue(0);
            float from = 0;
            for (int r = 0; r < Rings; r++)
            {
                float to = FirstRing * Mathf.Pow(2, Growth * r);
                int step = 1 << r;
                float apart = Spacing * step;
                int side = Mathf.CeilToInt(2 * to / apart) + 1;
                growth.SetInts(Ring, Mathf.FloorToInt((eye.x - to) / apart), Mathf.FloorToInt((eye.z - to) / apart), side, step);
                growth.SetVector(Reach, new Vector4(from, to, FirstRing, Density));
                growth.SetBuffer(kernel, Blades, (r < 2 ? near : far).Blades);
                growth.Dispatch(kernel, (side + 7) / 8, (side + 7) / 8, 1);
                from = to;
            }
            var around = new Bounds(eye, Vector3.one * 2 * from);
            near.Draw(around, camera);
            far.Draw(around, camera);
        }

        /// <summary>A blade as wide as -1 to 1 and as tall as 0 to 1; the shader bends and sizes it.</summary>
        private static Mesh BladeMesh(int joints)
        {
            var points = new Vector3[joints * 2 + 1];
            var triangles = new int[joints * 6 - 3];
            for (int i = 0; i < joints; i++)
            {
                points[i * 2] = new Vector3(-1, (float)i / joints, 0);
                points[i * 2 + 1] = new Vector3(1, (float)i / joints, 0);
            }
            points[joints * 2] = new Vector3(0, 1, 0);
            int t = 0;
            for (int i = 0; i < joints; i++)
            {
                int a = i * 2;
                triangles[t++] = a;
                triangles[t++] = a + 2;
                triangles[t++] = a + 1;
                if (i == joints - 1) break;
                triangles[t++] = a + 1;
                triangles[t++] = a + 2;
                triangles[t++] = a + 3;
            }
            return new Mesh { name = $"Blade, {joints} joints", vertices = points, triangles = triangles };
        }

        /// <summary>The blades drawn with one mesh.</summary>
        private sealed class Layer : IDisposable
        {
            public readonly GraphicsBuffer Blades;
            private readonly GraphicsBuffer orders;
            private readonly Mesh mesh;
            private readonly Material material;
            private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();

            public Layer(Material material, Mesh mesh)
            {
                this.material = material;
                this.mesh = mesh;
                Blades = new GraphicsBuffer(GraphicsBuffer.Target.Append | GraphicsBuffer.Target.Structured, MostBlades, BladeBytes);
                orders = new GraphicsBuffer(GraphicsBuffer.Target.IndirectArguments, 1, GraphicsBuffer.IndirectDrawIndexedArgs.size);
                orders.SetData(new[] { new GraphicsBuffer.IndirectDrawIndexedArgs { indexCountPerInstance = mesh.GetIndexCount(0) } });
                block.SetBuffer(GrassField.Blades, Blades);
            }

            public void Draw(Bounds around, Camera camera)
            {
                GraphicsBuffer.CopyCount(Blades, orders, sizeof(uint)); // (the second number is how many to draw)
                var how = new RenderParams(material) { worldBounds = around, matProps = block, camera = camera, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = true };
                Graphics.RenderMeshIndirect(how, mesh, orders);
            }

            public void Dispose()
            {
                Blades.Dispose();
                orders.Dispose();
                UnityEngine.Object.Destroy(mesh);
            }
        }
    }
}
