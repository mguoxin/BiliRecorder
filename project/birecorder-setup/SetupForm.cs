using BiliRecorder.Setup;

namespace BiliRecorder.Setup;

internal sealed class SetupForm : Form
{
    private readonly Panel _header = new() { Dock = DockStyle.Top, Height = 92 };
    private readonly Panel _content = new() { Dock = DockStyle.Fill };
    private readonly Panel _footer = new() { Dock = DockStyle.Bottom, Height = 74 };
    private readonly Panel[] _pages = new Panel[4];
    private readonly TextBox _installPath = NewTextBox();
    private readonly TextBox _dataPath = NewTextBox();
    private readonly TextBox _log = NewLogBox();
    private readonly Label _webViewStatus = new();
    private readonly Button _installWebView = NewSecondaryButton("自动安装 WebView2 Runtime");
    private readonly ProgressBar _progress = new() { Dock = DockStyle.Top, Height = 8, Visible = false };
    private readonly CheckBox _launchAfterInstall = new() { Text = "安装完成后立即启动 BiliRecorder", Checked = true, AutoSize = true };
    private readonly Button _back = NewSecondaryButton("上一步");
    private readonly Button _next = NewPrimaryButton("下一步");
    private readonly Button _cancel = NewSecondaryButton("取消");
    private readonly Label _stepTitle = new();
    private readonly Label _stepDescription = new();
    private readonly string[] _args;
    private int _pageIndex;
    private bool _installing;
    private bool _installed;

    public SetupForm(string[] args)
    {
        _args = args;
        Text = "BiliRecorder 0.5.1 安装程序";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(860, 610);
        MinimumSize = new Size(760, 560);
        Font = new Font("Microsoft YaHei UI", 10F);
        BackColor = Color.FromArgb(7, 20, 38);
        ForeColor = Color.FromArgb(234, 243, 255);
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath ?? Application.ExecutablePath);

        BuildHeader();
        BuildFooter();
        BuildPages();
        Controls.Add(_content);
        Controls.Add(_header);
        Controls.Add(_footer);
        _header.BringToFront();
        _footer.BringToFront();

