using System;
using System.IO;
using System.Threading;
using Precheck.Core.Bit;
using Precheck.Core.Contact;
using Precheck.Core.Revisit;

namespace Precheck.Core.Kakao;

/// <summary>
/// 카톡알림이 쓰는 부품 한 벌(spec kakao-alimtalk design.md 3-6). Precheck.Helper KakaoHelperServices(TASK-9)가 저장 폴더 ·
/// DpapiProtector(KakaoKeyStore / KakaoSentStore / KakaoPhoneStore / KakaoLiveStore의 EntropyBytes) · KakaoKeyWindow · SolapiHttpTransport · KakaoLock ·
/// RevisitSystemClock · RevisitThreadDelay로 만든다. ContactCommands.RegisterTargets(…, kakao)(TASK-6)가 KakaoCommands.Run에 넘긴다.
/// </summary>
public sealed class KakaoServices
{
    public KakaoServices(BitServices bit, KakaoKeyStore keys, KakaoSentStore sent, KakaoPhoneStore phones, KakaoLiveStore live, ISolapiTransport transport,
        IKakaoKeyWindow window, IWorkLock workLock, IRevisitClock clock, IRevisitDelay delay, Func<string>? newPcTag = null, Func<string>? newSalt = null)
    {
        Bit = bit ?? throw new ArgumentNullException(nameof(bit));
        Keys = keys ?? throw new ArgumentNullException(nameof(keys));
        Sent = sent ?? throw new ArgumentNullException(nameof(sent));
        Phones = phones ?? throw new ArgumentNullException(nameof(phones));
        Live = live ?? throw new ArgumentNullException(nameof(live));
        Window = window ?? throw new ArgumentNullException(nameof(window));
        WorkLock = workLock ?? throw new ArgumentNullException(nameof(workLock));
        Clock = clock ?? throw new ArgumentNullException(nameof(clock));
        Api = new SolapiApi(transport, clock, delay, newSalt);
        NewPcTag = newPcTag ?? RevisitKeyStore.NewPcTag;
    }

    private static readonly TimeSpan Korea = TimeSpan.FromHours(9);

    public BitServices Bit { get; }

    public KakaoKeyStore Keys { get; }

    public KakaoSentStore Sent { get; }

    public KakaoPhoneStore Phones { get; }

    /// <summary>환자에게 보낸 줄(시험과 따로 센다).</summary>
    public KakaoLiveStore Live { get; }

    public IKakaoKeyWindow Window { get; }

    /// <summary>한 PC에서 보낸 줄·신환 번호 파일을 읽고 고쳐 쓰는 것은 하나씩(이름 붙은 잠금 Kakao.files).</summary>
    public IWorkLock WorkLock { get; }

    public IRevisitClock Clock { get; }

    public SolapiApi Api { get; }

    /// <summary>새 이 PC 표시(16자리 16진수).</summary>
    public Func<string> NewPcTag { get; }

    /// <summary>지금 한국 시각(PC 시간대와 상관없이).</summary>
    public DateTime KoreaNow => Clock.Now.ToOffset(Korea).DateTime;

    /// <summary>한국 오늘.</summary>
    public DateTime Today => KoreaNow.Date;
}

/// <summary>이 PC 카톡알림 파일 잠금(이름 붙은 Mutex, 윈도 사용자 세션 안). Revisit.RevisitPushLock과 같은 틀, 이름만 다르다.</summary>
public sealed class KakaoLock : IWorkLock
{
    public const string Name = @"Local\SeoseungkwanPrecheckHelper.Kakao.files";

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
