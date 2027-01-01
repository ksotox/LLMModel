using System;
using Anthropomorphic.Rules.RealTime;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;

namespace Anthropomorphic.Game.Player
{
    /// <summary>
    /// What the players do in a battle: the keyboard, the mouse and gamepads. Read once a frame; presses wait until the rules have taken a step
    /// that saw them. The reference: public/js/battle/controls.js.
    /// </summary>
    public sealed class BattleKeys
    {
        private const float Dead = 0.22f;
        private readonly PlayerInput input; // (the player's own keys; the friend's, the moves' and the pads' are fixed)

        private sealed class Player
        {
            public bool Jump, Dodge;
            public int? Use;
        }

        private readonly Player[] players = { new Player(), new Player() };

        public BattleKeys(PlayerInput input) => this.input = input;

        /// <summary>Space or Enter: get on with it.</summary>
        public bool Skip { get; private set; }

        /// <summary>1 to 8, here from 0.</summary>
        public int? Number { get; private set; }

        /// <summary>A player's pad. With two players and one pad, the friend has it.</summary>
        private static Gamepad PadOf(int side, bool twoPlayers)
        {
            var pads = Gamepad.all;
            int which = twoPlayers && pads.Count == 1 ? side - 1 : side;
            return which >= 0 && which < pads.Count ? pads[which] : null;
        }

        /// <summary>`playing`: the game has the mouse.</summary>
        public void Read(bool playing, bool twoPlayers)
        {
            var keys = Keyboard.current;
            var mouse = Mouse.current;
            foreach (var p in players) p.Use = null;
            if (keys != null)
            {
                Skip |= keys.spaceKey.wasPressedThisFrame || keys.enterKey.wasPressedThisFrame;
                for (int i = 0; i < 8; i++) if (keys[Key.Digit1 + i].wasPressedThisFrame) Number = i;
                var (me, other) = (players[0], players[1]);
                me.Jump |= input.Pressed("jump");
                me.Dodge |= input.Pressed("run");
                // (A move held down is used again as soon as it is ready.)
                me.Use = First(keys.digit1Key, keys.digit2Key, keys.digit3Key, keys.digit4Key) ?? First(keys.qKey, keys.eKey, null, keys.fKey);
                if (playing && mouse != null) me.Use ??= First(mouse.leftButton, null, mouse.rightButton);
                if (twoPlayers)
                {
                    other.Jump |= keys.kKey.wasPressedThisFrame || keys.numpadEnterKey.wasPressedThisFrame;
                    other.Dodge |= keys.lKey.wasPressedThisFrame || keys.numpad0Key.wasPressedThisFrame;
                    other.Use = First(keys.uKey, keys.iKey, keys.oKey, keys.pKey) ?? First(keys.numpad1Key, keys.numpad2Key, keys.numpad3Key, keys.numpad4Key);
                }
            }
            for (int side = 0; side < (twoPlayers ? 2 : 1); side++)
            {
                var pad = PadOf(side, twoPlayers);
                if (pad == null) continue;
                players[side].Jump |= pad.buttonSouth.wasPressedThisFrame;
                players[side].Dodge |= pad.buttonEast.wasPressedThisFrame;
                players[side].Use ??= First(pad.leftShoulder, pad.rightShoulder, pad.leftTrigger, pad.rightTrigger);
            }
        }

        private static int? First(params ButtonControl[] buttons)
        {
            for (int i = 0; i < buttons.Length; i++) if (buttons[i]?.isPressed == true) return i;
            return null;
        }

        /// <summary>What a side wants, its directions as seen along `yaw`.</summary>
        public Intent Intent(int side, double yaw, bool twoPlayers)
        {
            var keys = Keyboard.current;
            double forward = 0;
            double right = 0;
            if (keys != null)
            {
                double Way(bool more, bool less) => (more ? 1 : 0) - (less ? 1 : 0);
                if (side == 0)
                {
                    forward += Way(input.Held("forward", twoPlayers), input.Held("back", twoPlayers));
                    right += Way(input.Held("right", twoPlayers), input.Held("left", twoPlayers));
                }
                else
                {
                    forward += Way(keys.upArrowKey.isPressed, keys.downArrowKey.isPressed);
                    right += Way(keys.rightArrowKey.isPressed, keys.leftArrowKey.isPressed);
                }
            }
            if (PadOf(side, twoPlayers) is { } pad)
            {
                var stick = pad.leftStick.ReadValue();
                if (stick.magnitude > Dead)
                {
                    forward += stick.y;
                    right += stick.x;
                }
            }
            double length = Math.Max(1, Math.Sqrt(forward * forward + right * right));
            var p = players[side];
            return new Intent
            {
                MoveX = (-Math.Sin(yaw) * forward + Math.Cos(yaw) * right) / length, MoveZ = (-Math.Cos(yaw) * forward - Math.Sin(yaw) * right) / length,
                Jump = p.Jump, Dodge = p.Dodge, Use = p.Use,
            };
        }

        /// <summary>The rules have seen the presses.</summary>
        public void Used()
        {
            Skip = false;
            Number = null;
            foreach (var p in players) p.Jump = p.Dodge = false;
        }
    }
}
