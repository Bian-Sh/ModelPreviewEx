using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;

namespace ModelPreviewer.Shell.Preview
{
    internal sealed class RotationCursorDrag
    {
        private static readonly IntPtr PerMonitorAware = new IntPtr(-3);
        private readonly Func<IReadOnlyList<Rectangle>> readMonitors;
        private readonly Func<Point?> readCursor;
        private readonly Func<Point, bool> setCursor;
        private int gesture;
        private bool verticalOnly;
        private Point? previous;
        private IReadOnlyList<Rectangle> monitors;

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

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetPhysicalCursorPos(out Point point);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetPhysicalCursorPos(int x, int y);

        internal RotationCursorDrag() : this(ReadMonitors, ReadCursor, SetCursor) { }

        internal RotationCursorDrag(Func<IReadOnlyList<Rectangle>> readMonitors, Func<Point?> readCursor, Func<Point, bool> setCursor)
        {
            this.readMonitors = readMonitors;
            this.readCursor = readCursor;
            this.setCursor = setCursor;
        }

        internal bool Begin(int id, bool verticalOnly = false)
        {
            Stop();
            var displays = readMonitors();
            if (displays.Count == 0 || !readCursor().HasValue) return false;
            monitors = displays;
            gesture = id;
            this.verticalOnly = verticalOnly;
            return true;
        }

        internal void Stop(int id = 0)
        {
            if (id != 0 && id != gesture) return;
            gesture = 0;
            previous = null;
            monitors = null;
        }

        internal Point? Move(int id, Point initialDirection)
        {
            if (gesture == 0 || gesture != id) return null;
            var cursor = readCursor();
            if (!cursor.HasValue)
            {
                Stop();
                return null;
            }
            var current = cursor.Value;
            var motion = previous.HasValue ? new Point(current.X - previous.Value.X, current.Y - previous.Value.Y) : Point.Empty;
            // 第一帧可能已贴边；只用移动方向回绕，不重复网页已处理的位移。
            var direction = previous.HasValue ? motion : initialDirection;
            if (verticalOnly) direction.X = 0;
            var target = WrapTarget(monitors, current, direction);
            previous = current;
            if (target.HasValue)
            {
                if (!setCursor(target.Value)) { Stop(); return null; }
                // 下一帧从实际落点计量，跳转不参与相机位移。
                previous = readCursor() ?? target.Value;
            }
            return motion;
        }

        private static Point? ReadCursor()
        {
            if (GetPhysicalCursorPos(out var cursor)) return cursor;
            PreviewLog.Info($"无法读取物理光标坐标：Win32={Marshal.GetLastWin32Error()}。");
            return null;
        }

        private static bool SetCursor(Point target)
        {
            if (SetPhysicalCursorPos(target.X, target.Y))
            {
                PreviewLog.Info($"拖动物理光标回绕至 ({target.X}, {target.Y})。");
                return true;
            }
            PreviewLog.Info($"无法回绕系统光标：Win32={Marshal.GetLastWin32Error()}。");
            return false;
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
    }
}
