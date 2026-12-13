using System;
using System.Collections.Generic;
using Precheck.Core.Protocol;

namespace Precheck.Core.Sam;

/// <summary>
/// sam.latest(spec sam-check REQ-13007): 칸 없이 부르면 이 PC의 청구 파일 목록, pick(목록의 번호)이 있으면 그 파일 하나.
/// 파일에 환자 자료가 있어 답은 늘 chunk … end다. 비트 · 병원 등록을 보지 않는다(비트 없는 PC에서도 되고, 바이트는 이 PC 브라우저까지만 간다).
/// </summary>
public static class SamCommands
{
    public const string Name = "sam.latest";

    public static void Register(Dispatcher dispatcher, Func<IReadOnlyList<string>> roots)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (roots == null) throw new ArgumentNullException(nameof(roots));

        dispatcher.Register(Name, (request, sink) =>
        {
            // 명령 표가 pick의 모양(16진 소문자 16자)을 이미 검사했다
            var picked = request.Args.TryGetProperty("pick", out var pick);
            Chunker.Send(sink, request.Id, picked ? SamFolder.Read(roots(), pick.GetString() ?? "") : SamFolder.List(roots()));
        });
    }
}
