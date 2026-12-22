using System.Collections.Generic;
using System.Linq;
using System.Windows.Forms;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Tray.Ui;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayUi;

/// <summary>기타 줄의 ERP 줄 이름 칸(AC-17015.4, 시안 index.html 코드 설정의 `기타1 · 영양주사` 칸)</summary>
public class EtcNamesTests
{
    private const string Named = "{\"v\":1,\"counts\":{\"carm\":[\"CA001\"]},\"sales\":{\"etc1\":[\"CRYO1\"],\"carm\":[\"CA001\",\"CA002\"]},\"etcNames\":{\"etc1\":\"크라이오\"},"
        + "\"excludes\":{\"carm\":[{\"code\":\"CA001\",\"with\":[\"CA002\"],\"all\":false}]}}";
    private const string NoName = "{\"v\":1,\"counts\":{},\"sales\":{\"etc1\":[\"CRYO1\"]}}";
    private const string Blank = "기타1에 코드를 골랐는데 ERP 줄 이름이 비어 있어요. 업무일지 2 줄 이름과 똑같이 넣어 주세요.";
    private static readonly string[] Keys = { "etc1", "etc2", "etc3", "etc4" };

    private static SettingsForm Form(string codes, out TrayState state)
    {
        var f = new SettingsForm { Clock = () => TrayUiTests.At };
        state = TrayUiTests.Sample();
        state.Settings.CodesJson = codes;
        f.Render(state);
        return f;
    }

