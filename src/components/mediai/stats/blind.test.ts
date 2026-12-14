import { describe, expect, it } from 'vitest'
import { readNumbers } from '@/lib/mediai/numbers/read'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import { readDx } from '../dx/read'
import asked from './fixtures/blind.json'
import { greets, readStats } from './read'

// 조리법을 모르는 사람이 쓴 질문 묶음(spec mediai-stats AC-13501.7). 틀린 통계를 맞는 것처럼 답하는 것과 메뉴얼 질문을 빼앗는 것을 잰다.
// 시험지를 더하려면 blind.json 끝에 줄마다 sheet 번호를 적어 잇고 SHEETS에 한 줄 적는다(번호가 없는 줄은 첫 시험지). 병원 · 원장님 이름은 모두 지어낸 것이다

/** kind: stats = 통계(want 가운데 하나면 맞음) · manual = 메뉴얼 · unclear = 통계 탭에 없거나 하나로 못 고를 글 */
type Row = { q: string; want: string[]; kind: string; sheet?: number }
/** right = 맞은 것이 이보다 줄면 안 되는 비율 */
const rows: Row[] = asked
const SHEETS = [
  { name: '첫 시험지', rows: rows.filter(({ sheet }) => sheet === undefined), right: 0.95 },
  { name: '둘째 시험지', rows: rows.filter(({ sheet }) => sheet === 2), right: 0.9 },
]

const TODAY = '2026-12-13'
const hospitals: AskHospital[] = [
  { id: 'a', name: '하이튼튼정형외과의원', mine: true },
  { id: 'b', name: '물금바른정형외과의원', mine: false },
  { id: 'c', name: '서면주사랑의원', mine: false },
]

/** 화면(useAsk.ts)과 같은 차례로 읽는다: 인사 → 다섯 숫자 → 처방별 상병 → 통계 */
function read(question: string): string {
  if (greets(question)) return '인사'
  const numbers = readNumbers(question, { today: TODAY, hospitals })
  if (numbers?.kind === 'ask') return '다섯 숫자'
  if (readDx(question) !== null) return '상병'
  const one = readStats(question, { today: TODAY, hospitals, isAdmin: true, why: numbers?.why ?? null }) ?? numbers
  return one === null ? '메뉴얼' : one.kind === 'stats' ? one.card : '되물음'
}

describe.each(SHEETS)('AC-13501.7: $name', ({ rows, right }) => {
  const read_ = rows.map((row) => ({ ...row, got: read(row.q) }))
  const of = (kind: string) => read_.filter((row) => row.kind === kind)
  const show = (list: typeof read_) => list.map(({ q, want, got }) => `${q} → ${got}${want.length > 0 ? ` (맞는 것 ${want.join()})` : ''}`)
  /** 되묻거나 메뉴얼로 보낸 것은 틀린 숫자를 말한 것이 아니다 */
  const isAnswer = ({ got }: { got: string }) => !['되물음', '메뉴얼', '다섯 숫자'].includes(got)

  it('AC-13501.7: 통계 150개 이상, 메뉴얼 50개 이상이다', () => {
    expect(of('stats').length).toBeGreaterThanOrEqual(150)
    expect(of('manual').length).toBeGreaterThanOrEqual(50)
  })
  it('AC-13501.7: 다른 통계를 맞는 것처럼 답한 것이 2% 이하다', () => {
    const wrong = of('stats').filter((row) => isAnswer(row) && !row.want.includes(row.got))
    expect(wrong.length, show(wrong).join('\n')).toBeLessThanOrEqual(of('stats').length * 0.02)
  })
  it('AC-13501.7: 메뉴얼 질문을 빼앗지 않는다', () => {
    expect(show(of('manual').filter(({ got }) => got !== '메뉴얼'))).toEqual([])
  })
  it('AC-13501.3: 통계 탭에 없는 것에는 숫자로 답하지 않는다', () => {
    expect(show(of('unclear').filter((row) => isAnswer(row) || row.got === '다섯 숫자'))).toEqual([])
  })
  it('AC-13501.7: 맞은 비율이 뒷걸음치지 않는다', () => {
    const rest = of('stats').filter(({ want, got }) => !want.includes(got) && got !== '다섯 숫자')
    expect(1 - rest.length / of('stats').length, show(rest).join('\n')).toBeGreaterThanOrEqual(right)
  })
})
