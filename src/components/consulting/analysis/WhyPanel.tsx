'use client'

import { useMemo, type ReactNode } from 'react'
import { Viz } from '@/components/stats/board/viz/Viz'
import { monthRange } from '@/lib/analytics/dates'
import { decompose, splitByDoctor, splitByPay, splitByTreatment, type NameRow, type Part } from '@/lib/consulting/decompose'
import { oneText, wonShort } from '@/lib/consulting/metrics'
import type { Sum } from '@/lib/consulting/period'
import type { ClinicInput } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { Loading } from '../parts/LoadState'
import { useConsulting } from '../provider'
import { monthName, monthPairOf, sumIn, treatmentNames } from './calc'
import { fullWon, gapWon, LIST, Notes, PLAIN } from './common'

// 왜 달라졌나요(AC-13211.3, REQ-13206): 매출 차이를 문 연 날 · 신환 · 재진 · 1회 진료비 네 몫으로 나눈 그림 · 문장 · 표,
// 그 아래 급여와 비급여(날 숫자) · 원장님별 · 치료별(달 저장본) 차이

const num = (name: string) => ({ name, num: true })
const partText = ({ id }: Part, value: number) => (id === 'days' ? `${value}일` : id === 'fee' ? fullWon(value) : `하루 ${oneText(value)}명`)

type Props = { input: ClinicInput; now: DateRange; prev: DateRange; sums: { now: Sum; prev: Sum | null }; same: boolean }

