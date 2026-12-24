import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { CodePick } from '@/lib/phoneMemo/codes'
import { phoneUi } from '../phone/mobile/phoneUi'

/** 접었을 때 보이는 칩 수("모두" 포함) */
const FEW = 6

/** 처방코드로 고르기(REQ-19121, 시안 pick.html): 글 칸과 칩. 폰 · 태블릿이 함께 쓴다. 거르는 셈은 lib/phoneMemo/codes가 한다 */
export function PhoneCodes({ total, typed, found, wide = false, bar = false, onType, onCode }: {
  /** 목록 모두의 수 */
  total: number
  typed: string
  found: CodePick
  /** 태블릿 왼쪽 칸: 사람 줄이 함께 보이게 칩을 한 줄로 두고 옆으로 민다 */
  wide?: boolean
  /** 넓은 태블릿 위쪽 줄(AC-19123.1): 이름 · 글 칸 · 칩이 한 줄이고 칩만 옆으로 민다 */
  bar?: boolean
  onType(text: string): void
  /** null = 모두 */
  onCode(code: string | null): void
}) {
  const [more, setMore] = useState(false)
  const { codes, picked, shown } = found
  // 글을 적는 동안은 그 글이 든 칩만이다("모두"로는 [지우기]로 돌아간다)
  const chips = [...(typed.trim() ? [] : [{ code: null, name: '', count: total }]), ...codes]
  const isOn = (code: string | null) => code === (picked?.code ?? null)
  // 뒤쪽 칩을 골라 두었으면 접지 않는다
  const open = bar || more || chips.length <= FEW || chips.findIndex(({ code }) => isOn(code)) >= FEW
  return (
    <div role="group" aria-label="처방코드로 고르기" className={bar ? 'flex min-w-0 flex-1 items-center gap-3 text-body' : `${phoneUi.panel} shrink-0 gap-2.5`}>
      <div className="flex shrink-0 flex-col gap-0.5">
        <b className="font-semibold">처방코드로 고르기</b>
        {!bar && <span className="text-caption text-muted">코드를 적거나 단추를 누르면 그 처방이 있는 사람만 보여요</span>}
      </div>
      <div className={bar ? 'relative w-60 shrink-0' : 'relative'}>
        <input type="text" aria-label="처방코드로 고르기" placeholder="처방코드나 이름 입력 (예: LA358)" autoComplete="off" spellCheck={false} maxLength={40}
          className={`${ds.input} h-11 ${typed ? 'pr-16' : ''}`} value={typed} onChange={(event) => onType(event.target.value)} />
        {typed && (
          <button type="button" className={`absolute inset-y-0 right-0 cursor-pointer rounded-input px-3 text-small text-muted ${ds.focusRing}`} onClick={() => onType('')}>지우기</button>
        )}
      </div>
      {typed.trim() && shown.length === 0
        ? <p role="status" className={phoneUi.note}>&apos;{typed.trim()}&apos; 처방이 있는 사람이 없어요</p>
        : (
          <div className={`flex gap-2 ${wide || bar ? '-m-1 min-w-0 overflow-x-auto p-1' : 'flex-wrap'}`}>
            {(open ? chips : chips.slice(0, FEW)).map(({ code, name, count }) => (
              <button type="button" key={code ?? ''} aria-pressed={isOn(code)} onClick={() => onCode(code)}
                className={`${phoneUi.chip} max-w-full shrink-0 ${isOn(code) ? 'border-accent bg-accent-soft font-semibold text-accent-strong' : 'border-line-strong bg-canvas text-ink'}`}>
                <span className="min-w-0 break-words">{code === null ? '모두' : <><b className="font-semibold">{code}</b> {name}</>}</span> <small className="shrink-0 text-caption font-normal text-muted">{count}명</small>
              </button>
            ))}
            {!open && <button type="button" className={`${phoneUi.chip} shrink-0 border-dashed border-line-strong bg-canvas text-muted`} onClick={() => setMore(true)}>코드 더 보기</button>}
          </div>
        )}
    </div>
  )
}
