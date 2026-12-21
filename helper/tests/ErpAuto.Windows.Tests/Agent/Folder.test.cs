using System.IO;
using System.Security.AccessControl;
using System.Security.Principal;
using ErpAuto.Agent;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-5 REQ-17012: 받는 폴더 검사 · 읽고 바로 지움 · 다시 지점 안 따라감
public class FolderTests
{
    private static readonly string[] Owners = { "S-1-5-32-544", "S-1-5-18" };

    [Fact]
    public void AC_17012_1_install_sddl_text_passes_agent_check()
    {
        // 설치가 적는 줄(TASK-8): Seoseungkwan은 Users 읽기만 더함, ErpAuto · out은 SYSTEM · Administrators뿐
        Assert.Null(FolderRules.SddlProblem("O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)", Owners));
        Assert.Null(FolderRules.SddlProblem("O:BAD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)", Owners));
        Assert.Null(FolderRules.SddlProblem("O:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)", Owners));
    }

    [Fact]
    public void AC_17012_2_sddl_bad_owner_or_users_write_refused()
    {
        Assert.Equal("E-AUTO-FOLDER", FolderRules.SddlProblem("O:BUD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)", Owners));
        Assert.Equal("E-AUTO-FOLDER", FolderRules.SddlProblem("O:BAD:PAI(A;OICI;FA;;;BA)(A;OICI;0x1301bf;;;BU)", Owners));
        Assert.Equal("E-AUTO-FOLDER", FolderRules.SddlProblem("O:BAD:PAI(A;OICI;FA;;;BA)(A;OICI;FA;;;WD)", Owners));
        Assert.Equal("E-AUTO-FOLDER", FolderRules.SddlProblem("O:BAD:PAI(A;OICI;FA;;;BA)(A;OICI;GW;;;AU)", Owners));
        Assert.Equal("E-AUTO-FOLDER", FolderRules.SddlProblem("O:BAD:PAI(A;OICI;FA;;;BA)(A;;0x4;;;BU)", Owners));
        Assert.Equal("E-AUTO-FOLDER", FolderRules.SddlProblem("깨진 글", Owners));
    }

