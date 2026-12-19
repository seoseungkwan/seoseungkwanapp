using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Uis;

namespace ErpAuto.Agent;

/// <summary>엑셀 바이트 → 하루 읽은 것(진짜: UisErpRead.ReadFor). 시험은 같은 프로세스에서 바꿔 넣는다</summary>
public delegate ErpUisFile UisReader(byte[] bytes, string day);

/// <summary>진행 알림: 끝난 수 · 모두 · 보고서 번호 · 우리가 넣은 마지막 입력 시각(번호 · 시각만, AC-17003.4)</summary>
public delegate void ProgressSink(int done, int total, int report, long inputAt);

/// <summary>
/// export 한 회차(design.md 4 · 6절): 보고서 1 ~ 6을 받아 읽고 바로 지운다. 아래쪽 표(4 · 6)는 위쪽 표(3 · 5)의 수와
/// <see cref="TwoGridMatch"/>로 견줘 맞을 때만 받고, 아니면 운전기 줄 클릭(PickRow 0 ~ 4)으로 다시 받고, 끝내 안 맞으면 그 보고서를 빼고 missing(어림 없음, REQ-17022)
/// </summary>
public static class ExportRun
{
    public const int Total = 6;
    public const int Picks = 5;

    /// <summary>회차 전체를 멈추는 까닭(나머지는 그 보고서만 번호)</summary>
    /// <summary>회차 전체를 멈출 번호: 멈추기 · 로그인 · 의사랑 백업(30분 기다려도 안 끝남 — 다음 보고서가 또 30분 기다리지 않게, AC-17011.13)</summary>
    private static bool Fatal(string code) => code == AutoErrors.Cancelled || code == AutoErrors.UisLogin || code == AutoErrors.UisBackup;

    /// <summary>읽기 까닭 번호를 관 번호로: 알려진 번호는 그대로, 날짜 까닭은 WRONG-DAY, 나머지는 FORMAT</summary>
    internal static string Map(string? code)
    {
        if (AutoErrors.IsKnown(code)) return code!;
        if (code == "E-UIS-DATE" || code == "E-UIS-ONE-DAY" || code == "E-UIS-FUTURE") return AutoErrors.UisWrongDay;
        return AutoErrors.UisFormat;
    }

    /// <summary>
    /// rxRows: 보고서 2(기간별처방통계)를 읽은 바로 뒤 그 코드 줄(코드 · 이름 · 총투여량)을 받는다 — 뒤 보고서에서 회차 전체가 멈춰도
    /// (백업 · 로그인 · 멈추기) 실패 답에 싣게(AC-17015.2)
    /// </summary>
    public static IReadOnlyList<ExportFile> Run(IFstatDriver driver, RunFolder run, UisReader reader, string date, CancellationToken cancel, ProgressSink progress,
        Action<IReadOnlyList<CodeRow>>? rxRows = null)
    {
        var files = new List<ExportFile>();
        var reads = new Dictionary<int, ErpUisRead>();
        var done = 0;
        var current = 1;
        void OnInput(long at) => progress(done, Total, current, at);
        driver.InputSent += OnInput;
        try
        {
            foreach (var report in FstatReports.All)
            {
                if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
                current = report.No;
                var file = report.Lower
                    ? Lower(driver, run, reader, date, cancel, report.No, reads.TryGetValue(report.No - 1, out var top) ? top : null)
                    : Upper(driver, run, reader, date, cancel, report.No, reads);
                files.Add(file);
                if (report.No == 2 && reads.TryGetValue(2, out var two) && two is RxRead rx) rxRows?.Invoke(CodeRows(rx));
                done++;
                progress(done, Total, report.No, driver.LastInputAt);
            }
        }
        finally
        {
            driver.InputSent -= OnInput;
        }
        if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
        return files;
    }

    private static ExportFile Read(int report, ErpUisRead read) => new ExportFile { Report = report, ReadJson = read.ToJson().ToJsonString() };

    private static ExportFile Coded(int report, string code) => new ExportFile { Report = report, Code = code };

