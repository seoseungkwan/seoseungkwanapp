import { useRef, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { checkTemplate, type KakaoValues } from '@/lib/kakao/template'
import type { KakaoTemplate } from '@/types/kakao'
import { BodyEditor } from './BodyEditor'
import { Why } from './panes/settings/ui'
import { bubbleOf, TalkBubble } from './TalkBubble'

// 그분께 갈 카톡 미리 보기 + [문구 고치기](spec kakao-alimtalk REQ-11322, 시안 ?s=pickedit). 보낼 카톡 · 정기 주사 · F/U가 함께 쓴다.
// 고치는 것은 그분 글이 아니라 문구 자체다(알림톡은 심사받은 문구로만 간다). 통과한 솔라피 문구와 이은 문구는 여기서 고칠 수 없다(AC-11324.5 — 바꾸려면 문구 탭에서 다른 글을 고른다).
// 저장은 부르는 쪽이 한다: 환자 줄 화면(components/patients/rows)도 이 부품을 쓰므로 여기서는 네트워크를 쓰지 않는다

/** 그 문구의 글만 바꿔 저장하고, 저장된 글을 다른 미리 보기에도 쓰게 한다. 안 되면 던진다 */
export type SaveBody = (template: KakaoTemplate, body: string) => Promise<void>

export type TalkPreviewProps = {
  title: ReactNode
  clinic: string
  template: KakaoTemplate
  values: KakaoValues
  /** 없으면(데스크 · 저장된 문구가 아님) [문구 고치기]가 없다 */
  saveBody?: SaveBody
}

const HELP = '누르면 글에 들어가고, 보낼 때 저절로 채워져요. 저장하면 다음부터 모든 분께 이 글로 나가요.'

const EDIT = `shrink-0 cursor-pointer rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`

/** 다른 문구로 바뀌면 고치던 칸은 닫힌다(AC-11322.3) */
export const TalkPreview = (props: TalkPreviewProps) => <Editable key={props.template.id} {...props} />

function Editable({ title, clinic, template, values, saveBody }: TalkPreviewProps) {
  const linked = template.talk !== null
  const [typed, setTyped] = useState<string | null>(null)
  /** 고치는 중인 글(null = 닫힘). 고치는 사이 솔라피 문구와 이어졌으면 닫힌다 */
  const draft = linked ? null : typed
  const [note, setNote] = useState<{ why: string } | 'busy' | 'failed' | null>(null)
  const busy = useRef(false)

  const show = (next: string | null) => {
    if (busy.current) return
    setTyped(next)
    setNote(null)
  }
  const save = async (body: string) => {
    if (busy.current || saveBody === undefined) return
    const why = checkTemplate({ name: template.name, body })
    if (why !== null) return setNote({ why })
    busy.current = true
    setNote('busy')
    try {
      await saveBody(template, body)
      setTyped(null)
      setNote(null)
    } catch {
      // 종류만 있는 오류다. 화면 글은 E-KAKAO-SAVE 하나
      setNote('failed')
    } finally {
      busy.current = false
    }
  }

  return (
    <TalkBubble
      title={title}
      action={
        saveBody !== undefined &&
        !linked &&
        draft === null && (
          <button type="button" className={EDIT} onClick={() => show(template.body)}>
            문구 고치기
          </button>
        )
      }
      clinic={clinic}
      {...bubbleOf({ body: draft ?? template.body, talk: template.talk }, values)}
    >
      {draft !== null && (
        <div className="grid gap-2.5 rounded-float border border-line p-3">
          <BodyEditor title={template.name} body={draft} height="h-58!" locked={note === 'busy'} onBody={show} />
          <p className={ds.help}>{HELP}</p>
          {note !== null && typeof note === 'object' && <Why>{note.why}</Why>}
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-busy={note === 'busy' || undefined} className={ds.button.primarySmall} onClick={() => void save(draft)}>
              저장
            </button>
            <button type="button" className={ds.button.secondarySmall} onClick={() => show(null)}>
              취소
            </button>
          </div>
          {note === 'failed' && <ErrorCard code="E-KAKAO-SAVE" />}
        </div>
      )}
    </TalkBubble>
  )
}
