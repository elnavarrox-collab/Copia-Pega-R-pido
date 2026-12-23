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
    private const uint InputKeyboard = 1;
    private const uint KeyUp = 0x0002;
    private const ushort VkControl = 0x11;
    private const ushort VkV = 0x56;

    private HwndSource? _source;
    private bool _clipboardCaptureEnabled;
    private bool _webReady;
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
        RegisterHotKey(handle, HotkeyId, ModControl | ModShift, VkSpace);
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
            MessageBox.Show($"No se pudo iniciar el motor de la aplicación: {ex.Message}",
                "ClipNota", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void MainWindow_Deactivated(object? sender, EventArgs e)
    {
        var foreground = GetForegroundWindow();
        var ownWindow = new WindowInteropHelper(this).Handle;
        if (foreground != IntPtr.Zero && foreground != ownWindow)
        {
            _lastExternalWindow = foreground;
        }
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
                    WindowState = WindowState.Minimized;
                    break;

                case "pasteText":
                    if (root.TryGetProperty("text", out var textElement) &&
                        textElement.ValueKind == JsonValueKind.String)
                    {
                        _ = PasteTextToPreviousWindowAsync(textElement.GetString() ?? string.Empty);
                    }
                    break;
            }
        }
        catch (JsonException)
        {
            // Ignore malformed web messages.
        }
    }

    private async Task PasteTextToPreviousWindowAsync(string text)
    {
        if (string.IsNullOrEmpty(text))
        {
            SendPasteResult(false);
            return;
        }

        try
        {
            Clipboard.SetText(text);
        }
        catch (ExternalException)
        {
            SendPasteResult(false);
            return;
        }

        var target = _lastExternalWindow;
        var ownWindow = new WindowInteropHelper(this).Handle;
        if (target == IntPtr.Zero || target == ownWindow || !IsWindow(target))
        {
            SendPasteResult(false);
            return;
        }

        // Hide the floating panel so the previously focused application can receive Ctrl+V.
        Hide();
        SetForegroundWindow(target);
        await Task.Delay(120);

        var foreground = GetForegroundWindow();
        if (foreground != target)
        {
            var foregroundThread = GetWindowThreadProcessId(foreground, out _);
            var targetThread = GetWindowThreadProcessId(target, out _);
            var currentThread = GetCurrentThreadId();
            var attachedToForeground = foregroundThread != 0 &&
                AttachThreadInput(currentThread, foregroundThread, true);
            var attachedToTarget = targetThread != 0 &&
                AttachThreadInput(currentThread, targetThread, true);
            try
            {
                BringWindowToTop(target);
                SetForegroundWindow(target);
            }
            finally
            {
                if (attachedToTarget)
                    AttachThreadInput(currentThread, targetThread, false);
                if (attachedToForeground)
                    AttachThreadInput(currentThread, foregroundThread, false);
            }
        }

        await Task.Delay(60);
        var pasted = GetForegroundWindow() == target && SendCtrlV();
        SendPasteResult(pasted);
    }

    private void SendPasteResult(bool pasted)
    {
        if (!_webReady)
            return;

        try
        {
            WebView.CoreWebView2.PostWebMessageAsJson(
                pasted
                    ? "{\\"type\\":\\"pasteResult\\",\\"pasted\\":true}"
                    : "{\\"type\\":\\"pasteResult\\",\\"pasted\\":false}");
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
                Flags = keyUp ? KeyUp : 0,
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
                if (Clipboard.ContainsText())
                {
                    var text = Clipboard.GetText();
                    if (!string.IsNullOrWhiteSpace(text))
                    {
                        var payload = JsonSerializer.Serialize(text);
                        WebView.CoreWebView2.PostWebMessageAsJson(
                            $"{{\\"type\\":\\"clipboardText\\",\\"text\\":{payload}}}");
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

        var foreground = GetForegroundWindow();
        var ownWindow = new WindowInteropHelper(this).Handle;
        if (foreground != IntPtr.Zero && foreground != ownWindow)
            _lastExternalWindow = foreground;

        Show();
        WindowState = WindowState.Normal;
        Topmost = true;
        Activate();
    }

    private void Window_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        var handle = new WindowInteropHelper(this).Handle;
        RemoveClipboardFormatListener(handle);
        UnregisterHotKey(handle, HotkeyId);
        _source?.RemoveHook(WindowProc);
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
    private static extern bool BringWindowToTop(IntPtr hwnd);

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
