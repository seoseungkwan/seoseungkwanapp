using System;
using System.Collections.Generic;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Tray.Ui;
using ErpAuto.Uis;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayUi;

/// <summary>같이 있으면 세지 않을 처방 화면(AC-17024.1 · 17024.2, 시안 codes-rules.html ② ③, 승인 2026-12-21)과 끊긴 코드(AC-17004.7)</summary>
public class RulesUiTests
{
    private const string Picked = "{\"v\":1,\"counts\":{\"carm\":[\"LA272\",\"CA001\"],\"ptVisit\":[\"MM010\"],\"lipus\":[\"LP1\"]},\"sales\":{\"carm\":[\"LA274\"],\"pt\":[\"MM101\"]}}";

    private static SettingsForm Form(string codes)
    {
        var f = new SettingsForm { Clock = () => TrayUiTests.At };
        var s = TrayUiTests.Sample();
        s.Settings.CodesJson = codes;
        f.Render(s);
        return f;
    }

    private static RxRule Rule(string key, string code, bool all, params string[] with) => new(key, code, with, all);

    private static int Count(SettingsForm f, string text) => f.AllTexts().Count(t => t == text);

    private static string Saved(SettingsForm f)
    {
        var got = new List<UiCommand>();
        f.Command += got.Add;
        f.ClickSave();
        return got.Single().Settings!.CodesJson!;
    }

    [Fact]
    public void AC_17024_1_고른_코드가_있는_줄에만_규칙_줄()
    {
        Assert.Equal("같은 환자가 같은 날 정한 처방을 함께 받았으면, 그 처방은 없는 것으로 보고 세요 (예: LA272는 LA274와 같이 있으면 안 셈).", Texts.RuleAbout);
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Picked);
            Assert.Equal(1, Count(f, Texts.RuleAbout));
            // 씨암 · 리푸스 · 물리치료. 물리치료내원은 코드가 있어도 규칙이 없다
            Assert.Equal(3, Count(f, "같이 있으면 세지 않을 처방"));
            Assert.Equal(3, Count(f, "규칙이 없으면 모두 세요"));
            Assert.Equal(3, Count(f, "+ 규칙 넣기"));
            Assert.Equal(0, Count(f, "빼기"));
            Assert.False(f.CodesSpill);

