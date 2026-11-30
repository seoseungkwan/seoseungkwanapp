using System;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Threading;
using Precheck.Core.Bit;
using Precheck.Core.Contact;

namespace Precheck.Core.Revisit;

/// <summary>
/// 리비짓 명령이 쓰는 부품 한 벌(spec revisit-sync design.md 3-10). Precheck.Helper RevisitHelperServices(TASK-9)가
/// 저장 폴더 · DpapiProtector(RevisitKeyStore.EntropyBytes / RevisitSentStore.EntropyBytes) · RevisitKeyWindow · RevisitHttpTransport ·
/// RevisitPushLock · RevisitSystemClock · RevisitThreadDelay로 만든다. RevisitApi(토큰 메모리)는 도우미가 켜져 있는 동안 하나다.
/// </summary>
public sealed class RevisitServices
{
    private int batchNumber;

    public RevisitServices(BitServices bit, RevisitKeyStore keys, RevisitSentStore sent, IRevisitTransport transport, IRevisitKeyWindow window,
        IWorkLock pushLock, IRevisitClock clock, IRevisitDelay delay, Func<string>? newPcTag = null, Func<string>? random = null)
    {
        Bit = bit ?? throw new ArgumentNullException(nameof(bit));
        Keys = keys ?? throw new ArgumentNullException(nameof(keys));
        Sent = sent ?? throw new ArgumentNullException(nameof(sent));
        Window = window ?? throw new ArgumentNullException(nameof(window));
        PushLock = pushLock ?? throw new ArgumentNullException(nameof(pushLock));
        Clock = clock ?? throw new ArgumentNullException(nameof(clock));
        Api = new RevisitApi(transport ?? throw new ArgumentNullException(nameof(transport)), clock, delay ?? throw new ArgumentNullException(nameof(delay)));
        NewPcTag = newPcTag ?? RevisitKeyStore.NewPcTag;
        Random = random ?? RandomHex;
    }

    public BitServices Bit { get; }

    public RevisitKeyStore Keys { get; }

    public RevisitSentStore Sent { get; }

    public IRevisitKeyWindow Window { get; }

    /// <summary>한 PC에서 넣기는 하나씩(이름 붙은 잠금 Revisit.push).</summary>
    public IWorkLock PushLock { get; }

    public IRevisitClock Clock { get; }

    public RevisitApi Api { get; }

    /// <summary>새 이 PC 표시(16자리 16진수).</summary>
    public Func<string> NewPcTag { get; }

    /// <summary>idempotency-key 끝 무작위 8자리 16진수.</summary>
    public Func<string> Random { get; }

    /// <summary>이 도우미가 켜진 뒤 묶음 번호(1부터).</summary>
    public int NextBatchNumber() => Interlocked.Increment(ref batchNumber);

    private static string RandomHex()
    {
        var bytes = new byte[4];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
        return BitConverter.ToUInt32(bytes, 0).ToString("x8", CultureInfo.InvariantCulture);
    }
}

/// <summary>이 PC 리비짓 넣기 잠금(이름 붙은 Mutex, 윈도 사용자 세션 안). Contact.NamedWorkLock과 같은 틀, 이름만 다르다.</summary>
public sealed class RevisitPushLock : IWorkLock
{
    public const string Name = @"Local\SeoseungkwanPrecheckHelper.Revisit.push";

    public IDisposable? TryEnter(TimeSpan wait)
    {
        Mutex mutex;
        try
        {
            mutex = new Mutex(false, Name);
        }
        catch (Exception e) when (e is UnauthorizedAccessException || e is IOException || e is WaitHandleCannotBeOpenedException)
        {
            return null;
        }

        bool taken;
        try
        {
            taken = mutex.WaitOne(wait);
        }
        catch (AbandonedMutexException)
        {
            taken = true;
        }
        if (taken) return new Holding(mutex);
        mutex.Dispose();
        return null;
    }

    private sealed class Holding : IDisposable
    {
        private Mutex? mutex;

        public Holding(Mutex mutex) { this.mutex = mutex; }

        public void Dispose()
        {
            var held = Interlocked.Exchange(ref mutex, null);
            if (held == null) return;
            try
            {
                held.ReleaseMutex();
            }
            catch (ApplicationException)
            {
                // 다른 스레드가 잡은 잠금은 놓을 수 없다 — 닫기만 한다
            }
            held.Dispose();
        }
    }
}
