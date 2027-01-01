using System;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Anthropomorphic.Game.Edit
{
    /// <summary>Flies over what is edited: WASD and E Q move it, the right mouse button looks round, Shift is faster.</summary>
    public sealed class EditCamera
    {
        private const float Speed = 14, Faster = 4, Turn = 0.14f; // metres a second; degrees a mouse count
        private readonly Camera camera;
        private readonly Desk desk;
        private readonly float wide, high;
        private Vector3 velocity;
        private float yaw, pitch;

        /// <summary>The right button is held: the mouse looks round, it points at nothing.</summary>
        public bool Looking { get; private set; }

        /// <summary>Starts where the camera is, or over the middle of an arena.</summary>
        public EditCamera(Camera camera, Desk desk)
        {
            this.camera = camera;
            this.desk = desk;
            bool arena = desk is ArenaDesk;
            wide = (float)desk.Reach * (arena ? 1.6f : 1);
            high = arena ? 40 : 160;
            var eye = camera.transform;
            if (arena)
            {
                double y = desk.HeightAt(0, 0);
                eye.position = desk.At(-desk.Reach * 0.55, y + desk.Reach * 0.7, desk.Reach * 0.8);
                eye.LookAt(desk.At(0, y, 0));
            }
            else eye.position += Vector3.up * 6 - Vector3.ProjectOnPlane(eye.forward, Vector3.up).normalized * 4;
            pitch = Mathf.Max(arena ? 0 : 24, Mathf.DeltaAngle(0, eye.eulerAngles.x));
            yaw = eye.eulerAngles.y;
        }

        /// <summary>`keys`: whether they steer it (not while a name is typed).</summary>
        public void Update(float dt, bool keys)
        {
            var mouse = Mouse.current;
            var board = Keyboard.current;
            bool looking = mouse?.rightButton.isPressed == true;
            if (looking != Looking)
            {
                Looking = looking;
                Cursor.lockState = looking ? CursorLockMode.Locked : CursorLockMode.None;
                Cursor.visible = !looking;
            }
            else if (looking)
            {
                var moved = mouse.delta.ReadValue();
                yaw += moved.x * Turn;
                pitch = Mathf.Clamp(pitch - moved.y * Turn, -60, 89);
            }
            var eye = camera.transform;
            var turn = Quaternion.Euler(pitch, yaw, 0);
            var want = Vector3.zero;
            if (keys && board != null && !board.ctrlKey.isPressed) // (Ctrl+S saves)
            {
                float On(bool a, bool b) => (a ? 1 : 0) - (b ? 1 : 0);
                want = Quaternion.Euler(0, yaw, 0) * new Vector3(On(board.dKey.isPressed || board.rightArrowKey.isPressed, board.aKey.isPressed || board.leftArrowKey.isPressed), 0,
                    On(board.wKey.isPressed || board.upArrowKey.isPressed, board.sKey.isPressed || board.downArrowKey.isPressed));
                want = Vector3.ClampMagnitude(want, 1) + Vector3.up * On(board.eKey.isPressed || board.spaceKey.isPressed, board.qKey.isPressed);
                want *= Speed * (desk is ArenaDesk ? 0.6f : 1) * (board.shiftKey.isPressed ? Faster : 1);
            }
            velocity = Vector3.Lerp(velocity, want, 1 - Mathf.Exp(-dt * 10));
            var (x, y, z) = desk.From(eye.position + velocity * dt);
            x = Math.Min(wide, Math.Max(-wide, x));
            z = Math.Min(wide, Math.Max(-wide, z));
            double ground = desk.HeightAt(x, z);
            eye.SetPositionAndRotation(desk.At(x, Math.Min(ground + high, Math.Max(ground + 1.2, y)), z), turn);
        }

        /// <summary>The mouse wheel, when no tool wants it: towards what is looked at.</summary>
        public void Zoom(float by) => velocity += camera.transform.forward * (by * 30);
    }
}
