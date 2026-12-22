using System;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class LogLineTests
{
    private static LogLine Sample() => new()
    {
        At = new DateTimeOffset(2026, 12, 19, 19, 32, 5, TimeSpan.FromHours(9)),
        Run = 12, Step = LogStep.Done, Day = "2026-12-19", Report = 0, Status = "done",
        Files = 6, Cells = 46, NotPut = 0, Blank = 3, WaitedMinutes = 4, Ms = 183000, Try = 1, How = RunHow.Auto,
    };

    [Fact]
    public void AC_17017_3_line_is_fixed_fields_only()
    {
        var text = Sample().Format();
        Assert.Equal("2026-12-19T19:32:05+09:00\t12\tdone\t2026-12-19\t0\tdone\t6\t46\t0\t3\t4\t183000\t1\tauto", text);
        Assert.Equal(14, text.Split('\t').Length);
        var back = LogLine.Parse(text)!;
        Assert.Equal(Sample().Format(), back.Format());
    }

    [Theory]
    [InlineData("가짜 환자")]
    [InlineData("C:\\out\\a.xls")]
    [InlineData("7340917")]
    public void AC_17017_3_status_field_refuses_free_text(string status)
    {
        var line = Sample();
        line.Status = status;
        Assert.Throws<ArgumentException>(() => line.Format());
        Assert.Null(LogLine.Parse(Sample().Format().Replace("\tdone\t6", "\t" + status + "\t6")));
    }

    [Fact]
    public void AC_17017_3_status_can_be_error_code_and_file_name_is_month()
    {
        var line = Sample();
        line.Status = "E-AUTO-UIS-LOGIN";
        line.Day = null;
        Assert.Contains("\t-\t0\tE-AUTO-UIS-LOGIN\t", line.Format());
        Assert.Equal("2026-12.log", LogLine.FileName(line.At));
    }
}
