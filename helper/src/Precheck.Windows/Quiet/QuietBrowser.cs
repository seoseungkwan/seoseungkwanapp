using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using Precheck.Core.Protocol;
using Precheck.Windows.Erp;

namespace Precheck.Windows.Quiet;

/// <summary>조용한 올리기가 도는 브라우저 하나. 놓으면(Dispose) 딸린 것까지 끝난다. 시험은 가짜를 넣는다.</summary>
public interface IQuietBrowser : IDisposable
{
    /// <summary>스스로 끝나기를 기다린다. 끝났으면 true.</summary>
    bool WaitForExit(TimeSpan timeout);

    /// <summary>창구에 붙은 이 연결이 그 브라우저의 것인가.</summary>
    bool Owns(TcpClient client);
}

/// <summary>
/// 조용한 쪽을 여는 브라우저(spec quiet-upload AC-18206.4, ADR-100, design.md 1절). 늘 쓰는 크롬이 아니라 도우미 전용 자리(data\quiet-browser)로 따로, 창 없이 켠다:
/// 평소 크롬에 창을 하나 더 열면 화면에 보이고 치던 글자를 빼앗는다(2026-12-22 재 봄).
/// 전용 자리는 처음이라 '로컬 네트워크 접근' 허용이 없고 물어볼 사람도 없어, 이 브라우저에만 그 검사를 끈다. 이 브라우저는 우리 고정 주소 하나만 열고,
/// 창구는 지금처럼 Origin · 같은 윈도 사용자를 본다. 여는 주소는 도우미 안 명령 표의 origin + /quiet(오늘만이면 뒤에 ?only=today)뿐이고 바깥에서 받지 않는다.
/// 의사랑 도우미(spec uis-helper AC-18118.1)는 제 자료 폴더와 <see cref="UisPagePath"/>로 연다.
/// </summary>
public static class QuietBrowser
{
    /// <summary>브라우저 자리(도우미 data 폴더 아래). 로그인 정보는 없다.</summary>
    public const string Folder = "quiet-browser";

    public const string PagePath = "/quiet";

    /// <summary>의사랑 도우미의 조용한 쪽(spec uis-helper AC-18118.1).</summary>
    public const string UisPagePath = "/uis-pull";

    /// <summary>오늘 숫자만 올리는 쪽(AC-18208.4).</summary>
    public const string OnlyTodayQuery = "?only=today";

    /// <summary>브라우저마다 자리 하나: &lt;data&gt;\quiet-browser\chrome · edge.</summary>
    public static string ProfileFolder(string dataDirectory, string kind)
    {
        if (string.IsNullOrEmpty(dataDirectory) || !Path.IsPathRooted(dataDirectory)) throw new ArgumentException("data 폴더는 절대 경로다", nameof(dataDirectory));
        if (kind != BrowserFinder.Chrome && kind != BrowserFinder.Edge) throw new ArgumentException("모르는 브라우저다", nameof(kind));
        return Path.Combine(dataDirectory, Folder, kind);
    }

    /// <summary>켜는 인자. 뒤쪽 것들은 쓰지 않는 일(확장 · 동기화 · 부품 받기 · 그림 카드 · 소리)을 줄인다. 보안 장치는 끄지 않는다.</summary>
    public static string Arguments(CommandTable table, string profileFolder, bool onlyToday = false, string page = PagePath)
    {
        if (table == null) throw new ArgumentNullException(nameof(table));
        return "\"--user-data-dir=" + profileFolder + "\" --headless=new --disable-features=LocalNetworkAccessChecks"
            + " --no-first-run --no-default-browser-check --disable-extensions --disable-sync --disable-background-networking --disable-component-update"
            + " --disable-gpu --mute-audio " + table.Origin + page + (onlyToday ? OnlyTodayQuery : "");
    }

    /// <summary>찾은 차례(크롬 → 엣지)대로 켜 보고 처음 켜진 것을 준다. 없으면 null.</summary>
    public static IQuietBrowser? Start(IReadOnlyList<BrowserChoice> choices, string dataDirectory, CommandTable table, bool onlyToday = false, string page = PagePath)
    {
        if (choices == null) throw new ArgumentNullException(nameof(choices));
        foreach (var choice in choices)
        {
            var profile = ProfileFolder(dataDirectory, choice.Kind);
            try
            {
                Directory.CreateDirectory(profile);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                // 예외 글(경로)은 쓰지 않는다
                return null;
            }
            var started = JobProcess.Start(choice.Exe, Arguments(table, profile, onlyToday, page));
            if (started != null) return started;
        }
        return null;
    }
}
