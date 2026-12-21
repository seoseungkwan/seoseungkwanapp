using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Ui;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayUi;

/// <summary>트레이 화면(spec erp-auto TASK-6). 글은 승인 시안 docs/mockups/erp-auto/index.html 그대로. 값은 모두 지어낸 것</summary>
public class TrayUiTests
{
    internal static void Sta(Action body)
    {
        Exception? error = null;
        var t = new Thread(() =>
        {
            try { body(); }
            catch (Exception e) { error = e; }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join();
        if (error != null) throw new Exception(error.ToString());
    }

    internal static readonly DateTimeOffset At = new(2026, 12, 19, 19, 33, 0, TimeSpan.FromHours(9));

    internal static TrayState Sample()
    {
        var s = ErpAutoSettings.Defaults();
        s.Auto.On = true;
        s.CodesJson = "{\"v\":1,\"counts\":{\"carm\":[\"CA001\",\"CA002\"]},\"sales\":{\"pt\":[\"MM101\",\"MM102\",\"MM103\",\"MM104\",\"MM105\",\"MM106\",\"MM107\",\"MM108\"]},\"etcNames\":{\"etc1\":\"영양주사\"}}";
        return new TrayState
        {
            Version = "1.0.0",
            Settings = s,
            CanTurnOn = true,
            Uis = UisLink.Ok,
            Erp = ErpLink.LoggedIn,
            ErpCheckedAt = new DateTimeOffset(2026, 12, 19, 9, 12, 0, TimeSpan.FromHours(9)),
            NextLine = "다음 채우기: 오늘 12/19(금) 19:30",
            Codes = new[]
            {
                new CodeRow { Code = "CA001", Name = "씨암유도 주사", Qty = 212 },
                new CodeRow { Code = "CA002", Name = "씨암유도 신경차단", Qty = 87 },
                new CodeRow { Code = "CA003", Name = "씨암 조영제", Qty = 41 },
            },
            CodesAt = "2026-12-19",
        };
    }

    private static LogLine Line(int run, string day, DateTimeOffset at, string status, RunHow how, int tries = 1, int cells = 46, int waited = 0, int files = 6, int notPut = 1) =>
        new() { Run = run, Day = day, At = at, Step = LogStep.Done, Status = status, How = how, Try = tries, Cells = cells, WaitedMinutes = waited, Files = files, NotPut = notPut };

    [Fact]
    public void AC_17014_1_창_제목_상태_줄_탭_넷_아래_줄_판_글()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            Assert.Equal("ERP 자동 마감 (의사랑)", f.Text);
            Assert.Equal(new[] { "자동 채우기", "코드 설정", "ERP 연결", "기록" }, f.TabNames);
            var texts = f.AllTexts();
            foreach (var t in new[] { "의사랑", "통계 로그인됨", "ERP", "로그인됨", "다음 채우기: 오늘 12/19(금) 19:30", "설정 내보내기", "설정 가져오기", "저장", "판 1.0.0 · 새 판은 새 zip으로 깔아요" })
                Assert.Contains(t, texts);
        });
        Assert.Equal("판 1.0.0 · 새 판은 새 zip으로 깔아요", Texts.VersionLine("1.0.0"));
    }

    [Fact]
    public void AC_17014_2_자동_채우기_탭_글()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            var texts = f.AllTexts();
            foreach (var t in new[] { "저절로 채우기", "켜기", "켜짐", "채울 시각", "채울 요일", "월", "일", "채울 날", "그날 것", "전날 것 (아침에 채울 때)", "놓친 날",
                "PC가 꺼져 있었거나 못 한 날도 다음에 채우기 (최근 7일까지)", "지금 채우기", "날짜", "ERP에 이미 적어 둔 날도 새 숫자로 덮어써요." })
                Assert.Contains(t, texts);
            Assert.Contains(texts, t => t.Contains("정한 시각이 되면, PC를 2분 동안 아무도 안 쓸 때 시작해요."));
            Assert.Contains(texts, t => t.Contains("못 하면 10분 뒤에 다시 해요(세 번까지)."));
        });
    }

    [Fact]
    public void AC_17014_3_지금_채우기는_고른_날로_FillNow_내고_도는_중이면_꺼짐()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            var got = new List<UiCommand>();
            f.Command += got.Add;
            var st = Sample();
            f.Render(st);
            f.PickNowDay("2026-12-18");
            f.ClickFillNow();
            Assert.Equal(UiCommandKind.FillNow, got.Single().Kind);
            Assert.Equal("2026-12-18", got.Single().Day);
            st.Phase = TrayPhase.Running;
            st.Run = new RunView { Day = "2026-12-19" };
            f.Render(st);
            Assert.False(f.FillNowEnabled);
        });
    }

    [Fact]
    public void AC_17014_4_ERP_연결_탭_글과_상태()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            var texts = f.AllTexts();
            foreach (var t in new[] { "ERP 창", "상태", "● 로그인됨", "12/19 09:12에 확인", "ERP 창 열기", "의사랑", "통계" })
                Assert.Contains(t, texts);
            Assert.Contains(texts, t => t.Contains(Texts.ErpHelp1));
            Assert.Contains(texts, t => t.Contains(Texts.UisHelp2));
        });
        Assert.Equal("● 로그인 필요", Texts.ErpPill(ErpLink.LoginNeeded).Text);
        Assert.Equal("● 확인 전", Texts.ErpPill(ErpLink.Unknown).Text);
        Assert.Equal("● 켜져 있지 않음", Texts.UisPill(UisLink.NotRunning).Text);
        Assert.Equal("통계가 켜져 있지 않아요", Texts.UisStatus(UisLink.NotRunning).Text);
        Assert.Equal("로그인이 풀렸어요", Texts.ErpStatus(ErpLink.LoginNeeded).Text);
    }

    [Fact]
    public void AC_17014_5_바꾼_것이_있으면_닫기_전에_묻는다()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            Assert.False(f.Dirty);
            f.SetHour(20);
            Assert.True(f.Dirty);
        });
        Assert.Equal("저장하지 않은 것이 있어요. 저장할까요?", Texts.CloseAsk);
    }

    [Fact]
    public void AC_17014_6_창은_900_너비_한_가지()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            Assert.Equal(900, f.ClientSize.Width);
            Assert.Equal(FormBorderStyle.FixedSingle, f.FormBorderStyle);
            Assert.False(f.MaximizeBox);
        });
    }

    [Fact]
    public void AC_17015_1_코드_설정_탭_위_줄과_세_묶음()
    {
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            var texts = f.AllTexts();
            foreach (var t in new[] { "의사랑 코드 목록 3개", "(12/19 받음)", "최근 1년", "의사랑 코드 전부 가져오기", "엑셀에서 불러오기", "의사랑에서 다시 받기",
                "치료별 건수 · 매출", "진료 · 치료현황만", "운영 지표 · 환자현황", "씨암", "SONO", "관절조영", "도수", "충격파", "물리치료", "도수상담", "리푸스", "고른 코드 없음", "고르기" })
                Assert.Contains(t, texts);
        });
    }

    [Fact]
    public void AC_17015_3_코드_고르기_작은_창()
    {
        Sta(() =>
        {
            using var p = new CodePickerForm("씨암", true, Sample().Codes, new[] { "CA001", "CA002" });
            Assert.Equal("씨암 · 건수로 셀 코드 고르기", p.Text);
            p.Search("씨암");
            Assert.Equal("찾은 코드 3개", p.FoundText);
            Assert.Equal("고르기 (2개)", p.OkText);
            Assert.Equal(new[] { "", "코드", "이름", "최근 30일 총투여량" }, p.Heads);
            Assert.Contains("닫기", p.AllTexts());
        });
        Assert.Equal("도수 · 매출로 셀 코드 고르기", Texts.PickTitle("도수", false));
        Assert.Equal(20, Texts.PickMax);
    }

    [Fact]
    public void AC_17015_5_칩은_셋_넘으면_앞_둘과_외_n()
    {
        Assert.Equal(new[] { "MM101", "MM102", "외 6" }, Texts.Chips(new[] { "MM101", "MM102", "MM103", "MM104", "MM105", "MM106", "MM107", "MM108" }));
        Assert.Equal(new[] { "CA001", "CA002", "CA003" }, Texts.Chips(new[] { "CA001", "CA002", "CA003" }));
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            Assert.Contains("외 6", f.AllTexts());
        });
    }

    [Fact]
    public void AC_17015_6_목록에_없는_코드는_직접_넣어_고른다()
    {
        var rows = Texts.PickRows(Array.Empty<CodeRow>(), " ZZ99 ");
        Assert.Single(rows);
        Assert.True(rows[0].Manual);
        Assert.Equal("ZZ99", rows[0].Code);
        Assert.Equal("ZZ99 (목록에 없음)", rows[0].Name);
        Assert.DoesNotContain(Texts.PickRows(Sample().Codes, "CA001"), r => r.Manual);
        Assert.Null(Texts.CleanCode("   "));
        Sta(() =>
        {
            using var p = new CodePickerForm("씨암", true, Array.Empty<CodeRow>(), Array.Empty<string>());
            p.Search("ZZ99");
            p.Toggle(0);
            Assert.Equal(new[] { "ZZ99" }, p.Picked);
            Assert.Equal("고르기 (1개)", p.OkText);
        });
    }

    [Fact]
    public void AC_17016_1_알림_넷의_머리_본문_단추()
    {
        Sta(() =>
        {
            using var t = new ToastForm();
            var st = Sample();
            st.Phase = TrayPhase.Waiting;
            st.Wait = new WaitView { Day = "2026-12-19" };
            t.Render(st);
            Assert.Equal("ERP 자동 마감 · 12/19 채우기 기다리는 중", t.Head);
            Assert.Equal("PC를 쓰는 중이라 기다리고 있어요. 2분 동안 아무도 안 쓰면 시작해요.", t.Body);
            Assert.Equal(new[] { "오늘은 건너뛰기", "지금 시작" }, t.Buttons);
            st.Phase = TrayPhase.Running;
            st.Run = new RunView { Day = "2026-12-19", ReportsDone = 3, MinutesLeft = 3 };
            t.Render(st);
            Assert.Equal("ERP 자동 마감 · 12/19 채우는 중", t.Head);
            Assert.Equal(new[] { "멈추기" }, t.Buttons);
            st.Phase = TrayPhase.Done;
            st.Done = new DoneView { Day = "2026-12-19", Cells = 46, ManualCells = 3 };
            t.Render(st);
            Assert.Equal("12/19 ERP 마감을 채웠어요", t.Head);
            Assert.Equal(new[] { "기록 보기", "ERP 열기" }, t.Buttons);
            st.Phase = TrayPhase.Failed;
            st.Fail = new FailView { Day = "2026-12-19", Code = AutoErrors.UisLogin, RetryAt = new DateTimeOffset(2026, 12, 19, 19, 45, 0, TimeSpan.FromHours(9)), Left = 2 };
            t.Render(st);
            Assert.Equal("12/19 ERP 마감을 못 채웠어요", t.Head);
            Assert.Equal(new[] { "오늘은 건너뛰기", "지금 다시" }, t.Buttons);
        });
    }

    [Fact]
    public void AC_17016_2_채우는_중_단계_셋_도움_줄()
    {
        var run = new RunView { Day = "2026-12-19", Step = RunStep.Export, ReportsDone = 3, ReportsTotal = 6, MinutesLeft = 3 };
        // 지금 받는 보고서(다 받은 수 + 1)
        Assert.Equal(("의사랑 엑셀 받기 4/6", "내원일별환자현황 아래쪽 표"), (Texts.ExportStep(run), Texts.ExportName(run)));
        var walk = new RunView { Step = RunStep.Export, ReportsDone = 1, Rx = new RxStep(3, 12, 0, 0) };
        Assert.Equal(("의사랑 엑셀 받기 2/6", "기간별처방통계 · 처방 3/12"), (Texts.ExportStep(walk), Texts.ExportName(walk)));
        walk.ReportsDone = 2;
        Assert.Equal("내원일별환자현황 위쪽 표", Texts.ExportName(walk));
        walk.ReportsDone = 6;
        Assert.Equal(("의사랑 엑셀 받기 6/6", "예약환자통계 아래쪽 표"), (Texts.ExportStep(walk), Texts.ExportName(walk)));
        Assert.Equal(38, Texts.Progress(run));
        Assert.Equal("마우스와 키보드를 만지지 마세요. 만지면 잠깐 멈췄다가 이어서 해요. 약 3분 남음.", Texts.RunHelp(run));
        run.ByPerson = true;
        Assert.Equal("직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 다만 쉬지 않고 쓰면 못 채우는 칸이 생겨요. 의사랑 통계 화면은 만지지 마세요. 약 3분 남음.", Texts.RunHelp(run));
        run.Step = RunStep.Fill;
        run.StopAsked = true;
        Assert.Equal("ERP에 채우는 중이에요. 이 단계가 끝나면 멈춰요.", Texts.RunHelp(run));
        Sta(() =>
        {
            using var t = new ToastForm();
            var st = Sample();
            st.Phase = TrayPhase.Running;
            st.Run = new RunView { Day = "2026-12-19", ReportsDone = 3, MinutesLeft = 3 };
            var got = new List<UiCommand>();
            t.Command += got.Add;
            t.Render(st);
            var texts = t.AllTexts();
            foreach (var s in new[] { "의사랑 엑셀 받기 4/6", "내원일별환자현황 아래쪽 표", "마감 숫자 계산", "ERP에 채우기" }) Assert.Contains(s, texts);
            t.Press("멈추기");
            Assert.Equal(UiCommandKind.Stop, got.Single().Kind);
        });
    }

    [Fact]
    public void AC_17016_3_다_채움_글()
    {
        Assert.Equal("칸 46개를 채웠어요. 받은 엑셀은 지웠어요.", Texts.DoneBody(new DoneView { Cells = 46 }));
        Assert.Equal("주사1회환자", Texts.ManualLine()); // 신환주사 둘은 세어 채운다(AC-17025.8)
        Assert.Equal("주사1회환자 · 가 · 나 · 다 · 라 외 1개", Texts.ManualLine(new[] { "가", "나", "다", "라", "마" }));
        Assert.Equal("직접 넣을 칸 3개:", Texts.ManualHead(3));
        // 저절로 채운 날도 늘 있는 하나보다 많으면 기록에 알린다(AC-17016.3)
        Assert.Equal("엑셀 6개 받음 · 읽은 뒤 지움", Texts.LogRows(new[] { Line(1, "2026-12-18", At, "done", RunHow.Auto) })[0].Detail);
        Assert.Equal("직접 넣을 칸 5개 남음", Texts.LogRows(new[] { Line(1, "2026-12-18", At, "done", RunHow.Auto, notPut: 5) })[0].Detail);
        // 기다린 날 · 다시 한 날 · 놓친 날도 가려지지 않는다(design 10절)
        Assert.Equal("PC를 쓰는 중이라 12분 기다렸다가 함 · 직접 넣을 칸 5개 남음", Texts.LogRows(new[] { Line(1, "2026-12-18", At, "done", RunHow.Auto, waited: 12, notPut: 5) })[0].Detail);
        Assert.Equal("그날 PC가 꺼져 있었음 · 직접 넣을 칸 5개 남음", Texts.LogRows(new[] { Line(1, "2026-12-18", At, "done", RunHow.Missed, notPut: 5) })[0].Detail);
        Assert.Equal("그날 PC가 꺼져 있었음", Texts.LogRows(new[] { Line(1, "2026-12-18", At, "done", RunHow.Missed) })[0].Detail);
        // 기간 끝 알림: 하나보다 많이 남은 날이 있으면 한 문장 더(AC-17023.5)
        Assert.EndsWith("날마다 1개씩 남아요(주사1회환자).", Texts.RangeEnd(new RangeView()));
        Assert.EndsWith("(주사1회환자). 더 남은 날은 기록에서 봐 주세요.", Texts.RangeEnd(new RangeView { MoreLeft = true }));
        Assert.Equal("엑셀이 없어 비운 칸 4개", Texts.BlankLine(4));
    }

    [Fact]
    public void AC_17025_8_운영_지표_설명()
    {
        var help = Texts.Sections.Single(s => s.Title == "운영 지표 · 환자현황").About;
        Assert.EndsWith("\n주사1회환자는 의사랑 합계로 셀 수 없어 ERP에서 직접 넣어요. 신환주사환자 · 신환주사건수는 씨암 · SONO 건수 코드로 세어 채워요.", help);
    }

    [Fact]
    public void AC_17016_4_못_함_글()
    {
        var f = new FailView { Day = "2026-12-19", Code = AutoErrors.UisLogin, RetryAt = new DateTimeOffset(2026, 12, 19, 19, 45, 0, TimeSpan.FromHours(9)), Left = 2 };
        Assert.Equal("의사랑 통계에 로그인이 안 돼 있어요. 로그인해 두시면 19:45에 다시 해요 (두 번 남음).", Texts.FailBody(f));
        f.Code = AutoErrors.UisSlow;
        f.Left = 1;
        Assert.Equal("의사랑 통계가 응답하지 않아요. 19:45에 다시 해요 (한 번 남음).", Texts.FailBody(f));
        f.Final = true;
        Assert.Equal("의사랑 통계가 응답하지 않았어요. 기록에 까닭을 남겼어요.", Texts.FailBody(f));
        Assert.Equal(new[] { "기록 보기", "지금 다시" }, Texts.FailButtons(f));
    }

    [Fact]
    public void AC_17016_5_다_채움은_10초_뒤_닫히고_초점을_빼앗지_않는다()
    {
        Assert.Equal(10_000, Texts.DoneCloseMs);
        Sta(() =>
        {
            using var t = new ToastForm();
            var st = Sample();
            st.Phase = TrayPhase.Done;
            st.Done = new DoneView { Day = "2026-12-19", Cells = 46, ManualCells = 3 };
            t.Render(st);
            Assert.True(t.AutoClose);
            Assert.True(t.NoActivate);
            st.Phase = TrayPhase.Waiting;
            st.Wait = new WaitView { Day = "2026-12-19" };
            t.Render(st);
            Assert.False(t.AutoClose);
        });
    }

    [Fact]
    public void AC_17017_1_기록_탭_열과_아래_글_최근_것이_위()
    {
        var rows = Texts.LogRows(new[]
        {
            Line(1, "2026-12-18", At.AddDays(-1), "done", RunHow.Auto),
            Line(2, "2026-12-19", At, "done", RunHow.Auto),
        });
        Assert.Equal("12/19 (토)", rows[0].Day);
        Assert.Equal("12/19 19:33", rows[0].When);
        Assert.Equal(new[] { "채운 날", "언제", "어떻게", "결과", "자세히" }, Texts.LogHeads);
        Sta(() =>
        {
            using var f = new SettingsForm();
            var st = Sample();
            st.Log = new[] { Line(2, "2026-12-19", At, "done", RunHow.Auto) };
            f.Render(st);
            Assert.Contains(Texts.LogNote, f.AllTexts());
            Assert.Contains("채움 · 칸 46개", f.AllTexts());
        });
    }

    [Fact]
    public void AC_17017_2_어떻게_결과_자세히_규칙()
    {
        var rows = Texts.LogRows(new[]
        {
            Line(1, "2026-12-15", At.AddDays(-4), AutoErrors.UisLogin, RunHow.Auto, tries: 3),
            Line(2, "2026-12-16", At.AddDays(-2), "done", RunHow.Missed),
            Line(3, "2026-12-17", At.AddDays(-2).AddMinutes(1), AutoErrors.ErpStopped, RunHow.Auto, tries: 1),
            Line(4, "2026-12-17", At.AddDays(-2).AddMinutes(11), "done", RunHow.Auto, tries: 2),
            Line(5, "2026-12-18", At.AddDays(-1), "done", RunHow.Auto, waited: 13),
            Line(6, "2026-12-13", At.AddDays(-6).AddHours(-5), "done", RunHow.Now, cells: 44, notPut: 3),
            Line(7, "2026-12-19", At, "done", RunHow.Auto),
            Line(8, "2026-12-20", At.AddDays(1), AutoErrors.UisLogin, RunHow.Auto, tries: 1),
        }).ToDictionary(r => r.Day + r.How);
        var first = rows["12/20 (일)저절로 (첫 번째)"];
        Assert.Equal("못 함 · 19:43 다시", first.Result.Text);
        Assert.Equal(Tone.Warn, first.Result.Tone);
        Assert.Equal("의사랑 통계에 로그인이 안 돼 있어요", first.Detail);
        Assert.False(first.CanRetry);
        var final = rows["12/15 (화)저절로 (세 번째)"];
        Assert.Equal("못 함", final.Result.Text);
        Assert.Equal(Tone.Bad, final.Result.Tone);
        Assert.Equal("의사랑 통계에 로그인이 안 돼 있었어요", final.Detail);
        Assert.True(final.CanRetry);
        Assert.Equal("그날 PC가 꺼져 있었음", rows["12/16 (수)놓친 날"].Detail);
        Assert.Equal("처음엔 ERP 창 응답 없음 → 10분 뒤 다시", rows["12/17 (목)저절로 (두 번째)"].Detail);
        Assert.Equal("PC를 쓰는 중이라 13분 기다렸다가 함", rows["12/18 (금)저절로"].Detail);
        Assert.Equal("직접 넣을 칸 3개 남음", rows["12/13 (일)지금 채우기"].Detail);
        Assert.Equal("채움 · 칸 44개", rows["12/13 (일)지금 채우기"].Result.Text);
        Assert.Equal("엑셀 6개 받음 · 읽은 뒤 지움", rows["12/19 (토)저절로"].Detail);
        Assert.Equal(Tone.Ok, rows["12/19 (토)저절로"].Result.Tone);
    }

    [Fact]
    public void AC_17017_4_90일_지난_기록은_지운다()
    {
        var dir = Path.Combine(Path.GetTempPath(), "erp-auto-logprune-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            foreach (var n in new[] { "2026-08.log", "2026-09.log", "2026-10.log", "2026-12.log", "note.txt" }) File.WriteAllText(Path.Combine(dir, n), "x");
            var gone = LogPrune.Run(dir, At);
            Assert.Equal(new[] { "2026-08.log" }, gone.OrderBy(x => x).ToArray());
            Assert.True(File.Exists(Path.Combine(dir, "2026-09.log")));
            Assert.True(File.Exists(Path.Combine(dir, "note.txt")));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public void AC_17002_4_설정_가져오기_내보내기()
    {
        var current = ErpAutoSettings.Defaults();
        current.Auto.On = true;
        var good = Encoding.UTF8.GetBytes("{\"v\":1,\"auto\":{\"on\":false,\"hour\":8,\"minute\":7,\"days\":[1,2],\"which\":\"prevDay\",\"missed\":false},\"scheduleOwner\":\"helper\"}");
        var got = Texts.ImportSettings(good, current)!;
        Assert.Equal(8, got.Auto.Hour);
        Assert.Equal(5, got.Auto.Minute);
        Assert.True(got.Auto.On);
        Assert.Equal(ScheduleOwner.Standalone, got.ScheduleOwner);
        Assert.Null(Texts.ImportSettings(Encoding.UTF8.GetBytes("{\"x\":1}"), current));
        var big = new byte[64 * 1024 + 1];
        Assert.Null(Texts.ImportSettings(big, current));
        Assert.Equal("이 파일은 ERP 자동 마감 설정 파일이 아니에요.", Texts.ImportBad);
        Assert.Equal("ERP자동마감_설정.json", Texts.ExportFileName);
        Sta(() =>
        {
            using var f = new SettingsForm();
            f.Render(Sample());
            var gotCmd = new List<UiCommand>();
            f.Command += gotCmd.Add;
            Assert.True(f.ApplyImport(good));
            Assert.True(f.Dirty);
            Assert.Empty(gotCmd);
            Assert.False(f.ApplyImport(Encoding.UTF8.GetBytes("nope")));
            f.ClickSave();
            Assert.Equal(UiCommandKind.SaveSettings, gotCmd.Single().Kind);
            Assert.Equal(8, gotCmd.Single().Settings!.Auto.Hour);
        });
    }

    [Fact]
    public void AC_17014_1_TrayView는_ITrayView_하나()
    {
        var views = typeof(TrayView).Assembly.GetTypes().Where(t => t.IsClass && !t.IsAbstract && typeof(ITrayView).IsAssignableFrom(t)).ToList();
        Assert.Single(views);
    }

    [Fact]
    public void AC_17016_2_minutes_left_counts_the_reports_still_to_get()
    {
        var run = new RunView { Day = "2026-12-19", Step = RunStep.Export, ReportsDone = 0, ReportsTotal = 6 };
        Assert.EndsWith("약 4분 남음.", Texts.RunHelp(run));
        // 환자 줄을 볼 코드 20개면 2분 더(보고서 2를 받은 뒤에는 안 더함)
        run.Codes = 20;
        Assert.EndsWith("약 6분 남음.", Texts.RunHelp(run));
        // 환자 줄을 보는 중이면 남은 줄(지금 줄 포함) × 12초
        run.ReportsDone = 1;
        run.Rx = new RxStep(3, 12, 0, 0);
        Assert.EndsWith("약 6분 남음.", Texts.RunHelp(run));
        run.Rx = new RxStep(12, 12, 0, 0);
        Assert.EndsWith("약 4분 남음.", Texts.RunHelp(run));
        run.ReportsDone = 2;
        Assert.EndsWith("약 3분 남음.", Texts.RunHelp(run));
        run.ReportsDone = 5;
        Assert.EndsWith("약 2분 남음.", Texts.RunHelp(run));
        run.ReportsDone = 6;
        Assert.EndsWith("약 1분 남음.", Texts.RunHelp(run));
        run.Step = RunStep.Fill;
        run.ReportsDone = 0;
        Assert.EndsWith("약 1분 남음.", Texts.RunHelp(run));
    }

    /// <summary>이 스레드가 만든 설정 창 가운데 보이는 것</summary>
    private static SettingsForm? Shown() => Application.OpenForms.OfType<SettingsForm>().FirstOrDefault(f => f.IsHandleCreated && !f.InvokeRequired && f.Visible);

    private static object Field(object o, string name) => o.GetType().GetField(name, System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!.GetValue(o)!;

    [Fact]
    public void AC_17019_9_open_waits_for_the_saved_settings_and_the_icon_waits_for_run()
    {
        Sta(() =>
        {
            using var view = new TrayView();
            // 둘째 트레이는 화면만 만들고 끝난다 → 그때 아이콘을 보이면 시계 옆에 죽은 아이콘이 남는다
            Assert.False(((NotifyIcon)Field(view, "icon")).Visible);
            // 저장한 설정을 받기 전에 열면 처음 값을 저장해 버릴 수 있다
            view.Open();
            Assert.Null(Shown());
            view.Show(Sample());
            Assert.NotNull(Shown());
            Shown()!.Hide();
            view.Show(Sample());
            Assert.Null(Shown());
        });
    }

    [Fact]
    public void AC_17010_1_open_restores_a_minimized_window_and_keeps_the_tab()
    {
        Sta(() =>
        {
            using var view = new TrayView();
            view.Show(Sample());
            view.Open();
            var form = Shown()!;
            form.SelectTab(1);
            form.WindowState = FormWindowState.Minimized;
            view.Open();
            Assert.Equal(FormWindowState.Normal, form.WindowState);
            Assert.Equal(1, ((TabControl)Field(form, "tabs")).SelectedIndex);
            Assert.False(form.TopMost);
            form.Hide();
            view.Open();
            Assert.True(form.Visible);
            form.Hide();
        });
    }
}
