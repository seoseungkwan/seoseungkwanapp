using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace Precheck.Core.Kakao;

/// <summary>솔라피에 이어 둔 카톡 채널(spec kakao-alimtalk AC-11325.1). 함께 오는 채널 관리자 번호 · 발신 프로필 열쇠는 읽지 않는다.</summary>
public sealed class SolapiChannel
{
    public const int MaxName = 40;

    private SolapiChannel(string id, string name, string searchId)
    {
        Id = id;
        Name = name;
        SearchId = searchId;
    }

    public string Id { get; }

    /// <summary>채널 이름. 솔라피가 안 주면 검색용 아이디, 그것도 없으면 채널 번호.</summary>
    public string Name { get; }

    public string SearchId { get; }

    /// <summary>channelList의 한 줄. 번호 꼴이 틀리면 null.</summary>
    internal static SolapiChannel? Read(JsonElement line)
    {
        var id = SolapiApi.Text(line, "channelId");
        if (id == null || !SolapiUrls.IsId(id)) return null;
        var searchId = KakaoText.Cut(SolapiApi.Text(line, "searchId") ?? "", MaxName);
        var name = KakaoText.Cut(SolapiApi.Text(line, "channelName") ?? "", MaxName);
        if (string.IsNullOrWhiteSpace(name)) name = string.IsNullOrWhiteSpace(searchId) ? KakaoText.Cut(id, MaxName) : searchId;
        return new SolapiChannel(id, name, searchId);
    }
}

/// <summary>
/// 솔라피에 올린 알림톡 문구(spec kakao-alimtalk AC-11325.1, design.md 3-8). 목록(talks)과 보내기 바로 전 다시 읽기(talk)가 같은 눈으로 본다.
/// 상태: 통과 ok · 심사 중 wait · 반려 reject · 쓸 수 없음 off(숨김 · 그림 · 목록 강조 · 모르는 상태 · 빈 이름이나 글 · 1,000자 넘음 · 채울 수 없는 빈칸).
/// 칸 이름의 출처(2026-12-13): 공식 SDK solapi-nodejs kakaoAlimtalkTemplate.ts.
/// </summary>
public sealed class SolapiTemplate
{
    public const string Ok = "ok";
    public const string Wait = "wait";
    public const string Reject = "reject";
    public const string Off = "off";

    public const int MaxContent = 1000;
    public const int MaxName = 200;

    private const string TextTitle = "TEXT";

    /// <summary>보낼 때 그대로 옮기는 단추 칸(글자만).</summary>
    private static readonly string[] ButtonCells = { "buttonName", "buttonType", "linkMo", "linkPc", "linkAnd", "linkIos" };

    private SolapiTemplate(string id, string channel)
    {
        Id = id;
        Channel = channel;
    }

    public string Id { get; }

    public string Channel { get; }

    public string Name { get; private set; } = "";

    public string State { get; private set; } = Off;

    /// <summary>문구 글(`#{빈칸}`이 남아 있음). 1,000자까지.</summary>
    public string Content { get; private set; } = "";

    /// <summary>강조 제목. 강조 종류가 TEXT일 때만.</summary>
    public string? Title { get; private set; }

    /// <summary>강조 작은 제목. 강조 종류가 TEXT일 때만.</summary>
    public string? Sub { get; private set; }

    /// <summary>글에 든 빈칸 이름(나온 차례, 겹치면 하나).</summary>
    public IReadOnlyList<string> Blanks { get; private set; } = new string[0];

    /// <summary>단추마다 [칸 이름, 글자].</summary>
    public IReadOnlyList<List<KeyValuePair<string, string>>> Buttons { get; private set; } = new List<KeyValuePair<string, string>>[0];

    /// <summary>templateList의 한 줄. 문구 번호나 채널 번호 꼴이 틀리면(채널 묶음 문구는 채널 번호가 없음) null.</summary>
    internal static SolapiTemplate? Read(JsonElement line)
    {
        var id = SolapiApi.Text(line, "templateId");
        var channel = SolapiApi.Text(line, "channelId");
        if (id == null || channel == null || !SolapiUrls.IsId(id) || !SolapiUrls.IsId(channel)) return null;

        var name = SolapiApi.Text(line, "name") ?? "";
        var content = SolapiApi.Text(line, "content") ?? "";
        var emphasis = SolapiApi.Text(line, "emphasizeType") ?? "";
        var titled = emphasis == TextTitle;
        var title = titled ? SolapiApi.Text(line, "emphasizeTitle") : null;
        var sub = titled ? SolapiApi.Text(line, "emphasizeSubtitle") : null;
        var buttons = ButtonsOf(line);
        var blanks = KakaoText.BlanksOf(content);

        var usable = !(line.TryGetProperty("isHidden", out var hidden) && hidden.ValueKind == JsonValueKind.True)
            && (titled || emphasis == "" || emphasis == "NONE")
            && !string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(content) && content.Length <= MaxContent;
        var state = usable ? StateOf(SolapiApi.Text(line, "status")) : Off;
        if (state == Ok && !CanFill(blanks, titled, title, sub, buttons)) state = Off;

        return new SolapiTemplate(id, channel)
        {
            Name = KakaoText.Cut(name, MaxName),
            State = state,
            Content = KakaoText.Cut(content, MaxContent),
            Title = title == null ? null : KakaoText.Cut(title, MaxName),
            Sub = sub == null ? null : KakaoText.Cut(sub, MaxName),
            Blanks = blanks,
            Buttons = buttons,
        };
    }

    private static string StateOf(string? status)
    {
        switch (status)
        {
            case "APPROVED": return Ok;
            case "PENDING":
            case "INSPECTING": return Wait;
            case "REJECTED": return Reject;
            default: return Off;
        }
    }

    /// <summary>
    /// 통과한 문구를 정말 보낼 수 있는가(아니면 골라도 늘 거절되므로 off): 빈칸이 20개까지이고 이름이 ask가 받는 꼴,
    /// 제목 · 단추의 빈칸은 글에도 있는 것뿐(글에 없으면 값을 받을 길이 없다), 강조 제목이 비지 않음(1055).
    /// </summary>
    private static bool CanFill(IReadOnlyList<string> blanks, bool titled, string? title, string? sub, List<List<KeyValuePair<string, string>>> buttons)
    {
        if (blanks.Count > KakaoText.MaxBlanks || !blanks.All(KakaoText.IsBlankName)) return false;
        if (titled && string.IsNullOrWhiteSpace(title)) return false;
        var others = new List<string?> { title, sub };
        others.AddRange(buttons.SelectMany(button => button).Select(cell => cell.Value));
        return !KakaoText.BlanksOf(others.ToArray()).Except(blanks, StringComparer.Ordinal).Any();
    }

    private static List<List<KeyValuePair<string, string>>> ButtonsOf(JsonElement line)
    {
        var found = new List<List<KeyValuePair<string, string>>>();
        if (!line.TryGetProperty("buttons", out var buttons) || buttons.ValueKind != JsonValueKind.Array) return found;
        foreach (var button in buttons.EnumerateArray())
        {
            var cells = new List<KeyValuePair<string, string>>();
            foreach (var name in ButtonCells)
            {
                var value = SolapiApi.Text(button, name);
                if (value != null && value.Length > 0) cells.Add(new KeyValuePair<string, string>(name, value));
            }
            if (cells.Count > 0) found.Add(cells);
        }
        return found;
    }
}
