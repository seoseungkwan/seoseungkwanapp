using System;
using System.Runtime.CompilerServices;
using System.Threading;

#if NETFRAMEWORK
namespace System.Runtime.CompilerServices
{
    /// <summary>net48에는 없는 표시. 컴파일러가 이름만 보고 시험 dll을 불러올 때 한 번 부른다.</summary>
    [AttributeUsage(AttributeTargets.Method, Inherited = false)]
    internal sealed class ModuleInitializerAttribute : Attribute
    {
    }
}
#endif

namespace Precheck.Tests
{
    /// <summary>
    /// 시험 프로그램이 처음부터 넉넉한 일꾼 실(thread)로 시작하게 한다. 시험만의 설정이고 도우미에는 들어가지 않는다.
    /// GitHub 윈도우 PC는 코어가 적고 시험 프로그램 셋이 함께 돈다. 막고 기다리는 시험(가짜 서버 · 창)이 실을 다 쥐면
    /// net48 실 풀은 새 실을 1초에 한두 개만 더해, 0.3초 타이머나 Task.Run이 5~10초 안에 돌지 못하고 시간 초과로 떨어졌다
    /// (12-14 · 12-17 · 12-21 AC-8511.3 · AC-10808.4 · AC-10810.2 · AC-11416.6). 시험의 기다림 한도와 확인은 그대로다.
    /// </summary>
    internal static class TestThreads
    {
        private const int Workers = 64;

        [ModuleInitializer]
        internal static void Raise()
        {
            ThreadPool.GetMinThreads(out var workers, out var io);
            ThreadPool.SetMinThreads(Math.Max(workers, Workers), Math.Max(io, Workers));
        }
    }
}
