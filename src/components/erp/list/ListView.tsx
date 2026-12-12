'use client'

import { useId, useMemo } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { MAX_FILL_DAYS } from '@/lib/erp/fillJob'
import { fillableDays } from '@/lib/erp/job'
import { dayHead, WHY_TEXT } from '@/lib/erp/text'
import type { ErpList } from '@/types/erp'
import { ErpTable } from './ErpTable'
import { FootNote, WarnBand } from './parts'
import type { SaveExcel } from './saveExcel'
import { Toast } from './Toast'
import { useCopyCell } from './useCopyCell'

// 만든 목록 하나(specs/erp-tab REQ-11412 · 11414, 시안 bit-ready · uis-ready): 요약 → 확인할 것 → 표 → 빈 칸 까닭 → 발 글.
// [ERP에 채우기]는 onFill만 부른다(창은 fill/). 채울 수 없는 목록이면 여기서 막고 까닭을 보인다

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** '2026-12-10 14:20'(한국 시각) */
const madeText = (at: number) => `${todayInKorea(new Date(at))} ${CLOCK.format(at)}`

export type ListViewProps = {
  /** 날이 하나 이상 있는 목록 */
  list: ErpList
  /** 만든 때(ms) */
  madeAt: number
  /** 만든 뒤 코드 설정이 바뀜 */
  stale: boolean
  onFill(list: ErpList): void
  /** useSaveExcel(list). 단추는 부르는 쪽이 그리고, 여기서는 받았다는 쪽지와 실패 글을 보인다 */
  excel: SaveExcel
}

/** [ERP에 채우기]를 막는 까닭(AC-11414.4). 낡은 목록은 위 띠가 말한다 */
function blockedWhy(list: ErpList): string | null {
  if (list.days.length > MAX_FILL_DAYS) return `한 번에 ${MAX_FILL_DAYS}일까지 채울 수 있어요. 기간을 나눠 주세요.`
  return fillableDays(list).length === 0 ? '채울 날이 없어요. 진료가 0건이거나 숫자가 하나도 없는 날뿐이에요.' : null
}

function Summary({ list, madeAt, stale, onFill }: Omit<ListViewProps, 'excel'>) {
  const whyId = useId()
  const why = useMemo(() => blockedWhy(list), [list])
  const { days, rowCount, directCount } = list
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <p className="text-body text-ink">
          <b className="font-semibold">{`${days[0].date} ~ ${days[days.length - 1].date}`}</b>
          {` · ${days.length}일 · 날마다 ${rowCount + directCount}칸${directCount > 0 ? `(직접 입력 ${directCount}칸 포함)` : ''}`}
        </p>
        <p className="text-small text-ink-2">[ERP에 채우기]를 누르면 ERP 칸에 저절로 들어가요. 숫자 칸을 누르면 복사돼요. 빈 칸은 아래 까닭을 보고 직접 넣어 주세요.</p>
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <button type="button" className={ds.button.primary} disabled={stale || why !== null} aria-describedby={why === null ? undefined : whyId} onClick={() => onFill(list)}>
          <Icon name="upload" className="shrink-0" />
          ERP에 채우기
        </button>
        {why !== null && (
          <p id={whyId} className="text-small font-medium text-negative">
            {why}
          </p>
        )}
        <p className="text-caption whitespace-nowrap text-muted">{`목록을 만든 때 ${madeText(madeAt)}`}</p>
      </div>
    </div>
  )
}

function Warnings({ warnings }: Pick<ErpList, 'warnings'>) {
  if (warnings.length === 0) return null
  return (
    <section aria-label="확인할 것" className="grid max-w-245 gap-1 rounded-control bg-warning-soft px-4 py-3 text-small text-ink">
      <p className="flex items-center gap-1.5 font-semibold text-warning">
        <Icon name="alert" className="shrink-0" />
        {`확인할 것 ${warnings.length}가지`}
      </p>
      <ul className="grid list-none gap-1">
        {warnings.map(({ date, text }, i) => (
          <li key={`${date}|${i}`} className="flex gap-2">
            <b className="shrink-0 font-semibold">{dayHead(date)}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Legend({ whys, notes }: Pick<ErpList, 'whys' | 'notes'>) {
  const titleId = useId()
  if (whys.length + notes.length === 0) return null
  return (
    <section aria-labelledby={titleId} className="grid max-w-245 gap-2 border-t border-line pt-3">
      <h2 id={titleId} className="text-body font-semibold text-ink">
        빈 칸 까닭
      </h2>
      <ul className="grid list-none gap-2">
        {whys.map((why) => (
          <li key={why} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-start gap-3 text-body text-ink-2">
            <span className={`${ds.chip[WHY_TEXT[why].tone]} mt-px justify-self-start`}>{WHY_TEXT[why].tag}</span>
            <span>{WHY_TEXT[why].help}</span>
          </li>
        ))}
      </ul>
      {notes.length > 0 && (
        <div className="grid gap-0.5 border-t border-line pt-2 text-small text-ink-2">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}
    </section>
  )
}

export function ListView({ list, madeAt, stale, onFill, excel }: ListViewProps) {
  const { copied, now, note, copy } = useCopyCell()
  return (
    <>
      {stale && (
        <div role="status">
          <WarnBand>
            <p className="font-semibold">코드 설정이 바뀌었어요. 목록을 다시 만들어 주세요.</p>
          </WarnBand>
        </div>
      )}
      <Summary list={list} madeAt={madeAt} stale={stale} onFill={onFill} />
      {excel.code !== null && (
        <div role="alert" className="max-w-180 rounded-control bg-negative-soft px-4 py-3">
          <p className="text-small font-semibold text-negative">엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.</p>
          <p className="text-caption text-ink-2">{`오류 번호 ${excel.code}`}</p>
        </div>
      )}
      <Warnings warnings={list.warnings} />
      <ErpTable list={list} copied={copied} now={now} onCopy={copy} />
      <Legend whys={list.whys} notes={list.notes} />
      <FootNote />
      <Toast note={note ?? excel.note} />
    </>
  )
}
