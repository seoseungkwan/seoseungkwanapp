using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using Precheck.Core.Update;
using Xunit;

namespace Precheck.Core.Tests.Update;

/// <summary>
/// 받은 zip 검사(spec helper-direct AC-10809.1~.3, design.md 7.2): SHA-256 → RSA-SHA256(PKCS#1 v1.5) 서명 → zip 항목.
/// 열쇠·zip은 시험 안에서 만든다. 실패는 오류 번호 하나만 돌려주고 바꿀 파일은 하나도 주지 않는다.
/// </summary>
public class PackageCheckTests
{
    private static PackageResult Check(byte[] zip, UpdateManifest? manifest = null, RSAParameters? key = null) =>
        PackageCheck.Verify(zip, manifest ?? UpdateFake.ManifestFor(zip), key ?? UpdateFake.PublicKey);

    private static void AssertFails(PackageResult r, string code)
    {
        Assert.False(r.Ok);
        Assert.Equal(code, r.Code);
        Assert.Empty(r.Files);
    }

    // ── AC-10809.1 SHA-256 ───────────────────────────

    [Fact(DisplayName = "AC-10809.1 zip SHA-256이 알림 파일 값과 다르면 E-UPDATE-HASH로 버린다(서명은 맞아도)")]
    public void HashMismatch()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        var other = UpdateFake.Zip(UpdateFake.GoodEntries().Concat(new[] { UpdateFake.E("README2.md", UpdateFake.B("x")) }));
        // 알림 파일은 다른 zip의 해시, 서명은 받은 zip 것(서명만 맞는 경우)
        var json = UpdateFake.Json(UpdateFake.Version, UpdateFake.ZipUrl(UpdateFake.Version), UpdateFake.Sha256Hex(other), Convert.ToBase64String(UpdateFake.Sign(zip)));
        var manifest = UpdateManifest.Parse(UpdateFake.B(json))!;
        AssertFails(PackageCheck.Verify(zip, manifest, UpdateFake.PublicKey), UpdateErrors.Hash);
    }

    [Fact(DisplayName = "AC-10809.1 받은 뒤 한 바이트라도 바뀌면 E-UPDATE-HASH")]
    public void HashOneByte()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        var manifest = UpdateFake.ManifestFor(zip);
        var changed = (byte[])zip.Clone();
        changed[changed.Length / 2] ^= 0x01;
        AssertFails(PackageCheck.Verify(changed, manifest, UpdateFake.PublicKey), UpdateErrors.Hash);
        Assert.True(PackageCheck.Verify(zip, manifest, UpdateFake.PublicKey).Ok);
    }

    // ── AC-10809.2 서명 ───────────────────────────

    [Fact(DisplayName = "AC-10809.2 다른 열쇠로 서명한 zip은 해시가 맞아도 E-UPDATE-SIG로 버린다")]
    public void StrangerKey()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        AssertFails(Check(zip, UpdateFake.ManifestFor(zip, UpdateFake.StrangerPrivate)), UpdateErrors.Signature);
    }

    [Fact(DisplayName = "AC-10809.2 우리 열쇠라도 다른 바이트에 한 서명이면 E-UPDATE-SIG")]
    public void SignedOtherBytes()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        AssertFails(Check(zip, UpdateFake.ManifestFor(zip, signedBytes: UpdateFake.B("other bytes"))), UpdateErrors.Signature);
    }

    [Fact(DisplayName = "AC-10809.2 서명 바이트가 한 비트만 달라도 E-UPDATE-SIG")]
    public void SignatureFlipped()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        var sig = UpdateFake.Sign(zip);
        sig[10] ^= 0x01;
        var json = UpdateFake.Json(UpdateFake.Version, UpdateFake.ZipUrl(UpdateFake.Version), UpdateFake.Sha256Hex(zip), Convert.ToBase64String(sig));
        AssertFails(Check(zip, UpdateManifest.Parse(UpdateFake.B(json))!), UpdateErrors.Signature);
    }

    [Fact(DisplayName = "AC-10809.2 PKCS#1 v1.5가 아닌 PSS 서명은 E-UPDATE-SIG")]
    public void PssRefused()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
#if NETFRAMEWORK
        // net48의 RSA.Create()(CAPI)는 PSS로 서명하지 못한다. 서명 만들기만 CNG로 한다(검사는 그대로 PackageCheck)
        using var rsa = new RSACng();
#else
        using var rsa = RSA.Create();
