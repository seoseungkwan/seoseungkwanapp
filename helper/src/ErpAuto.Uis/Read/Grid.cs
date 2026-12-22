using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using ExcelDataReader;

namespace ErpAuto.Uis.Read;

// 엑셀 바이트 → 칸 줄(웹 lib/parsers/common.ts readGrid). 꼴은 확장자가 아닌 앞 바이트로 고른다(AC-17004.4):
// BIFF8(OLE) · xlsx(zip)은 ExcelDataReader, HTML 표 · SpreadsheetML(XML 2003)은 작은 읽기. 그 밖은 null(E-AUTO-UIS-FORMAT)
internal static class Grid
{
    public const int MaxBytes = 50 * 1024 * 1024;
    public const int MaxRows = 1_000_000;
    private static readonly byte[] Bom = { 0xef, 0xbb, 0xbf };
    private static readonly byte[] Zip = { 0x50, 0x4b, 0x03, 0x04 };
    private static readonly byte[] Ole = { 0xd0, 0xcf, 0x11, 0xe0 };
    private static readonly Regex HtmlTag = new Regex(@"<(table|html)\b", RegexOptions.IgnoreCase);

    static Grid()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    private static bool StartsWith(byte[] bytes, byte[] magic) => bytes.Length >= magic.Length && magic.Select((b, i) => bytes[i] == b).All(x => x);

    /** biff8 · xlsx · html · xlml · null(모르는 꼴) */
    public static string? FormatOf(byte[] bytes)
    {
        if (StartsWith(bytes, Zip)) return "xlsx";
        if (StartsWith(bytes, Ole)) return "biff8";
        int i = StartsWith(bytes, Bom) ? Bom.Length : 0;
        while (i < bytes.Length && (bytes[i] == 0x20 || bytes[i] == 0x09 || bytes[i] == 0x0d || bytes[i] == 0x0a)) i++;
        if (i >= bytes.Length || bytes[i] != 0x3c) return null;
        var latin = Encoding.GetEncoding(28591).GetString(bytes);
        if (!HtmlTag.IsMatch(latin)) return null;
        return latin.IndexOf("urn:schemas-microsoft-com:office:spreadsheet", StringComparison.Ordinal) >= 0 || Regex.IsMatch(latin, @"<(ss:)?Workbook\b") ? "xlml" : "html";
    }

    public static string DecodeText(byte[] bytes)
    {
        if (StartsWith(bytes, Bom)) return new UTF8Encoding(false).GetString(bytes, Bom.Length, bytes.Length - Bom.Length);
        try
        {
            return new UTF8Encoding(false, true).GetString(bytes);
        }
        catch (DecoderFallbackException)
        {
            return Encoding.GetEncoding(949).GetString(bytes);
        }
    }

    /** 웹 readGrid 결과: ok면 Rows, 아니면 번호(E-PARSE-*) */
    public static (List<object?[]>? Rows, string? Code) Read(byte[] bytes, string format, Func<object?[], bool>? last = null, int most = MaxRows)
    {
        if (bytes.Length > MaxBytes) return (null, "E-PARSE-TOO-BIG");
        List<object?[]> rows;
        try
        {
            rows = format switch
            {
                "html" => Until(HtmlRows(DecodeText(bytes)), last, most),
                "xlml" => Until(XlmlRows(DecodeText(bytes)), last, most),
                _ => Until(BookRows(bytes), last, most),
            };
        }
        catch (Exception)
        {
            return (null, "E-PARSE-UNREADABLE");
        }
        if (rows.Count > MaxRows) return (null, "E-PARSE-TOO-BIG");
        var grid = Tidy(rows);
        return grid.Count > 0 ? (grid, null) : (null, "E-PARSE-EMPTY");
    }

    /** 줄을 하나씩 꺼내다가 last인 줄이나 most줄(빈 줄 빼고)에서 그만둔다. 뒤 줄은 꺼내지 않는다 */
    private static List<object?[]> Until(IEnumerable<object?[]> rows, Func<object?[], bool>? last, int most)
    {
        var output = new List<object?[]>();
        var filled = 0;
        foreach (var row in rows)
        {
            output.Add(row);
            if (output.Count > MaxRows) break;
            if (row.All(IsBlank)) continue;
            if (++filled >= most || (last != null && last(row))) break;
        }
        return output;
    }

    private static bool IsBlank(object? v) => v == null || (v is string s && s == "");

    private static List<object?[]> Tidy(List<object?[]> rows)
    {
        var grid = new List<object?[]>();
        foreach (var row in rows)
        {
            int end = row.Length;
            while (end > 0 && IsBlank(row[end - 1])) end--;
            if (end == 0) continue;
            var cells = new object?[end];
            for (int c = 0; c < end; c++) cells[c] = ToCell(row[c]);
            grid.Add(cells);
        }
        return grid;
    }

