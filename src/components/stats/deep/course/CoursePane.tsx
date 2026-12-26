'use client'

import { useState } from 'react'
import { useDxNames } from '@/components/claim/useDxNames'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { courseTable, dropRows, rateText, tableCopy } from '@/lib/analytics/course/view'
import { todayInKorea } from '@/lib/analytics/dates'
import { dxNameOf, type DxNames } from '@/lib/precheck/sam/dxNames'
import type { CourseBody, CourseDx } from '@/types/course'
import type { CanCheck } from '../CheckBar'
import { CopyTable } from '../CopyTable'
import { DeepCard, fullDay, LOW_TAG, monthText, NONE, NOTE, RowsTable } from '../parts'
import { peopleText } from '../again/text'
import { CourseFacts } from './CourseFacts'
import { DxPicker } from './DxPicker'
import { chosenDx, dxLabel, spanMonths } from './text'
import type { Course } from './useCourse'

// 깊이 보기 [병마다 경과](spec dx-course REQ-21801 · REQ-21803 ~ REQ-21806): 환자분께 보여 드릴 숫자 · 몇 번째에서 끊기나 · 상병마다 한눈에.
// 셈은 lib/analytics/course(순수)이고 여기는 그리기만 한다. 환자 줄은 없다(몇 분인지만)

const SAY = 'py-8 text-body text-st-ink-2'
const SHOWN = 15

export type CoursePaneProps = {
  course: Course
  /** 지금 이 PC에서 비트를 읽을 수 있는가 */
  can: CanCheck
  /** 다른 불러오기가 도는 중 */
  busy: boolean
  onCount: () => void
  onToast: (text: string) => void
}

function CountBar({ course: { saved, counting, problem, newer }, can, busy, onCount }: Omit<CoursePaneProps, 'onToast'>) {
  const stuck = busy || counting || can !== 'yes'
  return (
    <div className="rounded-st bg-surface px-6 py-5 shadow-st-card">
      {saved === null ? (
        <p className="text-body text-st-ink-2">아직 센 적이 없어요. 비트 PC에서 [비트에서 세기]를 누르면 보여요</p>
      ) : (
        <p className="text-body text-st-ink-2">
          <b className="font-semibold text-st-ink">{`${spanMonths(saved.body.span)}에 새로 오신 분을 12주 동안 센 숫자예요`}</b> {`${fullDay(todayInKorea(new Date(saved.savedAt)))}에 셌어요`}
        </p>
      )}
      {can === 'no' ? (
        <p className={`mt-1 ${NOTE}`}>비트 PC에서 열면 셀 수 있어요</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={stuck && !counting} aria-busy={counting || undefined} onClick={stuck ? undefined : onCount} className={ds.button.primarySmall}>
            {counting ? '세는 중이에요' : saved === null ? '비트에서 세기' : '다시 세기'}
          </button>
          <span className={NOTE}>{can === 'wait' ? '병원 정보를 아직 읽지 못해 셀 수 없어요' : '1~2분 걸려요. 진료가 한가할 때 눌러 주세요'}</span>
          {newer !== null && <span className="text-small font-semibold text-st-ink">{`${monthText(newer)}에 오신 분까지 셀 수 있어요`}</span>}
        </div>
      )}
      {problem !== null && (
        <div className="mt-3">
          <ErrorCard code={problem} />
        </div>
      )}
    </div>
  )
}

function DropCard({ one }: { one: CourseDx }) {
  return (
    <DeepCard title="몇 번째에서 끊기나" desc="그 뒤로 12주 안에 안 오신 분">
      <RowsTable
        head={['몇 번째', '그만큼 오신 분', '그 뒤로 안 오신 분', '비율']}
        rows={dropRows(one).map(({ nth, came, gone, most }) => ({
          key: `${nth}`,
          name: (
            <>
              {`${nth}번째`}
              {most && <span className={LOW_TAG}>가장 많이 끊김</span>}
            </>
          ),
          cells: [{ text: peopleText(came) }, { text: peopleText(gone) }, { text: `${rateText(gone, came)}%` }],
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>나아서 안 오신 분도 들어 있어요</p>
    </DeepCard>
  )
}

function TableCard({ body, picked, names, onPick, onToast }: { body: CourseBody; picked: string; names: DxNames | null; onPick: (code: string) => void; onToast: (text: string) => void }) {
  const [all, setAll] = useState(false)
  const rows = courseTable(body)
  return (
    <DeepCard title="상병마다 한눈에" desc="이름을 누르면 위 칸이 그 상병으로 바뀌어요" action={<CopyTable text={() => tableCopy(rows, (code) => dxNameOf(names, code))} onToast={onToast} />}>
      <RowsTable
        head={['상병', '새로 오신 분', '보통 몇 번', '한 번만 오신 비율', '두 번째까지', '보통 언제까지', '많이 받은 처방']}
        rows={(all ? rows : rows.slice(0, SHOWN)).map((row) => ({
          key: row.code,
          name: (
            <button type="button" aria-pressed={picked.startsWith(row.code)} onClick={() => onPick(row.code)} className={`${ds.link} text-left aria-pressed:underline`}>
              {dxLabel(names, row.code)}
            </button>
          ),
          cells: [peopleText(row.n), `${row.usual}번`, `${rateText(row.once, row.n)}%`, row.gap === null ? NONE : `${row.gap}일`, `${row.lastWeek}주째`, row.rx.join(' · ') || NONE].map((text) => ({ text })),
        }))}
      />
      {!all && rows.length > SHOWN && (
        <button type="button" onClick={() => setAll(true)} className={`mt-3 ${ds.button.secondarySmall}`}>
          {`모두 보기(${rows.length})`}
        </button>
      )}
    </DeepCard>
  )
}

function Cards({ body, code, onPick, onToast }: { body: CourseBody; code: string; onPick: (code: string) => void; onToast: (text: string) => void }) {
  const names = useDxNames()
  const one = chosenDx(body, code)
  if (one === null) return <p className={SAY}>열두 달 동안 새로 20분 이상 오신 상병이 아직 없어요</p>
  return (
    <>
      <DxPicker body={body} one={one} names={names} onPick={onPick} />
      <DeepCard
        title="환자분께 보여 드릴 숫자"
        desc={`${dxLabel(names, one.code)} · 새로 오신 ${peopleText(one.n)}`}
        action={
          <a href={`/stats/explain?dx=${one.code}`} target="_blank" rel="noopener" className={`${ds.button.primarySmall} no-underline`}>
            환자분께 보여 드리기
          </a>
        }
      >
        <CourseFacts one={one} names={body.names} />
        <p className={`mt-3 ${NOTE}`}>광고나 블로그에 쓰기 전에는 의료광고 심의를 먼저 알아봐 주세요</p>
      </DeepCard>
      <DropCard one={one} />
      <TableCard body={body} picked={one.code} names={names} onPick={onPick} onToast={onToast} />
    </>
  )
}

export function CoursePane({ onToast, ...bar }: CoursePaneProps) {
  const { state, saved, code, pick, retry } = bar.course
  if (state === 'reading')
    return (
      <p role="status" className={SAY}>
        읽는 중이에요
      </p>
    )
  if (state === 'failed')
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorCard code="E-STATS-READ-FAILED" />
        <button type="button" onClick={retry} className={ds.button.secondary}>
          다시 읽기
        </button>
      </div>
    )
  return (
    <>
      <CountBar {...bar} />
      {saved !== null && <Cards body={saved.body} code={code} onPick={pick} onToast={onToast} />}
    </>
  )
}
