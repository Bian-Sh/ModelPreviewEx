using System;
using ModelPreviewer.Shell.Preview;
using ModelPreviewer.Shell.Thumbnails;
using SharpShell.ServerRegistration;

namespace ModelPreviewer.Shell.Register
{
    internal static class Program
    {
        // All COM servers in the assembly: the preview handler + six per-extension
        // thumbnail providers. Instantiated on the STA thread.
        private static readonly SharpShell.ISharpShellServer[] Servers =
        {
            new ModelPreviewHandler(),
            new GlbModelThumbnailProvider(),
            new GltfModelThumbnailProvider(),
            new ObjModelThumbnailProvider(),
            new StlModelThumbnailProvider(),
            new FbxModelThumbnailProvider(),
            new ThreeDsModelThumbnailProvider(),
        };

        [STAThread]
        private static int Main(string[] args)
        {
            var action = args.Length > 0 ? args[0].ToLowerInvariant() : "register";
            try
            {
                foreach (var server in Servers)
                {
                    if (action == "unregister")
                    {
                        ServerRegistrationManager.UnregisterServer(server, RegistrationType.OS64Bit);
                        ServerRegistrationManager.UninstallServer(server, RegistrationType.OS64Bit);
                    }
                    else
                    {
                        ServerRegistrationManager.InstallServer(server, RegistrationType.OS64Bit, codeBase: true);
                        ServerRegistrationManager.RegisterServer(server, RegistrationType.OS64Bit);
                    }
                }
                Console.WriteLine(action == "unregister"
                    ? "Unregistered 3D Model Preview (preview + thumbnails)."
                    : "Registered 3D Model Preview (preview + thumbnails, machine-wide, x64).");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Registration failed: " + ex.Message);
                return 1;
            }
        }
    }
}
