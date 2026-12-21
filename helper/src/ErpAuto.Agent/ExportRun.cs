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

/// <summary>엑셀 바이트 → 그 기간의 코드 줄(진짜: UisErpRead.ReadCodes). 시험은 같은 프로세스에서 바꿔 넣는다</summary>
public delegate ErpUisFile SpanReader(byte[] bytes, string from, string to);

/// <summary>진행 알림: 끝난 수 · 모두 · 보고서 번호 · 우리가 넣은 마지막 입력 시각(번호 · 시각만, AC-17003.4)</summary>
public delegate void ProgressSink(int done, int total, int report, long inputAt);

/// <summary>codes 결과: 코드 줄과 그 날(yyyy-MM-dd)</summary>
public sealed class CodesRead
{
    public CodesRead(string date, IReadOnlyList<CodeRow> rows)
    {
        Date = date;
        Rows = rows;
    }

    public string Date { get; }
    public IReadOnlyList<CodeRow> Rows { get; }
}

/// <summary>codes-year 결과: 합친 코드 줄 · 기간 · 못 받은 기간과 까닭 · 한도를 넘어 뺀 수(AC-17015.9 · 10)</summary>
public sealed class YearRead
{
    public YearRead(string from, string to, IReadOnlyList<CodeRow> rows, IReadOnlyList<DaySpan> missing, string? code, int cut)
    {
        From = from;
        To = to;
        Rows = rows;
        Missing = missing;
        Code = code;
        Cut = cut;
    }

    public string From { get; }
    public string To { get; }
    public IReadOnlyList<CodeRow> Rows { get; }
    public IReadOnlyList<DaySpan> Missing { get; }
    public string? Code { get; }
    public int Cut { get; }
}

/// <summary>
/// export 한 회차(design.md 4 · 6절): 보고서 1 ~ 6을 받아 읽고 바로 지운다. 아래쪽 표(4 · 6)는 위쪽 표(3 · 5)의 수와
/// <see cref="TwoGridMatch"/>로 견줘 맞을 때만 받고, 아니면 운전기 줄 클릭(PickRow 0 ~ 4)으로 다시 받고, 끝내 안 맞으면 그 보고서를 빼고 missing(어림 없음, REQ-17022)
/// </summary>
public static class ExportRun
{
    public const int Total = 6;
    public const int Picks = 5;

    /// <summary>codes가 거슬러 보는 날 수(어제부터, AC-17015.2)</summary>
    public const int CodeDays = 3;

    /// <summary>
    /// 회차 전체를 멈출 번호(나머지는 그 보고서만 번호): 멈추기 · 로그인 · 의사랑 백업(30분 기다려도 안 끝남 — 다음 보고서가 또 30분 기다리지 않게, AC-17011.13) ·
    /// 받는 폴더 · 환자 엑셀이 남았을 수 있음(AC-17011.16 · 17012.6)
    /// </summary>
    internal static bool Fatal(string code) =>
        code == AutoErrors.Cancelled || code == AutoErrors.UisLogin || code == AutoErrors.UisBackup || code == AutoErrors.Folder || AutoErrors.MayRemain(code);

    /// <summary>운전기가 선 번호 + 단계 → 관 번호(정한 낱말 → 정한 번호만, 글 · 값 없음)</summary>
    internal static string CodeOf(FstatException e) => AutoErrors.StepAt(Map(e.Code), e.Step);

    /// <summary>다른 프로그램이 쓰기로 잡고 있던 파일이 HTML 꼴인데 표가 안 닫힘 = 덜 쓰인 파일(AC-17011.18)</summary>
    private static bool Cut(byte[] bytes)
    {
        var text = System.Text.Encoding.ASCII.GetString(bytes).Replace("\0", "");
        return text.IndexOf("<table", StringComparison.OrdinalIgnoreCase) >= 0 && text.IndexOf("</table", StringComparison.OrdinalIgnoreCase) < 0;
    }

    /// <summary>읽기 까닭 번호를 관 번호로: 알려진 번호는 그대로, 날짜 까닭은 WRONG-DAY, 나머지는 FORMAT</summary>
    internal static string Map(string? code)
    {
        if (AutoErrors.IsKnown(code)) return code!;
        if (code == "E-UIS-DATE" || code == "E-UIS-ONE-DAY" || code == "E-UIS-FUTURE") return AutoErrors.UisWrongDay;
        return AutoErrors.UisFormat;
    }

