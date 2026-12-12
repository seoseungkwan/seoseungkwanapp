import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import type { KakaoPart } from '@/lib/kakao/template'

// 카톡 말풍선 미리 보기(spec kakao-alimtalk AC-11302.4 · AC-11305.4, 시안 .talk — 보낼 카톡 오른쪽 · 문구 '이렇게 보여요' · 환자 탭 카톡 판이 같이 쓴다).
// parts는 lib/kakao/template의 fillTemplate 답 그대로다. 저절로 채운 칸만 노란 칠(mark). 글은 글자 노드로만 그린다(HTML로 풀지 않음).
// 바탕 · 머리 · 칠 색은 시안의 카카오 색을 담은 전용 토큰 talk-*이고 이 파일만 쓴다(UI_GUIDE '카톡 말풍선')
// action은 제목 오른쪽 단추, children은 제목과 말풍선 사이의 고치는 칸(TalkPreview)이다. 고치는 동안은 길어져서 화면에 붙어 있지 않는다(아래가 잘리지 않게)
export function TalkBubble({
  title,
  action,
  clinic,
  parts,
  children,
}: {
  title: ReactNode
  action?: ReactNode
  clinic: string
  parts: readonly KakaoPart[]
  children?: ReactNode
}) {
  return (
    <div className={`${children ? '' : 'sticky top-4 '}grid min-w-0 gap-2`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-small font-semibold text-ink">{title}</p>
        {action}
      </div>
      {children}
      <div className="rounded-float bg-talk-bg px-3 py-4">
        <p className="mb-1 text-caption text-ink-2">{clinic}</p>
        <div className="overflow-clip rounded-float border border-line bg-surface text-small text-ink">
          <p className="bg-talk-head px-3 py-2 text-caption font-semibold">알림톡 도착</p>
          <p className="p-3 break-words whitespace-pre-line">
            {parts.map(({ text, filled }, at) =>
              filled ? (
                <mark key={at} className="rounded-control bg-talk-mark px-0.5 text-ink">
                  {text}
                </mark>
              ) : (
                text
              ),
            )}
          </p>
        </div>
      </div>
      <p className={ds.help}>노란 칠은 저절로 채워지는 칸이에요. 실제 카톡에는 칠이 없어요.</p>
    </div>
  )
}
