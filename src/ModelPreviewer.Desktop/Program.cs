using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using ModelPreviewer.Shell.Preview;

namespace ModelPreviewer.Desktop
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var window = new PreviewWindow())
                Application.Run(window);
        }
    }

    internal sealed class PreviewWindow : Form
    {
        private readonly Panel canvas = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(28, 28, 28) };
        private readonly Label empty = new Label
        {
            Dock = DockStyle.Fill,
            ForeColor = Color.Gainsboro,
            TextAlign = ContentAlignment.MiddleCenter,
            Text = "未打开模型",
        };
        private ModelPreviewControl preview;

        public PreviewWindow()
        {
            Text = "ModelPreviewEx";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Font;
            ClientSize = new Size(960, 640);
            MinimumSize = new Size(420, 300);

            var toolbar = new Panel { Dock = DockStyle.Top, Height = 44, BackColor = Color.FromArgb(43, 43, 43) };
            var open = new Button
            {
                Name = "OpenModelButton",
                Text = "打开模型",
                Location = new Point(12, 7),
                Size = new Size(94, 30),
                ForeColor = Color.White,
                BackColor = Color.FromArgb(54, 65, 80),
                FlatStyle = FlatStyle.Flat,
            };
            open.FlatAppearance.BorderColor = Color.FromArgb(105, 127, 153);
            open.Click += (sender, args) => OpenModel();
            toolbar.Controls.Add(open);
            canvas.Controls.Add(empty);
            Controls.Add(canvas);
            Controls.Add(toolbar);
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData != (Keys.Control | Keys.O)) return base.ProcessCmdKey(ref msg, keyData);
            OpenModel();
            return true;
        }

        private void OpenModel()
        {
            using (var dialog = new OpenFileDialog
            {
                Title = "选择模型",
                Filter = "3D 模型|*.glb;*.gltf;*.fbx;*.obj;*.stl;*.3ds",
                RestoreDirectory = true,
            })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                if (preview == null)
                {
                    empty.Hide();
                    preview = new ModelPreviewControl { Dock = DockStyle.Fill };
                    canvas.Controls.Add(preview);
                }
                Text = $"ModelPreviewEx - {Path.GetFileName(dialog.FileName)}";
                preview.LoadModel(dialog.FileName);
                preview.Focus();
            }
        }
    }
}
