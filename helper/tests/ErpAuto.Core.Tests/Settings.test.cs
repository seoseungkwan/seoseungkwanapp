using System.IO;
using System.Linq;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class SettingsTests
{
    [Fact]
    public void AC_17002_1_no_file_gives_defaults()
    {
        using var dir = new TestDir();
        var s = SettingsFile.Read(dir.Path);
        Assert.False(s.Auto.On);
        Assert.Equal(19, s.Auto.Hour);
        Assert.Equal(30, s.Auto.Minute);
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, s.Auto.Days);
        Assert.Equal(FillWhich.SameDay, s.Auto.Which);
        Assert.True(s.Auto.Missed);
        Assert.Null(s.CodesJson);
        Assert.Equal(ScheduleOwner.Standalone, s.ScheduleOwner);
    }

    [Fact]
    public void AC_17002_2_normalizes_fields_and_drops_unknown()
    {
        using var dir = new TestDir();
        File.WriteAllText(dir.File("settings.json"),
            "{\"v\":1,\"auto\":{\"on\":true,\"hour\":7,\"minute\":33,\"days\":[7,1,1,9,0,3],\"which\":\"prevDay\",\"missed\":false,\"extra\":1}," +
            "\"codes\":{\"x\":[1]},\"scheduleOwner\":\"helper\",\"password\":\"가짜\"}");
        var s = SettingsFile.Read(dir.Path);
        Assert.True(s.Auto.On);
        Assert.Equal(7, s.Auto.Hour);
        Assert.Equal(30, s.Auto.Minute);
        Assert.Equal(new[] { 1, 3, 7 }, s.Auto.Days);
        Assert.Equal(FillWhich.PrevDay, s.Auto.Which);
        Assert.False(s.Auto.Missed);
        Assert.Equal("{\"x\":[1]}", s.CodesJson);
        Assert.Equal(ScheduleOwner.Helper, s.ScheduleOwner);
        var text = SettingsFile.ToJson(s);
        Assert.DoesNotContain("password", text);
        Assert.DoesNotContain("extra", text);
    }

    [Fact]
    public void AC_17002_2_out_of_range_fields_fall_back()
    {
        using var dir = new TestDir();
        File.WriteAllText(dir.File("settings.json"), "{\"v\":1,\"auto\":{\"hour\":24,\"minute\":60,\"days\":\"월\",\"which\":\"x\",\"on\":\"yes\"}}");
        var s = SettingsFile.Read(dir.Path);
        Assert.Equal(19, s.Auto.Hour);
        Assert.Equal(30, s.Auto.Minute);
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, s.Auto.Days);
        Assert.Equal(FillWhich.SameDay, s.Auto.Which);
        Assert.False(s.Auto.On);
    }

    [Theory]
    [InlineData("{not json")]
    [InlineData("[1,2]")]
    [InlineData("{\"v\":2,\"auto\":{}}")]
    public void AC_17002_2_broken_file_gives_defaults_and_moves_to_bad(string text)
    {
        using var dir = new TestDir();
        File.WriteAllText(dir.File("settings.json"), text);
        var s = SettingsFile.Read(dir.Path);
        Assert.False(s.Auto.On);
        Assert.Equal(19, s.Auto.Hour);
        Assert.False(File.Exists(dir.File("settings.json")));
        Assert.Equal(text, File.ReadAllText(dir.File("settings.bad.json")));
    }

    [Fact]
    public void AC_17002_2_a_file_held_for_a_moment_is_not_taken_as_empty()
    {
        using var dir = new TestDir();
        var s = ErpAutoSettings.Defaults();
        s.Auto.On = true;
        SettingsFile.Write(dir.Path, s);
        // 백신 등이 잠깐 쥠. 놓는 일은 전용 스레드로: 바쁜 PC에서 Task.Run은 줄을 서다 늦게 놓는다
        var held = new FileStream(Path.Combine(dir.Path, SettingsFile.FileName), FileMode.Open, FileAccess.Read, FileShare.None);
        new System.Threading.Thread(() => { System.Threading.Thread.Sleep(300); held.Dispose(); }) { IsBackground = true }.Start();
        Assert.True(SettingsFile.Read(dir.Path).Auto.On);
        // 끝내 못 읽으면 처음 값이 아니라 못 읽음으로 알린다(그 값을 저장하면 코드 · 규칙이 지워진다)
        using var stuck = new FileStream(Path.Combine(dir.Path, SettingsFile.FileName), FileMode.Open, FileAccess.Read, FileShare.None);
        Assert.Throws<IOException>(() => SettingsFile.Read(dir.Path));
    }

    [Fact]
    public void AC_17002_2_write_then_read_round_trips()
    {
        using var dir = new TestDir();
        var s = ErpAutoSettings.Defaults();
        s.Auto.Hour = 8;
        s.Auto.Minute = 15;
        s.Auto.Which = FillWhich.PrevDay;
        SettingsFile.Write(dir.Path, s);
        SettingsFile.Write(dir.Path, s);
        var back = SettingsFile.Read(dir.Path);
        Assert.Equal(8, back.Auto.Hour);
        Assert.Equal(15, back.Auto.Minute);
        Assert.Equal(FillWhich.PrevDay, back.Auto.Which);
        Assert.Single(Directory.GetFiles(dir.Path));
    }

    [Fact]
    public void AC_17002_5_settings_and_state_text_have_no_secret_or_name_fields()
    {
        var settings = SettingsFile.ToJson(ErpAutoSettings.Defaults());
        var state = new ErpAutoState { Installed = "2026-12-01", AutoOnSince = "2026-12-10", FirstNowDone = true };
        state.Days["2026-12-18"] = new DayState { S = DayStatus.Done, Tries = 1, Cells = 46, How = RunHow.Auto };
        var stateText = StateFile.ToJson(state, "2026-12-19");
        foreach (var bad in new[] { "password", "login", "hospitalName", "hospital\"", "path", ":\\\\", "name", "amount" })
        {
            Assert.DoesNotContain(bad, settings, System.StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(bad, stateText, System.StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public void AC_17002_6_turn_on_needs_first_now_done()
    {
        var s = ErpAutoSettings.Defaults();
        var st = new ErpAutoState { Installed = "2026-12-01" };
        var refused = AutoSwitch.TurnOn(s, st, "2026-12-19");
        Assert.False(refused.Ok);
        Assert.Equal("먼저 [지금 채우기]로 하루를 채워 ERP 숫자를 확인해 주세요.", refused.Message);
        Assert.False(s.Auto.On);
        Assert.Null(st.AutoOnSince);

        st.FirstNowDone = true;
        var ok = AutoSwitch.TurnOn(s, st, "2026-12-19");
        Assert.True(ok.Ok);
        Assert.True(s.Auto.On);
        Assert.Equal("2026-12-19", st.AutoOnSince);

        AutoSwitch.TurnOff(s, st);
        Assert.False(s.Auto.On);
        Assert.Null(st.AutoOnSince);
    }

    [Fact]
    public void AC_17002_6_file_saying_on_without_first_now_done_stays_off()
    {
        var s = ErpAutoSettings.Defaults();
        s.Auto.On = true;
        var st = new ErpAutoState { Installed = "2026-12-01" };
        Assert.False(AutoSwitch.IsOn(s, st));
        st.FirstNowDone = true;
        Assert.True(AutoSwitch.IsOn(s, st));
        Assert.Equal("먼저 [지금 채우기]로 하루를 채워 ERP 숫자를 확인해 주세요.", AutoSwitch.NeedFirstNow);
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, ErpAutoSettings.Defaults().Auto.Days.ToArray());
    }
}
