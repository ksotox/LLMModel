using System.Diagnostics;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace Anthropomorphic.Editor
{
    /// <summary>Makes the game a program of its own: faster than inside the Editor, so what speed is measured on.</summary>
    public static class GameBuilder
    {
        private static string Folder => Path.GetFullPath(Path.Combine(Application.dataPath, "../Builds"));

        [MenuItem("Anthropómorphic/Build the game and play it")]
        public static void BuildAndPlay() => Build(BuildOptions.AutoRunPlayer);

        /// <summary>A folder of its own, shortcuts on the desktop and in the Start menu, and an entry under Installed apps to remove it (install-game.ps1).</summary>
        [MenuItem("Anthropómorphic/Install the game on this PC")]
        public static void Install()
        {
            if (!Build(BuildOptions.None)) return;
            string script = Path.GetFullPath(Path.Combine(Application.dataPath, "Editor/install-game.ps1"));
            using var run = Process.Start(new ProcessStartInfo("powershell", $"-NoProfile -ExecutionPolicy Bypass -File \"{script}\" -From \"{Folder}\"")
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
            });
            var wrong = run.StandardError.ReadToEndAsync();
            string where = run.StandardOutput.ReadToEnd().Trim();
            run.WaitForExit();
            if (run.ExitCode != 0)
            {
                Debug.LogError(wrong.Result);
                EditorUtility.DisplayDialog("Anthropómorphic", "The game couldn't be installed. Close it if it is running, then try again. The Console says why in red.", "OK");
                return;
            }
            Debug.Log($"The game is installed at {where}.");
            if (EditorUtility.DisplayDialog("Anthropómorphic", "The game is installed: “Anthropómorphic (Unity)” on your desktop and in the Start menu. Remove it under Windows Settings → Apps.", "Play it", "Later")) Process.Start(where);
        }

        private static bool Build(BuildOptions how)
        {
            string path = Path.Combine(Folder, "Anthropomorphic.exe");
            PlayerSettings.fullScreenMode = FullScreenMode.FullScreenWindow;
            PlayerSettings.runInBackground = true;
            var made = BuildPipeline.BuildPlayer(new BuildPlayerOptions { scenes = new[] { ProjectSetup.ScenePath }, locationPathName = path, target = BuildTarget.StandaloneWindows64, options = how });
            if (made.summary.result == BuildResult.Succeeded)
            {
                Debug.Log($"The game is at {path} ({made.summary.totalSize / 1e6:0} MB, {made.summary.totalTime.TotalMinutes:0.0} min).");
                return true;
            }
            if (made.summary.result != BuildResult.Cancelled) EditorUtility.DisplayDialog("Anthropómorphic", "The game couldn't be built. The Console (Window → General → Console) says why in red.", "OK");
            return false;
        }
    }
}
