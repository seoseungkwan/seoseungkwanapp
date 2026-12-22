import { compareWant, type AnySpan } from '@/components/admin/compare/stats/period'
import { comparePlan, stepsOf, type ReadStep } from '@/components/admin/compare/stats/plan'
import { compareReady } from '@/components/admin/compare/stats/source'
import type { HospitalState } from '@/components/admin/compare/stats/types'
import { ask, SERVER, type CompareReads } from '@/components/admin/compare/stats/useCompareStats'
import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import { monthKeyOf, ringMonths } from '@/lib/snapshot/keys'
import { readPeerMedians, type PeerKey } from '@/lib/storage/boardTables'
import { readClinicBoard } from '@/lib/storage/consulting'
import { MediaiError } from '@/lib/storage/mediai'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedSnapshotRow, SnapshotKey } from '@/types/snapshot'
import type { BoardTabId, PeerMedian } from '@/types/statsBoard'

// MediAi 통계 묻기 — 병원 하나의 탭 하나 읽기(spec mediai-stats REQ-13502 · REQ-13503, design.md 5절). 읽기만 하고 쓰지 않는다.
// 의원 비교의 읽기 목록(comparePlan)과 자료 만들기(compareReady)를 그대로 써서 카드가 통계 탭과 같은 숫자가 된다 — 새 셈을 만들지 않는다.
// 나가는 것은 병원 id · 날짜 · 정해 둔 이름뿐이고 질문 글은 여기 들어오지 않는다.
// 관리자만이다: 원장 계정(병원 id 없음)이면 아무것도 부르지 않고 실패한다(막는 글은 read.ts가 먼저 낸다).
// 하나라도 못 읽으면 반쪽 숫자 대신 E-MEDIAI-NUMBERS 하나다(원래 오류는 버린다). 실패한 읽기만 잊어, 다시 물으면 그것만 다시 부른다

export type ReadyState = Extract<HospitalState, { kind: 'ready' }>

/** 읽기 함수 다섯(시험이 바꿔 넣는다) */
export type LoadReads = CompareReads & {
  /** 자르지 않은 저장본 한 줄(원장님 · 처방 나눔까지, consulting_board) */
  board: (hospitalId: string, key: SnapshotKey) => Promise<SavedSnapshotRow[]>
  /** 비슷한 병원 가운데값(stats_peer_medians) */
  peers: (key: PeerKey) => Promise<PeerMedian[]>
}
const SERVER_READS: LoadReads = {
  ...SERVER,
  board: async (hospitalId, key) => readClinicBoard(supabaseBrowser(), hospitalId, key),
  peers: async (key) => readPeerMedians(supabaseBrowser(), key),
}

export type LoadMore = {
  /** 작년 같은 때와 견준다: 작년 쪽에서 아직 안 읽는 날까지 */
  yoy?: boolean
  /** 원장님 · 처방으로 나눈다: 저장본을 자르지 않은 줄로(원장님 목록도 찬다) */
  full?: boolean
  /** 올해 · 달마다 카드(c88 · c89)를 나눈다: full에 열두 달의 처방 묶음 줄과 달마다 저장본을 더한다 */
  year?: boolean
  /** 처방 이름을 맞춘다: 그 기간의 처방 이름표(data.slices.rx.names) */
  codes?: boolean
  /** 다른 정형외과와 견준다(c92): 자기 병원이고 저장본이 있는 기간일 때만 읽는다 */
  peers?: boolean
}

const MONTHS_AT_ONCE = 3

const isUis = (row: unknown) => typeof row === 'object' && row !== null && 'emr' in row && row.emr === 'uisarang'

/** 모두 끝나기를 기다린 뒤 하나라도 실패면 던진다(끝난 답은 기억에 남아, 다시 물으면 실패한 것만 부른다) */
async function all<T>(reads: readonly Promise<T>[]): Promise<T[]> {
  await Promise.allSettled(reads)
  return Promise.all(reads)
}

/** 올해 · 달마다 카드가 보는 열두 달(이번 달 − 11의 첫날 ~ 어제)의 처방 묶음 줄과 달마다 저장본 */
function yearSteps(today: string): ReadStep[] {
  const { from } = monthRange(addMonths(monthOf(today), -11))
  const to = addDays(today, -1)
  return [
    { id: `compare|day_groups|${from}|${to}`, fn: 'compare', kind: 'day_groups', from, to },
    { id: 'snapshot|months|board:summary', fn: 'snapshot', key: 'months', part: 'board:summary' },
  ]
}