    [Fact]
    public void AC_17012_2_temp_folder_under_my_rights_creates_run_folder()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var folders = AgentKit.Folders(temp);
            using var run = folders.Create();
            Assert.True(Directory.Exists(run.Path));
            Assert.Equal(folders.Out, Path.GetDirectoryName(run.Path));
            Assert.Null(folders.Problem(run.Path));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_2_users_write_on_a_segment_refused_and_nothing_deleted()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var folders = AgentKit.Folders(temp);
            using (folders.Create()) { }
            var left = Directory.CreateDirectory(Path.Combine(folders.Out, "left")).FullName;
            var erp = Path.Combine(temp, "Seoseungkwan", "ErpAuto");
            var acl = Directory.GetAccessControl(erp);
            acl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier("S-1-5-32-545"), FileSystemRights.Modify, AccessControlType.Allow));
            Directory.SetAccessControl(erp, acl);

            var e = Assert.Throws<AgentException>(() => folders.Create());
            Assert.Equal("E-AUTO-FOLDER", e.Code);
            Assert.Equal("E-AUTO-FOLDER", Assert.Throws<AgentException>(() => folders.CleanLeftovers()).Code);
            Assert.True(Directory.Exists(left));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_2_reparse_segment_refused()
    {
        var temp = AgentKit.NewTemp();
        var elsewhere = AgentKit.NewTemp();
        try
        {
            Directory.CreateDirectory(Path.Combine(temp, "Seoseungkwan"));
            Directory.CreateDirectory(Path.Combine(elsewhere, "out"));
            AgentKit.Junction(Path.Combine(temp, "Seoseungkwan", "ErpAuto"), elsewhere);
            var folders = AgentKit.Folders(temp);
            Assert.Equal("E-AUTO-FOLDER", Assert.Throws<AgentException>(() => folders.Create()).Code);
            Assert.Empty(Directory.GetDirectories(Path.Combine(elsewhere, "out")));
        }
        finally
        {
            AgentKit.Wipe(Path.Combine(temp, "Seoseungkwan", "ErpAuto"));
            AgentKit.Wipe(temp);
            AgentKit.Wipe(elsewhere);
        }
    }

    [Fact]
    public void AC_17012_2_delete_does_not_follow_reparse_points()
    {
        var temp = AgentKit.NewTemp();
        var elsewhere = AgentKit.NewTemp();
        try
        {
            var keep = Path.Combine(elsewhere, "keep.txt");
            File.WriteAllText(keep, "x");
            var folders = AgentKit.Folders(temp);
            var run = folders.Create();
            AgentKit.Junction(Path.Combine(run.Path, "link"), elsewhere);
            File.WriteAllText(Path.Combine(run.Path, "a.xls"), "x");
            run.Dispose();
            Assert.False(Directory.Exists(run.Path));
            Assert.True(File.Exists(keep));
        }
        finally { AgentKit.Wipe(temp); AgentKit.Wipe(elsewhere); }
    }

    [Fact]
    public void AC_17012_3_file_deleted_right_after_read_and_outside_file_refused()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var folders = AgentKit.Folders(temp);
            using var run = folders.Create();
            var file = Path.Combine(run.Path, "a.xls");
            File.WriteAllBytes(file, new byte[] { 1, 2, 3 });
            Assert.Equal(new byte[] { 1, 2, 3 }, run.ReadAndDelete(file));
            Assert.False(File.Exists(file));

            var outside = Path.Combine(temp, "outside.xls");
            File.WriteAllBytes(outside, new byte[] { 9 });
            Assert.Equal("E-AUTO-FOLDER", Assert.Throws<AgentException>(() => run.ReadAndDelete(outside)).Code);
            Assert.True(File.Exists(outside));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_6_file_held_with_shared_write_is_read_emptied_and_never_keeps_rows()
    {
        // 한셀이 저장된 .xls를 열어 잡은 흉내: 함께 읽기 · 쓰기는 되고 지우기는 안 됨
        var temp = AgentKit.NewTemp();
        try
        {
            var folders = AgentKit.Folders(temp);
            using var run = folders.Create();
            var file = Path.Combine(run.Path, "a.xls");
            File.WriteAllBytes(file, new byte[] { 1, 2, 3 });
            using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite))
            {
                Assert.Equal(new byte[] { 1, 2, 3 }, run.ReadAndDelete(file));
                Assert.True(run.Shared);
                Assert.Equal(0, new FileInfo(file).Length);
                Assert.False(folders.HasRows());
            }
            run.Dispose();
            Assert.False(Directory.Exists(run.Path));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_6_file_that_can_neither_be_emptied_nor_deleted_stops_with_left()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var folders = AgentKit.Folders(temp);
            using var run = folders.Create();
            var file = Path.Combine(run.Path, "a.xls");
            File.WriteAllBytes(file, new byte[] { 1, 2, 3 });
            using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                Assert.Equal("E-AUTO-UIS-LEFT", Assert.Throws<AgentException>(() => run.ReadAndDelete(file)).Code);
                Assert.True(folders.HasRows());
            }
            Assert.Equal(0, folders.CleanLeftovers());
            Assert.False(folders.HasRows());
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_6_file_let_go_within_five_seconds_is_deleted()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var file = Path.Combine(run.Path, "a.xls");
            File.WriteAllBytes(file, new byte[] { 1, 2, 3 });
            var held = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
            using var letGo = new System.Threading.Timer(_ => held.Dispose(), null, 1500, System.Threading.Timeout.Infinite);
            Assert.Equal(new byte[] { 1, 2, 3 }, run.ReadAndDelete(file));
            Assert.False(File.Exists(file));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17011_16_file_nobody_may_read_is_read_code()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var gone = Path.Combine(run.Path, "gone.xls");
            Assert.Equal("E-AUTO-UIS-READ", Assert.Throws<AgentException>(() => run.ReadAndDelete(gone)).Code);
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_2_emptying_does_not_follow_reparse_points()
    {
        var temp = AgentKit.NewTemp();
        var elsewhere = AgentKit.NewTemp();
        try
        {
            var keep = Path.Combine(elsewhere, "keep.txt");
            File.WriteAllText(keep, "x");
            var folders = AgentKit.Folders(temp);
            using (folders.Create()) { }
            AgentKit.Junction(Path.Combine(folders.Out, "link"), elsewhere);
            using (new FileStream(keep, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite))
            {
                Assert.False(folders.HasRows());
                folders.CleanLeftovers();
            }
            Assert.Equal("x", File.ReadAllText(keep));
        }
        finally { AgentKit.Wipe(temp); AgentKit.Wipe(elsewhere); }
    }

    [Fact]
    public void AC_17012_3_leftover_run_folders_removed_on_start()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var folders = AgentKit.Folders(temp);
            using (folders.Create()) { }
            var left = Directory.CreateDirectory(Path.Combine(folders.Out, "old-run")).FullName;
            File.WriteAllText(Path.Combine(left, "x.xls"), "x");
            Assert.Equal(0, folders.CleanLeftovers());
            Assert.Empty(Directory.GetFileSystemEntries(folders.Out));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17012_2_default_folder_line_is_programdata_out()
    {
        var d = RunFolders.Default();
        Assert.EndsWith(Path.Combine("Seoseungkwan", "ErpAuto", "out"), d.Out);
        Assert.StartsWith(System.Environment.GetFolderPath(System.Environment.SpecialFolder.CommonApplicationData), d.Out);
    }
}
