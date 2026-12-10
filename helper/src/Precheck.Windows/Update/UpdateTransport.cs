using System;
using Precheck.Core.Protocol;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 판 받기·바꾸기가 기록(logs)에만 남기는 오류 번호(helper-direct design.md 7.2·7.3, AC-10809.4). 웹에는 가지 않는다.
/// 받은 판 검사 번호(E-UPDATE-MANIFEST·HASH·SIG·ZIP)는 Core <c>UpdateErrors</c>에 있다. 기록 줄은 번호만 받으므로 판 번호는 남기지 않는다.
/// </summary>
public static class UpdateRunErrors
{
    /// <summary>연결이 안 됨 · 60초 넘음 · 중간에 끊김 · 200도 넘겨주기도 아닌 답.</summary>
    public const string Net = "E-UPDATE-NET";

    /// <summary>주소가 https 허용 host 넷이 아님(넘겨주기 포함) · 넘겨주기 5번 넘음 · Location 없음(AC-10808.4).</summary>
    public const string Host = "E-UPDATE-HOST";

    /// <summary>알림 파일 64KB · zip 20MB를 넘음(AC-10808.4).</summary>
    public const string Size = "E-UPDATE-SIZE";

    /// <summary>풀기 · 이름 바꾸기 · 복사 · 새 도우미 켜기가 실패해 되돌렸다(AC-10810.3).</summary>
    public const string Apply = "E-UPDATE-APPLY";

    /// <summary>새 도우미가 30초 안에 준비됨 신호를 주지 않아 되돌렸다(AC-10810.3). 새 도우미 쪽은 창구를 듣지 못해 신호를 못 줬을 때.</summary>
    public const string Ready = "E-UPDATE-READY";

    /// <summary>되돌리기가 다 되지 않았거나 하나만 잠금을 다시 잡지 못했다.</summary>
    public const string Rollback = "E-UPDATE-ROLLBACK";

    /// <summary>상태 파일(data\update-state.json)을 쓰지 못했다.</summary>
    public const string State = "E-UPDATE-STATE";

    /// <summary>새 도우미가 옛 파일(*.old) · update\ 폴더를 다 지우지 못했다.</summary>
    public const string Cleanup = "E-UPDATE-CLEANUP";

    /// <summary>뜻밖의 예외(버그). 예외 글은 쓰지 않는다.</summary>
    public const string Failed = "E-UPDATE-FAILED";
}

/// <summary>새 판 받기 오류 하나(번호만 싣는다).</summary>
public sealed class UpdateFetchException : HelperException
{
    public UpdateFetchException(string code)
        : base(code)
    {
    }
}

/// <summary>HTTP 답 하나: 번호 · 넘겨줄 곳(Location) · 몸통(200일 때만, 아니면 빈 것).</summary>
public sealed class UpdateReply
{
    public UpdateReply(int status, string? location, byte[]? body)
    {
        Status = status;
        Location = location;
        Body = body ?? new byte[0];
    }

    public int Status { get; }

    public string? Location { get; }

    public byte[] Body { get; }
}

/// <summary>
/// 새 판 HTTP 한 번(design.md 7.2). 넘겨주기는 따라가지 않고 번호 · Location을 돌려준다(받는 쪽 <see cref="UpdateDownloader"/>가 hop마다 검사한다).
/// 몸통은 maxBytes까지만 읽고 넘으면 E-UPDATE-SIZE. 연결이 안 되면 E-UPDATE-NET. 도우미는 <see cref="UpdateHttpTransport"/>를, 시험은 가짜를 넣는다.
/// </summary>
public interface IUpdateTransport
{
    UpdateReply Get(Uri url, int maxBytes);
}
