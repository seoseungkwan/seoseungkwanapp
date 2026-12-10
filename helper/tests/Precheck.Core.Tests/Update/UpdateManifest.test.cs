using System;
using System.Text;
using Precheck.Core.Update;
using Xunit;

namespace Precheck.Core.Tests.Update;

/// <summary>
/// 새 판 알림 파일 latest.json(spec helper-direct AC-10808.2·.3, design.md 7.2): 정확히 {version, url, sha256, signature}.
/// 모양이 조금이라도 틀리면 null(아무것도 하지 않음). 값은 모두 지어낸 것이다.
/// </summary>
public class UpdateManifestTests
{
    private const string Sha = "4b48025186a957d2be586415eeb0920282b369fce675a2032197483bb2bfcd45";
    private const string Sig = "c2lnbmF0dXJlLWZha2U=";
    private static readonly string GoodUrl = UpdateFake.ZipUrl("0.19.1");

    private static UpdateManifest? Parse(string json) => UpdateManifest.Parse(Encoding.UTF8.GetBytes(json));

    private static string Good() => UpdateFake.Json("0.19.1", GoodUrl, Sha, Sig);

    [Fact(DisplayName = "AC-10808.2 바른 알림 파일은 네 칸을 그대로 싣고, url은 helper-vX.Y.Z/precheck-helper-X.Y.Z.zip 하나뿐이다")]
    public void ParsesGood()
    {
        var m = Parse(Good());
        Assert.NotNull(m);
        Assert.Equal("0.19.1", m!.Version);
        Assert.Equal(new SemVer(0, 19, 1), m.Number);
        Assert.Equal("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip", m.Url);
        Assert.Equal(Sha, m.Sha256);
        Assert.Equal(Sig, m.Signature);
        Assert.Equal(Encoding.ASCII.GetBytes("signature-fake"), m.SignatureBytes());
        Assert.Equal(GoodUrl, UpdateManifest.ZipUrl("0.19.1"));
    }

    [Fact(DisplayName = "AC-10808.2 칸 차례·빈칸·줄바꿈·UTF-8 BOM은 상관없다(모양 검사는 그대로)")]
    public void ParsesSpacing()
    {
        var json = "﻿{\n  \"signature\": \"" + Sig + "\",\n  \"sha256\": \"" + Sha + "\",\n  \"url\": \"" + GoodUrl + "\",\n  \"version\": \"0.19.1\"\n}\n";
        var m = Parse(json);
        Assert.NotNull(m);
        Assert.Equal("0.19.1", m!.Version);
    }

    [Fact(DisplayName = "AC-10808.2 서명 바이트는 꺼낼 때마다 새 배열이다(밖에서 고쳐도 알림 파일 값은 그대로)")]
    public void SignatureCopy()
    {
        var m = Parse(Good())!;
        var first = m.SignatureBytes();
        first[0] ^= 0xFF;
        Assert.Equal(Encoding.ASCII.GetBytes("signature-fake"), m.SignatureBytes());
    }

