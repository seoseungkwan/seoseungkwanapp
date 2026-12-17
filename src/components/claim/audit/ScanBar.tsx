import Link from 'next/link'
import type { ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import type { AuditView } from '@/types/audit'
import { ClaimError, SetupLink } from '../ClaimError'
import { monthText, periodText } from './months'
import type { AuditState } from './useAudit'

// 살펴볼 기간 · 단추 · 진행(specs/audit-ready REQ-15302). 위험한 곳과 주사약 칸이 함께 쓴다

const PERIODS = [
  { back: 6, label: '최근 6달' },
  { back: 12, label: '최근 1년' },
  { back: 36, label: '최근 3년' },
] as const

/** steps: 아직 살펴보지 않았을 때 적는, 하면 되는 일 */
export function ScanBar({ audit, steps }: { audit: AuditState; steps: readonly string[] }) {
  const { period, months, left, scan, view, code, readOnly } = audit
  const custom = 'from' in period
  const first = view === null
  const off = readOnly || months.length === 0
  return (
    <section aria-label="살펴보기" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-small text-muted">
          <span aria-hidden="true">살펴볼 기간</span>
          <div role="group" aria-label="살펴볼 기간" className={ds.segment.group}>
            {PERIODS.map(({ back, label }) => {
              const on = !custom && period.back === back
              return (
                <button key={back} type="button" aria-pressed={on} disabled={scan !== null} onClick={() => audit.setPeriod({ back })} className={`${ds.segment.button} disabled:cursor-not-allowed disabled:opacity-40 ${on ? ds.segment.on : ds.segment.off}`}>
                  {label}
                </button>
              )
            })}
            {custom && (
              <button type="button" aria-pressed="true" className={`${ds.segment.button} ${ds.segment.on}`}>
                조사 기간
              </button>
            )}
          </div>
          <span className="tabular-nums">{[periodText(months), ...(first ? [] : seenTexts(view, audit.seenAt, audit.today))].filter(Boolean).join(' · ')}</span>
        </div>
        {scan ? (
          <button type="button" className={ds.button.secondary} onClick={audit.stop}>
            멈추기
          </button>
        ) : (
          !first && (
            <button type="button" className={ds.button.secondary} disabled={off} onClick={audit.start}>
              {left.length > 0 ? '이어서 살펴보기' : '다시 살펴보기'}
            </button>
          )
        )}
      </div>
      {scan && (
        <p role="status" className="flex items-center gap-2 text-body text-ink tabular-nums">
          <ReadSpin />
          {[scan.month ? `${monthText(scan.month)}을 읽고 있어요` : '비트와 잇고 있어요', `${scan.total}달 중 ${scan.done}달 읽었어요`, leftText(scan.leftMs)].filter(Boolean).join(' · ')}
        </p>
      )}
      {code && <ScanProblem code={code} lost={audit.lost} />}
      {first && !scan && (
        <div className={`${ds.panel} flex flex-col items-start gap-4 px-6 py-6`}>
          <div>
            <h2 className={ds.panelTitle}>아직 살펴본 적이 없어요</h2>
            <p className="mt-1 text-body text-muted">비트에서 고른 기간의 진료를 한 달씩 읽어요. 읽는 동안 실사 대비의 다른 칸은 봐도 돼요. 다른 탭으로 가면 멈추고 읽은 것이 지워져요.</p>
          </div>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-body text-ink-2">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <button type="button" className={ds.button.primary} disabled={off} onClick={audit.start}>
            비트에서 살펴보기
          </button>
        </div>
      )}
      <div className="flex flex-col gap-1 text-small text-muted">
        {readOnly && <p>다른 의원을 보는 중에는 이 PC의 비트를 읽지 않아요.</p>}
        <p>비트 로그인 창이 뜰 수 있어요. 살펴보는 동안 저절로 올리기는 기다려요.</p>
        {months.length > 12 && <p>점검은 거의 지금 기준으로 해요. 오래된 청구는 그때 기준과 다를 수 있어요.</p>}
        {audit.basic && <p>우리 의원의 점검 규칙 설정을 못 읽어서 기본 규칙으로 살펴봤어요.</p>}
        {!first && <MonthNotes view={view} left={left} />}
      </div>
    </section>
  )
}

function leftText(ms: number | null): string | null {
  if (ms === null) return null
  return ms < 60_000 ? '1분 안에 끝나요' : `약 ${Math.ceil(ms / 60_000)}분 남았어요`
}

// h23: 자정을 '24:00'이 아니라 '00:00'으로
const KOREA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
function seenTexts(view: AuditView, seenAt: number | null, today: string): string[] {
  const visits = view.months.reduce((sum, month) => sum + month.visits, 0)
  const texts = [`진료 ${visits.toLocaleString('ko-KR')}건`]
  if (seenAt === null) return texts
  const at = new Date(seenAt)
  const day = todayInKorea(at)
  return [...texts, `${day === today ? '오늘' : `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`} ${KOREA_TIME.format(at)}에 살펴봄`]
}

/** 못 읽은 달 · 진료가 없는 달 · 아직 안 읽은 달(AC-15302.2 · AC-15302.3) */
function MonthNotes({ view, left }: { view: AuditView; left: readonly string[] }) {
  const of = (state: AuditView['months'][number]['state']) => view.months.filter((month) => month.state === state).map(({ month }) => month).sort()
  const failed = of('failed')
  const empty = of('empty')
  const unread = left.filter((month) => !failed.includes(month))
  return (
    <>
      {failed.length > 0 && <p className="font-medium text-warning">못 읽은 달: {failed.map(monthText).join(' · ')}</p>}
      {empty.length > 0 && <p>진료 없음: {empty.map(monthText).join(' · ')}</p>}
      {unread.length > 0 && <p>아직 안 읽은 달이 {unread.length}달 있어요.</p>}
    </>
  )
}

const OLD = { what: '이 PC의 비트 도우미가 옛 판이에요', fix: '비트 PC 연결 화면에서 새 판으로 바꾼 뒤 다시 살펴봐 주세요.' }
const NO_BIT = { what: '이 PC에서는 비트를 읽을 수 없어요', fix: '비트가 깔린 의원 PC에서 이 화면을 열어 주세요. 이 PC가 비트 PC라면 연결을 확인해 주세요.' }
/** 안내 글의 단추가 비트 PC 연결 화면에만 있는 번호들이라 이 화면에서 할 일로 바꿔 적는다(AC-15302.6) */
const WHY = new Map([
  ['E-EXT-MISSING', NO_BIT],
  ['E-HELPER-MISSING', NO_BIT],
  ['E-HELPER-OLD', OLD],
  ['E-EXT-OLD', OLD],
  ['E-BRIDGE-BUSY', { what: '다른 창이 비트를 쓰고 있어요', fix: '비트를 쓰는 다른 창을 닫거나 그 일이 끝난 뒤 다시 살펴봐 주세요.' }],
  ['E-BRIDGE-DISCONNECTED', { what: '비트와 이어진 것이 끊겼어요', fix: '읽은 달은 남아 있어요. 다시 살펴보면 남은 달만 읽어요.' }],
])

function ScanProblem({ code, lost }: { code: string; lost: boolean }) {
  if (lost) return <Problem what="살펴보기가 멈춰서 읽은 달 · 올린 엑셀 · 표시가 지워졌어요" fix="처음부터 다시 살펴봐 주세요. 또 멈추면 기간을 짧게 골라 주세요." code={code} />
  const why = WHY.get(code)
  if (!why)
    return (
      <div className="flex flex-col items-start gap-2">
        <ClaimError code={code} />
        <SetupLink code={code} />
      </div>
    )
  return (
    <Problem {...why} code={code}>
      <Link href="/claim/setup" className={`${ds.button.secondarySmall} no-underline`}>
        비트 PC 연결 확인
      </Link>
    </Problem>
  )
}

/** 오류 카드(common/ErrorCard)와 같은 모양. 글을 이 화면에 맞춘 것만 쓴다 */
function Problem({ what, fix, code, children }: { what: string; fix: string; code: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-control bg-negative-soft px-4 py-3">
      <Icon name="alert" className="mt-0.5 shrink-0 text-negative" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-small font-semibold text-negative">{what}</p>
        <p className="text-small text-ink-2">{fix}</p>
        <p className="text-caption text-ink-2 tabular-nums">오류 번호 {code}</p>
      </div>
      {children}
    </div>
  )
}

/** [엑셀 받기] 실패. 읽은 결과는 그대로다 */
export const ExcelProblem = ({ code }: { code: string }) => <Problem what="엑셀 파일을 만들지 못했어요" fix="살펴본 결과는 그대로 있어요. 다시 눌러 주세요." code={code} />
