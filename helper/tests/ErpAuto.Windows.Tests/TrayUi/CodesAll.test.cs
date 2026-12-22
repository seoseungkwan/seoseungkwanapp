using System;
using System.Collections.Generic;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Ui;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayUi;

/// <summary>[의사랑 코드 전부 가져오기] · [엑셀에서 불러오기] 화면(AC-17015.1 · 9 ~ 15, 시안 codes-all.html · codes-rules.html ①, 승인 2026-12-21)</summary>
public class CodesAllUiTests
{
    private static readonly DaySpan Lost = new("2026-03-23", "2026-06-21");

    private static SettingsForm Form(Action<TrayState>? set = null)
    {
        var f = new SettingsForm { Clock = () => TrayUiTests.At };
        var s = TrayUiTests.Sample();
        set?.Invoke(s);
        f.Render(s);
        return f;
    }

    [Fact]
    public void AC_17015_1_단추_셋과_도움_글_두_줄()
    {
        Assert.Equal("전부 가져오기: 고른 기간의 기간별처방통계 위쪽 표만 받아요. 환자 표는 받지 않아요.\n"
            + "어느 쪽이든 이미 골라 둔 코드는 그대로예요. 목록에 없는 코드는 [고르기]에서 직접 적어 넣을 수 있어요.", Texts.CodesHelp);
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            Assert.Equal(Texts.CodesHelp, f.CodesHelpText);
            Assert.Null(f.CodesNoteText);
            Assert.False(f.CodesSpill); // 코드 표에 가로 밀림 막대가 없다
            Assert.True(f.AllCodesEnabled && f.LoadCodesEnabled && f.RefreshEnabled);
            Assert.False(f.CodesStopVisible);
        });
        Assert.Equal("의사랑 코드 목록 1,284개", Texts.CodesTop(1284));
    }

    [Fact]
    public void AC_17015_9_전부_가져오기를_누르면_AllCodes()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            var got = new List<UiCommand>();
            f.Command += got.Add;
            f.ClickAllCodes();
            Assert.Equal((UiCommandKind.AllCodes, 365), (Assert.Single(got).Kind, got[0].Span));
        });
    }

    [Fact]
    public void AC_17015_15_기간을_고르면_그_날수로_받는다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            Assert.Equal(new[] { "최근 30일", "최근 3개월", "최근 1년" }, f.CodeSpans);
            Assert.Equal("최근 1년", f.CodeSpan);
            var got = new List<UiCommand>();
            f.Command += got.Add;
            foreach (var name in f.CodeSpans)
            {
                f.PickCodeSpan(name);
                f.ClickAllCodes();
            }
            Assert.Equal(new[] { 30, 91, 365 }, got.Select(c => c.Span));
            f.PickCodeSpan("최근 30일");
            f.Render(TrayUiTests.Sample()); // 다시 그려도 고른 기간은 그대로
            Assert.Equal("최근 30일", f.CodeSpan);
        });
    }

    [Fact]
    public void AC_17015_11_고른_엑셀을_LoadCodes로_준다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form();
            var got = new List<UiCommand>();
            f.Command += got.Add;
            f.LoadCodes(@"C:\a\b.xls");
            var c = Assert.Single(got);
            Assert.Equal((UiCommandKind.LoadCodes, @"C:\a\b.xls"), (c.Kind, c.File));
        });
    }

    [Fact]
    public void AC_17015_12_받는_중에는_단추가_꺼지고_알림_줄과_멈추기()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(s => s.CodesRun = new CodesRunView { StartedAt = TrayUiTests.At.AddSeconds(-130), Total = 1 });
            Assert.Equal("최근 1년을 한 번에 받는 중이에요. 2분째예요.", f.CodesNoteText);
            Assert.Null(f.CodesHelpText);
            Assert.False(f.AllCodesEnabled || f.CodeSpanEnabled || f.LoadCodesEnabled || f.RefreshEnabled || f.FillNowEnabled || f.RangeStartEnabled);
            Assert.True(f.CodesStopVisible);
            var got = new List<UiCommand>();
            f.Command += got.Add;
            f.ClickAllCodes();
            f.ClickFillNow();
            Assert.Empty(got);
            f.ClickCodesStop();
            Assert.Equal(UiCommandKind.Stop, Assert.Single(got).Kind);
        });
    }

    [Theory]
    [InlineData(1, 0, 130, "최근 30일을 한 번에 받는 중이에요. 2분째예요.", 30)]
    [InlineData(1, 0, 130, "최근 3개월을 한 번에 받는 중이에요. 2분째예요.", 91)]
    [InlineData(1, 0, 59, "최근 1년을 한 번에 받는 중이에요.")]
    [InlineData(1, 0, 60, "최근 1년을 한 번에 받는 중이에요. 1분째예요.")]
    [InlineData(4, 0, 400, "1년을 한 번에 못 받아 3개월씩 나눠 받는 중이에요 (1/4)")]
    [InlineData(4, 1, 400, "1년을 한 번에 못 받아 3개월씩 나눠 받는 중이에요 (2/4)")]
    [InlineData(4, 4, 400, "1년을 한 번에 못 받아 3개월씩 나눠 받는 중이에요 (4/4)")]
    public void AC_17015_12_받는_중_글(int total, int done, int seconds, string text, int days = 365) =>
        Assert.Equal(text, Texts.CodesRunning(new CodesRunView { StartedAt = TrayUiTests.At.AddSeconds(-seconds), Done = done, Total = total, Days = days }, TrayUiTests.At));

    public static IEnumerable<object[]> Notes() => new[]
    {
        new object[] { new CodesNote { Count = 1284, Added = 872 }, "코드 1,284개가 목록에 있어요. 872개가 새로 들어왔어요.", Tone.Ok },
        new object[] { new CodesNote { Count = 1284 }, "코드 1,284개가 목록에 있어요. 새로 들어온 코드는 없어요.", Tone.Ok },
        new object[] { new CodesNote { Count = 5200, Added = 9, Cut = 3 }, "코드 5,200개가 목록에 있어요. 9개가 새로 들어왔어요. 코드가 너무 많아 3개는 뺐어요.", Tone.Ok },
        new object[] { new CodesNote { Kind = CodesNoteKind.Part, Missing = new[] { Lost } }, "4번 가운데 3번만 받았어요. 받은 코드는 목록에 넣었어요. 못 받은 때: 2026-03-23 ~ 2026-06-21", Tone.Warn },
        new object[] { new CodesNote { Kind = CodesNoteKind.Part, Missing = new[] { Lost, new DaySpan("2025-12-21", "2026-03-22") } }, "4번 가운데 2번만 받았어요. 받은 코드는 목록에 넣었어요. 못 받은 때: 2026-03-23 ~ 2026-06-21, 2025-12-21 ~ 2026-03-22", Tone.Warn },
        new object[] { new CodesNote { Kind = CodesNoteKind.Fail, Code = AutoErrors.UisDateSet }, "못 받았어요: 날짜 못 넣음 (E-AUTO-UIS-DATE-SET). 목록은 그대로예요.", Tone.Bad },
        new object[] { new CodesNote { Kind = CodesNoteKind.Fail, Code = AutoErrors.NoValues, Days = 30 }, "최근 30일 처방이 없어 받은 코드가 없어요. 목록은 그대로예요.", Tone.Bad },
        new object[] { new CodesNote { Kind = CodesNoteKind.Fail, Code = AutoErrors.Cancelled }, "멈췄어요. 목록은 그대로예요.", Tone.Bad },
        new object[] { new CodesNote { Kind = CodesNoteKind.NotRx }, "기간별처방통계 엑셀이 아니에요. 목록은 그대로예요.", Tone.Bad },
        new object[] { new CodesNote { Kind = CodesNoteKind.Unreadable }, "엑셀을 읽지 못했어요. 목록은 그대로예요.", Tone.Bad },
        new object[] { new CodesNote { Kind = CodesNoteKind.Empty }, "엑셀에 처방 코드가 없어요. 목록은 그대로예요.", Tone.Bad },
    };

    [Theory]
    [MemberData(nameof(Notes))]
    public void AC_17015_13_끝_알림_글(CodesNote note, string text, Tone tone)
    {
        var line = Texts.CodesNoteLine(note);
        Assert.Equal((text, tone), (line.Text, line.Tone));
    }

    [Fact]
    public void AC_17015_13_끝나면_알림_줄이_도움_글_자리에_보이고_단추가_다시_켜진다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(s => { s.CodesDays = 365; s.CodesNote = new CodesNote { Count = 1284, Added = 872 }; });
            Assert.Equal("코드 1,284개가 목록에 있어요. 872개가 새로 들어왔어요.", f.CodesNoteText);
            Assert.Null(f.CodesHelpText);
            Assert.False(f.CodesStopVisible);
            Assert.True(f.AllCodesEnabled);
            Assert.Contains("(12/19 최근 1년 받음)", f.AllTexts());
        });
        Assert.Equal("(12/21 받음)", Texts.CodesAt("2026-12-21", 0));
        Assert.Equal("(12/21 최근 30일 받음)", Texts.CodesAt("2026-12-21", 30));
        Assert.Equal("(아직 안 받음)", Texts.CodesAt(null, 0));
    }

    [Fact]
    public void AC_17015_10_전부_가져오기로만_받은_코드는_30일_칸이_빈_줄표()
    {
        var rows = Texts.PickRows(new[] { new CodeRow { Code = "A1", Name = "가", Qty = 3 }, new CodeRow { Code = "B1", Name = "나", Qty = 7, Old = true } }, "");
        Assert.Equal(new[] { "3", "—" }, rows.Select(r => r.Qty));
    }
}
