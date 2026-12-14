import { groupKey } from '@/components/stats/treatmentView'
import { addMonths, isMonth, monthOf } from '@/lib/analytics/dates'
import { buildReportInput, reportFingerprint } from '@/lib/ai/input'
import { parseAiReport } from '@/lib/ai/output'
import type { AiUsageView, CardTag, ReportInput, ReportMetric, ReportView, ShownReport } from '@/types/aiReport'
import type { MonthPayload, MonthSections } from '@/types/payload'
import type { RxCond } from '@/types/rxGroups'
import type { AiRequest, DemoDb, DemoWorld, Row } from '../../types'

// AI 리포트(`/api/ai/report`)의 체험 답. 서버와 같은 차례다: 저장된 통계 달 줄 → 집계 숫자(lib/ai/input) → 글 → 답 검사 · 근거 줄(lib/ai/output).
// 글만 AI 대신 여기서 쓴다(Claude를 부르지 않는다, AC-14007.1). 숫자는 통계 표에서 나오고, 요약 첫머리와 만든 이 이름이 예시 답임을 알린다

const MODEL = '체험판 예시 답'
/** 리포트 한 번의 사용량 예시 */
const ONE_CALL = { calls: 1, input_tokens: 6_120, output_tokens: 1_480, cost_micro_usd: 67_600 }

type Change = 'up' | 'down' | 'same'
const NEAR = 0.03
function changeOf({ values: { selected, prev } }: ReportMetric): Change {
  if (selected === null || prev === null || prev === 0) return 'same'
  const rate = (selected - prev) / prev
  return rate > NEAR ? 'up' : rate < -NEAR ? 'down' : 'same'
}
const TAG: Record<Change, CardTag> = { up: 'up', down: 'down', same: 'watch' }
const SAY: Record<Change, string> = { up: '늘었어요', down: '줄었어요', same: '비슷해요' }

const nameIn = (label: string) => /'(.+)'/.exec(label)?.[1] ?? label
const moved = ({ values: { selected, prev } }: ReportMetric) => (selected === null || prev === null || prev === 0 ? 0 : Math.abs(selected - prev) / prev)

/** 예시 글. 숫자는 쓰지 않는다 — 숫자는 앱이 근거 줄에 붙인다(진짜 리포트의 규칙) */
function write(input: ReportInput): string {
  const of = (id: string) => input.metrics.find((metric) => metric.id === id)!
  const among = (head: string, tail: string) => input.metrics.filter(({ id }) => id.startsWith(head) && id.endsWith(tail))
  const visits = of('total.patients')
  const fresh = of('total.newPatients')
  const back = of('revisit.within14')
  const month = `${Number(input.month.slice(5))}월`
  const cards: { tag: CardTag; text: string; metric: string }[] = []
  const add = (tag: CardTag, metric: ReportMetric | undefined, text: string) => {
    if (metric !== undefined) cards.push({ tag, text, metric: metric.id })
  }

  add(TAG[changeOf(visits)], visits, `${month} 접수 건수가 지난달과 견줘 ${SAY[changeOf(visits)]}. 문 연 날 수가 다를 수 있어 하루 평균도 함께 보시면 좋아요.`)
  add(TAG[changeOf(fresh)], fresh, `신환이 지난달보다 ${SAY[changeOf(fresh)]}. 같은 기간 광고와 소개가 어땠는지 같이 떠올려 보세요.`)
  const [group] = among('group:', '.patients').sort((a, b) => moved(b) - moved(a))
  if (group) add(TAG[changeOf(group)], group, `'${nameIn(group.label)}' 묶음이 이번 달 가장 크게 움직였어요. 지난달과 견줘 환자가 ${SAY[changeOf(group)]}.`)
  const [doctor] = among('doctor:', '.newPatients').sort((a, b) => moved(b) - moved(a))
  if (doctor) add(TAG[changeOf(doctor)], doctor, `${nameIn(doctor.label)} 원장님 신환이 지난달보다 ${SAY[changeOf(doctor)]}.`)
  add('watch', back, '신환이 14일 안에 다시 오는 비율이에요. 첫 진료 때 다음 예약을 함께 잡는지 살펴보세요.')
  const town = among('town:', '').find(({ values }) => (values.selected ?? 0) > 0)
  if (town) add('watch', town, `'${nameIn(town.label)}'에서 가장 많이 오세요. 안내문이나 간판을 바꿀 때 이 동네를 먼저 생각해 보세요.`)
  add('guess', visits, '날씨와 명절 쉬는 날이 접수 건수를 움직였을 수 있어요. 자료에 없는 짐작이라 확인이 필요해요.')

  const summary = `${MODEL}이에요. ${month}에는 접수 건수가 지난달과 견줘 ${SAY[changeOf(visits)]}. 신환은 ${SAY[changeOf(fresh)]}. 아래 카드의 근거 숫자는 통계 탭에 저장된 값이에요.`
  return JSON.stringify({ summary, cards })
}

