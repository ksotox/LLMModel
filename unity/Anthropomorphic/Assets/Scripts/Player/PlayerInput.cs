using System;
using System.Collections.Generic;
using Anthropomorphic.Rules.Controls;
using Anthropomorphic.Rules.Movement;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Anthropomorphic.Game.Player
{
    /// <summary>The keyboard, the mouse and a gamepad, read once a frame. Presses wait until the rules have taken a step that saw them.</summary>
    public sealed class PlayerInput
    {
        private const float LookSideways = 0.0025f, LookUp = 0.002f; // radians a mouse count, as in the current game
        private const float StickSideways = 2.6f, StickUp = 1.6f; // radians a second
        private readonly Dictionary<string, Key[]> keysOf = new Dictionary<string, Key[]>();
        private float speed = 1;
        private bool flipUp, jump;

        /// <summary>Hands that aren't the player's: what the game steers with while it checks itself.</summary>
        public sealed class Hands
        {
            public double Forward, Right;
            public bool Run, Jumps, Dives, Lands;

            public void Rest()
            {
                Forward = Right = 0;
                Run = Jumps = Dives = Lands = false;
            }
        }

        /// <summary>While it is there, it steers, and the player's keys do nothing but Esc.</summary>
        public Hands Robot { get; set; }

        /// <summary>Esc was pressed just now, whatever else is going on.</summary>
        public static bool EscapeNow => Keyboard.current?.escapeKey.wasPressedThisFrame == true;

        /// <summary>Which keys do what, by what KeyMap calls them.</summary>
        public KeyMap Keys { get; private set; }

        public PlayerInput() => Use(new KeyMap(), 1, false);

        /// <summary>The player's own keys, and how fast the mouse looks round.</summary>
        public void Use(KeyMap keys, float mouseSpeed, bool lookFlipped)
        {
            Keys = keys;
            speed = mouseSpeed;
            flipUp = lookFlipped;
            foreach (var (id, _, _) in KeyMap.Actions)
            {
                var found = new List<Key>();
                foreach (string name in keys[id]) if (Enum.TryParse(name, out Key key) && key != Key.None) found.Add(key);
                keysOf[id] = found.ToArray();
            }
        }

        public bool Pressed(string action)
        {
            if (Keyboard.current is { } keys) foreach (var key in keysOf[action]) if (keys[key].wasPressedThisFrame) return true;
            return false;
        }

        /// <summary>`main`: only its main key counts (the other may be a second player's).</summary>
        public bool Held(string action, bool main = false)
        {
            if (!(Keyboard.current is { } keys)) return false;
            var mine = keysOf[action];
            for (int i = 0; i < (main ? Math.Min(1, mine.Length) : mine.Length); i++) if (keys[mine[i]].isPressed) return true;
            return false;
        }

        /// <summary>The name of a key that was pressed just now, whichever it is, or null.</summary>
        public static string AnyKey()
        {
            if (Keyboard.current is { } keys) foreach (var key in keys.allKeys) if (key != null && key.wasPressedThisFrame) return key.keyCode.ToString();
            return null;
        }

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

        /// <summary>F11: the whole screen, or a window.</summary>
        public bool WindowPressed { get; private set; }

        /// <summary>G: the sky drop.</summary>
        public bool DropPressed { get; private set; }

        /// <summary>On a gamepad: on to the next habitat (Select), no (B), yes (A).</summary>
        public bool NextPressed { get; private set; }

        public bool BackPressed { get; private set; }

        public bool YesPressed { get; private set; }

        /// <summary>1 to 8 (here from 0): travel to a habitat.</summary>
        public int? Number { get; private set; }

        /// <summary>A way on the wheel, by keys: up, right, down, left; or its number.</summary>
        public int? Way { get; private set; }

        /// <summary>`nothing`: whatever is pressed is for something else.</summary>
        public void Read(bool nothing = false)
        {
            var keys = Keyboard.current;
            var mouse = Mouse.current;
            Look = Vector2.zero;
            Wheel = 0;
            BattlePressed = ComputerPressed = ReadoutPressed = CheckPressed = EscapePressed = ActPressed = SoundPressed = TimePressed = DropPressed = EditPressed = WindowPressed = NextPressed = BackPressed = YesPressed = false;
            Number = Way = null;
            if (keys == null || nothing) return;
            ReadoutPressed = Pressed("speed");
            CheckPressed = Pressed("check");
            EditPressed = Pressed("edit");
            EscapePressed = keys.escapeKey.wasPressedThisFrame;
            WindowPressed = keys.f11Key.wasPressedThisFrame;
            TimePressed = Pressed("time");
            SoundPressed = Pressed("sound");
            ActPressed = Pressed("act");
            for (int i = 0; i < 8; i++) if (keys[Key.Digit1 + i].wasPressedThisFrame) Number = i;
            Way = Pressed("forward") ? 0 : Pressed("right") ? 1 : Pressed("back") ? 2 : Pressed("left") ? 3 : Number < 5 ? Number : null;
            var pad = Gamepad.current;
            if (pad != null)
            {
                EscapePressed |= pad.startButton.wasPressedThisFrame;
                ActPressed |= pad.buttonWest.wasPressedThisFrame;
                BackPressed = pad.buttonEast.wasPressedThisFrame;
                YesPressed = pad.buttonSouth.wasPressedThisFrame;
                Way ??= pad.dpad.up.wasPressedThisFrame ? 0 : pad.dpad.right.wasPressedThisFrame ? 1 : pad.dpad.down.wasPressedThisFrame ? 2 : pad.dpad.left.wasPressedThisFrame ? 3 : pad.buttonNorth.wasPressedThisFrame ? 4 : (int?)null;
            }
            if (EscapePressed) Playing = false;
            if (!Playing) return;
            if (mouse != null)
            {
                var moved = mouse.delta.ReadValue() * speed;
                Look = new Vector2(-moved.x * LookSideways, -moved.y * (flipUp ? -LookUp : LookUp));
                Wheel = Mathf.Clamp(mouse.scroll.ReadValue().y, -1, 1);
            }
            if (pad != null)
            {
                var stick = pad.rightStick.ReadValue() * (speed * Time.unscaledDeltaTime);
                Look += new Vector2(-stick.x * StickSideways, stick.y * (flipUp ? StickUp : -StickUp));
                NextPressed = pad.selectButton.wasPressedThisFrame;
                DropPressed = pad.buttonNorth.wasPressedThisFrame;
                jump |= YesPressed;
            }
            BattlePressed = Pressed("battle");
            ComputerPressed = keys.cKey.wasPressedThisFrame;
            DropPressed |= Pressed("drop");
            jump |= Pressed("jump");
        }

        /// <summary>The keys themselves, for what is steered.</summary>
        private (double forward, double right) Steer()
        {
            if (Robot != null) return (Robot.Forward, Robot.Right);
            if (!Playing) return (0, 0);
            double Way(string more, string less) => (Held(more) ? 1 : 0) - (Held(less) ? 1 : 0);
            var stick = Gamepad.current?.leftStick.ReadValue() ?? Vector2.zero;
            return (Math.Clamp(Way("forward", "back") + stick.y, -1, 1), Math.Clamp(Way("right", "left") + stick.x, -1, 1));
        }

        /// <summary>What the keys ask for, in the contract's axes, looking along `yaw`.</summary>
        public MoveInput Walk(double yaw)
        {
            var (forward, right) = Steer();
            double length = Math.Max(1, Math.Sqrt(forward * forward + right * right));
            var (x, z) = ((-Math.Sin(yaw) * forward + Math.Cos(yaw) * right) / length, (-Math.Cos(yaw) * forward - Math.Sin(yaw) * right) / length);
            if (Robot != null) return new MoveInput { X = x, Z = z, Forward = forward, Right = right, Jump = jump, JumpHeld = Robot.Jumps, Sprint = Robot.Run, Land = Robot.Lands, Down = Robot.Dives };
            var pad = Playing ? Gamepad.current : null;
            return new MoveInput
            {
                X = x, Z = z, Forward = forward, Right = right, Jump = jump, JumpHeld = Playing && Held("jump") || pad?.buttonSouth.isPressed == true,
                Sprint = Playing && Held("run") || pad?.buttonEast.isPressed == true || pad?.rightTrigger.isPressed == true,
                Land = Playing && Held("land") || pad?.leftShoulder.isPressed == true || pad?.dpad.down.isPressed == true,
                Down = Playing && Held("down") || pad?.leftTrigger.isPressed == true,
            };
        }

        /// <summary>The same under water: Space up, Ctrl down, Shift faster; on a gamepad A, B and RT.</summary>
        public MoveInput Swim(double yaw)
        {
            var input = Walk(yaw);
            bool sinks = Robot == null && Playing && Gamepad.current?.buttonEast.isPressed == true;
            input.Up = (input.JumpHeld ? 1 : 0) - (input.Down || sinks ? 1 : 0);
            input.Fast = Robot != null ? Robot.Run : Playing && (Held("run") || Gamepad.current?.rightTrigger.isPressed == true);
            return input;
        }

        /// <summary>As if the jump key was pressed.</summary>
        public void Jump() => jump = true;

        /// <summary>The rules have seen the presses.</summary>
        public void Used() => jump = false;
    }
}
