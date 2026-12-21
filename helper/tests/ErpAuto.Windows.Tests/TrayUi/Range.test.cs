using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Ui;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayUi;

/// <summary>기간 채우기 화면(spec erp-auto TASK-14, REQ-17023). 글은 승인 시안 docs/mockups/erp-auto/range.html 그대로. 값은 모두 지어낸 것</summary>
public class RangeUiTests
{
    private static readonly Color Red = ColorTranslator.FromHtml("#C2410C");
    private static readonly Color Muted = ColorTranslator.FromHtml("#6B7280");
    private static readonly Color Green = ColorTranslator.FromHtml("#15803D");
    private static readonly Color Yellow = ColorTranslator.FromHtml("#B45309");

    private static SettingsForm Form()
    {
        var f = new SettingsForm { Clock = () => TrayUiTests.At };
        f.Render(TrayUiTests.Sample());
        return f;
    }

    private static RangeView Range(int k = 6, int n = 18) => new()
    {
        Start = "2026-12-01",
        End = "2026-12-18",
        K = k,
        N = n,
        Filled = 4,
        Failed = new[] { new RangeFail { Day = "2026-12-05", Code = "E-AUTO-UIS-SCREEN-COND-DATE" } },
    };

    [Fact]
    public void AC_17023_1_지금_채우기_묶음_맨_위에_채울_날_하루_기간_처음은_하루()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            Assert.False(f.RangeOn);
            var texts = f.AllTexts();
            foreach (var t in new[] { "채울 날", "하루", "기간", "날짜", "지금 채우기", "ERP에 이미 적어 둔 날도 새 숫자로 덮어써요.", "기간 채우기 시작", "~" })
                Assert.Contains(t, texts);
            Assert.Contains(texts, t => t.Contains("오래된 날부터 하루씩 차례로 의사랑 엑셀을 받아 ERP에 채우고 저장해요. 하루에 3~5분쯤 걸리고, 그동안 의사랑 통계 화면이 저절로 움직여요."));
            Assert.Contains(texts, t => t.Contains("한 번에 31일까지, 오늘까지만 고를 수 있어요. 하루가 못 되면 그날은 기록에 남기고 다음 날로 넘어가요. ERP에 이미 적어 둔 날도 새 숫자로 덮어써요."));
            Assert.Contains(texts, t => t.Contains("오래 걸리니 PC를 안 쓰는 때(점심 · 진료 뒤)에 눌러 주세요."));
            f.PickRange(true);
            Assert.True(f.RangeOn);
            // 고른 것은 설정에 두지 않는다: 창을 다시 열면(숨긴 창에 다시 그림) 하루
            f.Render(TrayUiTests.Sample());
            Assert.False(f.RangeOn);
            var got = new List<UiCommand>();
            f.Command += got.Add;
            f.ClickSave();
            Assert.DoesNotContain("range", SettingsFile.ToJson(got.Single().Settings!));
        });
        Assert.Equal(new[] { "하루", "기간" }, new[] { Texts.OneDay, Texts.RangeWord });
    }

    [Fact]
    public void AC_17023_2_처음은_이달_1일부터_어제까지_어기면_빨강_글과_단추_꺼짐()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            f.PickRange(true);
            Assert.Equal("2026-12-01", f.RangeStart);
            Assert.Equal("2026-12-18", f.RangeEnd);
            Assert.Equal("18일 · 약 1시간 10분", f.RangeInfo);
            Assert.Equal(Muted, f.RangeInfoColor);
            Assert.True(f.RangeStartEnabled);
            var got = new List<UiCommand>();
            f.Command += got.Add;
            f.ClickRangeStart();
            Assert.Equal(UiCommandKind.FillRange, got.Single().Kind);
            Assert.Equal("2026-12-01", got.Single().Day);
            Assert.Equal("2026-12-18", got.Single().End);

            // 시작이 끝보다 뒤 · 31일 넘음
            f.PickRange("2026-12-10", "2026-12-09");
            Assert.Equal("고를 수 없는 기간이에요 (31일까지 · 오늘까지 · 62일 전부터)", f.RangeInfo);
            Assert.Equal(Red, f.RangeInfoColor);
            Assert.False(f.RangeStartEnabled);
            f.ClickRangeStart();
            Assert.Single(got);
            f.PickRange("2026-11-01", "2026-12-02");
            Assert.False(f.RangeStartEnabled);
            f.PickRange("2026-11-02", "2026-12-02");
            Assert.Equal("31일 · 약 2시간", f.RangeInfo);
            Assert.True(f.RangeStartEnabled);
            f.PickRange("2026-12-19", "2026-12-19");
            Assert.Equal("1일 · 약 4분", f.RangeInfo);
        });
        Assert.Equal("약 4분", Texts.RangeTime(1));
        Assert.Equal("약 8분", Texts.RangeTime(2));
        Assert.Equal("약 10분", Texts.RangeTime(3));
        Assert.Equal("약 20분", Texts.RangeTime(4));
        Assert.Equal("약 50분", Texts.RangeTime(13));
        Assert.Equal("약 1시간", Texts.RangeTime(15));
        Assert.Equal("약 1시간 10분", Texts.RangeTime(18));
        Assert.Equal("약 2시간", Texts.RangeTime(31));
        Assert.Equal("1일 · 약 4분", Texts.RangeInfo(1));
        Assert.Equal("18일 · 약 1시간 50분", Texts.RangeInfo(18, 20));
        Assert.EndsWith("약 1시간 20분 남음.", Texts.RangeRunHelp(new RunView { ByPerson = true, Codes = 20 }, Range(6, 18)));
    }

    [Fact]
    public void AC_17023_2_처음_값은_1일에_열면_지난달_한_달()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = new SettingsForm { Clock = () => new DateTimeOffset(2026, 12, 1, 9, 0, 0, TimeSpan.FromHours(9)) };
            f.Render(TrayUiTests.Sample());
            f.PickRange(true);
            Assert.Equal("2026-11-01", f.RangeStart);
            Assert.Equal("2026-11-30", f.RangeEnd);
            Assert.Equal("30일 · 약 2시간", f.RangeInfo);
        });
    }

    [Fact]
    public void AC_17023_3_도는_중이면_지금_채우기_기간_채우기_시작_코드_다시_받기가_꺼진다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            f.PickRange(true);
            Assert.True(f.RefreshEnabled);
            var st = TrayUiTests.Sample();
            st.Phase = TrayPhase.Running;
            st.Run = new RunView { Day = "2026-12-06", ByPerson = true, How = RunHow.Range };
            st.Range = Range();
            f.Render(st);
            Assert.False(f.FillNowEnabled);
            Assert.False(f.RangeStartEnabled);
            Assert.False(f.RefreshEnabled);
            Assert.False(f.AllCodesEnabled);
            Assert.False(f.LoadCodesEnabled);
            var got = new List<UiCommand>();
            f.Command += got.Add;
            f.ClickRangeStart();
            f.ClickFillNow();
            Assert.Empty(got);
        });
    }

    [Fact]
    public void AC_17023_4_기간_채우는_중_알림_첫_줄_단계_도움_줄()
    {
        var run = new RunView { Day = "2026-12-06", Step = RunStep.Export, ReportsDone = 3, ByPerson = true, How = RunHow.Range };
        var r = Range();
        Assert.Equal("ERP 자동 마감 · 기간 채우는 중 (12/01 ~ 12/18)", Texts.RangeRunHead(r));
        Assert.Equal("날 6/18 · 12/06 (일)", Texts.RangeDayLine(r, run.Day));
        Assert.Equal("채움 4 · 못 함 1", Texts.RangeCounts(r));
        Assert.Equal("직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 다만 쉬지 않고 쓰면 못 채우는 칸이 생겨요. 의사랑 통계 화면은 만지지 마세요. 약 50분 남음.", Texts.RangeRunHelp(run, r));
        // 진행 막대는 기간 전체: 앞 다섯 날 + 그날 38%
        Assert.Equal(30, Texts.RangeProgress(run, r));
        Assert.Equal(99, Texts.RangeProgress(new RunView { Step = RunStep.Fill }, Range(18, 18)));
        run.Step = RunStep.Fill;
        run.StopAsked = true;
        Assert.Equal("ERP에 채우는 중이에요. 이 단계가 끝나면 멈춰요.", Texts.RangeRunHelp(run, r));
        Assert.Equal("직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 다만 쉬지 않고 쓰면 못 채우는 칸이 생겨요. 의사랑 통계 화면은 만지지 마세요. 약 4분 남음.",
            Texts.RangeRunHelp(new RunView { ByPerson = true, How = RunHow.Range }, Range(18, 18)));
        TrayUiTests.Sta(() =>
        {
            using var t = new ToastForm();
            var st = TrayUiTests.Sample();
            st.Phase = TrayPhase.Running;
            st.Run = new RunView { Day = "2026-12-06", ReportsDone = 3, ByPerson = true, How = RunHow.Range };
            st.Range = Range();
            var got = new List<UiCommand>();
            t.Command += got.Add;
            t.Render(st);
            Assert.Equal("ERP 자동 마감 · 기간 채우는 중 (12/01 ~ 12/18)", t.Head);
            var texts = t.AllTexts();
            foreach (var s in new[] { "날 6/18 · 12/06 (일)", "채움 4 · 못 함 1", "의사랑 엑셀 받기 4/6", "내원일별환자현황 아래쪽 표", "마감 숫자 계산", "ERP에 채우기" })
                Assert.Contains(s, texts);
            Assert.Equal("직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 다만 쉬지 않고 쓰면 못 채우는 칸이 생겨요. 의사랑 통계 화면은 만지지 마세요. 약 50분 남음.", t.Body);
            Assert.Equal(new[] { "멈추기" }, t.Buttons);
            t.Press("멈추기");
            Assert.Equal(UiCommandKind.Stop, got.Single().Kind);

            // 기간이 아닌 회차는 그대로(앞 기간 것이 남아 있어도)
            st.Run = new RunView { Day = "2026-12-19", ReportsDone = 3, MinutesLeft = 3 };
            t.Render(st);
            Assert.Equal("ERP 자동 마감 · 12/19 채우는 중", t.Head);
            Assert.DoesNotContain("채움 4 · 못 함 1", t.AllTexts());
        });
    }

    [Fact]
    public void AC_17023_5_기간_끝_알림_머리_본문_단추_저절로_닫히지_않음()
    {
        TrayUiTests.Sta(() =>
        {
            using var t = new ToastForm();
            var st = TrayUiTests.Sample();
            st.Phase = TrayPhase.RangeDone;
            st.Range = new RangeView
            {
                Start = "2026-12-01", End = "2026-12-18", K = 18, N = 18, Filled = 16, Finished = true,
                Failed = new[]
                {
                    new RangeFail { Day = "2026-12-05", Code = "E-AUTO-UIS-SCREEN-COND-DATE" },
                    new RangeFail { Day = "2026-12-07", Code = AutoErrors.ErpTodayOnly },
                },
            };
            var got = new List<UiCommand>();
            t.Command += got.Add;
            t.Render(st);
            Assert.Equal("기간 채우기를 마쳤어요 (12/01 ~ 12/18)", t.Head);
            Assert.Equal(Yellow, t.DotColor);
            var texts = t.AllTexts();
            foreach (var s in new[] { "채움 16일", "못 함 2일", "12/05 (토)", "의사랑 통계 화면이 달라 누르지 않았어요(날짜 칸)", "12/07 (월)", AutoErrors.Past(AutoErrors.ErpTodayOnly),
                "받은 엑셀은 모두 지웠어요. 직접 넣을 칸은 날마다 1개씩 남아요(주사1회환자)." })
                Assert.Contains(s, texts);
            Assert.DoesNotContain(texts, x => x.StartsWith("건너뜀", StringComparison.Ordinal) || x.StartsWith("남은", StringComparison.Ordinal));
            Assert.Equal(new[] { "기록 보기", "못 한 날 다시", "ERP 열기" }, t.Buttons);
            Assert.False(t.AutoClose);
            t.Press("못 한 날 다시");
            Assert.Equal(UiCommandKind.RetryRange, got.Single().Kind);
            Assert.Equal(new[] { "2026-12-05", "2026-12-07" }, got.Single().Days);

            // 다 채움: 초록 점, [못 한 날 다시] 없음, 건너뜀은 있을 때만
            st.Range = new RangeView { Start = "2026-12-01", End = "2026-12-03", K = 3, N = 3, Filled = 2, Skipped = 1, Finished = true };
            t.Render(st);
            Assert.Equal(Green, t.DotColor);
            Assert.Contains("건너뜀 1일", t.AllTexts());
            Assert.DoesNotContain(t.AllTexts(), x => x.StartsWith("못 함", StringComparison.Ordinal));
            Assert.Equal(new[] { "기록 보기", "ERP 열기" }, t.Buttons);
            Assert.False(t.AutoClose);

            // 못 한 날 다섯 줄까지 + 외 n일, 안 한 날
            st.Range = new RangeView
            {
                Start = "2026-12-01", End = "2026-12-10", K = 7, N = 10, Filled = 0, Finished = true,
                Failed = Enumerable.Range(1, 7).Select(d => new RangeFail { Day = $"2026-12-{d:00}", Code = AutoErrors.UisLogin }).ToArray(),
                NotRun = new[] { "2026-12-08", "2026-12-09", "2026-12-10" },
            };
            t.Render(st);
            texts = t.AllTexts();
            Assert.Equal(Yellow, t.DotColor);
            Assert.Contains("못 함 7일", texts);
            Assert.Contains("12/05 (토)", texts);
            Assert.DoesNotContain("12/06 (일)", texts);
            Assert.Contains("외 2일", texts);
            Assert.Contains("남은 3일은 하지 않았어요.", texts);
            Assert.Equal(new[] { "기록 보기", "못 한 날 다시", "ERP 열기" }, t.Buttons);
        });
        Assert.Equal("남은 3일은 하지 않았어요.", Texts.RangeNotRun(3));
        Assert.Equal("못 한 날 다시", Texts.RetryRange);
    }

    private static LogLine Line(string day, DateTimeOffset at, string status, int k, int n = 18, int cells = 46, int notPut = 1, LogStep step = LogStep.Done, int report = 0) =>
        new() { Run = 4, Day = day, At = at, Step = step, Report = report, Status = status, How = RunHow.Range, RangeK = k, RangeN = n, Try = 1, Cells = cells, Files = 6, NotPut = notPut };

    [Fact]
    public void AC_17023_6_기록_탭은_기간_줄을_날마다_한_줄로_그린다()
    {
        var at = new DateTimeOffset(2026, 12, 19, 15, 2, 0, TimeSpan.FromHours(9));
        var rows = Texts.LogRows(new[]
        {
            Line("2026-12-01", at, "done", 1),
            Line("2026-12-05", at.AddMinutes(16), "E-AUTO-UIS-SCREEN-COND-DATE", 5, cells: 0),
            Line("2026-12-06", at.AddMinutes(18), AutoErrors.UisScreen, 6, step: LogStep.Export, report: 5),
            Line("2026-12-06", at.AddMinutes(20), "skipped", 6, cells: 0),
            Line("2026-12-16", at.AddMinutes(62), "done", 16, cells: 45, notPut: 4),
            Line("2026-12-18", at.AddMinutes(70), "done", 18),
        });
        Assert.Equal(5, rows.Count);
        Assert.Equal("12/18 (금)", rows[0].Day);
        Assert.Equal("12/19 16:12", rows[0].When);
        Assert.Equal("기간 채우기 (18/18)", rows[0].How);
        Assert.Equal("채움 · 칸 46개", rows[0].Result.Text);
        Assert.Equal(Tone.Ok, rows[0].Result.Tone);
        Assert.Equal("엑셀 6개 받음 · 읽은 뒤 지움", rows[0].Detail);
        Assert.Equal("12/16 (수)", rows[1].Day);
        Assert.Equal("채움 · 칸 45개", rows[1].Result.Text);
        Assert.Equal("직접 넣을 칸 4개 남음", rows[1].Detail);
        Assert.Equal("건너뜀", rows[2].Result.Text);
        Assert.Equal("ERP에서 확정된 날이라 건너뜀", rows[2].Detail);
        Assert.Equal("12/05 (토)", rows[3].Day);
        Assert.Equal("기간 채우기 (5/18)", rows[3].How);
        Assert.Equal("못 함", rows[3].Result.Text);
        Assert.Equal(Tone.Bad, rows[3].Result.Tone);
        Assert.Equal("의사랑 통계 화면이 달라 누르지 않았어요(날짜 칸)", rows[3].Detail);
        Assert.True(rows[3].CanRetry);
        Assert.Equal("2026-12-05", rows[3].RetryDay);
        Assert.Equal("12/01 (화)", rows[4].Day);
        Assert.Equal("기간 채우기 (1/18)", rows[4].How);
        // 저절로 · 지금 채우기 줄은 회차마다 한 줄 그대로
        var auto = Texts.LogRows(new[]
        {
            new LogLine { Run = 1, Day = "2026-12-18", At = at, Step = LogStep.Export, Report = 5, Status = AutoErrors.UisScreen, How = RunHow.Auto },
            new LogLine { Run = 1, Day = "2026-12-18", At = at.AddMinutes(1), Step = LogStep.Done, Status = "done", How = RunHow.Auto, Try = 1, Cells = 40, Files = 4 },
            new LogLine { Run = 2, Day = "2026-12-13", At = at.AddMinutes(2), Step = LogStep.Done, Status = "done", How = RunHow.Now, Try = 1, Cells = 44, NotPut = 3 },
        });
        Assert.Equal(2, auto.Count);
        Assert.Equal("직접 넣을 칸 3개 남음", auto[0].Detail);
    }
}
