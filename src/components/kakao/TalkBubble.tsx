import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { talkValues, toBody } from '@/lib/kakao/talk'
import { fillTemplate, type KakaoPart, type KakaoValues } from '@/lib/kakao/template'
import type { KakaoTemplate } from '@/types/kakao'

// 카톡 말풍선 미리 보기(spec kakao-alimtalk AC-11302.4 · AC-11305.4 · AC-11324.5, 시안 .talk · .ktitle — 보낼 카톡 오른쪽 · 문구 '이렇게 보여요' · 환자 탭 카톡 판이 같이 쓴다).
// parts는 lib/kakao/template의 fillTemplate 답 그대로이고, head는 이은 솔라피 문구의 강조 제목 · 작은 제목이다(둘 다 bubbleOf가 만든다). 저절로 채운 칸만 노란 칠(mark). 글은 글자 노드로만 그린다(HTML로 풀지 않음).
// 바탕 · 머리 · 칠 색은 시안의 카카오 색을 담은 전용 토큰 talk-*이고 이 파일만 쓴다(UI_GUIDE '카톡 말풍선')
// action은 제목 오른쪽 단추, children은 제목과 말풍선 사이의 고치는 칸(TalkPreview)이다. 고치는 동안은 길어져서 화면에 붙어 있지 않는다(아래가 잘리지 않게)

/** 말풍선 글 위의 두 줄. 없는 줄은 빈 목록 */
export type TalkHead = { title: readonly KakaoPart[]; sub: readonly KakaoPart[] }

/** 문구와 칸 값 → 말풍선에 넣을 것. 이은 문구는 실제로 나가는 카톡과 같게 빈 종류 · 빈 병원 전화를 정한 글로 채운다(AC-11326.2) */
export function bubbleOf({ body, talk }: Pick<KakaoTemplate, 'body' | 'talk'>, values: KakaoValues): { parts: KakaoPart[]; head?: TalkHead } {
  if (talk === null) return { parts: fillTemplate(body, values) }
  const filled = talkValues(values)
  const line = (text: string | null) => fillTemplate(toBody(text ?? '', talk.vars), filled)
  return { parts: fillTemplate(body, filled), head: { title: line(talk.title), sub: line(talk.sub) } }
}

export function TalkBubble({
  title,
  action,
  clinic,
  parts,
  head,
  children,
}: {
  title: ReactNode
  action?: ReactNode
  clinic: string
  parts: readonly KakaoPart[]
  head?: TalkHead
  children?: ReactNode
}) {
  return (
    <div className={`${children ? '' : 'sticky top-4 '}grid min-w-0 gap-2`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-small font-semibold text-ink">{title}</p>
        {action}
      </div>
      {children}
      <div data-paper="" className="rounded-float bg-talk-bg px-3 py-4">
        <p className="mb-1 text-caption text-ink-2">{clinic}</p>
        <div className="overflow-clip rounded-float border border-line bg-surface text-small text-ink">
          <p className="bg-talk-head px-3 py-2 text-caption font-semibold">알림톡 도착</p>
          {head !== undefined && head.title.length + head.sub.length > 0 && (
            <div className="grid gap-0.5 border-b border-line px-3 pt-3 pb-2.5 break-words">
              {head.sub.length > 0 && <p className="text-caption text-muted">{drawn(head.sub)}</p>}
              {head.title.length > 0 && <p className="text-subtitle font-semibold">{drawn(head.title)}</p>}
            </div>
          )}
          <p className="p-3 break-words whitespace-pre-line">{drawn(parts)}</p>
        </div>
      </div>
      <p className={ds.help}>노란 칠은 저절로 채워지는 칸이에요. 실제 카톡에는 칠이 없어요.</p>
    </div>
  )
}

const drawn = (parts: readonly KakaoPart[]) =>
  parts.map(({ text, filled }, at) =>
    filled ? (
      <mark key={at} className="rounded-control bg-talk-mark px-0.5 text-ink">
        {text}
      </mark>
    ) : (
      text
    ),
  )
