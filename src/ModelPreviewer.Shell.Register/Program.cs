using System;
using ModelPreviewer.Shell.Preview;
using SharpShell.ServerRegistration;

namespace ModelPreviewer.Shell.Register
{
    internal static class Program
    {
        // STA: instantiating the handler creates a WinForms host control whose
        // handle must be created on an STA thread.
        [STAThread]
        private static int Main(string[] args)
        {
            var action = args.Length > 0 ? args[0].ToLowerInvariant() : "register";
            var server = new ModelPreviewHandler();

            try
            {
                if (action == "unregister")
                {
                    ServerRegistrationManager.UnregisterServer(server, RegistrationType.OS64Bit);
                    ServerRegistrationManager.UninstallServer(server, RegistrationType.OS64Bit);
                    Console.WriteLine("Unregistered 3D Model Preview handler.");
                }
                else
                {
                    ServerRegistrationManager.InstallServer(server, RegistrationType.OS64Bit, codeBase: true);
                    ServerRegistrationManager.RegisterServer(server, RegistrationType.OS64Bit);
                    Console.WriteLine("Registered 3D Model Preview handler (machine-wide, x64).");
                }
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