    private static object? ToCell(object? v)
    {
        switch (v)
        {
            case null: return null;
            case string s: return s == "" ? null : s;
            case double d: return d;
            case int i: return (double)i;
            case long l: return (double)l;
            case float f: return (double)f;
            case decimal m: return (double)m;
            case bool b: return b ? "true" : "false";
            case DateTime t: return t.ToOADate();
            default: return Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture);
        }
    }

    private static IEnumerable<object?[]> BookRows(byte[] bytes)
    {
        using var stream = new MemoryStream(bytes, false);
        using var reader = ExcelReaderFactory.CreateReader(stream);
        while (reader.Read())
        {
            var row = new object?[reader.FieldCount];
            for (int i = 0; i < row.Length; i++) row[i] = reader.GetValue(i);
            yield return row;
        }
    }

    // ── HTML 표(SheetJS html_to_sheet, raw: 글자 그대로) ──────────────
    private static readonly Regex TrRegex = new Regex(@"<tr\b[^>]*>(.*?)</tr>", RegexOptions.IgnoreCase | RegexOptions.Singleline);
    private static readonly Regex TdRegex = new Regex(@"<t[dh]\b([^>]*)>(.*?)</t[dh]>", RegexOptions.IgnoreCase | RegexOptions.Singleline);
    private static readonly Regex ColSpan = new Regex(@"colspan\s*=\s*[""']?([0-9]+)", RegexOptions.IgnoreCase);

    private static string HtmlDecode(string s)
    {
        var o = Regex.Replace(s, @"^[\t\n\r ]+", "");
        o = Regex.Replace(o, @"(^|[^\t\n\r ])[\t\n\r ]+$", "$1");
        o = Regex.Replace(o, @">\s+", ">");
        o = Regex.Replace(o, @"\b\s+<", "<");
        o = Regex.Replace(o, @"[\t\n\r ]+", " ");
        o = Regex.Replace(o, @"<\s*[bB][rR]\s*/?>", "\n");
        o = Regex.Replace(o, @"<[^<>]*>", "");
        return WebUtility.HtmlDecode(o);
    }

    private static IEnumerable<object?[]> HtmlRows(string text)
    {
        for (var tr = TrRegex.Match(text); tr.Success; tr = tr.NextMatch())
        {
            var row = new List<object?>();
            foreach (Match td in TdRegex.Matches(tr.Groups[1].Value))
            {
                var span = ColSpan.Match(td.Groups[1].Value);
                int cs = span.Success ? int.Parse(span.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture) : 1;
                var value = HtmlDecode(td.Groups[2].Value);
                row.Add(value.Length == 0 ? null : value);
                for (int k = 1; k < cs; k++) row.Add(null);
            }
            yield return row.ToArray();
        }
    }

    // ── SpreadsheetML(XML 2003) ──────────────────────────────
    private const string Ss = "urn:schemas-microsoft-com:office:spreadsheet";

    private static IEnumerable<object?[]> XlmlRows(string text)
    {
        var doc = new XmlDocument { XmlResolver = null };
        using (var reader = XmlReader.Create(new StringReader(text.Substring(Math.Max(0, text.IndexOf('<')))), new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null }))
            doc.Load(reader);
        var ns = new XmlNamespaceManager(doc.NameTable);
        ns.AddNamespace("ss", Ss);
        var sheet = doc.SelectSingleNode("//ss:Worksheet/ss:Table", ns);
        if (sheet == null) yield break;
        int count = 0;
        int r = 0;
        foreach (XmlElement row in sheet.SelectNodes("ss:Row", ns)!)
        {
            var index = row.GetAttribute("Index", Ss);
            int at = index == "" ? r : int.Parse(index, System.Globalization.CultureInfo.InvariantCulture) - 1;
            for (; count < at; count++) yield return new object?[0];
            r = at + 1;
            var cells = new List<object?>();
            foreach (XmlElement cell in row.SelectNodes("ss:Cell", ns)!)
            {
                var ci = cell.GetAttribute("Index", Ss);
                if (ci != "") while (cells.Count < int.Parse(ci, System.Globalization.CultureInfo.InvariantCulture) - 1) cells.Add(null);
                var data = cell.SelectSingleNode("ss:Data", ns) as XmlElement;
                object? value = null;
                if (data != null)
                {
                    var type = data.GetAttribute("Type", Ss);
                    var inner = data.InnerText;
                    if (type == "Number") value = double.Parse(inner, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture);
                    else if (type == "Boolean") value = inner == "1" ? "true" : "false";
                    else value = inner;
                }
                cells.Add(value);
                var across = cell.GetAttribute("MergeAcross", Ss);
                if (across != "") for (int k = 0; k < int.Parse(across, System.Globalization.CultureInfo.InvariantCulture); k++) cells.Add(null);
            }
            count++;
            yield return cells.ToArray();
        }
    }
}
