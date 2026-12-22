using System;
using System.Collections.Generic;
using System.Text.Json;

namespace Precheck.Core.Erp;

/// <summary>
/// ERP 자동 마감의 채우기 옵션(spec erp-auto design.md 8절). 있으면 erp-fill이 승인 없이 채우고 끝나면 report: 하나 → drop으로 끝난다.
/// </summary>
public sealed class FillOptions
{
    /// <summary>[덮어쓰고 저장 시작] 없이 채운다.</summary>
    public bool Auto { get; set; }

    /// <summary>ERP에서 확정된 날은 건너뛴다(저절로 시작한 회차). [지금 채우기]는 false.</summary>
    public bool SkipConfirmed { get; set; }
}

/// <summary>
/// erp-fill auto가 보내는 `report:{…}` 한 줄(spec erp-auto AC-17013.2 · 17013.3). 상태 · 셈 다섯 · 정해 둔 까닭만이고, 칸 값 · 병원 이름 · 화면 글은 없다.
/// 모양이 아니면(모르는 상태 · 까닭, 칸이 더 있거나 모자람, 음수 · 소수 · 글자 숫자) 버린다.
/// </summary>
public sealed class ErpReport
{
    /// <summary>신호 앞머리.</summary>
    public const string Prefix = "report:";

    private static readonly HashSet<string> Statuses = new HashSet<string>(StringComparer.Ordinal)
    {
        "done", "failed", "blocked", "stopped", "login", "hospital", "elsewhere",
    };

    private static readonly HashSet<string> Whys = new HashSet<string>(StringComparer.Ordinal)
    {
        "dialog", "todayOnly", "noSaveBar", "readOnly", "noSaveButton", "dateChanged", "cellsMissing", "unexpected", "draft", "load", "w1", "w2", "none",
    };

    private static readonly string[] Counts = { "days", "cells", "skipped", "failed", "missed" };

    private ErpReport(string status, int days, int cells, int skipped, int failed, int missed, string why)
    {
        Status = status;
        Days = days;
        Cells = cells;
        Skipped = skipped;
        Failed = failed;
        Missed = missed;
        Why = why;
    }

    /// <summary>done · failed · blocked · stopped · login · hospital · elsewhere.</summary>
    public string Status { get; }

    /// <summary>채운(두 저장까지 한) 날 수.</summary>
    public int Days { get; }

    /// <summary>채운 칸 수.</summary>
    public int Cells { get; }

    /// <summary>건너뛴 날 수(진료 0건 · 넣을 숫자 없음 · 저장 안 한 입력 · 확정).</summary>
    public int Skipped { get; }

    /// <summary>저장 못 한 날 수.</summary>
    public int Failed { get; }

    /// <summary>못 넣은 칸 수.</summary>
    public int Missed { get; }

    /// <summary>정해 둔 까닭 하나.</summary>
    public string Why { get; }

    /// <summary>`report:` 뒤 JSON을 다시 본다. 모양이 아니면 null.</summary>
    public static ErpReport? Parse(string? json)
    {
        if (json == null || json.Length == 0) return null;
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;
            var names = 0;
            foreach (var _ in root.EnumerateObject()) names++;
            if (names != 2 + Counts.Length) return null;
            if (!root.TryGetProperty("s", out var s) || s.ValueKind != JsonValueKind.String || !Statuses.Contains(s.GetString()!)) return null;
            if (!root.TryGetProperty("why", out var why) || why.ValueKind != JsonValueKind.String || !Whys.Contains(why.GetString()!)) return null;
            var n = new int[Counts.Length];
            for (var i = 0; i < Counts.Length; i++)
            {
                if (!root.TryGetProperty(Counts[i], out var value) || value.ValueKind != JsonValueKind.Number
                    || !value.TryGetInt32(out n[i]) || n[i] < 0) return null;
            }
            return new ErpReport(s.GetString()!, n[0], n[1], n[2], n[3], n[4], why.GetString()!);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