export function WhyPanel({ input, now, prev, sums, same }: Props) {
  const result = useMemo<ReturnType<typeof decompose>>(() => (sums.prev === null ? { why: '견줄 때의 숫자가 없어서 나눠 볼 수 없어요' } : decompose(input, now, prev)), [input, now, prev, sums.prev])
  return (
    <Panel title="왜 달라졌나요" desc="매출이 달라진 까닭을 겹치지 않게 네 몫으로 나눴어요">
      {'why' in result ? (
        <p className="text-body text-st-ink-2">{result.why}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-5">
            <div className="min-w-0">
              <Viz
                viz={{ kind: 'waterfall', steps: [{ label: '견준 때', value: result.used.prev.revenue }, ...result.parts.map((p) => ({ label: p.name, value: p.won })), { label: '이번', value: result.used.now.revenue }] }}
                size="M"
                ctx={PLAIN}
                mode="stats"
                readOnly
              />
            </div>
            <div className="min-w-0">
              {result.sentences.length === 0 ? (
                <p className="text-body text-st-ink-2">{result.holes === null ? '네 가지가 거의 그대로예요. 매출도 거의 같아요.' : '숫자가 있는 날끼리 보면 하루 신환 · 재진 · 1회 진료비가 거의 그대로예요.'}</p>
              ) : (
                <ul className={`${LIST} text-body text-st-ink`}>
                  {result.sentences.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              <div className="mt-3">
                <ScreenTable
                  caption="매출 차이를 나눈 네 몫"
                  head={['무엇이', num('견준 때'), num('이번'), num('매출에 준 몫')]}
                  rows={[
                    ...result.parts.map((p) => ({ key: p.id, cells: [p.name, partText(p, p.from), partText(p, p.to), gapWon(p.won)] })),
                    { key: 'total', cells: [<b key="t" className="font-semibold">네 몫의 합</b>, wonShort(result.used.prev.revenue), wonShort(result.used.now.revenue), <b key="w" className="font-semibold">{gapWon(result.total)}</b>] },
                  ]}
                />
              </div>
            </div>
          </div>
          <Notes
            lines={[
              sumLine(result.total, result.dropped, sums),
              result.holes,
              result.note,
              same && '이 나눔은 맞춘 값이 아니라 실제 매출로 해요. 문 연 날 수의 몫이 따로 나오기 때문이에요.',
            ]}
          />
        </>
      )}
      <div className="mt-5 border-t border-st-line pt-5">
        <Splits input={input} now={now} prev={prev} />
      </div>
    </Panel>
  )
}

/** 네 몫의 합이 실제 차이와 같음을 글로. 모르는 날을 뺐으면 전체 차이와 다른 까닭 */
function sumLine(total: number, dropped: { now: number; prev: number }, { now, prev }: Props['sums']): string {
  const real = (now.revenue ?? 0) - (prev?.revenue ?? 0)
  const left = [dropped.now > 0 ? `이번 ${dropped.now}일` : null, dropped.prev > 0 ? `견준 때 ${dropped.prev}일` : null].filter(Boolean).join(' · ')
  if (left === '' && real === total) return `네 몫을 더하면 ${gapWon(total)}이고, 실제 매출 차이 ${gapWon(real)}과 같아요.`
  return `네 몫을 더하면 ${gapWon(total)}이에요. 매출이나 내원을 모르는 날(${left || '문 닫은 날의 매출'})은 빼고 견줬어요. 그날까지 더한 전체 차이는 ${gapWon(real)}이에요.`
}

function Split({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <SubTitle>{title}</SubTitle>
      {text ? <p className="text-caption text-st-muted">{text}</p> : null}
      <div className="mt-1">{children}</div>
    </div>
  )
}
const Reason = ({ children }: { children: ReactNode }) => <p className="mt-1 text-small text-st-ink-2">{children}</p>

const gapTable = (caption: string, first: string, rows: readonly NameRow[]) => (
  <ScreenTable
    caption={caption}
    head={[first, num('견준 때'), num('이번'), num('차이')]}
    rows={rows.map((r) => ({ key: r.key, cells: [r.name, r.prev === null ? '–' : wonShort(r.prev), r.now === null ? '–' : wonShort(r.now), gapWon((r.now ?? 0) - (r.prev ?? 0))] }))}
  />
)

function PaySplit({ input, now, prev }: Pick<Props, 'input' | 'now' | 'prev'>) {
  const split = useMemo(() => splitByPay(input, now, prev), [input, now, prev])
  if ('why' in split) return <Split title="급여 · 비급여"><Reason>{split.why}</Reason></Split>
  const rows = split.rows.filter((r) => r.id !== 'other' || r.now !== 0 || r.prev !== 0)
  return (
    <Split title="급여 · 비급여" text={`나눔을 아는 날만 더했어요(이번 ${split.days.now}일 · 견준 때 ${split.days.prev}일)`}>
      {gapTable('급여와 비급여 매출 차이', '나눔', rows.map((r) => ({ ...r, key: r.id })))}
    </Split>
  )
}

const monthsText = (months: readonly string[]) => (months.length === 1 ? monthName(months[0]) : `${monthName(months[0])} ~ ${Number(months[months.length - 1].slice(5))}월`)

/** 왼쪽 급여 · 비급여와 치료별, 오른쪽 원장님별 */
function Splits({ input, now, prev }: Pick<Props, 'input' | 'now' | 'prev'>) {
  const { period, reading, monthsFailed } = useConsulting()
  const { kind } = period.compare
  const data = useMemo(() => {
    const pair: ReturnType<typeof monthPairOf> = monthPairOf(input, now, prev, kind)
    if ('why' in pair) return pair
    const won = (months: readonly string[]) => months.reduce((sum, m) => sum + (sumIn(input, monthRange(m)).revenue ?? 0), 0)
    const known = [...pair.nowMonths, ...pair.prevMonths].every((m) => `${m}-01` >= input.series.from)
    return {
      pair,
      doctors: splitByDoctor(pair.now, pair.prev),
      treatments: splitByTreatment(pair.now, pair.prev, treatmentNames(input.facts)),
      real: known ? won(pair.nowMonths) - won(pair.prevMonths) : null,
    }
  }, [input, now, prev, kind])
  const beside = (left: ReactNode, right: ReactNode) => (
    <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 not-print:max-md:gap-y-5">
      <div className="grid min-w-0 content-start gap-5">
        <PaySplit input={input} now={now} prev={prev} />
        {left}
      </div>
      {right}
    </div>
  )
  const failed = monthsFailed.includes(input.clinic.id)
  if (input.months.length === 0 && (reading.months || failed))
    return beside(
      null,
      <Split title="원장님별 · 치료별">
        {failed ? <Reason>달마다 저장한 통계를 읽지 못했어요. 위의 [다시 불러오기]를 눌러 주세요.</Reason> : <Loading text="달마다 저장한 통계를 읽는 중이에요" />}
      </Split>,
    )
  if ('why' in data) return beside(null, <Split title="원장님별 · 치료별"><Reason>{data.why}</Reason></Split>)
  const { pair, doctors, treatments, real } = data
  const months = `${monthsText(pair.nowMonths)} · 견준 때 ${monthsText(pair.prevMonths)}`
  const gap = doctors.reduce((sum, r) => sum + (r.now ?? 0) - (r.prev ?? 0), 0)
  return beside(
    <Split title="치료별" text={months}>
      {treatments.length === 0 ? <Reason>그 의원이 통계 탭에 만든 치료 묶음이 없거나 이 달에 쓰이지 않았어요.</Reason> : gapTable('치료별 금액 차이', '치료', treatments)}
      {treatments.length > 0 ? <p className="mt-2 text-caption text-st-muted">한 분이 여러 치료를 받으면 겹쳐 세어서 더해도 전체 차이와 같지 않아요.</p> : null}
    </Split>,
    <Split title="원장님별" text={pair.exact ? months : `달마다 저장한 통계로 견줘요. 고른 기간 대신 ${months}이에요`}>
      {doctors.length === 0 ? <Reason>이 달 저장본에 원장님별 매출이 없어요.</Reason> : gapTable('원장님별 매출 차이', '원장님', doctors)}
      {doctors.length > 0 ? (
        <p className="mt-2 text-caption text-st-muted">
          원장님별 차이를 더하면 {gapWon(gap)}이에요.{real === null ? '' : real === gap ? ' 같은 달 전체 매출 차이와 같아요.' : ` 같은 달 전체 매출 차이는 ${gapWon(real)}이에요. 저장한 날과 금액 기준이 달라 조금 다를 수 있어요.`}
        </p>
      ) : null}
    </Split>,
  )
}
