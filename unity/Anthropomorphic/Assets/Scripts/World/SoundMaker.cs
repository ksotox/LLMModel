using System;

namespace Anthropomorphic.Game.World
{
    /// <summary>
    /// Makes the Sanctuary's sounds from numbers, so there are no sound files: wind, water, a fire, birdsong, footsteps. The same recipe as the
    /// web game's meadow (public/js/ambience.js). Plain sums, no Unity: samples from -1 to 1.
    /// </summary>
    public static partial class SoundMaker
    {
        /// <summary>Soft noise that repeats without a seam, through a band around `hertz`. Two channels, in turns.</summary>
        public static float[] Rushing(int rate, double seconds, double hertz, double width, int seed)
        {
            int n = (int)(rate * seconds);
            int seam = rate / 2;
            var sound = new float[n * 2];
            for (int channel = 0; channel < 2; channel++)
            {
                var random = new Random(seed + channel);
                var band = Band.Around(hertz, width, rate);
                double brown = 0;
                for (int i = -rate / 10; i < n + seam; i++)
                {
                    brown = (brown + 0.02 * (random.NextDouble() * 2 - 1)) / 1.02;
                    double v = band.Next(brown * 3.5);
                    if (i < 0) continue; // (the filter settles)
                    if (i < n) sound[i * 2 + channel] = (float)v;
                    else
                    {
                        // The end runs on into the start, one fading into the other.
                        double k = (i - n) / (double)seam;
                        int at = (i - n) * 2 + channel;
                        sound[at] = (float)(sound[at] * Math.Sqrt(k) + v * Math.Sqrt(1 - k));
                    }
                }
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>A fire: a low rush, and crackles. Repeats without a seam; one channel.</summary>
        public static float[] Fire(int rate, double seconds, int seed)
        {
            var both = Rushing(rate, seconds, 260, 0.6, seed);
            int n = both.Length / 2;
            var sound = new float[n];
            for (int i = 0; i < n; i++) sound[i] = both[i * 2] * 0.35f;
            var random = new Random(seed);
            for (int k = (int)(seconds * 9); k > 0; k--)
            {
                int at = random.Next(n);
                int length = (int)(rate * (0.002 + 0.012 * random.NextDouble() * random.NextDouble()));
                double loud = 0.15 + 0.6 * Math.Pow(random.NextDouble(), 3);
                for (int i = 0; i < length * 4; i++) sound[(at + i) % n] += (float)(loud * (random.NextDouble() * 2 - 1) * Math.Exp(-i / (double)length));
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>A bird's phrase: two to five quick notes that slide, each coming back once or twice from the woods.</summary>
        public static float[] Bird(int rate, int seed)
        {
            var random = new Random(seed);
            double Between(double a, double b) => a + (b - a) * random.NextDouble();
            var sound = new float[(int)(rate * 2.2)];
            double middle = Between(2200, 3600);
            double start = 0.02;
            for (int note = 2 + random.Next(4); note > 0; note--)
            {
                double from = middle * Between(0.8, 1.25);
                double to = from * Between(0.7, 1.4);
                double length = Between(0.06, 0.16);
                double trill = random.NextDouble() < 0.3 ? Between(25, 45) : 0;
                double phase = 0;
                int n = (int)(length * rate);
                for (int i = 0; i < n; i++)
                {
                    double t = i / (double)n;
                    phase += from * Math.Pow(to / from, t) * (1 + 0.04 * Math.Sin(t * length * trill * Math.PI * 2)) / rate * Math.PI * 2;
                    double v = (Math.Sin(phase) + 0.12 * Math.Sin(phase * 2)) * Math.Sin(Math.PI * Math.Pow(t, 0.6));
                    int at = (int)(start * rate) + i;
                    sound[at] += (float)v;
                    Echo(sound, at + (int)(rate * 0.19), v * 0.16);
                    Echo(sound, at + (int)(rate * 0.43), v * 0.07);
                }
                start += Between(0.08, 0.2);
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>Crickets in the grass: a few, each with its own pitch and pace, near and far. Repeats without a seam; two channels, in turns.</summary>
        public static float[] Crickets(int rate, double seconds, int seed)
        {
            var random = new Random(seed);
            int n = (int)(rate * seconds);
            var sound = new float[n * 2];
            for (int cricket = 0; cricket < 5; cricket++)
            {
                double pitch = 3900 + random.NextDouble() * 1100;
                int chirps = (int)(seconds * (1.3 + random.NextDouble() * 1.1)); // (a whole number, so the end meets the start)
                double loud = Math.Pow(random.NextDouble(), 2) * 0.8 + 0.12;
                double right = random.NextDouble();
                double late = random.NextDouble() * n;
                for (int chirp = 0; chirp < chirps; chirp++)
                {
                    if (random.NextDouble() < 0.12) continue;
                    double start = late + (chirp + random.NextDouble() * 0.12) * n / chirps;
                    for (int pulse = 0; pulse < 3; pulse++)
                    {
                        int length = (int)(rate * 0.018);
                        int from = (int)(start + pulse * rate * 0.031);
                        for (int i = 0; i < length; i++)
                        {
                            double v = Math.Sin(i * pitch / rate * Math.PI * 2) * Math.Sin(Math.PI * i / length) * loud * (0.6 + pulse * 0.2);
                            int at = (from + i) % n * 2;
                            sound[at] += (float)(v * Math.Sqrt(1 - right));
                            sound[at + 1] += (float)(v * Math.Sqrt(right));
                        }
                    }
                }
            }
            return Loudest(sound, 0.8f);
        }

        private static void Echo(float[] sound, int at, double v)
        {
            if (at < sound.Length) sound[at] += (float)v;
        }

        /// <summary>A foot put down: on grass and earth a soft rustle; `wet`, a small splash.</summary>
        public static float[] Step(int rate, bool wet, int seed)
        {
            var random = new Random(seed);
            var sound = new float[(int)(rate * (wet ? 0.32 : 0.2))];
            var low = Band.Around(wet ? 700 : 190, 0.8, rate);
            var high = Band.Around(wet ? 2400 : 2900, 0.7, rate);
            double longer = 0.85 + random.NextDouble() * 0.3;
            for (int i = 0; i < sound.Length; i++)
            {
                double t = i / (double)rate / longer;
                double noise = random.NextDouble() * 2 - 1;
                double heel = Math.Exp(-t * (wet ? 22 : 55)) * Math.Min(1, t * 400);
                double toe = Math.Exp(-Math.Pow((t - (wet ? 0.07 : 0.055)) / (wet ? 0.07 : 0.03), 2));
                sound[i] = (float)((low.Next(noise) * 1.6 * heel + high.Next(noise) * (wet ? 0.9 : 0.5) * (heel * 0.4 + toe)) * Math.Min(1, (sound.Length - i) / (rate * 0.02)));
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>Air rushing past, from one pitch to another.</summary>
        public static float[] Sweep(int rate, double seconds, double from, double to, int seed)
        {
            var random = new Random(seed);
            var sound = new float[(int)(rate * seconds)];
            var band = Band.Around(from, 1.6, rate);
            for (int i = 0; i < sound.Length; i++)
            {
                double t = i / (double)sound.Length;
                if (i % 32 == 0) band.Tune(from * Math.Pow(to / from, t), 1.6, rate);
                sound[i] = (float)(band.Next(random.NextDouble() * 2 - 1) * Math.Pow(Math.Sin(Math.PI * Math.Pow(t, 0.55)), 1.3));
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>A blow: a drum that falls in pitch, and the slap.</summary>
        public static float[] Blow(int rate, bool hard, int seed)
        {
            var random = new Random(seed);
            var sound = new float[(int)(rate * (hard ? 0.55 : 0.26))];
            var slap = Band.Around(hard ? 1100 : 1700, 0.6, rate);
            double phase = 0;
            for (int i = 0; i < sound.Length; i++)
            {
                double t = i / (double)rate;
                phase += Math.PI * 2 * ((hard ? 46 : 70) + (hard ? 150 : 120) * Math.Exp(-t * 26)) / rate;
                double v = Math.Sin(phase) * Math.Exp(-t * (hard ? 7 : 17)) + slap.Next(random.NextDouble() * 2 - 1) * 1.5 * Math.Exp(-t * (hard ? 22 : 45));
                sound[i] = (float)(Math.Tanh(v * (hard ? 1.8 : 1.2)) * Math.Min(1, t * 900) * Math.Min(1, (sound.Length - i) / (rate * 0.03)));
            }
            return Loudest(sound, 0.85f);
        }

        /// <summary>Lightning: a tear of crackles, and what rolls after it.</summary>
        public static float[] Crackle(int rate, int seed)
        {
            var random = new Random(seed);
            var sound = new float[(int)(rate * 0.6)];
            var low = Band.Around(140, 0.6, rate);
            double spark = 0;
            for (int i = 0; i < sound.Length; i++)
            {
                double t = i / (double)rate;
                if (random.NextDouble() < 90.0 / rate * Math.Exp(-t * 5) * 8) spark = 1;
                spark *= 0.994;
                double noise = random.NextDouble() * 2 - 1;
                sound[i] = (float)((noise * spark * 0.8 * Math.Exp(-t * 4) + low.Next(noise) * 1.4 * Math.Exp(-t * 7)) * Math.Min(1, (sound.Length - i) / (rate * 0.05)));
            }
            return Loudest(sound, 0.8f);
        }

        /// <summary>Bells, one note after the other.</summary>
        public static float[] Chime(int rate, params double[] notes)
        {
            const double apart = 0.085;
            var sound = new float[(int)(rate * (notes.Length * apart + 0.7))];
            for (int n = 0; n < notes.Length; n++)
            {
                int start = (int)(n * apart * rate);
                for (int i = start; i < sound.Length; i++)
                {
                    double t = (i - start) / (double)rate;
                    double w = Math.PI * 2 * notes[n] * t;
                    sound[i] += (float)((Math.Sin(w) + 0.35 * Math.Sin(w * 2.01) * Math.Exp(-t * 9) + 0.12 * Math.Sin(w * 3.98) * Math.Exp(-t * 16)) * Math.Exp(-t * 5.5) * Math.Min(1, t * 300) * Math.Min(1, (sound.Length - i) / (rate * 0.1)));
                }
            }
            return Loudest(sound, 0.7f);
        }

        /// <summary>
        /// Many people at once: voices that hold a vowel, each at its own pitch, over the noise of the rest. `cheer`: they cry out together and
        /// calm down; else a murmur that repeats without a seam. Two channels, in turns.
        /// </summary>
        public static float[] Crowd(int rate, double seconds, bool cheer, int seed)
        {
            var random = new Random(seed);
            double Between(double a, double b) => a + (b - a) * random.NextDouble();
            var sound = Rushing(rate, seconds, cheer ? 950 : 520, cheer ? 0.5 : 0.6, seed);
            int n = sound.Length / 2;
            for (int i = 0; i < sound.Length; i++) sound[i] *= cheer ? 0.8f : 0.7f;
            for (int voice = 0; voice < (cheer ? 46 : 60); voice++)
            {
                int length = (int)(rate * (cheer ? Between(0.7, 1.9) : Between(0.15, 0.5)));
                int start = cheer ? (int)(rate * Between(0, 0.5)) : random.Next(n);
                double pitch = Between(cheer ? 190 : 105, cheer ? 430 : 230);
                double right = random.NextDouble();
                double loud = Between(0.03, cheer ? 0.12 : 0.08);
                double slide = cheer ? Between(0.05, 0.3) : Between(-0.12, 0.12);
                double shiver = Between(4, 7);
                double phase = 0;
                var mouth = Band.Around(Between(550, 900), 1.1, rate);
                for (int i = 0; i < length; i++)
                {
                    double t = i / (double)length;
                    phase += pitch * (1 + slide * Math.Sin(Math.PI * t) + 0.012 * Math.Sin(i * shiver / rate * Math.PI * 2)) / rate;
                    phase -= Math.Floor(phase);
                    double v = mouth.Next(phase * 2 - 1) * 2.4 * loud * Math.Sin(Math.PI * Math.Pow(t, 0.6));
                    int at = (start + i) % n * 2;
                    sound[at] += (float)(v * Math.Sqrt(1 - right));
                    sound[at + 1] += (float)(v * Math.Sqrt(right));
                }
            }
            if (cheer)
            {
                for (int i = 0; i < n; i++)
                {
                    double t = i / (double)n;
                    float all = (float)(Math.Min(1, t * 14) * Math.Pow(1 - t, 1.5));
                    sound[i * 2] *= all;
                    sound[i * 2 + 1] *= all;
                }
            }
            return Loudest(sound, 0.8f);
        }

        private static float[] Loudest(float[] sound, float peak)
        {
            float most = 1e-6f;
            foreach (float v in sound) most = Math.Max(most, Math.Abs(v));
            for (int i = 0; i < sound.Length; i++) sound[i] *= peak / most;
            return sound;
        }

        /// <summary>Lets through what is near one pitch (the usual two-pole filter, as browsers do it).</summary>
        private sealed class Band
        {
            private double b, a1, a2, x1, x2, y1, y2;

            public static Band Around(double hertz, double q, int rate)
            {
                var band = new Band();
                band.Tune(hertz, q, rate);
                return band;
            }

            /// <summary>To another pitch, without a click.</summary>
            public void Tune(double hertz, double q, int rate)
            {
                double w = Math.PI * 2 * hertz / rate;
                double alpha = Math.Sin(w) / (2 * q);
                b = alpha / (1 + alpha);
                a1 = -2 * Math.Cos(w) / (1 + alpha);
                a2 = (1 - alpha) / (1 + alpha);
            }

            public double Next(double x)
            {
                double y = b * (x - x2) - a1 * y1 - a2 * y2;
                x2 = x1;
                x1 = x;
                y2 = y1;
                y1 = y;
                return y;
            }
        }
    }
}
