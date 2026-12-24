namespace Precheck.Windows.Tests.Input;

/// <summary>
/// 가짜 외래진료실의 도구 줄(bit-open 시험용). FakeBit의 mode가 'open'으로 시작할 때만 붙고, 내원내역 창은 [외래환자]를 누르면 뜬다.
/// 진짜(Infragistics 도구 줄, 2026-12-24)처럼 접근성 이름이 DockTop인 칸에서 두 층 내려가면 누르기 단추가 있고, 창은 0.3초 뒤에 뜬다. 누를 때마다 .pressed에 한 글자를 적는다.
/// mode 뒤 낱말(+로 잇는다): none([외래환자] 없음) · two(둘) · gray(꺼짐) · never(눌러도 안 뜸) · hold(창은 뜨지만 누르기의 답이 3초 늦음) · ask(누르면 묻는 창이 떠서 답이 안 옴, 닫히면 .asked-closed) ·
/// blocked(본 화면 앞에 다른 창) · shown(처음부터 내원내역이 떠 있음) · lists(내원내역이 둘) · slow(로그인 창이 1.5초 먼저).
/// </summary>
internal static class FakeTools
{
    /// <summary>도구 줄 글. 한글은 인자로 넘긴다. 이름 앞뒤에 빈칸이 섞여 있어도 되고, 비슷한 이름 · 누르기 단추가 아닌 같은 이름은 아니다.</summary>
    public static readonly string[] Words = { " 외래환자 ", "외래환자조회", "외래환자" };

    // C# 5(.NET Framework csc). FakeBit의 Code와 함께 컴파일한다
    public const string Code = @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Windows.Forms;

static class FakeTools
{
    public static bool Has(string mode, string word) { return Array.IndexOf(mode.Split('+'), word) > 0; }

    // 본 화면보다 먼저 뜨는 로그인 창
    public static void Login()
    {
        var login = new Form { Text = ""login"", Width = 200, Height = 120 };
        var done = new System.Windows.Forms.Timer { Interval = 1500 };
        done.Tick += delegate { done.Stop(); login.Close(); };
        done.Start();
        login.ShowDialog();
    }

    public static void Add(Form main, Form visits, string mode, string record, string[] a)
    {
        Action press = delegate
        {
            File.AppendAllText(record + "".pressed"", ""1"");
            if (Has(mode, ""never"")) return;
            if (Has(mode, ""ask""))
            {
                MessageBox.Show(main, ""ask"", ""BIT"");
                File.WriteAllText(record + "".asked-closed"", ""1"");
                return;
            }
            if (Has(mode, ""hold""))
            {
                visits.Show(main);
                Thread.Sleep(3000);
                return;
            }
            var later = new System.Windows.Forms.Timer { Interval = 300 };
            later.Tick += delegate { later.Stop(); visits.Show(main); };
            later.Start();
        };
        var tools = new List<FakeTool>();
        tools.Add(new FakeTool(a[18], AccessibleRole.PushButton, 0, delegate { File.AppendAllText(record + "".pressed"", ""x""); }));
        tools.Add(new FakeTool(a[19], AccessibleRole.StaticText, 0, delegate { File.AppendAllText(record + "".pressed"", ""y""); }));
        for (var i = 0; !Has(mode, ""none"") && i < (Has(mode, ""two"") ? 2 : 1); i++)
        {
            tools.Add(new FakeTool(a[17], AccessibleRole.PushButton, Has(mode, ""gray"") ? AccessibleStates.Unavailable : AccessibleStates.Focusable, press));
        }
        main.Controls.Add(new FakeDock(tools) { Left = 220, Top = 40, Width = 380, Height = 25 });
        main.Shown += delegate
        {
            if (Has(mode, ""shown"")) visits.Show(main);
            if (Has(mode, ""lists""))
            {
                visits.Show(main);
                new Form { Text = visits.Text, Width = 300, Height = 200, ShowInTaskbar = false }.Show(main);
            }
            if (!Has(mode, ""blocked"")) return;
            main.BeginInvoke((MethodInvoker)delegate
            {
                MessageBox.Show(main, ""notice"", ""BIT"");
                File.WriteAllText(record + "".notice-closed"", ""1"");
            });
        };
    }
}

class FakeTool
{
    public readonly string Name; public readonly AccessibleRole Role; public readonly AccessibleStates State; public readonly Action Press;
    public FakeTool(string name, AccessibleRole role, AccessibleStates state, Action press) { Name = name; Role = role; State = state; Press = press; }
}

class FakeDock : Control
{
    public readonly List<FakeTool> Tools;
    public FakeDock(List<FakeTool> tools) { Tools = tools; Name = ""Dock_Area_Top""; AccessibleName = ""DockTop""; }
    protected override AccessibleObject CreateAccessibilityInstance() { return new FakeDockAcc(this); }
}

class FakeDockAcc : Control.ControlAccessibleObject
{
    readonly FakeDock dock;
    public FakeDockAcc(FakeDock d) : base(d) { dock = d; }
    public override int GetChildCount() { return 2; }
    public override AccessibleObject GetChild(int i) { return new FakeBarAcc(this, i == 0 ? new List<FakeTool>() : dock.Tools); }
}

class FakeBarAcc : AccessibleObject
{
    readonly AccessibleObject parent; readonly List<FakeTool> tools;
    public FakeBarAcc(AccessibleObject p, List<FakeTool> t) { parent = p; tools = t; }
    public override string Name { get { return ""bar""; } set { } }
    public override AccessibleRole Role { get { return AccessibleRole.ToolBar; } }
    public override AccessibleObject Parent { get { return parent; } }
    public override int GetChildCount() { return tools.Count; }
    public override AccessibleObject GetChild(int i) { return new FakeToolAcc(this, tools[i]); }
}

class FakeToolAcc : AccessibleObject
{
    readonly AccessibleObject parent; readonly FakeTool tool;
    public FakeToolAcc(AccessibleObject p, FakeTool t) { parent = p; tool = t; }
    public override string Name { get { return tool.Name; } set { } }
    public override AccessibleRole Role { get { return tool.Role; } }
    public override AccessibleStates State { get { return tool.State; } }
    public override AccessibleObject Parent { get { return parent; } }
    public override int GetChildCount() { return 0; }
    public override string DefaultAction { get { return ""Press""; } }
    public override void DoDefaultAction() { tool.Press(); }
}
";
}
