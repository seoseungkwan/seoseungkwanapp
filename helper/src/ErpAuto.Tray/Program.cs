using System;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Tray;

/// <summary>
/// 트레이 입구(spec erp-auto TASK-1). 이 어셈블리에서 ITrayView(TASK-6 Ui/) · ITrayRun(TASK-7 Run/) 구현을 하나씩 찾아 잇기만 한다.
/// 둘은 서로 몰라도 된다. exe는 시험 깃발을 받지 않는다
/// </summary>
internal static class Program
{
    [STAThread]
    private static int Main()
    {
        var assembly = typeof(Program).Assembly;
        using var view = TrayWiring.Create<ITrayView>(assembly);
        using var run = TrayWiring.Create<ITrayRun>(assembly);
        TrayWiring.Connect(view, run);
        run.Start();
        view.Run();
        return 0;
    }
}