const copy = <T,>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T

/** 저장된 달 줄로 그 달 입력을 만든다. 그 달 통계가 없으면 null */
function inputOf(db: DemoDb, month: string): ReportInput | null {
  const months = new Map(db.rows('stats_months').map((row) => [row.month, row]))
  const [selected, prev, lastYear] = [month, addMonths(month, -1), addMonths(month, -12)].map((each) => {
    const row = months.get(each)
    return row === undefined ? null : { payload: copy<MonthPayload>(row.payload), sections: copy<MonthSections | null>(row.sections) }
  })
  if (!selected) return null
  const names = db.rows('stats_rx_groups').map(({ name, codes, out_codes, cond }) => [groupKey(codes as string[], { out: out_codes as string[], cond: cond as RxCond[] }), name])
  return buildReportInput({
    selected: selected.payload,
    prev: prev?.payload ?? null,
    lastYear: lastYear?.payload ?? null,
    groupNames: Object.fromEntries(names) as Record<string, string>,
    sections: { selected: selected.sections, prev: prev?.sections ?? null, lastYear: lastYear?.sections ?? null },
  })
}

function reportOf(input: ReportInput, createdAt: string): ShownReport {
  const parsed = parseAiReport(write(input), input)
  if (parsed === null) throw new Error('예시 리포트가 답 검사에 걸렸어요')
  return { month: input.month, partial: input.partial, ...parsed, model: MODEL, createdAt }
}

const shownOf = ({ month, report, model, created_at }: Row): ShownReport =>
  ({ month, ...(report as Pick<ShownReport, 'partial' | 'summary' | 'cards'>), model, createdAt: created_at }) as ShownReport

function usageOf(db: DemoDb, month: string): AiUsageView {
  const row = db.rows('ai_usage').find((each) => each.month === month)
  return { calls: Number(row?.calls ?? 0), tokens: Number(row?.input_tokens ?? 0) + Number(row?.output_tokens ?? 0), costMicroUsd: Number(row?.cost_micro_usd ?? 0) }
}

const fail = (status: number, body?: object) => (body === undefined ? new Response(null, { status }) : Response.json(body, { status }))

/** ready = 그 달들의 통계 줄이 다 세어질 때까지 기다린다 */
export const reportAnswer =
  (ready: (w: DemoWorld, months: string[]) => Promise<void>) =>
  async ({ method, query, body }: AiRequest, db: DemoDb, w: DemoWorld): Promise<Response> => {
    const now = monthOf(w.today)
    const month = method === 'GET' ? query.get('month') : (body as Row | null)?.month
    if (typeof month !== 'string' || !isMonth(month) || month > now) return fail(400)
    await ready(w, [month, addMonths(month, -1), addMonths(month, -12)])
    const input = inputOf(db, month)

    if (method === 'GET') {
      const saved = db.rows('ai_reports').find((row) => row.month === month)
      // 지난달 리포트는 이번 달 1일 아침에 만들어 둔 것처럼 처음부터 있다
      const given = saved === undefined && input !== null && month === addMonths(now, -1) ? reportOf(input, `${now}-01T09:12:00+09:00`) : null
      const stale = saved !== undefined && input !== null && saved.input_hash !== (await reportFingerprint(input))
      return Response.json({ report: saved === undefined ? given : shownOf(saved), stale, usage: usageOf(db, now) } satisfies ReportView)
    }
    if (input === null) return fail(404, { code: 'E-AI-NO-DATA' })
    const report = reportOf(input, new Date().toISOString())
    const { partial, summary, cards, createdAt } = report
    const row = { month, report: { partial, summary, cards }, input_hash: await reportFingerprint(input), model: MODEL, created_at: createdAt }
    if (db.update('ai_reports', (each) => each.month === month, row).length === 0) db.insert('ai_reports', [row])
    const used = db.rows('ai_usage').find((each) => each.month === now)
    if (used === undefined) db.insert('ai_usage', [{ month: now, ...ONE_CALL }])
    else db.update('ai_usage', (each) => each.month === now, Object.fromEntries(Object.entries(ONE_CALL).map(([key, n]) => [key, Number(used[key]) + n])))
    return Response.json({ report })
  }

export const aiTables = (w: DemoWorld) => ({
  get ai_reports(): Row[] {
    return []
  },
  get ai_usage(): Row[] {
    return [{ month: monthOf(w.today), ...ONE_CALL }]
  },
})
