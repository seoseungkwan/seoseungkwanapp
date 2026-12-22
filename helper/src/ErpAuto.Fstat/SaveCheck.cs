using System;

namespace ErpAuto.Fstat;

/// <summary>저장을 누른 뒤 멈췄을 때(AC-17011.16): 환자 엑셀이 우리 자리가 아닌 곳에 저장됐을 수 있는지 본다(창 없이 셈만)</summary>
public static class SaveCheck
{
    private const int Every = 100;
    /// <summary>저장 창이 닫힌 뒤 파일이 늦게 생기기를 기다리는 시간</summary>
    private const int FileWait = 1000;
    /// <summary>저장 창이 닫히는지 보는 가장 긴 시간. 그때까지 떠 있으면 저장 안 됨(멈추기가 취소를 누른다)</summary>
    private const int DialogWait = 2000;

    /// <summary>저장 창이 닫혔는데 1초가 지나도 우리 자리에 파일이 없으면 true</summary>
    public static bool Elsewhere(Func<bool> dialogOpen, Func<bool> fileThere, Action<int> sleep)
    {
        for (int waited = 0, closed = 0; ; waited += Every)
        {
            if (fileThere()) return false;
            if (dialogOpen())
            {
                closed = 0;
                if (waited >= DialogWait) return false;
            }
            else if (closed >= FileWait) return true;
            else closed += Every;
            sleep(Every);
        }
    }
}
