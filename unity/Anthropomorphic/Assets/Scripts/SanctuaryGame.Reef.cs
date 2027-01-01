using System;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Game.Reef;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using UnityEngine;

namespace Anthropomorphic.Game
{
    // The Reef under the lake: diving down to it and coming up again.
    public sealed partial class SanctuaryGame
    {
        private static readonly Vector3 UnderTheLake = new Vector3(2500, 0, -2500); // (far from the Sanctuary, and from the battles' places)
        private Dive dive; // while you are down there
        private ReefView reef; // kept once it is built
        private ReefSounds reefSounds;

        /// <summary>You, wherever you are: on land, or in the Reef's own axes.</summary>
        private Mover Me => dive?.Mover ?? walk.Mover;

        /// <summary>Swimming over the middle of the lake.</summary>
        private bool OverTheReef
        {
            get
            {
                if (dive != null || walk.Mover.Mode != MoveMode.Swim) return false;
                var lake = Array.Find(land.World.Waters, w => w.Id == "lake");
                return lake != null && Maths.Hypot(walk.Mover.X - lake.X, walk.Mover.Z - lake.Z) < lake.Radius * 0.55;
            }
        }

        private async Awaitable GoDown()
        {
            bool first = reef == null;
            if (first)
            {
                input.Playing = false;
                await Tell("Diving down to the Reef…");
                if (dive != null) return;
                reef = new ReefView(new Rules.World.Reef(), false, assets, transform, UnderTheLake, view.transform);
                reefSounds ??= new ReefSounds(transform);
                hud.Playing();
                input.Playing = true;
            }
            reef.Show(true);
            dive = new Dive(reef, walk.View);
            orbit.Yaw = dive.Mover.Facing + Math.PI;
            orbit.UnderWater = true;
            orbit.Snap();
            herd.Dive(reef.Rules, UnderTheLake);
            daylight.In(reef.Look, WeatherLook.None);
            Say($"The Reef · {Swimming}", 6);
            if (first) Meanwhile(herd.BringDeep(() => (Me.X, Me.Z), () => dive != null && battle == null));
        }

        private void GoUp()
        {
            dive = null;
            reef.Show(false);
            herd.Surface();
            orbit.UnderWater = false;
            orbit.Snap();
            daylight.In(null, WeatherLook.None);
        }

        /// <summary>Says what takes a moment, and lets that reach the screen first.</summary>
        private async Awaitable Tell(string what)
        {
            hud.Loading(what);
            await Awaitable.NextFrameAsync(destroyCancellationToken);
            await Awaitable.NextFrameAsync(destroyCancellationToken);
        }

        private string InTheReef() => dive.Mover.AtSurface ? $"Hold {K("jump")} to go back up to the lake" : $"{Swimming} · {K("battle")} battle · Esc menu";

        private string Swimming => $"{input.Keys.Moves} swim · {K("jump")} up · {K("down")} down · {K("run")} faster";
    }
}
