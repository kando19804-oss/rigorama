using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Reflection;
using System.Security.Principal;
using System.Text.RegularExpressions;
using System.Threading;
using LibreHardwareMonitor.PawnIo;

/// <summary>
/// アプリの代わりに、管理者権限が要る値だけを読む補助プログラム。
/// アプリ全体を管理者権限で動かさないために分けている。読んだ値を送るだけで、命令は受け付けない。
/// </summary>
internal static class Program
{
    private const int Started = 0;
    private const int Failed = 1;
    private const int NoDriver = 3;
    private const int Denied = 4;
    /// <summary>許可画面で「いいえ」が押されたときのWindowsのエラー番号。</summary>
    private const int CancelledByUser = 1223;

    private static int Main(string[] args)
    {
        // 送り先は、このPCの中の決まった形の名前だけ
        if (args.Length != 2 || !Regex.IsMatch(args[1], @"\Arigorama-[0-9a-f]{32}\z")) return Failed;
        try
        {
            switch (args[0])
            {
                case "request": return RequestElevation(args[1]);
                case "read": return SendReadings(args[1]);
                default: return Failed;
            }
        }
        catch (Exception)
        {
            return Failed;
        }
    }

    /// <summary>普通の権限で動く部分。ドライバーがあれば、許可を求めて自分をもう一度起動する。</summary>
    private static int RequestElevation(string pipe)
    {
        if (!PawnIo.IsInstalled) return NoDriver;
        var start = new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, $"read {pipe}")
        {
            UseShellExecute = true,
            Verb = "runas"
        };
        try
        {
            Process.Start(start)?.Dispose();
            return Started;
        }
        catch (Win32Exception e) when (e.NativeErrorCode == CancelledByUser)
        {
            return Denied;
        }
    }

    /// <summary>管理者権限で動く部分。アプリが閉じて送り先がなくなるまで、1秒ごとに値を送る。</summary>
    private static int SendReadings(string pipe)
    {
        // Anonymousにして、つないだ相手がこちらの管理者権限を借りられないようにする
        using var stream = new NamedPipeClientStream(
            ".", pipe, PipeDirection.Out, PipeOptions.None, TokenImpersonationLevel.Anonymous);
        stream.Connect(5000);
        using var reader = new SensorReader();
        using var writer = new StreamWriter(stream) { AutoFlush = true, NewLine = "\n" };
        while (true)
        {
            var cpu = reader.ReadCpuTemperature();
            var fans = reader.ReadFans()
                .Select(f => $"{{\"id\":{Quote(f.Id)},\"name\":{Quote(f.Name)},\"rpm\":{Text(f.Speed)}}}");
            try
            {
                writer.WriteLine($"{{\"cpu\":{(cpu is float t ? Text(t) : "null")},\"fans\":[{string.Join(",", fans)}]}}");
            }
            catch (IOException)
            {
                return Started; // アプリが閉じた
            }
            Thread.Sleep(1000);
        }
    }

    private static string Text(float value) => value.ToString("0.0", CultureInfo.InvariantCulture);

    /// <summary>JSONの文字列にする。端子の番号と名前は英数字と記号だけなので、ほかの文字は落とす。</summary>
    private static string Quote(string text) => $"\"{Regex.Replace(text, @"[^ -~]|[""\\]", "")}\"";
}