function stepsFor(tab: BoardTabId, span: AnySpan, today: string, { yoy = false, year = false, codes = false }: LoadMore): ReadStep[] {
  const steps = [
    ...comparePlan(tab, span, today, { yoy }),
    ...(year ? yearSteps(today) : []),
    ...(codes ? comparePlan('rx', span, today).filter((step) => step.fn === 'compare' && step.kind === 'rx_codes') : []),
  ]
  return [...new Map(steps.map((step) => [step.id, step])).values()]
}

/** 읽은 것을 들고 있는 읽개. 화면이 하나 만들어 쓰다가 닫을 때 함께 버린다(기억은 여기에만 있고 브라우저 저장소에 두지 않는다) */
export function createLoader(reads: LoadReads = SERVER_READS) {
  const known = new Map<string, Promise<unknown>>()

  /** 같은 읽기는 한 번만(가는 중인 답도 함께 기다린다). 실패하면 잊는다 */
  function once<T>(name: string, read: () => Promise<T>): Promise<T> {
    const held = known.get(name) as Promise<T> | undefined
    if (held) return held
    const answer = read()
    known.set(name, answer)
    answer.catch(() => known.delete(name))
    return answer
  }

  const boardOf = (id: string, key: SnapshotKey) => once(`${id}|full|${key}`, () => reads.board(id, key))

  /** 자르지 않은 열두 달(한 줄이 커서 세 개씩) */
  async function monthBoards(id: string, today: string): Promise<SavedSnapshotRow[]> {
    const keys = ringMonths(today).map(monthKeyOf)
    const rows: SavedSnapshotRow[] = []
    for (let i = 0; i < keys.length; i += MONTHS_AT_ONCE) rows.push(...(await all(keys.slice(i, i + MONTHS_AT_ONCE).map((key) => boardOf(id, key)))).flat())
    return rows
  }

  /** 읽기 하나의 줄. full이면 board 조각 자리에 자르지 않은 줄을 끼운다(여러 조각이 같은 한 줄이어도 된다 — 컨설팅 탭 useClinicBoard와 같은 방법) */
  function rowsOf(id: string, step: ReadStep, full: boolean, today: string): Promise<readonly unknown[]> {
    if (full && step.fn === 'snapshot' && step.part.startsWith('board:')) return step.key === 'months' ? monthBoards(id, today) : boardOf(id, step.key)
    return once(`${id}|${step.id}`, () => ask(reads, id, step))
  }

  async function read(id: string, { name, mine }: AskHospital, tab: BoardTabId, span: AnySpan, today: string, more: LoadMore): Promise<ReadyState> {
    const full = more.full === true || more.year === true
    const want = compareWant(span, today)
    const plan = stepsFor(tab, span, today, more)
    // 의원 종류를 먼저 읽는다(차례의 맨 앞 하나). 의사랑이면 의사랑에 있는 것만 부른다(stepsOf)
    const emr = plan.filter((step) => step.fn === 'admin_uis_rows')
    const uis = (await all(emr.map((step) => rowsOf(id, step, full, today)))).flat().some(isUis)
    const steps = stepsOf(plan, uis ? 'uisarang' : 'bit')
    const asked = steps.map((step) => rowsOf(id, step, full, today))
    const peersOf = () => (more.peers === true && mine && want.kind === 'key' ? once(`peers|${want.key}`, () => reads.peers(want.key)) : null)
    const medians = uis ? null : peersOf()
    await all<unknown>([...asked, medians ?? Promise.resolve()])
    const rows = new Map<ReadStep, readonly unknown[]>()
    const saved = new Map<ReadStep, readonly SavedSnapshotRow[]>()
    for (const [i, step] of steps.entries()) {
      if (step.fn === 'snapshot') saved.set(step, (await asked[i]) as readonly SavedSnapshotRow[])
      else rows.set(step, (await asked[i])!)
    }
    // 의사랑은 저장본을 올린 병원만 견줄 수 있어, 저장본이 온 뒤에 가운데값을 읽는다
    const peers = uis && [...saved.values()].some((list) => list.length > 0) ? peersOf() : medians
    return compareReady({ hospital: { id, name, own: mine, region: '' }, parts: { rows, saved }, span, today, peers: await peers })
  }

  /**
   * 병원 하나 · 탭 하나 · 기간 하나의 통계 탭 자료. 카드는 cardModel(item, state.data, ctx)로 그린다.
   * 관리자가 물은 승인된 병원만이고, 실패는 늘 MediaiError('E-MEDIAI-NUMBERS')다
   */
  return async function load(hospital: AskHospital, tab: BoardTabId, span: AnySpan, today: string, more: LoadMore = {}): Promise<ReadyState> {
    if (hospital.id === null) throw new MediaiError('E-MEDIAI-NUMBERS')
    try {
      return await read(hospital.id, hospital, tab, span, today, more)
    } catch {
      throw new MediaiError('E-MEDIAI-NUMBERS')
    }
  }
}
