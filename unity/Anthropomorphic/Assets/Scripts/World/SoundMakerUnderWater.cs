using System;

namespace Anthropomorphic.Game.World
{
    // The Reef's sounds, after Abyssal Garden's audio.js (MIT, Copyright (c) 2026 Maksymilian Dendura: see ThirdPartyNotices.md).
    public static partial class SoundMaker
    {
        /// <summary>A slow chord, each note two tones almost the same, so it breathes. Repeats without a seam; two channels, in turns.</summary>
        public static float[] Chord(int rate, double seconds, params double[] notes)
        {
            int n = (int)(rate * seconds);
            var sound = new float[n * 2];
            for (int k = 0; k < notes.Length; k++)
            {
                double low = Math.Round(notes[k] * seconds) * Math.PI * 2 / n; // (whole turns, so the end meets the start)
                double high = (Math.Round(notes[k] * seconds) + 1 + k % 2) * Math.PI * 2 / n;
                double loud = 0.022 - k * 0.003;
                double late = k * 1.3;
                for (int i = 0; i < n; i++)
                {
                    double a = Math.Sin(i * low + late);
                    double b = Math.Sin(i * high);
                    sound[i * 2] += (float)((a + b * 0.7) * loud);
                    sound[i * 2 + 1] += (float)((a * 0.7 + b) * loud);
                }
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>One to six bubbles: short tones that slide up.</summary>
        public static float[] Bubbles(int rate, int seed)
        {
            var random = new Random(seed);
            double Between(double a, double b) => a + (b - a) * random.NextDouble();
            var sound = new float[(int)(rate * 1.5)];
            double start = 0.01;
            for (int left = 1 + (int)(random.NextDouble() * random.NextDouble() * 6); left > 0; left--)
            {
                double pitch = Between(380, 1300);
                Slide(sound, rate, start, pitch, pitch * Between(1.4, 2.2), 0.05 + 40 / pitch, Between(0.4, 1), 0.006, 0);
                start += Between(0.07, 0.2);
            }
            return InTheSea(sound, rate, 0.8, 0.25);
        }

        /// <summary>One soft bell, far away.</summary>
        public static float[] FarChime(int rate, double pitch)
        {
            var sound = new float[(int)(rate * 4.5)];
            Slide(sound, rate, 0.01, pitch, pitch, 4, 1, 0.03, 0);
            return InTheSea(sound, rate, 1.5, 1.2);
        }

        /// <summary>A whale's call: two or three long notes that slide.</summary>
        public static float[] Whale(int rate, int seed)
        {
            var random = new Random(seed);
            double Between(double a, double b) => a + (b - a) * random.NextDouble();
            var sound = new float[rate * 10];
            double start = 0.05;
            for (int left = 2 + random.Next(2); left > 0; left--)
            {
                double pitch = Between(170, 380);
                double length = Between(1.6, 3);
                Slide(sound, rate, start, pitch, pitch * Between(0.6, 1.7), length, 1, length * 0.4, 0.12);
                start += length * 0.8;
            }
            return InTheSea(sound, rate, 3, 1.6);
        }

        /// <summary>A tone from one pitch to another that swells for `swell` seconds and dies away. `rough`: how much of a third overtone it has.</summary>
        private static void Slide(float[] sound, int rate, double start, double from, double to, double length, double loud, double swell, double rough)
        {
            double phase = 0;
            int at = (int)(start * rate);
            int n = Math.Min((int)(length * rate), sound.Length - at);
            for (int i = 0; i < n; i++)
            {
                double t = i / (double)rate;
                phase += from * Math.Pow(to / from, t / length) / rate * Math.PI * 2;
                double strength = t < swell ? t / swell : Math.Exp(-(t - swell) * 5 / (length - swell));
                sound[at + i] += (float)((Math.Sin(phase) - rough * Math.Sin(phase * 3)) * strength * loud * Math.Min(1, (n - i) / (rate * 0.01)));
            }
        }

        /// <summary>A sound with its echoes from everywhere, darker the longer they last: eight delays that feed each other. Two channels, in turns.</summary>
        private static float[] InTheSea(float[] dry, int rate, double lasts, double wet)
        {
            double[] seconds = { 0.0397, 0.0431, 0.0517, 0.0593, 0.0671, 0.0733, 0.0811, 0.0893 };
            int all = dry.Length + (int)(rate * lasts);
            var sound = new float[all * 2];
            var lines = new double[seconds.Length][];
            var dark = new double[seconds.Length];
            var fade = new double[seconds.Length]; // of each, a time round
            for (int k = 0; k < lines.Length; k++)
            {
                lines[k] = new double[(int)(seconds[k] * rate)];
                fade[k] = Math.Pow(0.001, seconds[k] / 2.6);
            }
            for (int i = 0; i < all; i++)
            {
                double v = i < dry.Length ? dry[i] : 0;
                double sum = 0;
                for (int k = 0; k < lines.Length; k++) sum += lines[k][i % lines[k].Length];
                double left = 0;
                double right = 0;
                for (int k = 0; k < lines.Length; k++)
                {
                    int at = i % lines[k].Length;
                    double heard = lines[k][at];
                    if (k % 2 == 0) left += heard;
                    else right += heard;
                    dark[k] += (heard - sum * 2 / lines.Length - dark[k]) * 0.35; // (each gets a share of all the others, so they blur together)
                    lines[k][at] = v * 0.3 + dark[k] * fade[k];
                }
                double end = Math.Min(1, (all - i) / (rate * 0.3));
                sound[i * 2] = (float)((v + left * wet) * end);
                sound[i * 2 + 1] = (float)((v + right * wet) * end);
            }
            return Loudest(sound, 0.8f);
        }
    }
}
