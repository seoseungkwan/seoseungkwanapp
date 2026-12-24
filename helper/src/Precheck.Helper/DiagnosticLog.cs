using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;

namespace Precheck.Helper;

/// <summary>
/// 진단 기록: %LOCALAPPDATA%\Seoseungkwan\PrecheckHelper\logs\helper-YYYYMMDD.log 에 LogLine 한 줄씩 (AC-001.6).
/// 시각·명령 이름·오류 번호(claim.month 비트 읽기 오류면 정해 둔 단계 낱말 하나 더)만 쓴다. 요청 내용·예외 글은 받지도 않는다. 기록이 안 되면 조용히 넘어간다
/// (표준 출력·표준 오류에는 아무것도 쓰지 않는다).
/// </summary>
internal sealed class DiagnosticLog
{
    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

    /// <summary>프로세스에 하나: 입력 부품이 기록을 따로 열어도(InputParts · ServeInputCommands) 같은 파일에 차례로 쓴다.</summary>
    private static readonly object Gate = new object();
    private readonly string? folder;

    public DiagnosticLog()
    {
        try
        {
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            folder = string.IsNullOrEmpty(local) ? null : Path.Combine(local, "Seoseungkwan", "PrecheckHelper", "logs");
        }
        catch (Exception)
        {
            folder = null;
        }
    }

    public void Write(string? cmd, string? code)
    {
        // 이어 주는 쪽과 카드가 2 · 3초마다 부르는 두 명령은 잘된 줄을 남기지 않는다(기록이 그것으로만 찬다). 오류는 남긴다(phone-always)
        if (code == null && (cmd == PhoneHostCommands.HostName || cmd == PhoneHostCommands.SayName)) return;
        Append(now => LogLine.Format(now, cmd, code));
    }

    /// <summary>claim.month가 멈춘 단계까지 한 줄(claim-code-chars AC-10202.1). 단계는 LogLine이 정해 둔 낱말로만 쓴다.</summary>
    public void WriteStep(string? cmd, string? code, string? step) => Append(now => LogLine.Format(now, cmd, code, step));

    /// <summary>묶음에서 잰 숫자 한 줄(memo-input-speed AC-18305.1). 정해 둔 이름의 숫자만 쓴다.</summary>
    public void WriteCounts(string cmd, IReadOnlyDictionary<string, long> counts) => Append(now => LogLine.FormatCounts(now, cmd, counts));

    private void Append(Func<DateTimeOffset, string> format)
    {
        if (folder == null) return;
        try
        {
            var now = DateTimeOffset.Now;
            var line = format(now) + "\r\n";
            var file = Path.Combine(folder, "helper-" + now.ToString("yyyyMMdd", CultureInfo.InvariantCulture) + ".log");
            lock (Gate)
            {
                Directory.CreateDirectory(folder);
                File.AppendAllText(file, line, Utf8);
            }
        }
        catch (Exception)
        {
            // 기록 실패로 도우미를 멈추지 않는다
        }
    }
}