    [Theory(DisplayName = "AC-10808.2 칸이 넷이 아니거나 이름이 다르거나 겹치거나 글자가 아니면 null")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\",\"extra\":\"x\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"Signature\":\"G\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"sha256\":\"S\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\",\"version\":\"0.19.1\"}")]
    [InlineData("{\"version\":0.19,\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\"}")]
    [InlineData("{\"version\":null,\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":[\"U\"],\"sha256\":\"S\",\"signature\":\"G\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":{},\"signature\":\"G\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"signature\":true}")]
    public void RefusesKeys(string template)
    {
        var json = template.Replace("\"U\"", "\"" + GoodUrl + "\"").Replace("\"S\"", "\"" + Sha + "\"").Replace("\"G\"", "\"" + Sig + "\"");
        Assert.Null(Parse(json));
    }

    [Theory(DisplayName = "AC-10808.2 JSON이 아니거나 맨 위가 객체가 아니거나 꼬리 쉼표·주석이 있으면 null")]
    [InlineData("")]
    [InlineData(" ")]
    [InlineData("{")]
    [InlineData("[]")]
    [InlineData("null")]
    [InlineData("\"0.19.1\"")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\",}")]
    [InlineData("{/*c*/\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\"}")]
    [InlineData("{\"version\":\"0.19.1\",\"url\":\"U\",\"sha256\":\"S\",\"signature\":\"G\"}{}")]
    public void RefusesJson(string template)
    {
        var json = template.Replace("\"U\"", "\"" + GoodUrl + "\"").Replace("\"S\"", "\"" + Sha + "\"").Replace("\"G\"", "\"" + Sig + "\"");
        Assert.Null(Parse(json));
    }

    [Fact(DisplayName = "AC-10808.2 비었거나 null이거나 64KB를 넘는 파일은 읽지 않는다(null)")]
    public void RefusesSize()
    {
        Assert.Null(UpdateManifest.Parse(null));
        Assert.Null(UpdateManifest.Parse(Array.Empty<byte>()));

        var good = Good();
        var padded = good + new string(' ', 64 * 1024 - good.Length);
        Assert.Equal(64 * 1024, Encoding.UTF8.GetByteCount(padded));
        Assert.NotNull(Parse(padded));
        Assert.Null(Parse(padded + " "));
    }

    [Theory(DisplayName = "AC-10808.2 판이 X.Y.Z가 아니면 null")]
    [InlineData("0.19")]
    [InlineData("v0.19.1")]
    [InlineData("0.19.1-beta")]
    [InlineData("00.19.1")]
    [InlineData("0.19.1 ")]
    [InlineData("")]
    public void RefusesVersion(string version)
    {
        Assert.Null(Parse(UpdateFake.Json(version, UpdateFake.ZipUrl(version), Sha, Sig)));
    }

    [Theory(DisplayName = "AC-10808.2 url이 그 판의 github 릴리스 zip 주소와 한 글자라도 다르면 null")]
    [InlineData("http://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.0/precheck-helper-0.19.1.zip")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.0.zip")]
    [InlineData("https://github.com/evil/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://github.com/seoseungkwan/other/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://evil.example/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://GitHub.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip?x=1")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip#a")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip/")]
    [InlineData(" https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/../helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://github.com:443/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("")]
    public void RefusesUrl(string url)
    {
        Assert.Null(Parse(UpdateFake.Json("0.19.1", url, Sha, Sig)));
    }

    [Theory(DisplayName = "AC-10808.2 sha256이 소문자 16진 64자가 아니면 null")]
    [InlineData("4B48025186A957D2BE586415EEB0920282B369FCE675A2032197483BB2BFCD45")]
    [InlineData("4b48025186a957d2be586415eeb0920282b369fce675a2032197483bb2bfcd4")]
    [InlineData("4b48025186a957d2be586415eeb0920282b369fce675a2032197483bb2bfcd450")]
    [InlineData("4b48025186a957d2be586415eeb0920282b369fce675a2032197483bb2bfcd4g")]
    [InlineData(" 4b48025186a957d2be586415eeb0920282b369fce675a2032197483bb2bfcd4")]
    [InlineData("")]
    public void RefusesSha(string sha)
    {
        Assert.Null(Parse(UpdateFake.Json("0.19.1", GoodUrl, sha, Sig)));
    }

    [Theory(DisplayName = "AC-10808.2 signature가 base64(A-Z a-z 0-9 + / =, 4의 배수, 빈칸 없음)가 아니면 null")]
    [InlineData("")]
    [InlineData("c2lnbmF0dXJlLWZha2U")]
    [InlineData("c2lnbmF0 dXJlLWZha2U=")]
    [InlineData("c2lnbmF0dXJlLWZha2U=\\n")]
    [InlineData("c2lnbmF0dXJlLWZha2U-")]
    [InlineData("c2lnbmF0dXJlLWZha2U_")]
    [InlineData("c2lnbmF0dXJl=WZha2U=")]
    [InlineData("====")]
    [InlineData("@@@@")]
    public void RefusesSignature(string signature)
    {
        Assert.Null(Parse(UpdateFake.Json("0.19.1", GoodUrl, Sha, signature)));
    }

    [Theory(DisplayName = "AC-10808.3 알림 파일 판이 지금 판보다 높을 때만 새 판(같음·낮음·지금 판을 못 읽음은 아무것도 안 함)")]
    [InlineData("0.19.1", "0.19.0", true)]
    [InlineData("0.20.0", "0.19.9", true)]
    [InlineData("0.10.0", "0.9.9", true)]
    [InlineData("0.19.1", "0.19.1", false)]
    [InlineData("0.19.0", "0.19.1", false)]
    [InlineData("0.9.9", "0.10.0", false)]
    [InlineData("0.19.1", "", false)]
    [InlineData("0.19.1", null, false)]
    public void IsNewerThan(string version, string? current, bool newer)
    {
        var m = Parse(UpdateFake.Json(version, UpdateFake.ZipUrl(version), Sha, Sig));
        Assert.NotNull(m);
        Assert.Equal(newer, m!.IsNewerThan(current));
    }
}
