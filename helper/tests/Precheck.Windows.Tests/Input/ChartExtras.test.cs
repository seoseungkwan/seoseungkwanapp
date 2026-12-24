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

    private static readonly Func<bool> Same = () => true;
    private static readonly string[] Stored = { "S335", "M545" };

    private static void Done(ExtraStep step) => Assert.True(step.Kind == ExtraStepKind.Done, Told(step));

    private static string Told(ExtraStep step) => step.Kind + " " + step.Reason + " (" + ScreenInput.Trace + ")";

    [Theory(DisplayName = "AC-18507.1 AC-18507.2 AC-18507.5 처방 줄 우클릭 → 특정내역 → 글 → [추가] → [종료], 그 처방에 그 글만(전 판 · 새 판)")]
    [InlineData("extras")]
    [InlineData("extras+new-bit")]
    public void NoteEntered(string mode)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("eb422", "가짜 특정내역\n둘째 줄", null, Same);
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
    [InlineData("extras+new-bit+other-code", "EB422")]
    [InlineData("extras+new-bit+old-note", "EB422")]
    [InlineData("extras+new-bit+odd-label", "EB422")]
    [InlineData("extras+new-bit+listed", "EB422")]
    public void NoteSkipped(string mode, string code)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote(code, "가짜 특정내역", null, Same);
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.DoesNotContain(rig.Log(), line => line.StartsWith("note", StringComparison.Ordinal) || line == "delete");
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Fact(DisplayName = "AC-18506.7 AC-18507.2 그 처방에 다른 글이 있으면 목록에서 그 줄을 눌러 올리고 [추가]가 아니라 [수정]으로 바꾼다(2026-12-22 실제 비트)")]
    public void NoteReplaced()
    {
        using var rig = new Rig("extras+listed");
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역\n둘째 줄", "old", Same);
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        // 메뉴 기록은 특정내역 창이 닫힌 뒤에 적힌다
        Assert.Equal(new[] { "list 1", "modify 1 가짜 특정내역|둘째 줄", "close" }, rig.Log().Where(line => line != "menu 5"));
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Theory(DisplayName = "AC-18506.7 AC-18507.5 AC-18507.6 새 판: 올라와 있는 글이면 목록을 누르지 않고, 안 올라와 있으면 목록 줄을 두 번 눌러 올린 뒤 [수정]으로 바꾼다")]
    [InlineData("extras+new-bit+listed", false)]
    [InlineData("extras+new-bit+listed+row-elsewhere", false)]
    [InlineData("extras+new-bit+listed+not-loaded", true)]
    public void NoteReplacedInNewBit(string mode, bool opened)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역\n둘째 줄", "old", Same);
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(opened, rig.Log().Contains("open 1"));
        Assert.Equal(new[] { "modify 1 가짜 특정내역|둘째 줄", "close" }, rig.Log().Where(line => line != "menu 5" && !line.StartsWith("list", StringComparison.Ordinal) && !line.StartsWith("open", StringComparison.Ordinal)));
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Theory(DisplayName = "AC-18507.2 바꿀 줄이 목록에 하나로 보이지 않거나, 글이 DB와 다르거나, 눌러도 그 줄이 골라지지 않으면(같은 글인 다른 처방 줄이 골라져 있음) 고치지 않고 닫는다")]
    [InlineData("extras+listed", "다른 글")]
    [InlineData("extras+listed+twice", "old")]
    [InlineData("extras+listed+no-pick", "old")]
    [InlineData("extras", "old")]
    [InlineData("extras+new-bit+listed", "다른 글")]
    [InlineData("extras+new-bit+listed+twice", "old")]
    [InlineData("extras+new-bit+listed+not-loaded+no-pick", "old")]
    [InlineData("extras+new-bit+listed+odd-label", "old")]
    [InlineData("extras+new-bit", "old")]
    public void NoteNotReplaced(string mode, string existing)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", existing, Same);
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.DoesNotContain(rig.Log(), line => line.StartsWith("note", StringComparison.Ordinal) || line.StartsWith("modify", StringComparison.Ordinal) || line == "delete");
        // 새 판에서 글이 이미 올라와 있으면 단추 글이 이상해도 목록은 건드리지 않는다
        if (mode.Contains("odd-label")) Assert.DoesNotContain(rig.Log(), line => line.StartsWith("list", StringComparison.Ordinal) || line.StartsWith("open", StringComparison.Ordinal));
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Fact(DisplayName = "AC-18507.1 메뉴가 화면 왼쪽 밖으로 나가 떠도 보이는 부분을 눌러 넣는다(2026-12-22 실제 비트)")]
    public void MenuPartlyOffScreen()
    {
        using var rig = new Rig("extras+off-left");
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, Same);
        Assert.Contains(rig.Log(), line => line.StartsWith("left -", StringComparison.Ordinal));
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Contains("note EB422 가짜 특정내역", rig.Log());
    }

    [Fact(DisplayName = "AC-18507.1 메뉴가 늦게 닫혀도 Esc를 본창에 넣지 않는다(비트는 본창 Esc에 '취소 하시겠습니까?'를 띄운다)")]
    public void EscapeNeverReachesMain()
    {
        using var rig = new Rig("extras+no-item+slow-menu");
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, Same);
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step) + " / " + string.Join(", ", rig.Log()));
        Thread.Sleep(1200);
        Assert.DoesNotContain("esc", rig.Log());
    }

    [Fact(DisplayName = "AC-18508.1 AC-18508.2 상병 둘을 마지막 줄 아래에 넣고 [저장], 수납대기 · 출력 창에는 [아니요]")]
    public void DxEntered()
    {
        using var rig = new Rig();
        var typed = rig.Extras.TypeDx(new[] { "M4806", "M751" }, Stored, Same);
        Assert.True(typed.Kind == ExtraStepKind.Done, Told(typed) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(new[] { "dx 2 M4806", "dx 3 M751" }, rig.Log());
        var saved = rig.Extras.SaveChart(Same);
        Assert.True(saved.Kind == ExtraStepKind.Done, Told(saved) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(new[] { "save", "answer No", "answer No" }, rig.Log().Skip(2));
    }

    [Fact(DisplayName = "AC-18508.1 표에 이미 있는 상병(점이 있어도)이면 치지 않고 넘어간다")]
    public void DxAlreadyThere()
    {
        using var rig = new Rig();
        var step = rig.Extras.TypeDx(new[] { "M545" }, Stored, Same);
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step));
        Assert.Empty(rig.Log());
    }

    [Fact(DisplayName = "AC-18508.1 치는 사이 초점이 다른 칸으로 가면 Enter를 누르지 않고 멈춘다")]
    public void DxFocusStolen()
    {
        using var rig = new Rig("extras+steal");
        var step = rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.Empty(rig.Log());
    }

    [Theory(DisplayName = "AC-18507.2 AC-18507.5 구분이 다른 것으로 열리면 JX999로 고른 뒤 넣는다(전 판 · 새 판)")]
    [InlineData("extras+other-kind")]
    [InlineData("extras+new-bit+other-kind")]
    public void KindPicked(string mode)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, Same);
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Contains("kind 1", rig.Log());
        Assert.Contains("note EB422 가짜 특정내역", rig.Log());
    }

    [Theory(DisplayName = "AC-18507.2 창이 뜬 뒤 환자가 바뀌어 있으면 [추가]하지 않고 닫는다")]
    [InlineData("extras")]
    [InlineData("extras+new-bit")]
    public void PatientChangedInNoteWindow(string mode)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, () => false);
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.DoesNotContain(rig.Log(), line => line.StartsWith("note", StringComparison.Ordinal));
        Assert.False(rig.Extras.NoteWindowOpen());
    }

    [Theory(DisplayName = "AC-18507.2 글을 쓴 뒤 환자가 바뀌어 있으면 [추가]를 누르지 않고 멈춘다")]
    [InlineData("extras")]
    [InlineData("extras+new-bit")]
    public void PatientChangedBeforeAdd(string mode)
    {
        using var rig = new Rig(mode);
        var asked = 0;
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, () => ++asked == 1);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.DoesNotContain(rig.Log(), line => line.StartsWith("note", StringComparison.Ordinal));
    }

    [Theory(DisplayName = "AC-18507.4 목록에서 줄을 고르는 사이 모르는 창이 뜨면 글을 쓰지도 누르지도 않고 멈춘다(전 판 · 새 판)")]
    [InlineData("extras+listed+list-pops")]
    [InlineData("extras+new-bit+listed+not-loaded+list-pops")]
    public void UnknownWindowWhilePicking(string mode)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", "old", Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Contains("popped", rig.Log());
        Assert.DoesNotContain(rig.Log(), line => line == "close" || line.StartsWith("modify", StringComparison.Ordinal) || line.StartsWith("note", StringComparison.Ordinal));
    }

    [Theory(DisplayName = "AC-18507.4 AC-18507.5 새 판에서 구분을 고르는 사이 모르는 창이 뜨거나, 두 판의 칸이 섞인 창이면 [닫기]도 누르지 않고 멈춘다")]
    [InlineData("extras+new-bit+other-kind+kind-pops")]
    [InlineData("extras+new-bit+mixed")]
    public void UnknownNoteWindow(string mode)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.DoesNotContain(rig.Log(), line => line == "close" || line.StartsWith("note", StringComparison.Ordinal));
    }

    [Theory(DisplayName = "AC-18507.4 [추가] 뒤 모르는 창이 뜨면 아무 단추도 누르지 않고 멈춘다")]
    [InlineData("extras+add-asks")]
    [InlineData("extras+new-bit+add-asks")]
    public void UnknownWindowAfterAdd(string mode)
    {
        using var rig = new Rig(mode);
        var step = rig.Extras.EnterNote("EB422", "가짜 특정내역", null, Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.DoesNotContain("close", rig.Log());
    }

    [Fact(DisplayName = "AC-18508.1 표의 상병이 저장된 것과 다르면 치지 않는다")]
    public void DxGridDiffersFromStored()
    {
        using var rig = new Rig();
        var step = rig.Extras.TypeDx(new[] { "M4806" }, new[] { "S335" }, Same);
        Assert.True(step.Kind == ExtraStepKind.Skip, Told(step));
        Assert.Empty(rig.Log());
    }

    [Fact(DisplayName = "AC-18508.1 친 글자가 칸에 안 남으면(자동 완성 창이 먹음) 한 번 다시 치고, 그래도 없으면 Enter를 누르지 않고 멈춘다")]
    public void EatenCharTypedAgain()
    {
        using (var rig = new Rig("extras+eat-one"))
        {
            Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
            Assert.Equal(new[] { "dx 2 M4806" }, rig.Log());
        }
        using (var rig = new Rig("extras+eat-all"))
        {
            var step = rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same);
            Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
            Assert.Empty(rig.Log());
        }
    }

    [Fact(DisplayName = "AC-18508.1 상병명칭이 채워지지 않으면 둘째 상병도 [저장]도 가지 않고 멈춘다")]
    public void DxNameMissing()
    {
        using var rig = new Rig("extras+no-name");
        var step = rig.Extras.TypeDx(new[] { "M4806", "M751" }, Stored, Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.Equal(new[] { "dx 2 M4806" }, rig.Log());
    }

    [Fact(DisplayName = "AC-18508.1 둘째 상병에서 막히면 첫째가 화면에 남아 있으므로 넘어가지 않고 멈춘다")]
    public void SecondDxBlockedStops()
    {
        using var rig = new Rig();
        var step = rig.Extras.TypeDx(new[] { "M4806", "M545" }, Stored, Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.True(rig.Log().SequenceEqual(new[] { "dx 2 M4806" }), Told(step) + " / " + string.Join(", ", rig.Log()));
    }

    [Fact(DisplayName = "AC-18508.2 [저장] 바로 앞에 환자가 바뀌어 있으면 누르지 않고 멈춘다")]
    public void PatientChangedBeforeSave()
    {
        using var rig = new Rig();
        Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
        Assert.Equal(ExtraStepKind.Stop, rig.Extras.SaveChart(() => false).Kind);
        Assert.Equal(new[] { "dx 2 M4806" }, rig.Log());
    }

    [Fact(DisplayName = "AC-18508.2 저장 뒤 저장 [예] · 산정특례 [아니요] · 수납대기 [아니요] · 늦게 뜬 처방전 [닫기] · 출력 [아니요]까지 하고 끝낸다(2026-12-22 실제 비트 차례)")]
    public void SaveWithSlip()
    {
        using var rig = new Rig("extras+slip");
        Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
        // 비트는 다 끝나면 차트를 비운다
        var step = rig.Extras.SaveChart(() => !rig.Log().Contains("cleared"));
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Equal(new[] { "save", "answer Yes", "answer No", "answer No", "slip close", "answer No", "cleared" }, rig.Log().Skip(1));
    }

    [Fact(DisplayName = "AC-18508.2 [확인]만 있는 약 경고 창은 [확인]을 누르고 저장 물음 [예]까지 하며, 결과에 확인해 달라는 말을 남긴다")]
    public void OkOnlyBoxGoesOn()
    {
        using var rig = new Rig("extras+ok-box");
        Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
        var step = rig.Extras.SaveChart(() => !rig.Log().Contains("answer Yes"));
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Contains("경고", step.Reason);
        Assert.Equal(new[] { "dx 2 M4806", "save", "told OK", "answer Yes" }, rig.Log());
    }

    [Fact(DisplayName = "AC-18508.2 DUR 점검 에러 창은 [저장]을 누르고 이어서 출력 [아니요]까지 하며, 결과에 확인해 달라는 말을 남긴다")]
    public void DurErrorSaves()
    {
        using var rig = new Rig("extras+dur-error");
        Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
        var step = rig.Extras.SaveChart(() => !rig.Log().Contains("answer No"));
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step) + " / " + string.Join(", ", rig.Log()));
        Assert.Contains("경고", step.Reason);
        Assert.Equal(new[] { "dx 2 M4806", "save", "dur save", "answer No" }, rig.Log());
    }

    [Fact(DisplayName = "AC-18508.2 약 경고가 섞인 저장 물음에도 [예]를 누르고 넘어가며, 결과에 확인해 달라는 말을 남긴다")]
    public void WarnedSaveGoesOn()
    {
        using var rig = new Rig("extras+dur");
        Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
        var step = rig.Extras.SaveChart(() => !rig.Log().Contains("answer Yes"));
        Assert.True(step.Kind == ExtraStepKind.Done, Told(step));
        Assert.Contains("경고", step.Reason);
        Assert.Equal(new[] { "dx 2 M4806", "save", "answer Yes" }, rig.Log());
    }

    [Fact(DisplayName = "AC-18508.2 [저장] 뒤 단추를 모르는 창이 뜨면 아무 단추도 누르지 않고 멈춘다")]
    public void UnknownWindowStops()
    {
        using var rig = new Rig("extras+odd-window");
        Done(rig.Extras.TypeDx(new[] { "M4806" }, Stored, Same));
        var step = rig.Extras.SaveChart(Same);
        Assert.True(step.Kind == ExtraStepKind.Stop, Told(step));
        Assert.Equal(new[] { "dx 2 M4806", "save" }, rig.Log());
    }
}