    private static ExportFile Missing(int report) => new ExportFile { Report = report };

    private static ErpUisFile Take(RunFolder run, UisReader reader, string path, string date) => reader(run.ReadAndDelete(path), date);

    private static ExportFile Upper(IFstatDriver driver, RunFolder run, UisReader reader, string date, CancellationToken cancel, int report, Dictionary<int, ErpUisRead> reads)
    {
        try
        {
            var file = Take(run, reader, driver.Export(report, date, run.Path, cancel), date);
            if (file.Status != "read" || file.Read == null) return Coded(report, Map(file.Code));
            reads[report] = file.Read;
            return Read(report, file.Read);
        }
        catch (FstatException e)
        {
            if (Fatal(e.Code)) throw new AgentException(e.Code);
            // 화면 다름은 운전기가 선 단계까지 번호로 싣는다(정한 낱말 → 정한 번호만, 글 · 값 없음)
            return Coded(report, AutoErrors.ScreenAt(Map(e.Code), e.Step));
        }
        catch (AgentException e) when (e.Code != AutoErrors.Folder)
        {
            return Coded(report, Map(e.Code));
        }
    }

    private static ErpUisRead? Matched(int report, ErpUisRead top, ErpUisFile file, string date)
    {
        if (file.Status != "read" || file.Read == null) return null;
        var ok = report == 4 ? TwoGridMatch.Visits(top, file.Read, date) : TwoGridMatch.Rsv(top, file.Read, date);
        return ok ? file.Read : null;
    }

    /// <summary>아래쪽 표: 그대로 받아 견줌 → 아니면 줄 클릭 다섯 번까지(받은 파일은 맞든 안 맞든 읽은 바로 뒤 지움, AC-17022.6) → 끝내 안 맞으면 missing(AC-17022.3)</summary>
    private static ExportFile Lower(IFstatDriver driver, RunFolder run, UisReader reader, string date, CancellationToken cancel, int report, ErpUisRead? top)
    {
        if (top == null) return Missing(report);
        try
        {
            var hit = Matched(report, top, Take(run, reader, driver.Export(report, date, run.Path, cancel), date), date);
            for (var row = 0; hit == null && row < Picks; row++)
            {
                if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
                var path = driver.PickRow(report, row, run.Path, cancel);
                if (path == null) break;
                hit = Matched(report, top, Take(run, reader, path, date), date);
            }
            return hit == null ? Missing(report) : Read(report, hit);
        }
        catch (FstatException e)
        {
            if (Fatal(e.Code)) throw new AgentException(e.Code);
            return Missing(report);
        }
        catch (AgentException e) when (e.Code != AutoErrors.Folder && e.Code != AutoErrors.Cancelled)
        {
            return Missing(report);
        }
    }

    /// <summary>codes(1판): 어제 하루 보고서 2만 받아 웹 uisCodes로 묶음(코드 · 이름 · 총투여량)</summary>
    public static IReadOnlyList<CodeRow> Codes(IFstatDriver driver, RunFolder run, UisReader reader, string today, CancellationToken cancel, ProgressSink progress)
    {
        var date = Ymd.AddDays(today, -1);
        ErpUisFile file;
        try
        {
            file = Take(run, reader, driver.Export(2, date, run.Path, cancel), date);
        }
        catch (FstatException e)
        {
            throw new AgentException(Map(e.Code));
        }
        if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
        progress(1, 1, 2, driver.LastInputAt);
        if (file.Status != "read" || file.Read is not RxRead rx) throw new AgentException(Map(file.Code));
        return CodeRows(rx);
    }

    /// <summary>보고서 2 → 웹 uisCodes 묶음(코드 · 이름 · 총투여량만, 금액 · 글 없음)</summary>
    internal static List<CodeRow> CodeRows(RxRead rx) =>
        UisCodes.Of(new ErpUisRead[] { rx }).Select(r => new CodeRow { Code = r.Code, Name = r.Name ?? "", Qty = r.Qty }).ToList();
}
