using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace ModelPreviewer.Shell.Preview
{
    internal sealed class RotationCursorDrag : IDisposable
    {
        private const int LeftButton = 1;
        private const int RightButton = 2;
        private static readonly IntPtr PerMonitorAware = new IntPtr(-3);
        private readonly Timer timer = new Timer { Interval = 15 };
        private IntPtr window;
        private int primaryButton;
        private int gesture;
        private Point previous;
        private List<Rectangle> monitors;
        private Action<Point?> report;

        [StructLayout(LayoutKind.Sequential)]
        private struct MonitorRect
        {
            public int Left, Top, Right, Bottom;
        }

        private delegate bool MonitorCallback(IntPtr monitor, IntPtr dc, ref MonitorRect rect, IntPtr data);

        [DllImport("user32.dll")]
        private static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorCallback callback, IntPtr data);

        [DllImport("user32.dll")]
        private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

        [DllImport("user32.dll")]
        private static extern bool GetPhysicalCursorPos(out Point point);

        [DllImport("user32.dll")]
        private static extern bool SetPhysicalCursorPos(int x, int y);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int key);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        internal RotationCursorDrag() => timer.Tick += Sample;

        internal void Start(int id, IntPtr foregroundWindow, Point initialMotion, Action<Point?> onMotion)
        {
            Stop();
            window = foregroundWindow;
            primaryButton = SystemInformation.MouseButtonsSwapped ? RightButton : LeftButton;
            if (!IsHeld() || !GetPhysicalCursorPos(out var current)) { onMotion(null); return; }

            gesture = id;
            report = onMotion;
            monitors = ReadMonitors();
            // 首个拖动事件抵达宿主时可能已贴边，使用网页报告的方向决定是否回绕。
            previous = Wrap(current, initialMotion);
            timer.Start();
        }

        internal void Stop(int id = 0)
        {
            if (id != 0 && id != gesture) return;
            timer.Stop();
            gesture = 0;
            report = null;
            monitors = null;
        }

        private bool IsHeld() => window != IntPtr.Zero && GetForegroundWindow() == window && GetAsyncKeyState(primaryButton) < 0;

        private void Sample(object sender, EventArgs args)
        {
            if (!IsHeld() || !GetPhysicalCursorPos(out var current))
            {
                var notify = report;
                Stop();
                notify?.Invoke(null);
                return;
            }
            var motion = new Point(current.X - previous.X, current.Y - previous.Y);
            if (motion.IsEmpty) return;
            previous = Wrap(current, motion);
            report?.Invoke(motion);
        }

        private Point Wrap(Point cursor, Point motion)
        {
            var target = WrapTarget(monitors, cursor, motion);
            if (!target.HasValue || !IsHeld() || !SetPhysicalCursorPos(target.Value.X, target.Value.Y)) return cursor;
            // 下一次从实际落点计量，排除系统移动光标产生的跳变。
            return GetPhysicalCursorPos(out var landed) ? landed : target.Value;
        }

        private static List<Rectangle> ReadMonitors()
        {
            var monitors = new List<Rectangle>();
            var previousContext = SetThreadDpiAwarenessContext(PerMonitorAware);
            if (previousContext == IntPtr.Zero) return monitors;
            try
            {
                EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr monitor, IntPtr dc, ref MonitorRect rect, IntPtr data) =>
                {
                    monitors.Add(Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom));
                    return true;
                }, IntPtr.Zero);
            }
            finally { SetThreadDpiAwarenessContext(previousContext); }
            return monitors;
        }

        internal static Point? WrapTarget(IReadOnlyList<Rectangle> monitors, Point cursor, Point motion)
        {
            Point? Along(bool horizontal, int delta)
            {
                if (delta == 0) return null;
                var position = horizontal ? cursor.X : cursor.Y;
                var fixedPosition = horizontal ? cursor.Y : cursor.X;
                var next = position + Math.Sign(delta);
                var inside = false;
                var opposite = position;
                int? forward = null;
                foreach (var monitor in monitors)
                {
                    var start = horizontal ? monitor.Left : monitor.Top;
                    var end = (horizontal ? monitor.Right : monitor.Bottom) - 1;
                    if (fixedPosition < (horizontal ? monitor.Top : monitor.Left) ||
                        fixedPosition >= (horizontal ? monitor.Bottom : monitor.Right)) continue;
                    if (next >= start && next <= end) return null;
                    inside |= position >= start && position <= end;
                    if (delta > 0)
                    {
                        opposite = Math.Min(opposite, start);
                        if (start > position && (!forward.HasValue || start < forward.Value)) forward = start;
                    }
                    else
                    {
                        opposite = Math.Max(opposite, end);
                        if (end < position && (!forward.HasValue || end > forward.Value)) forward = end;
                    }
                }
                // 非矩形桌面保持所在行或列，先跨过空隙，没有前方屏幕才回到另一端。
                var destination = forward ?? opposite;
                if (!inside || destination == position) return null;
                return horizontal ? new Point(destination, cursor.Y) : new Point(cursor.X, destination);
            }

            return Math.Abs((long)motion.X) >= Math.Abs((long)motion.Y)
                ? Along(true, motion.X) ?? Along(false, motion.Y)
                : Along(false, motion.Y) ?? Along(true, motion.X);
        }

        public void Dispose() { Stop(); timer.Dispose(); }
    }
}
