'use client'

import { Fragment } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { UM_COPY, UM_COPY_FAILED, UM_COPY_HINT, UM_STEP_MARKS, stepParts, umCopied, umCopyReady, umGuideHead, type UmFile } from './texts'

// 넣을 파일 표의 [뽑는 법] 펼친 줄(spec uis-merge AC-11101.3~5, 시안 guideRow() · .guide-in). 줄 바로 아래 표 넓이 한 줄에
// 제목 `의사랑에서 이렇게 뽑아요 · {의사랑 표 이름}`과 ①②③④ 단계(Ctrl+F · 엑셀출력 강조), 처방 기록 줄에만 [처방 코드 복사].
// 복사는 처방 목록 코드를 차례대로 `,`로 이어 받은 onCopy에 넘기고(클립보드는 부르는 쪽), 된 뒤 · 안 된 뒤 알림 글을 onNotice로 보낸다

type Props = {
  id: string // [뽑는 법] aria-controls가 가리키는 줄 id
  file: UmFile
  codes: readonly string[] // 처방 목록 사용자코드(처방 목록 차례)
  onCopy: (text: string) => Promise<void>
  onNotice: (text: string) => void
}

function CopyCodes({ codes, onCopy, onNotice }: Pick<Props, 'codes' | 'onCopy' | 'onNotice'>) {
  const count = codes.length
  const copy = () => {
    const text = codes.join(',')
    // onCopy가 바로 던져도(클립보드 없음) 실패 알림으로 받는다
    void new Promise<void>((done) => done(onCopy(text))).then(
      () => onNotice(umCopied(count)),
      () => onNotice(UM_COPY_FAILED),
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-caption text-muted">
      <button type="button" className={ds.button.secondarySmall} disabled={count === 0} onClick={copy}>
        <Icon name="copy" size={14} className="shrink-0" />
        {UM_COPY}
      </button>
      <span>{count === 0 ? UM_COPY_HINT : umCopyReady(count)}</span>
    </div>
  )
}

export function GuideRow({ id, file, codes, onCopy, onNotice }: Props) {
  return (
    <tr id={id}>
      <td colSpan={4} className="border-b border-line pr-2.5 pb-3">
        <div className="grid gap-1.5 rounded-control bg-canvas px-4 py-3">
          <h4 className="text-small font-semibold text-ink">{umGuideHead(file.uis)}</h4>
          <ol className="grid list-none gap-1">
            {file.steps.map((step, at) => (
              <li key={step} className="grid grid-cols-[20px_minmax(0,1fr)] gap-1.5 text-small text-ink-2">
                <span>{UM_STEP_MARKS[at]}</span>
                <span>
                  {stepParts(step).map((part, i) => (
                    <Fragment key={i}>{part.strong ? <em className="font-semibold not-italic text-accent-strong">{part.text}</em> : part.text}</Fragment>
                  ))}
                </span>
              </li>
            ))}
          </ol>
          {file.key === 'rxlog' && <CopyCodes codes={codes} onCopy={onCopy} onNotice={onNotice} />}
        </div>
      </td>
    </tr>
  )
}
