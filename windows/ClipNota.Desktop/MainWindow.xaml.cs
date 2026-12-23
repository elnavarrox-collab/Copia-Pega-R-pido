using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;

namespace ClipNota.Desktop;

public partial class MainWindow : Window
{
    private const int WmHotkey = 0x0312;
    private const int WmClipboardUpdate = 0x031D;
    private const int HotkeyId = 0xC10;
    private const uint ModControl = 0x0002;
    private const uint ModShift = 0x0004;
    private const uint VkSpace = 0x20;
    private const int SwRestore = 9;
    private const uint InputKeyboard = 1;
    private const uint KeyUpFlag = 0x0002;
    private const ushort VkControl = 0x11;
    private const ushort VkV = 0x56;

    private HwndSource? _source;
    private System.Windows.Forms.NotifyIcon? _trayIcon;
    private bool _clipboardCaptureEnabled;
    private bool _webReady;
    private bool _allowExit;
    private IntPtr _lastExternalWindow = IntPtr.Zero;

    public MainWindow()
    {
        InitializeComponent();
        Deactivated += MainWindow_Deactivated;
    }

    private async void Window_Loaded(object sender, RoutedEventArgs e)
    {
        var handle = new WindowInteropHelper(this).Handle;
        _source = HwndSource.FromHwnd(handle);
        _source?.AddHook(WindowProc);

        InitializeTrayIcon();
        if (!RegisterHotKey(handle, HotkeyId, ModControl | ModShift, VkSpace))
        {
            _trayIcon?.ShowBalloonTip(3500, "ClipNota", "No se pudo registrar Ctrl + Shift + Espacio. Puede estar ocupado por otra aplicación.", System.Windows.Forms.ToolTipIcon.Warning);
        }

        AddClipboardFormatListener(handle);

        var webRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        var indexFile = Path.Combine(webRoot, "index.html");
        if (!File.Exists(indexFile))
        {
            StartupNotice.Visibility = Visibility.Visible;
            return;
        }

        try
        {
            var userData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ClipNota", "WebView2");
            Directory.CreateDirectory(userData);
            var environment = await CoreWebView2Environment.CreateAsync(null, userData);
            await WebView.EnsureCoreWebView2Async(environment);
            WebView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            WebView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            WebView.CoreWebView2.WebMessageReceived += CoreWebView2_WebMessageReceived;
            WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "clipnota.local", webRoot, CoreWebView2HostResourceAccessKind.Allow);
            WebView.Source = new Uri("https://clipnota.local/index.html");
            _webReady = true;
        }
        catch (Exception ex)
        {
            StartupNotice.Visibility = Visibility.Visible;
            System.Windows.MessageBox.Show($"No se pudo iniciar el motor de la aplicación: {ex.Message}",
                "ClipNota", System.Windows.MessageBoxButton.OK, System.Windows.MessageBoxImage.Error);
        }
    }

    private void InitializeTrayIcon()
    {
        var menu = new System.Windows.Forms.ContextMenuStrip();
        var openItem = new System.Windows.Forms.ToolStripMenuItem("Abrir ClipNota");
        openItem.Click += (_, _) => Dispatcher.Invoke(ShowPanel);
        var exitItem = new System.Windows.Forms.ToolStripMenuItem("Salir de ClipNota");
        exitItem.Click += (_, _) => Dispatcher.Invoke(ExitApplication);
        menu.Items.Add(openItem);
        menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
        menu.Items.Add(exitItem);

        _trayIcon = new System.Windows.Forms.NotifyIcon
        {
            Icon = System.Drawing.SystemIcons.Application,
            Text = "ClipNota · Ctrl + Shift + Espacio",
            ContextMenuStrip = menu,
            Visible = true
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(ShowPanel);
    }

    private void MainWindow_Deactivated(object? sender, EventArgs e)
    {
        CaptureExternalForegroundWindow();
    }

    private void CaptureExternalForegroundWindow()
    {
        var foreground = GetForegroundWindow();
        var ownWindow = new WindowInteropHelper(this).Handle;
        if (foreground == IntPtr.Zero || foreground == ownWindow || !IsWindow(foreground))
            return;

        var root = GetAncestor(foreground, 2);
        _lastExternalWindow = root != IntPtr.Zero && IsWindow(root) ? root : foreground;
    }

    private void CoreWebView2_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            var root = message.RootElement;
            if (!root.TryGetProperty("type", out var typeElement))
                return;

            switch (typeElement.GetString())
            {
                case "clipboardCapture":
                    if (root.TryGetProperty("enabled", out var enabled))
                        _clipboardCaptureEnabled = enabled.GetBoolean();
                    break;

                case "minimizeWindow":
                case "hideWindow":
                    Hide();
                    break;

                case "pasteText":
                    if (root.TryGetProperty("text", out var textElement) &&
                        textElement.ValueKind == JsonValueKind.String)
                    {
                        var requestId = root.TryGetProperty("requestId", out var requestElement) &&
                            requestElement.TryGetInt32(out var parsedId) ? parsedId : 0;
                        _ = PasteTextToPreviousWindowAsync(textElement.GetString() ?? string.Empty, requestId);
                    }
                    break;
            }
        }
        catch (JsonException)
        {
            // Ignore malformed web messages.
        }
    }

    private async Task PasteTextToPreviousWindowAsync(string text, int requestId)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            SendPasteResult(false, false, requestId);
            return;
        }

        var copied = false;
        for (var attempt = 0; attempt < 4 && !copied; attempt++)
        {
            try
            {
                System.Windows.Clipboard.SetText(text);
                copied = true;
            }
            catch (ExternalException)
            {
                await Task.Delay(60);
            }
            catch (InvalidOperationException)
            {
                await Task.Delay(60);
            }
        }

        if (!copied)
        {
            SendPasteResult(false, false, requestId);
            return;
        }

        var ownWindow = new WindowInteropHelper(this).Handle;
        var target = _lastExternalWindow;
        var currentForeground = GetForegroundWindow();

        // Si el usuario abrió ClipNota desde otra aplicación, guardar ese destino.
        // Si ya está haciendo clic en mensajes dentro de ClipNota, NO reemplazarlo
        // por la propia ventana de ClipNota: conservar el destino de la secuencia.
        if (currentForeground != IntPtr.Zero &&
            currentForeground != ownWindow &&
            IsWindow(currentForeground))
        {
            var root = GetAncestor(currentForeground, 2);
            target = root != IntPtr.Zero && IsWindow(root) ? root : currentForeground;
            _lastExternalWindow = target;
        }

        if (target == IntPtr.Zero || target == ownWindow || !IsWindow(target))
        {
            SendPasteResult(true, false, requestId);
            return;
        }

        // Mantener ClipNota abierta para que el usuario pueda hacer clic en M2, M3, etc.
        // Se baja temporalmente del nivel superior para permitir activar la aplicación destino.
        var wasTopmost = Topmost;
        Topmost = false;
        var pasted = false;
        try
        {
            pasted = await ActivateTargetAndPasteAsync(target);
        }
        finally
        {
            // Volver a ClipNota después de pegar. El campo destino conserva su caret,
            // y el siguiente clic vuelve a utilizar el mismo HWND guardado.
            if (IsLoaded && IsVisible)
            {
                Topmost = wasTopmost;
                Activate();
                Focus();
            }
        }

        SendPasteResult(true, pasted, requestId);
    }

    private async Task<bool> ActivateTargetAndPasteAsync(IntPtr target)
    {
        await Task.Delay(100);

        if (target == IntPtr.Zero || !IsWindow(target))
            return false;

        var currentThread = GetCurrentThreadId();
        var targetThread = GetWindowThreadProcessId(target, out _);
        var foreground = GetForegroundWindow();
        var foregroundThread = foreground != IntPtr.Zero
            ? GetWindowThreadProcessId(foreground, out _)
            : 0;

        var attachedToTarget = targetThread != 0 &&
            targetThread != currentThread &&
            AttachThreadInput(currentThread, targetThread, true);
        var attachedToForeground = foregroundThread != 0 &&
            foregroundThread != currentThread &&
            foregroundThread != targetThread &&
            AttachThreadInput(currentThread, foregroundThread, true);

        try
        {
            AllowSetForegroundWindow(0xFFFFFFFF);
            ShowWindow(target, SwRestore);
            BringWindowToTop(target);
            SetForegroundWindow(target);
            SetActiveWindow(target);
            SetFocus(target);
            await Task.Delay(180);

            var active = GetForegroundWindow();
            var activeRoot = active != IntPtr.Zero ? GetAncestor(active, 2) : IntPtr.Zero;
            if (active != target && activeRoot != target)
                return false;

            // El control de destino recupera el foco antes de recibir Ctrl+V.
            await Task.Delay(80);
            return SendCtrlV();
        }
        finally
        {
            if (attachedToForeground)
                AttachThreadInput(currentThread, foregroundThread, false);
            if (attachedToTarget)
                AttachThreadInput(currentThread, targetThread, false);
        }
    }

    private void SendPasteResult(bool copied, bool pasted, int requestId)
    {
        if (!_webReady)
            return;

        try
        {
            var payload = JsonSerializer.Serialize(new
            {
                type = "pasteResult",
                copied,
                pasted,
                requestId
            });
            WebView.CoreWebView2.PostWebMessageAsJson(payload);
        }
        catch (InvalidOperationException)
        {
            // The WebView may be shutting down.
        }
    }

    private static bool SendCtrlV()
    {
        var inputs = new[]
        {
            KeyboardInput(VkControl, false),
            KeyboardInput(VkV, false),
            KeyboardInput(VkV, true),
            KeyboardInput(VkControl, true),
        };
        return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<INPUT>()) == (uint)inputs.Length;
    }

    private static INPUT KeyboardInput(ushort virtualKey, bool keyUp) => new()
    {
        Type = InputKeyboard,
        Union = new INPUTUNION
        {
            Keyboard = new KEYBDINPUT
            {
                VirtualKey = virtualKey,
                Flags = keyUp ? KeyUpFlag : 0,
            },
        },
    };

    private IntPtr WindowProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == WmHotkey && wParam.ToInt32() == HotkeyId)
        {
            TogglePanel();
            handled = true;
        }
        else if (msg == WmClipboardUpdate && _clipboardCaptureEnabled && _webReady)
        {
            try
            {
                if (System.Windows.Clipboard.ContainsText())
                {
                    var text = System.Windows.Clipboard.GetText();
                    if (!string.IsNullOrWhiteSpace(text))
                    {
                        var payload = JsonSerializer.Serialize(new { type = "clipboardText", text });
                        WebView.CoreWebView2.PostWebMessageAsJson(payload);
                    }
                }
            }
            catch (ExternalException)
            {
                // Another process may temporarily own the clipboard.
            }
        }
        return IntPtr.Zero;
    }

    private void TogglePanel()
    {
        if (IsVisible && WindowState != WindowState.Minimized)
        {
            Hide();
            return;
        }

        // Capturar la aplicación de destino antes de que ClipNota reciba el foco.
        CaptureExternalForegroundWindow();
        ShowPanel();
    }

    private void ShowPanel()
    {
        if (!IsVisible)
            Show();

        if (WindowState == WindowState.Minimized)
            WindowState = WindowState.Normal;

        Topmost = true;
        Activate();
        Focus();
    }

    private void ExitApplication()
    {
        _allowExit = true;
        Close();
        System.Windows.Application.Current.Shutdown();
    }

    private void Window_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (!_allowExit)
        {
            e.Cancel = true;
            Hide();
            return;
        }

        var handle = new WindowInteropHelper(this).Handle;
        RemoveClipboardFormatListener(handle);
        UnregisterHotKey(handle, HotkeyId);
        _source?.RemoveHook(WindowProc);
        if (_trayIcon is not null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            _trayIcon = null;
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool AddClipboardFormatListener(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RemoveClipboardFormatListener(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr hwnd, int id, uint modifiers, uint virtualKey);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnregisterHotKey(IntPtr hwnd, int id);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetActiveWindow(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetFocus(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool AllowSetForegroundWindow(uint processId);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool BringWindowToTop(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool ShowWindow(IntPtr hwnd, int command);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool IsWindow(IntPtr hwnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool AttachThreadInput(uint attach, uint attachTo, bool attachInput);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint inputCount, INPUT[] inputs, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint Type;
        public INPUTUNION Union;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct INPUTUNION
    {
        [FieldOffset(0)]
        public KEYBDINPUT Keyboard;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort VirtualKey;
        public ushort ScanCode;
        public uint Flags;
        public uint Time;
        public UIntPtr ExtraInfo;
    }
}
