using System.Drawing;
using ModelPreviewer.Shell.Preview;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class RotationCursorDragTests
    {
        private static readonly Rectangle[] Staggered =
        {
            new Rectangle(-1280, -200, 1280, 1024),
            new Rectangle(0, 0, 1920, 1080),
        };

        [Theory]
        [InlineData(500, 500, -10, 0)]
        [InlineData(-1, 500, 10, 0)]
        [InlineData(0, 500, -10, 0)]
        [InlineData(-1280, 500, 0, 10)]
        [InlineData(1919, 500, -10, 0)]
        public void KeepsInteriorAndSharedEdgesUnchanged(int x, int y, int dx, int dy)
        {
            Assert.Null(RotationCursorDrag.WrapTarget(Staggered, new Point(x, y), new Point(dx, dy)));
        }

        [Theory]
        [InlineData(-1280, 500, -10, 2, 1919, 500)]
        [InlineData(1919, 500, 10, 2, -1280, 500)]
        [InlineData(0, 999, -10, 2, 1919, 999)]
        [InlineData(-200, -200, 2, -10, -200, 823)]
        [InlineData(1919, 1079, 2, 10, 1919, 0)]
        [InlineData(1919, 1079, 10, 2, 0, 1079)]
        public void WrapsExposedEdgesToAnExistingPixel(int x, int y, int dx, int dy, int targetX, int targetY)
        {
            Assert.Equal(new Point(targetX, targetY), RotationCursorDrag.WrapTarget(Staggered, new Point(x, y), new Point(dx, dy)));
        }

        [Fact]
        public void UsesPhysicalColumnsForVerticallyArrangedMonitorsWithAGap()
        {
            var displays = new[] { new Rectangle(200, -920, 1200, 900), Staggered[1] };
            Assert.Equal(new Point(900, -21), RotationCursorDrag.WrapTarget(displays, new Point(900, 0), new Point(0, -4)));
            Assert.Equal(new Point(900, -920), RotationCursorDrag.WrapTarget(displays, new Point(900, 1079), new Point(0, 4)));
            Assert.Equal(new Point(100, 1079), RotationCursorDrag.WrapTarget(displays, new Point(100, 0), new Point(0, -4)));
        }
    }
}
