using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace ErpAuto.Uis;

// 웹 jobOf(buildUisList(uisDays(reads), settings), 'ERP 자동 마감', madeAt, id) 그대로: 칸 자리와 집계 숫자만 담은 채울 쪽지 (spec erp-auto AC-17005.2 · AC-17005.3).
// 목록(buildUisList)의 칸 줄 차례 = 아래 구역 차례 × 칸 계획 차례. 직접 입력 줄 · 참고 글은 쪽지에 없어 옮기지 않는다
public static class UisJob
{
    public const string Hospital = "ERP 자동 마감";
    private const int MaxHospital = 60;
    private const string NoHospital = "우리 병원";
    private const string Fields = "낱칸";

    private static readonly Regex Value = new Regex(@"^-?[0-9]{1,15}\z", RegexOptions.CultureInvariant);

    /** 목록 구역 차례(웹 uisList SECTIONS의 group, 칸이 없는 구역은 뺌) */
    private static readonly string[] Groups =
    {
        "1|진료 · 치료현황", "1|외래 수입", "1|입원수입", "1|환자현황", "2|예약", "2|치료별 신환/90일초진/재진 건수",
        "2|연령별 신환/90일초진/재진", Fields, "2|치료별 매출",
    };

    private static string GroupOf(Where w) => w.J == 1 ? "1|" + w.Box : w.Field != null ? Fields : "2|" + w.Card;

    private sealed class Slot
    {
        public Slot(Where where, List<string?> values, List<string?> whys)
        {
            Where = where;
            Values = values;
            Whys = whys;
        }

        public Where Where { get; }
        public List<string?> Values { get; }
        /** 날마다 비운 까닭(웹 UIS_REASONS의 열쇠). 값이 있거나 까닭이 없으면 null */
        public List<string?> Whys { get; }
    }

    /** 채울 쪽지. 채울 날(진료 0건이 아니고 넣을 값이 있는 날)이 하나도 없으면 null */
    public static JsonObject? Of(IReadOnlyList<ErpUisRead> reads, UisErpSettings settings, string id, long madeAt, bool treats = false) =>
        Of(reads, settings, id, madeAt, treats, Hospital, out _);

    /** 폰이 볼 쪽지(spec phone-erp-uis AC-20005.2): 같은 칸 · 같은 값에 병원 이름과, 쪽지의 days × cells 차례로 비운 까닭 */
    public static JsonObject? Of(IReadOnlyList<ErpUisRead> reads, UisErpSettings settings, string id, long madeAt, bool treats, string hospital, out List<IReadOnlyList<string?>> whys)
    {
        whys = new List<IReadOnlyList<string?>>();
        var days = UisDay.Of(reads);
        var plans = days.Select(day => UisCells.Plan(day, settings, treats)).ToList();
        var frame = UisCells.Plan(new UisDay("", new Dictionary<string, ErpUisRead>()), settings, treats);

        var bySlot = new Dictionary<string, List<Slot>>();
        var order = new List<string>();
        foreach (var group in Groups)
        {
            for (int i = 0; i < frame.Count; i++)
            {
                var where = frame[i].Where;
                if (GroupOf(where) != group) continue;
                var key = where.Key;
                if (!bySlot.TryGetValue(key, out var same))
                {
                    same = new List<Slot>();
                    bySlot[key] = same;
                    order.Add(key);
                }
                var values = plans.Select(plan => plan[i].Value != null && Value.IsMatch(plan[i].Value!) ? plan[i].Value : null).ToList();
                same.Add(new Slot(where, values, plans.Select((plan, d) => values[d] == null ? plan[i].Why : null).ToList()));
            }
        }
        var slots = order.Select(key =>
        {
            var same = bySlot[key];
            var filled = same.Where(s => s.Values.Any(v => v != null)).ToList();
            if (filled.Count == 1) return filled[0];
            var empty = days.Select(_ => (string?)null).ToList();
            return new Slot(same[0].Where, empty, filled.Count == 0 ? same[0].Whys : empty);
        }).ToList();

        bool HasValue(int day) => slots.Any(s => s.Values[day] != null);
        var zero = days.Select(day => UisCells.People(day) == 0).ToList();
        if (!days.Where((_, i) => !zero[i] && HasValue(i)).Any()) return null;

        var jobDays = new JsonArray();
        for (int i = 0; i < days.Count; i++)
        {
            if (!zero[i] && !HasValue(i)) continue;
            whys.Add(slots.Select(s => s.Whys[i]).ToList());
            jobDays.Add(new JsonObject
            {
                ["date"] = days[i].Date,
                ["zero"] = zero[i],
                ["values"] = new JsonArray(slots.Select(s => (JsonNode?)(s.Values[i] == null ? null : JsonValue.Create(s.Values[i]))).ToArray()),
            });
        }
        hospital = UisSettings.OneLine(hospital, MaxHospital);
        return new JsonObject
        {
            ["v"] = 1,
            ["id"] = id,
            ["hospital"] = hospital.Length > 0 ? hospital : NoHospital,
            ["source"] = "uisarang",
            ["madeAt"] = madeAt,
            ["cells"] = new JsonArray(slots.Select(s => (JsonNode)s.Where.ToJson()).ToArray()),
            ["days"] = jobDays,
        };
    }
}
