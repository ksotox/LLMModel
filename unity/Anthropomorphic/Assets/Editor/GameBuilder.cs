using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Anthropomorphic.Editor
{
    /// <summary>Makes the game a program of its own (Builds/Anthropomorphic.exe): faster than inside the Editor, so what speed is measured on.</summary>
    public static class GameBuilder
    {
        [MenuItem("Anthropómorphic/Build the game and play it")]
        public static void BuildAndPlay()
        {
            string path = Path.GetFullPath(Path.Combine(Application.dataPath, "../Builds/Anthropomorphic.exe"));
            PlayerSettings.fullScreenMode = FullScreenMode.FullScreenWindow;
            PlayerSettings.runInBackground = true;
            var made = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ProjectSetup.ScenePath },
                locationPathName = path,
                target = BuildTarget.StandaloneWindows64,
                options = BuildOptions.AutoRunPlayer,
            });
            if (made.summary.result == BuildResult.Succeeded) Debug.Log($"The game is at {path} ({made.summary.totalSize / 1e6:0} MB, {made.summary.totalTime.TotalMinutes:0.0} min).");
            else if (made.summary.result != BuildResult.Cancelled) EditorUtility.DisplayDialog("Anthropómorphic", "The game couldn't be built. The Console (Window → General → Console) says why in red.", "OK");
        }
    }
}
