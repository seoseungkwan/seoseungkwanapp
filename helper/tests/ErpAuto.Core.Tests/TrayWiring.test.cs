using System;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class TrayWiringTests
{
    public sealed class FakeView : ITrayView
    {
        public TrayState? Last;
        public event Action<UiCommand>? Command;
        public void Show(TrayState state) => Last = state;
        public void Run() => Command?.Invoke(UiCommand.Of(UiCommandKind.FillNow));
        public void Dispose() { }
    }

    public sealed class FakeRun : ITrayRun
    {
        public UiCommand? Got;
        public event Action<TrayState>? Changed;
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
    public void AC_17001_1_missing_or_two_implementations_throw()
    {
        Assert.Throws<InvalidOperationException>(() => TrayWiring.Create<ITrayView>(new[] { typeof(string) }));
        Assert.Throws<InvalidOperationException>(() => TrayWiring.Create<ITrayRun>(new[] { typeof(FakeRun), typeof(FakeRun2) }));
    }

    public sealed class FakeRun2 : ITrayRun
    {
        public event Action<TrayState>? Changed { add { } remove { } }
        public void Start() { }
        public void Handle(UiCommand command) { }
        public void Dispose() { }
    }

    [Fact]
    public void AC_17001_2_core_version_is_erp_auto_props()
    {
        Assert.Equal("1.0.1", TrayState.ProductVersion);
        Assert.Equal(new Version(1, 0, 1, 0), typeof(TrayState).Assembly.GetName().Version);
    }
}