            using var none = Form("{\"v\":1}");
            Assert.Equal(0, Count(none, "+ 규칙 넣기"));
        });
    }

    [Fact]
    public void AC_17024_1_규칙_글_셋과_빼기()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Picked);
            f.AddRule(Rule("carm", "LA272", false, "LA274"));
            f.AddRule(Rule("carm", "CA001", false, "LA274", "SN011"));
            f.AddRule(Rule("carm", "LA274", true, "LA272", "SN011"));
            f.AddRule(Rule("carm", "LA272", false, "LA274")); // 똑같은 것은 하나로
            var texts = f.AllTexts();
            foreach (var t in new[] { "LA272", "— LA274 같이 있으면 안 셈", "— LA274 · SN011 하나라도 있으면 안 셈", "— LA272 · SN011 모두 있으면 안 셈" }) Assert.Contains(t, texts);
            Assert.Equal(3, Count(f, "빼기"));
            Assert.Equal(2, Count(f, "규칙이 없으면 모두 세요"));
            Assert.Equal(3, Count(f, "+ 규칙 넣기"));
            Assert.False(f.CodesSpill);
            Assert.True(f.Dirty);

            f.RemoveRule(Rule("carm", "CA001", false, "SN011", "LA274"));
            Assert.Equal(2, Count(f, "빼기"));
            Assert.Equal(2, f.Rules.Count);
        });
    }

    [Fact]
    public void AC_17024_2_줄마다_20개까지()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Picked);
            for (var i = 0; i < 21; i++) f.AddRule(Rule("carm", "LA272", false, "W" + i));
            Assert.Equal(20, f.Rules.Count);
            Assert.Equal(1, Count(f, "규칙은 20개까지예요."));
            Assert.Equal(2, Count(f, "+ 규칙 넣기"));
        });
    }

    [Fact]
    public void AC_17024_3_코드를_바꿔도_규칙이_남고_뺀_코드의_규칙은_안_보이고_저장_때_버린다()
    {
        TrayUiTests.Sta(() =>
        {
            using var f = Form(Picked);
            f.AddRule(Rule("carm", "LA272", false, "LA274"));
            f.AddRule(Rule("pt", "MM101", false, "MM102"));
            f.PickCodes("sono", true, new[] { "SN010" });
            Assert.Equal(2, f.Rules.Count);

            f.PickCodes("carm", true, new[] { "CA001" });
            Assert.Equal(new[] { "pt" }, f.Rules.Select(r => r.Key));
            Assert.DoesNotContain("— LA274 같이 있으면 안 셈", f.AllTexts());

            var json = Saved(f);
            Assert.DoesNotContain("LA272", json);
            Assert.Equal(new[] { "pt|MM101|MM102" }, Texts.CodeSettings(json).Rules.Select(r => $"{r.Key}|{r.Code}|{string.Join(",", r.With)}"));

            f.RemoveRule(Texts.CodeSettings(json).Rules[0]);
            Assert.DoesNotContain("excludes", Saved(f));
        });
    }

    [Fact]
    public void AC_17024_2_규칙_넣기_작은_창()
    {
        var names = new[] { new CodeRow { Code = "LA272", Name = "가짜 이름" }, new CodeRow { Code = "LA274", Name = "다른 이름" } };
        var carm = Texts.Sections[0].Rows.Single(r => r.Key == "carm");
        TrayUiTests.Sta(() =>
        {
            using var f = new RuleForm(carm, new[] { "LA272", "CA001" }, names);
            Assert.Equal("씨암 · 같이 있으면 세지 않을 처방", f.Text);
            Assert.Equal(new[] { "LA272 (가짜 이름)", "CA001" }, f.Owns);
            foreach (var t in new[] { "이 처방", "같이 있을 처방", "고르기", "모두 있을 때만", "닫기", "넣기" }) Assert.Contains(t, f.AllTexts());
            Assert.Equal("같은 환자가 같은 날 '같이 있을 처방'을 받았으면 이 처방은 씨암 건수와 매출에 넣지 않아요. 같은 환자의 다른 씨암 처방은 그대로 세요.", f.HelpText);
            Assert.False(f.CanAdd);

            f.PickWith(new[] { "LA274" });
            Assert.False(f.CanAdd); // '이 처방'을 아직 안 고름
            f.PickOwn(0);
            Assert.True(f.CanAdd);
            Assert.False(f.AllEnabled);
            Assert.Equal("같은 환자가 같은 날 '같이 있을 처방'을 받았으면 LA272는 씨암 건수와 매출에 넣지 않아요. 같은 환자의 다른 씨암 처방은 그대로 세요.", f.HelpText);

            f.PickWith(new[] { "LA274", "SN011" });
            Assert.True(f.AllEnabled);
            f.CheckAll();
            Assert.Equal("carm|LA272|True|LA274|SN011", f.Rule!.Id);

            // 하나로 줄면 '모두 있을 때만'은 뜻이 없다
            f.PickWith(new[] { "SN011" });
            Assert.False(f.AllEnabled);
            Assert.False(f.Rule!.All);

            // '이 처방'으로 바꾼 코드는 같이 있을 처방에서 빠진다
            f.PickWith(new[] { "ca 001" });
            f.PickOwn(1);
            Assert.False(f.CanAdd);
        });
    }

    [Theory]
    [InlineData("lipus", "리푸스 건수에")]
    [InlineData("pt", "물리치료 매출에")]
    public void AC_17024_2_건수나_매출만_있는_줄의_도움_글(string key, string where)
    {
        var row = Texts.Sections.SelectMany(s => s.Rows).Single(r => r.Key == key);
        TrayUiTests.Sta(() =>
        {
            using var f = new RuleForm(row, new[] { "AB10" }, Array.Empty<CodeRow>());
            // 하나뿐이면 골라져 있음, 받침이 있으면 '은'
            Assert.Contains($"받았으면 AB10은 {where} 넣지 않아요.", f.HelpText);
        });
    }

    [Fact]
    public void AC_17024_2_같이_있을_처방은_다섯까지_이_처방은_못_넣음()
    {
        var codes = Enumerable.Range(0, 8).Select(i => new CodeRow { Code = "W" + i, Name = "이름" + i }).ToArray();
        TrayUiTests.Sta(() =>
        {
            using var p = new CodePickerForm(Texts.WithTitle("씨암"), "", codes, Array.Empty<string>(), UisSettings.MaxWith, "w 3");
            Assert.Equal("씨암 · 같이 있을 처방 고르기", p.Text);
            Assert.Equal("찾은 코드 7개", p.FoundText);
            for (var i = 0; i < 7; i++) p.Toggle(i);
            Assert.Equal(new[] { "W0", "W1", "W2", "W4", "W5" }, p.Picked);
            p.Search("W3");
            Assert.Equal("찾은 코드 0개", p.FoundText);
            Assert.False(p.HasRows);
        });
    }

    [Fact]
    public void AC_17004_7_고르기_창은_맞춘_글자로_본다()
    {
        var codes = new[] { new CodeRow { Code = "CRYO*ESWT1000", Name = "이름" } };
        Assert.Equal(new[] { "CRYO*ESWT1000" }, Texts.PickRows(codes, "cryo*eswt10 00").Select(r => r.Code));
        TrayUiTests.Sta(() =>
        {
            using var p = new CodePickerForm("충격파", true, codes, new[] { "CRYO*ESWT10 00" });
            p.Search("CRYO*ESWT1000");
            Assert.True(p.IsChecked(0));
            Assert.Equal(new[] { "CRYO*ESWT10 00" }, p.Picked); // 골라 둔 글자는 그대로
            p.Toggle(0);
            Assert.Empty(p.Picked);
        });
    }

    [Fact]
    public void AC_17004_7_코드_목록에서_끊긴_코드는_한_줄()
    {
        var json = CodesFile.Put(null, "2026-12-18", new[] { new DayCode("CRYO*ESWT10 00", "이름", 2, 200) }, "2026-12-19");
        json = CodesFile.Put(json, "2026-12-19", new[] { new DayCode("CRYO*ESWT1000", "이름", 3, 300) }, "2026-12-19");
        var one = Assert.Single(CodesFile.Group(json, "2026-12-19", out _));
        Assert.Equal(("CRYO*ESWT1000", 5d, 500L), (one.Code, one.Qty, one.Amount));

        json = CodesFile.PutAll(json, new[] { new CodeRow { Code = "CRYO*ESWT10 00", Name = "이름" }, new CodeRow { Code = "NEW 1", Name = "새것" } }, 365, "2026-12-19", out var added);
        Assert.Equal(1, added);
        Assert.Equal(new[] { "CRYO*ESWT1000", "NEW1" }, CodesFile.Group(json, "2026-12-19", out _).Select(r => r.Code));
    }
}
