using System.Collections.Generic;
using System.Linq;
using System.Windows.Forms;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Ui;
using ErpAuto.Windows.Tests.TrayUi;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec uis-helper TASK-3 AC-18102.4의 도우미 창 쪽: [병원 연결 지우기]는 묻고 나서만 지운다
[Collection(DoorCollection.Name)]
public class ForgetUiTests
{
    private static IEnumerable<Control> All(Control root) => root.Controls.Cast<Control>().SelectMany(c => new[] { c }.Concat(All(c)));

    [Fact(DisplayName = "AC-18102.4 도우미 창 [병원 연결 지우기]는 확인을 누른 때만 지우고, 연결이 없으면 눌리지 않는다")]
    public void AsksFirst() => TrayUiTests.Sta(() =>
    {
        using var form = new SettingsForm();
        var got = new List<UiCommand>();
        var asked = new List<string>();
        var yes = false;
        form.Command += got.Add;
        form.Ask = text => { asked.Add(text); return yes; };
        var button = All(form).OfType<Button>().Single(b => b.Text == "병원 연결 지우기");

        var state = TrayUiTests.Sample();
        form.Render(state);
        Assert.False(button.Enabled);

        state.Paired = true;
        form.Render(state);
        Assert.True(button.Enabled);
        form.ClickForget();
        Assert.Empty(got);
        Assert.Contains("불러온 자료", asked.Single());
        Assert.Contains("ERP 코드 설정과 시간표는 그대로", asked.Single());
        yes = true;
        form.ClickForget();
        Assert.Equal(UiCommandKind.ForgetClinic, got.Single().Kind);
    });
}
