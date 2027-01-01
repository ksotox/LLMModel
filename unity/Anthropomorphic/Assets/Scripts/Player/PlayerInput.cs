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
        private bool jump, dodge;
        private int? move;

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

        public void Read()
        {
            var keys = Keyboard.current;
            var mouse = Mouse.current;
            Look = Vector2.zero;
            Wheel = 0;
            BattlePressed = ComputerPressed = ReadoutPressed = CheckPressed = EscapePressed = false;
            if (keys == null) return;
            ReadoutPressed = keys.f3Key.wasPressedThisFrame;
            CheckPressed = keys.f8Key.wasPressedThisFrame;
            EscapePressed = keys.escapeKey.wasPressedThisFrame;
            if (EscapePressed) Playing = false;
            if (!Playing) return;
            if (mouse != null)
            {
                var moved = mouse.delta.ReadValue();
                Look = new Vector2(-moved.x * LookSideways, -moved.y * LookUp);
                Wheel = Mathf.Clamp(mouse.scroll.ReadValue().y, -1, 1);
                if (mouse.leftButton.wasPressedThisFrame) move = 0;
            }
            BattlePressed = keys.bKey.wasPressedThisFrame;
            ComputerPressed = keys.cKey.wasPressedThisFrame;
            jump |= keys.spaceKey.wasPressedThisFrame;
            dodge |= keys.leftShiftKey.wasPressedThisFrame;
            var numbers = new[] { keys.digit1Key, keys.digit2Key, keys.digit3Key, keys.digit4Key };
            for (int i = 0; i < numbers.Length; i++) if (numbers[i].wasPressedThisFrame) move = i;
        }

        /// <summary>Which way the keys point, in the contract's axes, looking along `yaw`.</summary>
        public (double x, double z) Direction(double yaw)
        {
            var keys = Keyboard.current;
            if (keys == null || !Playing) return (0, 0);
            double forward = (keys.wKey.isPressed || keys.upArrowKey.isPressed ? 1 : 0) - (keys.sKey.isPressed || keys.downArrowKey.isPressed ? 1 : 0);
            double right = (keys.dKey.isPressed || keys.rightArrowKey.isPressed ? 1 : 0) - (keys.aKey.isPressed || keys.leftArrowKey.isPressed ? 1 : 0);
            double length = Math.Max(1, Math.Sqrt(forward * forward + right * right));
            return ((-Math.Sin(yaw) * forward + Math.Cos(yaw) * right) / length, (-Math.Cos(yaw) * forward - Math.Sin(yaw) * right) / length);
        }

        public MoveInput Walk(double yaw)
        {
            var keys = Keyboard.current;
            var (x, z) = Direction(yaw);
            bool held = Playing && keys != null;
            return new MoveInput { X = x, Z = z, Jump = jump, JumpHeld = held && keys.spaceKey.isPressed, Sprint = held && keys.leftShiftKey.isPressed };
        }

        public Rules.RealTime.Intent Fight(double yaw)
        {
            var (x, z) = Direction(yaw);
            return new Rules.RealTime.Intent { MoveX = x, MoveZ = z, Jump = jump, Dodge = dodge, Use = move };
        }

        /// <summary>The rules have seen the presses.</summary>
        public void Used()
        {
            jump = dodge = false;
            move = null;
        }
    }
}