    /// <summary>
    /// rxRows: 보고서 2(기간별처방통계)를 읽은 바로 뒤 그 코드 줄(코드 · 이름 · 총투여량)을 받는다 — 뒤 보고서에서 회차 전체가 멈춰도
    /// (백업 · 로그인 · 멈추기) 실패 답에 싣게(AC-17015.2). rules · treats가 있으면 그 바로 뒤, 창이 그대로일 때 환자 줄을 읽어 뺄 수를 세고(REQ-17024),
    /// 보고서 4를 받은 뒤 신규 표시와 맞춰 치료별 신환 · 재진 수를 보고서 2에 붙인다(REQ-17025). 차트번호는 이 함수가 끝나면 없다
    /// </summary>
    public static IReadOnlyList<ExportFile> Run(IFstatDriver driver, RunFolder run, UisReader reader, string date, CancellationToken cancel, ProgressSink progress,
        Action<IReadOnlyList<CodeRow>>? rxRows = null, IReadOnlyList<RxRule>? rules = null, IReadOnlyList<RxGroup>? treats = null,
        Action<RxStep>? walked = null)
    {
        var files = new List<ExportFile>();
        var reads = new Dictionary<int, ErpUisRead>();
        rules ??= Array.Empty<RxRule>();
        treats ??= Array.Empty<RxGroup>();
        Func<IReadOnlyDictionary<long, bool>?, RxRead>? counted = null;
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
                    ? Lower(driver, run, reader, date, cancel, report.No, reads,
                        again => files[files.FindIndex(f => f.Report == report.No - 1)] = Read(report.No - 1, again))
                    : Upper(driver, run, reader, date, cancel, report.No, reads);
                if (report.No == 2 && reads.TryGetValue(2, out var two) && two is RxRead rx)
                {
                    rxRows?.Invoke(CodeRows(rx));
                    if (rules.Count > 0 || treats.Count > 0)
                    {
                        var slips = RxPatients.Slips(driver, run, date, rx.Lines, RxRules.Needed(rx.Lines, rules), RxTreats.Needed(rx.Lines, treats, rules), cancel, step: walked);
                        var excluded = rules.Count > 0 ? RxRules.Count(rx.Lines, rules, slips) : null;
                        if (treats.Count > 0)
                            counted = visits =>
                            {
                                var (counts, shots) = RxTreats.Count(rx.Lines, treats, rules, slips, visits);
                                return rx.With(excluded, counts, shots);
                            };
                        file = Read(2, counted == null ? rx.With(excluded) : counted(null)); // 보고서 4를 못 받으면 이대로(신환은 못 알아냄)
                    }
                }
                if (report.No == 4)
                {
                    if (counted != null && reads.TryGetValue(4, out var four) && four is VisitPatientsRead people)
                        files[files.FindIndex(f => f.Report == 2)] = Read(2, counted(people.Charts));
                    // 두 표의 차트번호는 여기까지다(AC-17025.7)
                    counted = null;
                    reads.Remove(4);
                }
                files.Add(file);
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

    private static ErpUisFile Take(RunFolder run, UisReader reader, string path, string date) => reader(Bytes(run, path), date);

    /// <summary>받은 파일을 읽고 바로 지운다. 덜 쓰인 파일이면 FORMAT</summary>
    internal static byte[] Bytes(RunFolder run, string path)
    {
        var bytes = run.ReadAndDelete(path);
        if (run.Shared && Cut(bytes)) throw new AgentException(AutoErrors.UisFormat);
        return bytes;
    }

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
            var code = CodeOf(e);
            if (Fatal(code)) throw new AgentException(code);
            run.Sweep();
            return Coded(report, code);
        }
        catch (AgentException e) when (!Fatal(e.Code))
        {
            return Coded(report, Map(e.Code));
        }
    }

    private static ErpUisRead? Matched(int report, ErpUisRead top, ErpUisFile file, string date)
    {
        if (file.Status != "read" || file.Read == null) return null;
        return report == 4 ? (TwoGridMatch.Visits(top, file.Read, date) ? file.Read : null) : TwoGridMatch.RsvFit(top, file.Read, date);
    }

    /// <summary>검색하지 않고 다시 받은 위쪽 표(AC-17022.10). 못 받았거나 견줄 두 수가 없으면 null(처음 것을 그대로 쓴다). 회차를 멈추는 번호만 던진다</summary>
    private static ErpUisRead? TopAgain(IFstatDriver driver, RunFolder run, UisReader reader, string date, CancellationToken cancel, int report)
    {
        string code;
        try
        {
            var file = Take(run, reader, driver.Again(report, run.Path, cancel), date);
            var whole = file.Read is VisitsRead v ? v.People != null && v.Fresh != null : file.Read is RsvRead r && r.Total != null && r.Visited != null;
            return file.Status == "read" && whole ? file.Read : null;
        }
        catch (FstatException e) { code = CodeOf(e); }
        catch (AgentException e) { code = e.Code; }
        if (Fatal(code)) throw new AgentException(code);
        run.Sweep();
        return null;
    }

    /// <summary>누를 줄 수(AC-17022.8): 위쪽 표에 있는 줄까지만, 많아야 다섯. 모르면 다섯</summary>
    private static int PicksOf(ErpUisRead top) => Math.Min(Picks, (top as VisitsRead)?.Lines ?? (top as RsvRead)?.Lines ?? Picks);

    /// <summary>아래쪽 표: 그대로 받아 견줌 → 아니면 위쪽 표를 검색 없이 한 번 더 받아 견줌(AC-17022.10) → 아니면 줄 클릭 다섯 번까지(받은 파일은 맞든 안 맞든 읽은 바로 뒤 지움, AC-17022.6) → 끝내 안 맞으면 missing(AC-17022.3)</summary>
    private static ExportFile Lower(IFstatDriver driver, RunFolder run, UisReader reader, string date, CancellationToken cancel, int report, Dictionary<int, ErpUisRead> reads, Action<ErpUisRead> changed)
    {
        if (!reads.TryGetValue(report - 1, out var top)) return Missing(report);
        try
        {
            var first = Take(run, reader, driver.Export(report, date, run.Path, cancel), date);
            var hit = Matched(report, top, first, date);
            if (hit == null)
            {
                // 보고서마다 검색을 새로 하므로 진료 중이면 그 사이 숫자가 바뀐다 → 이 검색의 위쪽 표로 바꿔 견준다
                if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
                if (TopAgain(driver, run, reader, date, cancel, report - 1) is ErpUisRead again && again.Kind == top.Kind)
                {
                    top = again;
                    changed(top);
                    hit = Matched(report, top, first, date);
                }
            }
            for (var row = 0; hit == null && row < PicksOf(top); row++)
            {
                if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
                var path = driver.PickRow(report, row, run.Path, cancel);
                if (path == null) break;
                hit = Matched(report, top, Take(run, reader, path, date), date);
            }
            if (hit == null) return Missing(report);
            reads[report] = hit;
            return Read(report, hit);
        }
        catch (FstatException e)
        {
            var code = CodeOf(e);
            if (Fatal(code)) throw new AgentException(code);
            run.Sweep();
            return Coded(report, code); // 그 칸만 비고 기록에 번호가 남는다(AC-17011.16)
        }
        catch (AgentException e) when (!Fatal(e.Code))
        {
            return Coded(report, Map(e.Code));
        }
    }

    /// <summary>
    /// codes(1판, AC-17015.2): 어제부터 사흘 전까지 하루씩 거슬러 처방 줄이 있는 첫 날의 보고서 2만 받아 웹 uisCodes로 묶음(코드 · 이름 · 총투여량).
    /// 쉬는 날은 줄이 없거나 저장 창이 안 뜰 수 있어 하루 더 거슬러 간다. 셋 다 못 받으면 첫 번호, 셋 다 처방이 없으면 `E-AUTO-NO-VALUES`
    /// </summary>
    public static CodesRead Codes(IFstatDriver driver, RunFolder run, UisReader reader, string today, CancellationToken cancel, ProgressSink progress)
    {
        string? first = null;
        for (var back = 1; back <= CodeDays; back++)
        {
            if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
            var date = Ymd.AddDays(today, -back);
            string code;
            try
            {
                var file = Take(run, reader, driver.Export(2, date, run.Path, cancel), date);
                if (file.Status == "read" && file.Read is RxRead rx)
                {
                    if (rx.Rows.Count == 0) continue;
                    if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
                    progress(1, 1, 2, driver.LastInputAt);
                    return new CodesRead(date, CodeRows(rx));
                }
                code = Map(file.Code);
            }
            catch (FstatException e) { code = CodeOf(e); }
            catch (AgentException e) { code = Map(e.Code); }
            if (Fatal(code)) throw new AgentException(code);
            run.Sweep();
            first ??= code;
        }
        throw new AgentException(first ?? AutoErrors.NoValues);
    }

    /// <summary>codes-year의 기간(어제까지) · 한 번에 받을 때 한도 · 나눠 받을 때 한도와 시작 전 기다림(AC-17015.9)</summary>
    public const int YearDays = 365;
    private const int Quarters = 4;
    private const int QuarterDays = 91;
    private static readonly TimeSpan YearLimit = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan QuarterLimit = TimeSpan.FromMinutes(3);
    private static readonly TimeSpan QuarterSettle = TimeSpan.FromMinutes(5);

    /// <summary>
    /// codes-year: 보고서 2를 어제까지 고른 날수로 받는다. 365일이면 한 번에 받고, 못 받으면 새것부터 3개월씩 네 번 받아 합친다. 못 받은 석 달은 끝에 한 번씩 더.
    /// 회차 전체를 멈추는 번호(<see cref="Fatal"/>)면 받은 것도 버리고 바로 멈춘다. 앞 검색 · 모르는 창이 끝내 안 끝나면(단계 busy) 남은 것은 하지 않는다
    /// </summary>
    public static YearRead Year(IFstatDriver driver, RunFolder run, SpanReader reader, string today, int days, CancellationToken cancel, ProgressSink progress)
    {
        var to = Ymd.AddDays(today, -1);
        var from = Ymd.AddDays(today, -days);
        string? last = null;
        var stuck = false;

        RxRead? One(DaySpan span, TimeSpan limit, TimeSpan settle)
        {
            if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
            string code;
            try
            {
                var file = Take(run, (bytes, _) => reader(bytes, span.From, span.To), driver.ExportSpan(span.From, span.To, run.Path, limit, settle, cancel), span.To);
                if (file.Status == "read" && file.Read is RxRead rx) return rx;
                code = Map(file.Code);
            }
            catch (FstatException e)
            {
                code = CodeOf(e);
                stuck = settle > TimeSpan.Zero && e.Step == FstatDriver.Busy;
            }
            catch (AgentException e) { code = Map(e.Code); }
            if (Fatal(code)) throw new AgentException(code);
            run.Sweep();
            last = code;
            return null;
        }

        progress(0, 1, 2, driver.LastInputAt);
        var asked = new DaySpan(from, to);
        var whole = One(asked, days == YearDays ? YearLimit : QuarterLimit, TimeSpan.Zero);
        // 30일 · 3개월은 나누지 않고, 앞 검색이 끝나기를 기다려 한 번 더(AC-17015.15)
        if (whole == null && days != YearDays) whole = One(asked, QuarterLimit, QuarterSettle) ?? throw new AgentException(last ?? AutoErrors.Agent);
        if (whole != null)
        {
            if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
            progress(1, 1, 2, driver.LastInputAt);
            return Merge(new[] { whole }, new DaySpan[0], null);
        }

        progress(0, Quarters, 2, driver.LastInputAt);
        var reads = new List<RxRead>();
        var missing = new List<DaySpan>();
        var end = to;
        for (var i = 0; i < Quarters; i++)
        {
            var span = new DaySpan(i == Quarters - 1 ? from : Ymd.AddDays(end, 1 - QuarterDays), end);
            end = Ymd.AddDays(span.From, -1);
            var read = stuck ? null : One(span, QuarterLimit, QuarterSettle);
            if (read == null) missing.Add(span);
            else reads.Add(read);
            progress(i + 1, Quarters, 2, driver.LastInputAt);
        }
        // 빠진 석 달이 없게 한 번씩 더(2026-12-21 사용자 "다 불러와지는게 중요한거야")
        foreach (var span in missing.ToArray())
        {
            if (stuck) break;
            if (One(span, QuarterLimit, QuarterSettle) is not RxRead again) continue;
            reads.Add(again);
            missing.Remove(span);
        }
        if (cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
        return Merge(reads, missing, missing.Count == 0 ? null : last);

        YearRead Merge(IReadOnlyList<RxRead> parts, IReadOnlyList<DaySpan> lost, string? code)
        {
            var rows = UisCodes.All(parts, out var cut).Select(r => new CodeRow { Code = r.Code, Name = r.Name ?? "", Qty = r.Qty, Amount = r.Amount }).ToList();
            if (rows.Count == 0) throw new AgentException(code ?? AutoErrors.NoValues);
            return new YearRead(from, to, rows, lost.ToArray(), code, cut);
        }
    }

    /// <summary>보고서 2 → 웹 uisCodes 묶음(코드 · 이름 · 총투여량 · 총액만, 글 없음)</summary>
    internal static List<CodeRow> CodeRows(RxRead rx) =>
        UisCodes.Of(new ErpUisRead[] { rx }).Select(r => new CodeRow { Code = r.Code, Name = r.Name ?? "", Qty = r.Qty, Amount = r.Amount }).ToList();
}
