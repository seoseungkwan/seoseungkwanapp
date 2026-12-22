using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Precheck.Core.Input;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Input;

/// <summary>
/// 특정내역 · 상병을 가짜 외래진료실에 실제로 눌러 본다(진짜 마우스 · 키보드). Actions 윈도우에서만 돈다: 쓰는 사람의 마우스가 움직인다. 진짜 비트는 의원 PC 시험이다.
/// </summary>
[Collection("fake-bit")]
public class ChartExtrasTests
{
    private sealed class Rig : IDisposable
    {
        private readonly FakeBit bit;
        private readonly UChartAutomation ui;

        public Rig(string mode = "extras")
        {
            bit = FakeBit.Start(mode);
            ui = new UChartAutomation(bit.Root);
            Assert.Empty(bit.WaitForWindows(ui).Problems);
            Assert.True(ui.Locate().Ok, bit.State);
        }

        public IChartExtras Extras => ui.Extras;

        public string[] Log()
        {
            var path = bit.Record + ".extras";
            for (var attempt = 0; ; attempt++)
            {
                try
                {
                    return File.ReadAllLines(path).Where(line => line != "ready").ToArray();
                }
                catch (IOException) when (attempt < 20)
                {
                    Thread.Sleep(100);
                }
            }
        }

        public void Dispose()
        {
            ui.Dispose();
            bit.Dispose();
        }
    }

    private static string Told(ExtraStep step) => step.Kind + " " + step.Reason;

    [Fact(DisplayName = "AC-18507.1 AC-18507.2 처방 줄 우클릭 → 특정내역 → 글 → [추가] → [종료], 그 처방에 그 글만")]
    public void NoteEntered()
    {
        using var rig = new Rig();
        var step = rig.Extras.EnterNote("eb422", "가짜 특정내역\n둘째 줄");
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(new[] { "menu 5", "note EB422 가짜 특정내역|둘째 줄", "close" }.OrderBy(line => line), rig.Log().OrderBy(line => line));
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Theory(DisplayName = "AC-18507.1 AC-18507.2 처방이 없거나, 메뉴 · 창이 다르거나, 글이 이미 있거나, 가려져 있으면 아무것도 넣지 않고 넘어간다")]
    [InlineData("extras", "ZZ999")]
    [InlineData("extras+no-item", "EB422")]
    [InlineData("extras+other-code", "EB422")]
    [InlineData("extras+old-note", "EB422")]
    [InlineData("extras+covered", "EB422")]
    public void NoteSkipped(string mode, string code)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote(code, "가짜 특정내역");
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.DoesNotContain(rig.Log(), line => line.StartsWith("note", StringComparison.Ordinal) || line == "delete");
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Fact(DisplayName = "AC-18508.1 AC-18508.2 상병 둘을 마지막 줄 아래에 넣고 [저장], 수납대기 · 출력 창에는 [아니요]")]
    public void DxEntered()
    {
        using var rig = new Rig();
        var typed = rig.Extras.TypeDx(new[] { "M4806", "M751" });
        Assert.True(typed.Kind == ExtraStepKind.Done, Told(typed) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(new[] { "dx 2 M4806", "dx 3 M751" }, rig.Log());
        var saved = rig.Extras.SaveChart();
        Assert.True(saved.Kind == ExtraStepKind.Done, Told(saved) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(new[] { "save", "answer No", "answer No" }, rig.Log().Skip(2));
    }

    [Fact(DisplayName = "AC-18508.1 표에 이미 있는 상병(점이 있어도)이면 치지 않고 넘어간다")]
    public void DxAlreadyThere()
    {
        using var rig = new Rig();
        var step = rig.Extras.TypeDx(new[] { "M545" });
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step));
        Assert.Empty(rig.Log());
    }

    [Fact(DisplayName = "AC-18508.1 치는 사이 초점이 다른 칸으로 가면 Enter를 누르지 않고 멈춘다")]
    public void DxFocusStolen()
    {
        using var rig = new Rig("extras+steal");
        var step = rig.Extras.TypeDx(new[] { "M4806" });
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.Empty(rig.Log());
    }

    [Fact(DisplayName = "AC-18508.2 [저장] 뒤 모르는 창이 뜨면 아무 단추도 누르지 않고 멈춘다")]
    public void UnknownDialogStops()
    {
        using var rig = new Rig("extras+dur");
        Assert.Equal(ExtraStepKind.Done, rig.Extras.TypeDx(new[] { "M4806" }).Kind);
        var step = rig.Extras.SaveChart();
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.Equal(new[] { "dx 2 M4806", "save" }, rig.Log());
    }
}