        var state = InstallerService.ReadInstalledState();
        _installPath.Text = GetArg("install") ?? state?.InstallRoot ?? InstallerService.DefaultInstallRoot;
        _dataPath.Text = GetArg("data") ?? state?.DataDir ?? InstallerService.DefaultDataDir;
        UpdateWebViewStatus();
        ShowPage(0);
    }

    private void BuildHeader()
    {
        var icon = new PictureBox
        {
            Width = 52,
            Height = 52,
            SizeMode = PictureBoxSizeMode.Zoom,
            Image = LoadIconBitmap(),
            Left = 28,
            Top = 20
        };
        var title = new Label
        {
            Text = "BiliRecorder 0.5.1",
            Left = 96,
            Top = 18,
            Width = 500,
            Height = 34,
            Font = new Font("Microsoft YaHei UI", 20F, FontStyle.Bold),
            ForeColor = Color.White
        };
        var subtitle = new Label
        {
            Text = "Windows 直播录播桌面软件 · 中文安装向导",
            Left = 98,
            Top = 54,
            Width = 560,
            Height = 24,
            ForeColor = Color.FromArgb(159, 190, 218)
        };
        _header.Controls.Add(icon);
        _header.Controls.Add(title);
        _header.Controls.Add(subtitle);
        _header.BackColor = Color.FromArgb(10, 29, 51);
    }

    private void BuildFooter()
    {
        _footer.BackColor = Color.FromArgb(10, 29, 51);
        _cancel.Left = 24;
        _cancel.Top = 20;
        _cancel.Width = 96;
        _back.Left = 500;
        _back.Top = 20;
        _back.Width = 110;
        _next.Left = 626;
        _next.Top = 20;
        _next.Width = 150;
        _back.Visible = false;
        _back.Click += (_, _) =>
        {
            if (_installing) return;
            if (_pageIndex == 1) ShowPage(0);
        };
        _next.Click += async (_, _) => await OnNextAsync();
        _cancel.Click += (_, _) =>
        {
            if (!_installing) Close();
        };
        _footer.Controls.AddRange(new Control[] { _cancel, _back, _next });
    }

    private void BuildPages()
    {
        for (var i = 0; i < _pages.Length; i++)
        {
            _pages[i] = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(7, 20, 38), Visible = false };
            _content.Controls.Add(_pages[i]);
        }

        _stepTitle.Left = 36;
        _stepTitle.Top = 24;
        _stepTitle.Width = 760;
        _stepTitle.Height = 38;
        _stepTitle.Font = new Font("Microsoft YaHei UI", 18F, FontStyle.Bold);
        _stepDescription.Left = 38;
        _stepDescription.Top = 66;
        _stepDescription.Width = 760;
        _stepDescription.Height = 44;
        _stepDescription.ForeColor = Color.FromArgb(159, 190, 218);

        var welcome = new Panel { Left = 38, Top = 132, Width = 784, Height = 370 };
        var welcomeTitle = new Label
        {
            Text = "欢迎安装 BiliRecorder",
            Left = 0,
            Top = 0,
            Width = 700,
            Height = 40,
            Font = new Font("Microsoft YaHei UI", 22F, FontStyle.Bold)
        };
        var welcomeText = new Label
        {
            Left = 0,
            Top = 58,
            Width = 720,
            Height = 150,
            Text = "这是一个面向 Windows 10/11 的 B 站直播录播桌面软件。\r\n\r\n安装器会自动完成文件复制、运行环境检查、桌面快捷方式和开始菜单快捷方式创建。\r\n\r\n不需要手动安装 Node.js、.NET SDK 或 FFmpeg。",
            ForeColor = Color.FromArgb(190, 211, 232)
        };
        var existing = InstallerService.ReadInstalledState();
        var existingText = new Label
        {
            Left = 0,
            Top = 240,
            Width = 720,
            Height = 70,
            ForeColor = existing is null ? Color.FromArgb(34, 211, 238) : Color.FromArgb(245, 185, 66),
            Text = existing is null
                ? "当前未检测到已安装的 BiliRecorder。"
                : $"检测到已安装版本 {existing.Version}。继续安装将执行升级，并保留现有用户数据。"
        };
        welcome.Controls.AddRange(new Control[] { welcomeTitle, welcomeText, existingText });
        _pages[0].Controls.AddRange(new Control[] { _stepTitle, _stepDescription, welcome });

        var installLabel = new Label { Text = "安装目录", Left = 38, Top = 138, Width = 160, AutoSize = true };
        _installPath.Left = 38;
        _installPath.Top = 168;
        _installPath.Width = 610;
        var browseInstall = NewSecondaryButton("浏览…");
        browseInstall.Left = 664;
        browseInstall.Top = 166;
        browseInstall.Width = 120;
        browseInstall.Click += (_, _) => BrowseFolder(_installPath, "选择 BiliRecorder 安装目录");

        var dataLabel = new Label { Text = "用户数据目录", Left = 38, Top = 222, Width = 200, AutoSize = true };
        _dataPath.Left = 38;
        _dataPath.Top = 252;
        _dataPath.Width = 610;
        var browseData = NewSecondaryButton("浏览…");
        browseData.Left = 664;
        browseData.Top = 250;
        browseData.Width = 120;
        browseData.Click += (_, _) => BrowseFolder(_dataPath, "选择 BiliRecorder 用户数据目录");

        var dataHint = new Label
        {
            Left = 38,
            Top = 288,
            Width = 740,
            Height = 44,
            ForeColor = Color.FromArgb(159, 190, 218),
            Text = "房间配置、设置和录制文件保存在用户数据目录。升级或卸载默认不会删除这些数据。"
        };
        var shortcutHint = new Label
        {
            Left = 38,
            Top = 344,
            Width = 740,
            Height = 44,
            Text = "安装器将自动创建桌面快捷方式和开始菜单快捷方式。"
        };
        _webViewStatus.Left = 38;
        _webViewStatus.Top = 404;
        _webViewStatus.Width = 520;
        _webViewStatus.Height = 30;
        _webViewStatus.AutoSize = true;
        _installWebView.Left = 590;
        _installWebView.Top = 398;
        _installWebView.Width = 194;
        _installWebView.Click += async (_, _) => await InstallWebViewAsync();
        _pages[1].Controls.AddRange(new Control[]
        {
            _stepTitle, _stepDescription, installLabel, _installPath, browseInstall,
            dataLabel, _dataPath, browseData, dataHint, shortcutHint, _webViewStatus, _installWebView
        });

        _log.Left = 38;
        _log.Top = 132;
        _log.Width = 746;
        _log.Height = 350;
        _pages[2].Controls.AddRange(new Control[] { _stepTitle, _stepDescription, _progress, _log });

        var finishTitle = new Label
        {
            Text = "安装完成",
            Left = 38,
            Top = 150,
            Width = 600,
            Height = 50,
            Font = new Font("Microsoft YaHei UI", 24F, FontStyle.Bold),
            ForeColor = Color.FromArgb(61, 220, 151)
        };
        var finishText = new Label
        {
            Left = 38,
            Top = 214,
            Width = 730,
            Height = 90,
            Text = "BiliRecorder 0.5.1 已安装。\r\n你可以从桌面或开始菜单快捷方式重新打开软件。",
            ForeColor = Color.FromArgb(190, 211, 232)
        };
        _launchAfterInstall.Left = 38;
        _launchAfterInstall.Top = 330;
        _pages[3].Controls.AddRange(new Control[] { _stepTitle, _stepDescription, finishTitle, finishText, _launchAfterInstall });
    }

    private async Task OnNextAsync()
    {
        if (_installing) return;
        if (_pageIndex == 0)
        {
            ShowPage(1);
            return;
        }
        if (_pageIndex == 1)
        {
            if (!ValidatePaths()) return;
            await InstallAsync();
            return;
        }
        if (_pageIndex == 3)
        {
            if (_launchAfterInstall.Checked)
            {
                try { InstallerService.LaunchInstalled(_installPath.Text.Trim(), _dataPath.Text.Trim()); }
                catch (Exception ex) { MessageBox.Show(this, "安装已完成，但启动失败：" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
            }
            Close();
        }
    }

    private bool ValidatePaths()
    {
        var installRoot = _installPath.Text.Trim();
        var dataDir = _dataPath.Text.Trim();
        if (string.IsNullOrWhiteSpace(installRoot) || string.IsNullOrWhiteSpace(dataDir))
        {
            MessageBox.Show(this, "请选择安装目录和用户数据目录。", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return false;
        }
        installRoot = Path.GetFullPath(installRoot);
        dataDir = Path.GetFullPath(dataDir);
        if (Path.GetPathRoot(installRoot) == installRoot || Path.GetPathRoot(dataDir) == dataDir)
        {
            MessageBox.Show(this, "不能直接使用磁盘根目录。", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return false;
        }
        var appRoot = Path.Combine(installRoot, "app");
        if (IsWithin(dataDir, appRoot))
        {
            MessageBox.Show(this, "用户数据目录不能位于版本化程序目录内。", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return false;
        }
        if (InstallerService.IsInstalledProcessRunning(installRoot))
        {
            MessageBox.Show(this, "BiliRecorder 正在运行。请先从托盘选择“退出并停止服务”，然后再安装。", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return false;
        }
        _installPath.Text = installRoot;
        _dataPath.Text = dataDir;
        return true;
    }

    private async Task InstallAsync()
    {
        _installing = true;
        _installed = false;
        _next.Enabled = false;
        _back.Enabled = false;
        _cancel.Enabled = false;
        _progress.Visible = true;
        _progress.Style = ProgressBarStyle.Marquee;
        _log.Clear();
        ShowPage(2);
        var progress = new Progress<string>(AppendLog);
        try
        {
            using var service = new InstallerService();
            await Task.Run(() => service.ExtractEmbeddedPackage(progress));
            await service.EnsureWebView2Async(progress);
            var exitCode = await service.RunInstallAsync(
                _installPath.Text.Trim(),
                _dataPath.Text.Trim(),
                GetArg("shortcuts") ?? InstallerService.DefaultShortcutRoot,
                GetArg("desktop") ?? InstallerService.DefaultDesktopShortcutDir,
                progress,
                _args.Any(arg => arg.Equals("/noregister", StringComparison.OrdinalIgnoreCase)));
            if (exitCode != 0) throw new InvalidOperationException($"安装脚本返回退出码 {exitCode}。请查看上方日志。");
            _installed = true;
            AppendLog("BiliRecorder 0.5.1 安装完成。");
            ShowPage(3);
        }
        catch (Exception ex)
        {
            AppendLog("安装失败：" + ex.Message);
            MessageBox.Show(this, "安装失败：" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            _next.Text = "重试";
            _next.Enabled = true;
            _back.Enabled = true;
            _installing = false;
            ShowPage(1);
        }
        finally
        {
            _installing = false;
            _progress.Visible = false;
            _cancel.Enabled = true;
            if (_installed)
            {
                _next.Enabled = true;
                _back.Enabled = false;
            }
        }
    }

    private async Task InstallWebViewAsync()
    {
        _installWebView.Enabled = false;
        try
        {
            using var service = new InstallerService();
            await service.EnsureWebView2Async(new Progress<string>(_ => { }));
            UpdateWebViewStatus();
            MessageBox.Show(this, "WebView2 Runtime 已就绪。", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "WebView2 Runtime 安装失败：" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            _installWebView.Enabled = true;
        }
    }

    private void UpdateWebViewStatus()
    {
        var installed = InstallerService.IsWebView2Installed();
        _webViewStatus.Text = installed ? "✓ 已检测到 WebView2 Runtime" : "⚠ 未检测到 WebView2 Runtime";
        _webViewStatus.ForeColor = installed ? Color.FromArgb(61, 220, 151) : Color.FromArgb(245, 185, 66);
        _installWebView.Visible = !installed;
    }

    private void ShowPage(int index)
    {
        _pageIndex = index;
        foreach (var page in _pages)
        {
            page.Controls.Remove(_stepTitle);
            page.Controls.Remove(_stepDescription);
        }
        _pages[index].Controls.Add(_stepTitle);
        _pages[index].Controls.Add(_stepDescription);
        _stepTitle.BringToFront();
        _stepDescription.BringToFront();
        for (var i = 0; i < _pages.Length; i++) _pages[i].Visible = i == index;
        _back.Visible = index == 1 && !_installing;
        _next.Visible = index != 2 || !_installing;
        _cancel.Visible = index != 2 || !_installing;
        switch (index)
        {
            case 0:
                _stepTitle.Text = "欢迎";
                _stepDescription.Text = "接下来只需几步即可完成安装。";
                _next.Text = "下一步";
                break;
            case 1:
                _stepTitle.Text = "选择安装位置";
                _stepDescription.Text = "建议普通用户保持默认目录。升级时会自动备份旧版本并保留用户数据。";
                _next.Text = "开始安装";
                break;
            case 2:
                _stepTitle.Text = "正在安装";
                _stepDescription.Text = "正在复制文件并配置运行环境，请勿关闭安装器。";
                _next.Text = "安装中…";
                break;
            case 3:
                _stepTitle.Text = "完成";
                _stepDescription.Text = "安装和运行环境检查已完成。";
                _next.Text = "完成";
                break;
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (_installing)
        {
            MessageBox.Show(this, "正在安装，请等待安装完成。", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
            e.Cancel = true;
            return;
        }
        base.OnFormClosing(e);
    }

    private void AppendLog(string message)
    {
        if (_log.IsDisposed) return;
        if (_log.InvokeRequired)
        {
            _log.BeginInvoke(new Action<string>(AppendLog), message);
            return;
        }
        _log.AppendText($"[{DateTime.Now:HH:mm:ss}] {message}{Environment.NewLine}");
    }

    private void BrowseFolder(TextBox target, string description)
    {
        using var dialog = new FolderBrowserDialog { Description = description, UseDescriptionForTitle = true, SelectedPath = target.Text };
        if (dialog.ShowDialog(this) == DialogResult.OK) target.Text = dialog.SelectedPath;
    }

    private string? GetArg(string name)
    {
        var prefix = "/" + name + "=";
        return _args.FirstOrDefault(arg => arg.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))?[prefix.Length..];
    }

    private static bool IsWithin(string path, string root)
    {
        var fullPath = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
        var fullRoot = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        return fullPath.Equals(fullRoot, StringComparison.OrdinalIgnoreCase) ||
               fullPath.StartsWith(fullRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
    }

    private static System.Drawing.Image LoadIconBitmap()
    {
        var stream = typeof(SetupForm).Assembly.GetManifestResourceStream("BiliRecorder.Setup.app.ico");
        if (stream is null) return SystemIcons.Application.ToBitmap();
        using var icon = new Icon(stream, 256, 256);
        return icon.ToBitmap();
    }

    private static TextBox NewTextBox() => new()
    {
        BackColor = Color.FromArgb(13, 33, 56),
        ForeColor = Color.White,
        BorderStyle = BorderStyle.FixedSingle,
        Height = 30
    };

    private static TextBox NewLogBox() => new()
    {
        Multiline = true,
        ReadOnly = true,
        ScrollBars = ScrollBars.Vertical,
        BackColor = Color.FromArgb(5, 15, 29),
        ForeColor = Color.FromArgb(190, 211, 232),
        BorderStyle = BorderStyle.FixedSingle,
        Font = new Font("Consolas", 9F)
    };

    private static Button NewPrimaryButton(string text) => new()
    {
        Text = text,
        Width = 140,
        Height = 36,
        FlatStyle = FlatStyle.Flat,
        BackColor = Color.FromArgb(22, 139, 255),
        ForeColor = Color.White,
        Cursor = Cursors.Hand
    };

    private static Button NewSecondaryButton(string text) => new()
    {
        Text = text,
        Width = 120,
        Height = 34,
        FlatStyle = FlatStyle.Flat,
        BackColor = Color.FromArgb(17, 42, 69),
        ForeColor = Color.FromArgb(234, 243, 255),
        Cursor = Cursors.Hand
    };
}