#endif
        rsa.ImportParameters(UpdateFake.SignerPrivate);
        var pss = rsa.SignData(zip, HashAlgorithmName.SHA256, RSASignaturePadding.Pss);
        var json = UpdateFake.Json(UpdateFake.Version, UpdateFake.ZipUrl(UpdateFake.Version), UpdateFake.Sha256Hex(zip), Convert.ToBase64String(pss));
        AssertFails(Check(zip, UpdateManifest.Parse(UpdateFake.B(json))!), UpdateErrors.Signature);
    }

    [Fact(DisplayName = "AC-10809.2 공개 열쇠가 비었거나 깨졌으면 예외 없이 E-UPDATE-SIG")]
    public void BrokenKey()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        var manifest = UpdateFake.ManifestFor(zip);
        AssertFails(PackageCheck.Verify(zip, manifest, default), UpdateErrors.Signature);
        AssertFails(PackageCheck.Verify(zip, manifest, new RSAParameters { Modulus = new byte[] { 1, 2, 3 }, Exponent = new byte[] { 1, 0, 1 } }), UpdateErrors.Signature);
    }

    [Fact(DisplayName = "AC-10809.2 openssl dgst -sha256 -sign(RSA 3072, PKCS#1 v1.5)으로 만든 서명을 공개 열쇠 n·e base64로 맞춰 본다")]
    public void OpensslInterop()
    {
        // 시험용으로 한 번 만든 열쇠(비밀 열쇠는 버렸다)와 그 열쇠로 서명한 작은 zip. 판 내기(TASK-8)가 같은 방식으로 서명한다
        var zip = Convert.FromBase64String(OpensslFixture.Zip);
        var key = new RSAParameters { Modulus = Convert.FromBase64String(OpensslFixture.N), Exponent = Convert.FromBase64String(OpensslFixture.E) };
        var json = UpdateFake.Json("0.19.1", UpdateFake.ZipUrl("0.19.1"), OpensslFixture.Sha, OpensslFixture.Sig);
        var manifest = UpdateManifest.Parse(UpdateFake.B(json))!;

        var ok = PackageCheck.Verify(zip, manifest, key);
        Assert.True(ok.Ok);
        Assert.Null(ok.Code);
        Assert.Equal(new[] { "PrecheckHelper.exe", "PrecheckHelper.exe.config", "Precheck.Core.dll" }, ok.Files.Select(f => f.Name));
        Assert.Equal(UpdateFake.B("MZ fake helper 0.19.1"), ok.Files[0].Bytes);

        AssertFails(PackageCheck.Verify(zip, manifest, UpdateFake.PublicKey), UpdateErrors.Signature);
    }

    // ── AC-10809.3 zip 항목 ───────────────────────────

    [Fact(DisplayName = "AC-10809.3 지금 릴리스 모양 zip은 통과하고 바꿀 파일은 app\\ 아래 exe·exe.config·dll뿐(맨 위 설치 파일은 넣지 않음)")]
    public void GoodPackage()
    {
        var entries = UpdateFake.GoodEntries();
        var r = Check(UpdateFake.Zip(entries));
        Assert.True(r.Ok);
        Assert.Null(r.Code);
        Assert.Equal(
            new[] { "Precheck.Core.dll", "PrecheckHelper.exe", "PrecheckHelper.exe.config", "System.Text.Json.dll" },
            r.Files.Select(f => f.Name));
        foreach (var f in r.Files)
        {
            Assert.Equal(entries.Single(e => e.Key == "app/" + f.Name).Value, f.Bytes);
        }
    }

    [Fact(DisplayName = "AC-10809.3 app/ 폴더 항목·대문자 확장자·맨 위 모르는 파일(설치하지 않음)은 통과한다")]
    public void GoodVariants()
    {
        var entries = new List<KeyValuePair<string, byte[]?>> { UpdateFake.E("app/", null) };
        entries.AddRange(UpdateFake.GoodEntries());
        entries.Add(UpdateFake.E("app/Extra.DLL", UpdateFake.B("MZ extra")));
        entries.Add(UpdateFake.E("LICENSE.txt", UpdateFake.B("fake")));
        var r = Check(UpdateFake.Zip(entries));
        Assert.True(r.Ok, r.Code);
        Assert.Contains(r.Files, f => f.Name == "Extra.DLL");
        Assert.DoesNotContain(r.Files, f => f.Name == "LICENSE.txt" || f.Name == "install.cmd" || f.Name == "README.md");
        Assert.Equal(5, r.Files.Count);
    }

    [Fact(DisplayName = "AC-10809.3 지금 릴리스 zip 실제 이름 열여섯(app\\)과 맨 위 다섯이면 통과한다")]
    public void RealLayout()
    {
        var app = new[]
        {
            "FlaUI.Core.dll", "FlaUI.UIA3.dll", "Interop.UIAutomationClient.dll", "Microsoft.Bcl.AsyncInterfaces.dll", "Precheck.Core.dll",
            "Precheck.Windows.dll", "PrecheckHelper.exe", "PrecheckHelper.exe.config", "System.Buffers.dll", "System.IO.Pipelines.dll",
            "System.Memory.dll", "System.Numerics.Vectors.dll", "System.Runtime.CompilerServices.Unsafe.dll", "System.Text.Encodings.Web.dll",
            "System.Text.Json.dll", "System.Threading.Tasks.Extensions.dll",
        };
        var top = new[] { "host-manifest.json", "install.cmd", "install.ps1", "README.md", "uninstall.ps1" };
        var entries = app.Select(n => UpdateFake.E("app/" + n, UpdateFake.B("fake " + n)))
            .Concat(top.Select(n => UpdateFake.E(n, UpdateFake.B("fake " + n))));
        var r = Check(UpdateFake.Zip(entries));
        Assert.True(r.Ok, r.Code);
        Assert.Equal(app, r.Files.Select(f => f.Name));
    }

    [Theory(DisplayName = "AC-10809.3 app\\ 아래 exe·exe.config·dll 말고 다른 파일, 하위 폴더, 이상한 이름은 E-UPDATE-ZIP")]
    [InlineData("app/readme.txt")]
    [InlineData("app/PrecheckHelper.pdb")]
    [InlineData("app/Precheck.Core.xml")]
    [InlineData("app/settings.config")]
    [InlineData("app/Precheck.Core.dll.config")]
    [InlineData("app/run.bat")]
    [InlineData("app/run.ps1")]
    [InlineData("app/dll")]
    [InlineData("app/.dll")]
    [InlineData("app/sub/x.dll")]
    [InlineData("app/sub/")]
    [InlineData("APP/readme.txt")]
    [InlineData("app/x.dll ")]
    [InlineData("app/x.dll.")]
    [InlineData("app/CON.dll")]
    [InlineData("app/nul.exe")]
    [InlineData("app/com1.dll")]
    [InlineData("app/x<y.dll")]
    [InlineData("app/x|y.dll")]
    [InlineData("app/x\ty.dll")]
    public void RefusesAppFiles(string name)
    {
        var entries = UpdateFake.GoodEntries();
        entries.Add(UpdateFake.E(name, UpdateFake.B("MZ bad")));
        AssertFails(Check(UpdateFake.Zip(entries)), UpdateErrors.Zip);
    }

    [Theory(DisplayName = "AC-10809.3 경로에 ..·절대 경로·드라이브·역슬래시·빈 칸이 있으면 E-UPDATE-ZIP(맨 위 파일도)")]
    [InlineData("app/../x.dll")]
    [InlineData("../app/x.dll")]
    [InlineData("../install.cmd")]
    [InlineData("app/..")]
    [InlineData("..")]
    [InlineData("/app/x.dll")]
    [InlineData("/install.cmd")]
    [InlineData("C:/app/x.dll")]
    [InlineData("C:x.dll")]
    [InlineData("app/C:x.dll")]
    [InlineData("app/x.dll:stream")]
    [InlineData("app\\x.dll")]
    [InlineData("app/x\\..\\..\\y.dll")]
    [InlineData("..\\x.dll")]
    [InlineData("\\\\server\\share\\x.dll")]
    [InlineData("app//x.dll")]
    [InlineData("app/./x.dll")]
    [InlineData("./app/x.dll")]
    [InlineData("other/../app/x.dll")]
    [InlineData("docs/../../x.txt")]
    public void RefusesPaths(string name)
    {
        var entries = UpdateFake.GoodEntries();
        entries.Add(UpdateFake.E(name, UpdateFake.B("MZ bad")));
        AssertFails(Check(UpdateFake.Zip(entries)), UpdateErrors.Zip);
    }

    [Fact(DisplayName = "AC-10809.3 app/PrecheckHelper.exe가 없으면(다른 곳에 있어도) E-UPDATE-ZIP")]
    public void MissingMainExe()
    {
        var entries = UpdateFake.GoodEntries().Where(e => e.Key != "app/PrecheckHelper.exe").ToList();
        AssertFails(Check(UpdateFake.Zip(entries)), UpdateErrors.Zip);

        entries.Add(UpdateFake.E("PrecheckHelper.exe", UpdateFake.B("MZ top")));
        AssertFails(Check(UpdateFake.Zip(entries)), UpdateErrors.Zip);
    }

    [Fact(DisplayName = "AC-10809.3 같은 파일이 두 번(대소문자만 달라도) 있으면 E-UPDATE-ZIP")]
    public void Duplicates()
    {
        var twice = UpdateFake.GoodEntries();
        twice.Add(UpdateFake.E("app/Precheck.Core.dll", UpdateFake.B("MZ second")));
        AssertFails(Check(UpdateFake.Zip(twice)), UpdateErrors.Zip);

        var caseOnly = UpdateFake.GoodEntries();
        caseOnly.Add(UpdateFake.E("app/precheck.core.DLL", UpdateFake.B("MZ second")));
        AssertFails(Check(UpdateFake.Zip(caseOnly)), UpdateErrors.Zip);
    }

    [Fact(DisplayName = "AC-10809.3 zip이 아니거나(서명은 맞아도) 비었거나 20MB를 넘으면 E-UPDATE-ZIP")]
    public void NotZip()
    {
        var junk = UpdateFake.B("this is not a zip file at all");
        AssertFails(Check(junk), UpdateErrors.Zip);

        var empty = UpdateFake.Zip(Array.Empty<KeyValuePair<string, byte[]?>>());
        AssertFails(Check(empty), UpdateErrors.Zip);

        AssertFails(PackageCheck.Verify(Array.Empty<byte>(), UpdateFake.ManifestFor(junk), UpdateFake.PublicKey), UpdateErrors.Zip);
        AssertFails(PackageCheck.Verify(null, UpdateFake.ManifestFor(junk), UpdateFake.PublicKey), UpdateErrors.Zip);

        var big = new byte[UpdateHosts.ZipMaxBytes + 1];
        AssertFails(PackageCheck.Verify(big, UpdateFake.ManifestFor(junk), UpdateFake.PublicKey), UpdateErrors.Zip);
    }

    [Fact(DisplayName = "AC-10809.3 알림 파일이 없으면 E-UPDATE-MANIFEST")]
    public void NoManifest()
    {
        var zip = UpdateFake.Zip(UpdateFake.GoodEntries());
        AssertFails(PackageCheck.Verify(zip, null, UpdateFake.PublicKey), UpdateErrors.Manifest);
    }

    [Fact(DisplayName = "AC-10809.3 풀면 아주 커지는 zip(app 파일 합이 64MiB 넘음)은 다 풀지 않고 E-UPDATE-ZIP")]
    public void ZipBomb()
    {
        var zip = new FakeZip();
        foreach (var e in UpdateFake.GoodEntries()) zip.Add(e.Key, e.Value);
        var chunk = new byte[1024 * 1024];
        zip.AddChunks("app/Big.dll", 65, _ => chunk);
        var bytes = zip.ToArray();
        Assert.True(bytes.Length < 1024 * 1024);
        Assert.True(PackageCheck.MaxUnpackedBytes < 65L * 1024 * 1024);
        AssertFails(Check(bytes), UpdateErrors.Zip);
    }

    [Fact(DisplayName = "AC-10809.3 오류 번호는 E-UPDATE-MANIFEST·HASH·SIG·ZIP 넷이다")]
    public void Codes()
    {
        Assert.Equal("E-UPDATE-MANIFEST", UpdateErrors.Manifest);
        Assert.Equal("E-UPDATE-HASH", UpdateErrors.Hash);
        Assert.Equal("E-UPDATE-SIG", UpdateErrors.Signature);
        Assert.Equal("E-UPDATE-ZIP", UpdateErrors.Zip);
        Assert.True(Precheck.Core.Protocol.ErrorCodes.IsCode(UpdateErrors.Manifest));
        Assert.True(Precheck.Core.Protocol.ErrorCodes.IsCode(UpdateErrors.Signature));
    }

    private static class OpensslFixture
    {
        public const string Zip = "UEsDBBQAAAAIAABIil3xMO1HFwAAABUAAAAWAAAAYXBwL1ByZWNoZWNrSGVscGVyLmV4ZfONUkhLzE5VyEjNKUgtUjDQM7TUMwQAUEsDBBQAAAAIAABIil3iK32IEwAAABEAAAAdAAAAYXBwL1ByZWNoZWNrSGVscGVyLmV4ZS5jb25maWezSc7PS8tMLy1KLMnMz1PQtwMAUEsDBBQAAAAIAABIil2rXe1pDgAAAAwAAAAVAAAAYXBwL1ByZWNoZWNrLkNvcmUuZGxs841SSEvMTlVIzi9KBQBQSwMEFAAAAAgAAEiKXcqpxJELAAAACQAAAAsAAABpbnN0YWxsLmNtZHNITc7IV8hPSwMAUEsDBBQAAAAIAABIil1v8c3NBgAAAAQAAAAJAAAAUkVBRE1FLm1kS0vMTgUAUEsBAhQAFAAAAAgAAEiKXfEw7UcXAAAAFQAAABYAAAAAAAAAAAAAAIABAAAAAGFwcC9QcmVjaGVja0hlbHBlci5leGVQSwECFAAUAAAACAAASIpd4it9iBMAAAARAAAAHQAAAAAAAAAAAAAAgAFLAAAAYXBwL1ByZWNoZWNrSGVscGVyLmV4ZS5jb25maWdQSwECFAAUAAAACAAASIpdq13taQ4AAAAMAAAAFQAAAAAAAAAAAAAAgAGZAAAAYXBwL1ByZWNoZWNrLkNvcmUuZGxsUEsBAhQAFAAAAAgAAEiKXcqpxJELAAAACQAAAAsAAAAAAAAAAAAAAIAB2gAAAGluc3RhbGwuY21kUEsBAhQAFAAAAAgAAEiKXW/xzc0GAAAABAAAAAkAAAAAAAAAAAAAAIABDgEAAFJFQURNRS5tZFBLBQYAAAAABQAFAEIBAAA7AQAAAAA=";
        public const string Sha = "4b48025186a957d2be586415eeb0920282b369fce675a2032197483bb2bfcd45";
        public const string Sig = "enWT0XWZoV8sgDBfhvzszGg0EUItgFiehl/GlGa/ZbI6Z1LhEDQwDx6fKV8wW9KgtqX3d4PjbZPCY8YLcJAXhFeZwNMgNUxoBAAyGgtuT9tHSJPAUe8A0OJzP8Gt+mid0l9Rogs3A2PJov/1wzFL+9QWmX7H/kmWubVc6gmRyPExmEFN9KMWI1d0dBNdZ2hFmUv3mmyFka4c0kMc1mIqm7f3pJkofAKN3JW3/dvI/U6P6YYS+82YpV1pjnFhffV8HWEP+93gW9oRnm3rDNbjMDCm5gS3LPD6cc25+eBH7ni8JMVpNdefx2BteyWn31RiGicIawITwL7QB2RACLDpJ/PuaCCmEE04obgvQnYO+SWDB5wNIEYrcrPJbB9jvELFYbZ/BP298nvFJJmbGAu9K4ASHQuoZ+/rg9/aLGsWJWvHkBBRmlubnUh9SjqzgfTYeJvqHbUS209/B8WjfBlcC7U7PpsiaKg40bW7XSwCqKAFhHlDGqNbvuVkKi+CHJPK";
        public const string N = "sbsfqBfnFHxrX7zXiZkVcVBRvR9DacNMiAC2uc8XizQ5l47gEsh5a6OkpM4m6oMH9TTOO2f7JYhSLGzKvVXf1ze8QkkV7ISa28f3mELlRj8ckqIAK+Dlji4Ns7nv+aSjBnEo356XpcpDPk9TTJvUoymS/iq7u0eZ5uZO8woCHr5TYi/NxqnHwxSEyBRazaAiTWPftB4Sud3r+JwTiEC3uLED0Ms4tupfEocaYW7tK7jzfedr0g6rZMl69sb+5t+nlWC9rd7TrZYbXeEUGXwhc3iUK9aVYFF+Pq2lcEYE6b8zteaOlXkSKtFZb0lx26gIiXs7Rlh0fF2pFRRpaRJo3X+8uTC9lPeFa+xkfHaYZnUDQNZ1RPMWklKPZ9VZv29iqZh5OuK/MG7XUJA6T/wp5hEFKY5T9zQZtyKvNNDK9p4WesEdRqqrmWjksu7bmUOyS5fgdnq6ve0khNOomIYOd/FonOyTpepcunz3tUmKIfDEyOAFZfFbZ84n9/C138LX";
        public const string E = "AQAB";
    }
}
