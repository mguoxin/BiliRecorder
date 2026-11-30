using BiliRecorder.Setup;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        if (args.Any(arg => arg.Equals("/silent", StringComparison.OrdinalIgnoreCase)))
            return SilentInstaller.Run(args);

        Application.Run(new SetupForm(args));
        return 0;
    }
}
