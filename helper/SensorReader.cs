using System;
using System.Collections.Generic;
using System.Linq;
using LibreHardwareMonitor.Hardware;

/// <summary>CPUの温度と、マザーボードにつながったファンの回転数を読む。読むだけで、設定は変えない。</summary>
internal sealed class SensorReader : IDisposable
{
    /// <summary>ファンの読み取りは時間がかかるので、数回に1回にする。</summary>
    private const int FanInterval = 3;
    /// <summary>これを超える回転数は、読み取りの間違いと見なす。</summary>
    private const float MaxFanSpeed = 20000;

    private readonly Computer _computer = new Computer { IsCpuEnabled = true, IsMotherboardEnabled = true };
    private IReadOnlyList<(string Id, string Name, float Speed)> _fans = Array.Empty<(string, string, float)>();
    private int _count;

    public SensorReader() => _computer.Open();

    /// <summary>CPU全体の温度(℃)。読めなければnull。</summary>
    public float? ReadCpuTemperature()
    {
        var sensors = Read(HardwareType.Cpu, SensorType.Temperature)
            // 読めていないときの0や、ありえない値は捨てる
            .Where(s => s.Value > 0 && s.Value < 130)
            .ToList();
        // Intelは「CPU Package」、AMDは「Core (Tctl/Tdie)」が全体の温度
        return sensors.FirstOrDefault(s => s.Name == "CPU Package")?.Value
            ?? sensors.FirstOrDefault(s => s.Name.StartsWith("Core (T", StringComparison.Ordinal))?.Value;
    }

    /// <summary>マザーボードのファンの端子と、回転数(rpm)。止まっているか、つながっていない端子は0になる。</summary>
    public IReadOnlyList<(string Id, string Name, float Speed)> ReadFans()
    {
        if (_count++ % FanInterval == 0)
            _fans = Read(HardwareType.Motherboard, SensorType.Fan)
                .Where(s => s.Value >= 0 && s.Value <= MaxFanSpeed)
                .Select(s => (s.Identifier.ToString(), s.Name, s.Value ?? 0))
                .ToList();
        return _fans;
    }

    public void Dispose() => _computer.Close();

    private IEnumerable<ISensor> Read(HardwareType hardware, SensorType sensor) =>
        _computer.Hardware
            .Where(h => h.HardwareType == hardware)
            .SelectMany(Updated)
            .Where(s => s.SensorType == sensor);

    private static IEnumerable<ISensor> Updated(IHardware hardware)
    {
        hardware.Update();
        return hardware.Sensors.Concat(hardware.SubHardware.SelectMany(Updated));
    }
}
