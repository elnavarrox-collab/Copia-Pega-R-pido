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

    private HwndSource? _source;
    private bool _clipboardCaptureEnabled;
    private bool _webReady;

    public MainWindow()
    {
        InitializeComponent();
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

    private void CoreWebView2_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            if (message.RootElement.TryGetProperty("type", out var type) &&
                type.GetString() == "clipboardCapture" &&
                message.RootElement.TryGetProperty("enabled", out var enabled))
            {
                _clipboardCaptureEnabled = enabled.GetBoolean();
            }
        }
        catch (JsonException)
        {
            // Ignore malformed web messages.
        }
    }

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
                            $"{{\"type\":\"clipboardText\",\"text\":{payload}}}");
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
        if (IsVisible)
        {
            Hide();
            return;
        }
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
}
