using UnityEditor;
using UnityEngine;

namespace Anthropomorphic.Editor
{
    /// <summary>How the project's pictures are read: normal maps, leaves with holes, the sky, and everything else.</summary>
    public sealed class ImportRules : AssetPostprocessor
    {
        private void OnPreprocessTexture()
        {
            if (!assetPath.StartsWith("Assets/Nature/") && !assetPath.StartsWith(ProjectSetup.Pictures)) return;
            var picture = (TextureImporter)assetImporter;
            picture.maxTextureSize = 2048;
            if (assetPath.EndsWith(".hdr"))
            {
                // The sky: every number as it is, for its light is measured from it; and no smaller sizes, which would show a seam.
                picture.isReadable = true;
                picture.mipmapEnabled = false;
                picture.npotScale = TextureImporterNPOTScale.None;
                picture.textureCompression = TextureImporterCompression.Uncompressed;
                picture.wrapModeU = TextureWrapMode.Repeat;
                picture.wrapModeV = TextureWrapMode.Clamp;
                return;
            }
            picture.anisoLevel = 8;
            picture.textureCompression = TextureImporterCompression.CompressedHQ;
            if (assetPath.Contains("_Normal."))
            {
                picture.textureType = TextureImporterType.NormalMap;
                return;
            }
            bool holes = assetPath.StartsWith("Assets/Nature/Lea") || assetPath.EndsWith("Flowers.png") || assetPath.EndsWith("frond.png");
            picture.alphaIsTransparency = holes || assetPath.EndsWith("dot.png") || assetPath.EndsWith("heart.png");
            // (Without this a tree's crown grows thin in the distance: small copies of a leaf lose its edges.)
            picture.mipMapsPreserveCoverage = holes;
            picture.alphaTestReferenceValue = 0.45f;
            if (assetPath.EndsWith("frond.png")) picture.wrapModeU = picture.wrapModeV = TextureWrapMode.Clamp;
        }
    }
}
