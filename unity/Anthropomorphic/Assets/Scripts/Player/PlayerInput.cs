using System;
using Anthropomorphic.Rules.Movement;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Anthropomorphic.Game.Player
{
    /// <summary>The keyboard and the mouse, read once a frame. Presses wait until the rules have taken a step that saw them.</summary>
    public sealed class PlayerInput
    {
        private const float LookSideways = 0.0025f, LookUp = 0.002f; // radians a mouse count, as in the current game
        private bool jump;

        /// <summary>Radians since the last frame.</summary>
        public Vector2 Look { get; private set; }

        public float Wheel { get; private set; }

        /// <summary>Whether the game has the mouse: a click takes it, Escape lets it go.</summary>
        public bool Playing
        {
            get => Cursor.lockState == CursorLockMode.Locked;
            set
            {
                Cursor.lockState = value ? CursorLockMode.Locked : CursorLockMode.None;
                Cursor.visible = !value;
            }
        }

        public bool BattlePressed { get; private set; }

        public bool ComputerPressed { get; private set; }

        public bool ReadoutPressed { get; private set; }

        /// <summary>F8: the speed check.</summary>
        public bool CheckPressed { get; private set; }

        public bool EscapePressed { get; private set; }

        /// <summary>T: day, evening, night.</summary>
        public bool TimePressed { get; private set; }

        /// <summary>M: sound on or off.</summary>
        public bool SoundPressed { get; private set; }

        /// <summary>E: what to do with the Pokémon beside you.</summary>
        public bool ActPressed { get; private set; }

        /// <summary>F6: the map editor.</summary>
        public bool EditPressed { get; private set; }

        /// <summary>G: the sky drop.</summary>
        public bool DropPressed { get; private set; }

        /// <summary>1 to 8 (here from 0): travel to a habitat.</summary>
        public int? Number { get; private set; }

        /// <summary>A way on the wheel, by keys: up, right, down, left; or its number.</summary>
        public int? Way { get; private set; }

        public void Read()
        {
            var keys = Keyboard.current;
            var mouse = Mouse.current;
            Look = Vector2.zero;
            Wheel = 0;
            BattlePressed = ComputerPressed = ReadoutPressed = CheckPressed = EscapePressed = ActPressed = SoundPressed = TimePressed = DropPressed = EditPressed = false;
            Number = Way = null;
            if (keys == null) return;
            ReadoutPressed = keys.f3Key.wasPressedThisFrame;
            CheckPressed = keys.f8Key.wasPressedThisFrame;
            EditPressed = keys.f6Key.wasPressedThisFrame;
            EscapePressed = keys.escapeKey.wasPressedThisFrame;
            TimePressed = keys.tKey.wasPressedThisFrame;
            SoundPressed = keys.mKey.wasPressedThisFrame;
            ActPressed = keys.eKey.wasPressedThisFrame;
            for (int i = 0; i < 8; i++) if (keys[Key.Digit1 + i].wasPressedThisFrame) Number = i;
            Way = keys.wKey.wasPressedThisFrame || keys.upArrowKey.wasPressedThisFrame ? 0
                : keys.dKey.wasPressedThisFrame || keys.rightArrowKey.wasPressedThisFrame ? 1
                : keys.sKey.wasPressedThisFrame || keys.downArrowKey.wasPressedThisFrame ? 2
                : keys.aKey.wasPressedThisFrame || keys.leftArrowKey.wasPressedThisFrame ? 3
                : Number < 5 ? Number : null;
            if (EscapePressed) Playing = false;
            if (!Playing) return;
            if (mouse != null)
            {
                var moved = mouse.delta.ReadValue();
                Look = new Vector2(-moved.x * LookSideways, -moved.y * LookUp);
                Wheel = Mathf.Clamp(mouse.scroll.ReadValue().y, -1, 1);
            }
            BattlePressed = keys.bKey.wasPressedThisFrame;
            ComputerPressed = keys.cKey.wasPressedThisFrame;
            DropPressed = keys.gKey.wasPressedThisFrame;
            jump |= keys.spaceKey.wasPressedThisFrame;
        }

        /// <summary>The keys themselves, for what is steered.</summary>
        private (double forward, double right) Steer()
        {
            var keys = Keyboard.current;
            if (keys == null || !Playing) return (0, 0);
            double forward = (keys.wKey.isPressed || keys.upArrowKey.isPressed ? 1 : 0) - (keys.sKey.isPressed || keys.downArrowKey.isPressed ? 1 : 0);
            double right = (keys.dKey.isPressed || keys.rightArrowKey.isPressed ? 1 : 0) - (keys.aKey.isPressed || keys.leftArrowKey.isPressed ? 1 : 0);
            return (forward, right);
        }

        /// <summary>What the keys ask for, in the contract's axes, looking along `yaw`.</summary>
        public MoveInput Walk(double yaw)
        {
            var keys = Keyboard.current;
            var (forward, right) = Steer();
            double length = Math.Max(1, Math.Sqrt(forward * forward + right * right));
            var (x, z) = ((-Math.Sin(yaw) * forward + Math.Cos(yaw) * right) / length, (-Math.Cos(yaw) * forward - Math.Sin(yaw) * right) / length);
            bool held = Playing && keys != null;
            return new MoveInput
            {
                X = x, Z = z, Forward = forward, Right = right, Jump = jump, JumpHeld = held && keys.spaceKey.isPressed,
                Sprint = held && (keys.leftShiftKey.isPressed || keys.rightShiftKey.isPressed), Land = held && keys.xKey.isPressed,
                Down = held && (keys.leftCtrlKey.isPressed || keys.cKey.isPressed),
            };
        }

        /// <summary>The same under water: Space up, Ctrl down, Shift faster.</summary>
        public MoveInput Swim(double yaw)
        {
            var input = Walk(yaw);
            input.Up = (input.JumpHeld ? 1 : 0) - (input.Down ? 1 : 0);
            input.Fast = input.Sprint;
            return input;
        }

        /// <summary>As if Space was pressed.</summary>
        public void Jump() => jump = true;

        /// <summary>The rules have seen the presses.</summary>
        public void Used() => jump = false;
    }
}