    [Fact]
    public void AC_17015_4_이름_칸_화면_사진()
    {
        var dir = System.Environment.GetEnvironmentVariable("ERP_AUTO_SHOTS");
        if (string.IsNullOrEmpty(dir)) return;
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Named, out _);
            f.PickCodes("etc3", false, new[] { "EMG1" });
            f.SelectTab(1);
            f.Show();
            Application.DoEvents();
            f.ClickSave(); // 기타3 이름이 비어 그 줄로 내려간다
            Application.DoEvents();
            ShotTests.Save(f, dir!, "n1-etc");
            f.Hide();
        });
    }

    [Fact]
    public void AC_17015_4_빈_이름_칸에_흐린_글이_보인다()
    {
        Assert.Equal("ERP 줄 이름", Texts.EtcHint);
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Named, out _);
            f.SelectTab(1);
            f.Show();
            Application.DoEvents();
            Assert.True(Ink(f.EtcBox("etc2")!) > 20);
            f.EtcBox("etc2")!.Text = " "; // 글자가 있으면(빈칸이라도) 흐린 글이 없다
            Assert.Equal(0, Ink(f.EtcBox("etc2")!));
            f.Hide();
        });
    }

    /// <summary>칸 안(테두리 빼고)에서 흰색이 아닌 점의 수</summary>
    private static int Ink(TextBox box)
    {
        using var shot = new System.Drawing.Bitmap(box.Width, box.Height);
        box.DrawToBitmap(shot, new System.Drawing.Rectangle(0, 0, box.Width, box.Height));
        var n = 0;
        for (var x = 4; x < box.Width - 4; x++)
            for (var y = 4; y < box.Height - 4; y++)
                if (shot.GetPixel(x, y).GetBrightness() < 0.9f) n++;
        return n;
    }

    private static List<UiCommand> Listen(SettingsForm f)
    {
        var got = new List<UiCommand>();
        f.Command += got.Add;
        return got;
    }

    [Fact]
    public void AC_17015_4_기타_줄마다_이름_칸()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Named, out _);
            Assert.Equal(new[] { "크라이오", "", "", "" }, Keys.Select(k => f.EtcBox(k)!.Text));
            Assert.All(Keys, k => Assert.Equal(20, f.EtcBox(k)!.MaxLength));
            Assert.All(Keys, k => Assert.Equal("", f.EtcNote(k)));
            foreach (var t in new[] { "기타1", "기타2", "기타3", "기타4" }) Assert.Contains(t, f.AllTexts());
            Assert.Null(f.EtcBox("pt"));
            Assert.False(f.CodesSpill);
        });
    }

    [Fact]
    public void AC_17015_4_적는_동안_칸이_바뀌지_않고_코드와_규칙이_그대로_저장된다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Named, out var state);
            var got = Listen(f);
            var box = f.EtcBox("etc2")!;
            Assert.False(f.Dirty);
            box.Text = "발톱";
            f.Render(state); // 적는 사이에 상태가 바뀌어 다시 그려도
            Assert.Same(box, f.EtcBox("etc2"));
            box.Text = " 발톱치료 ";
            Assert.True(f.Dirty);

            Assert.True(f.ClickSave());
            var saved = Texts.CodeSettings(got.Single(c => c.Kind == UiCommandKind.SaveSettings).Settings!.CodesJson);
            Assert.Equal(new[] { "크라이오", "발톱치료", "", "" }, Keys.Select(k => saved.EtcNames[k]));
            Assert.Equal(new[] { "CRYO1" }, saved.Sales["etc1"]);
            Assert.Equal(new[] { "CA001", "CA002" }, saved.Sales["carm"]);
            Assert.Equal("carm|CA001|CA002", string.Join("|", saved.Rules.Select(r => $"{r.Key}|{r.Code}|{string.Join(",", r.With)}")));

            // 코드를 고르거나 규칙을 바꿔 다시 그려도 적은 이름이 남는다
            // 코드를 뺀 사이에 이름을 고쳐도, 도로 넣으면 그 코드의 규칙이 그대로다
            f.PickCodes("carm", false, new[] { "CA002" });
            f.PickCodes("carm", true, new[] { "CA002" });
            f.EtcBox("etc4")!.Text = "기타4";
            f.PickCodes("carm", true, new[] { "CA001" });
            Assert.Equal("CA001", Assert.Single(f.Rules).Code);

            f.EtcBox("etc3")!.Text = "근전도";
            f.PickCodes("etc3", false, new[] { "EMG1" });
            Assert.Equal("근전도", f.EtcBox("etc3")!.Text);
            f.RemoveRule(f.Rules[0]);
            Assert.Equal("근전도", f.EtcBox("etc3")!.Text);
        });
    }

    [Fact]
    public void AC_17015_4_이름이_비면_줄_아래_글로_알리고_저장하지_않는다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(NoName, out _);
            var got = Listen(f);
            Assert.Equal(Blank, f.EtcNote("etc1"));
            Assert.Contains(Blank, f.AllTexts());

            f.SetHour(18);
            f.SelectTab(0);
            Assert.False(f.ClickSave());
            Assert.Empty(got);
            Assert.True(f.Dirty);
            Assert.Equal(1, f.TabIndexNow);

            f.EtcBox("etc1")!.Text = "크라이오";
            Assert.Equal("", f.EtcNote("etc1"));
            Assert.True(f.ClickSave());
            Assert.Single(got);
            Assert.False(f.Dirty);
        });
    }

    [Fact]
    public void AC_17015_4_다른_줄과_같은_이름도_저장하지_않는다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Named, out _);
            var got = Listen(f);
            f.EtcBox("etc2")!.Text = "크라이오";
            Assert.Equal("기타1 · 기타2 줄 이름이 ‘크라이오’로 같아요. 서로 다르게 넣어 주세요.", f.EtcNote("etc1"));
            Assert.Equal(f.EtcNote("etc1"), f.EtcNote("etc2"));
            Assert.False(f.ClickSave());

            f.EtcBox("etc2")!.Text = "도수";
            Assert.Equal("", f.EtcNote("etc1"));
            Assert.Equal("기타2 줄 이름 ‘도수’는 업무일지 2에 이미 있는 줄 이름이에요. 다른 이름을 넣어 주세요.", f.EtcNote("etc2"));
            Assert.False(f.ClickSave());
            Assert.Empty(got);
            Assert.False(f.CodesSpill);

            f.EtcBox("etc2")!.Text = "";
            Assert.True(f.ClickSave());
            Assert.Single(got);
        });
    }
}
