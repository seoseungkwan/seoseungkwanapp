using System;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class TrayWiringTests
{
    public sealed class FakeView : ITrayView
    {
        public TrayState? Last;
        public int Opened;
        public event Action<UiCommand>? Command;
        public void Show(TrayState state) => Last = state;
        public void Open() => Opened++;
        public void Run() => Command?.Invoke(UiCommand.Of(UiCommandKind.FillNow));
        public void Dispose() { }
    }

    public sealed class FakeRun : ITrayRun
    {
        public UiCommand? Got;
        public event Action<TrayState>? Changed;
        public event Action? OpenAsked;
        public void Ask() => OpenAsked?.Invoke();
        public void Start() => Changed?.Invoke(new TrayState { NextLine = ScheduleTextProbe });
        public void Handle(UiCommand command) => Got = command;
        public void Dispose() { }
        public const string ScheduleTextProbe = "저절로 채우기 꺼짐";
    }

    [Fact]
    public void AC_17001_1_tray_program_finds_view_and_run_by_reflection()
    {
        var types = new[] { typeof(string), typeof(FakeView), typeof(FakeRun), typeof(ITrayView) };
        var view = (FakeView)TrayWiring.Create<ITrayView>(types);
        var run = (FakeRun)TrayWiring.Create<ITrayRun>(types);
        TrayWiring.Connect(view, run);
        run.Start();
        Assert.Equal(FakeRun.ScheduleTextProbe, view.Last!.NextLine);
        view.Run();
        Assert.Equal(UiCommandKind.FillNow, run.Got!.Kind);
    }

    [Fact]
    public void AC_17010_1_second_tray_signal_opens_the_settings_window()
    {
        var view = new FakeView();
        var run = new FakeRun();
        TrayWiring.Connect(view, run);
        run.Start();
        Assert.Equal(0, view.Opened);
        run.Ask();
        Assert.Equal(1, view.Opened);
    }

    [Fact]
    public void AC_17001_1_missing_or_two_implementations_throw()
    {
        Assert.Throws<InvalidOperationException>(() => TrayWiring.Create<ITrayView>(new[] { typeof(string) }));
        Assert.Throws<InvalidOperationException>(() => TrayWiring.Create<ITrayRun>(new[] { typeof(FakeRun), typeof(FakeRun2) }));
    }

    public sealed class FakeRun2 : ITrayRun
    {
        public event Action<TrayState>? Changed { add { } remove { } }
        public event Action? OpenAsked { add { } remove { } }
        public void Start() { }
        public void Handle(UiCommand command) { }
        public void Dispose() { }
    }

    [Fact]
    public void AC_17001_2_core_version_is_erp_auto_props()
    {
        Assert.Equal("1.0.2", TrayState.ProductVersion);
        Assert.Equal(new Version(1, 0, 2, 0), typeof(TrayState).Assembly.GetName().Version);
    }
}
