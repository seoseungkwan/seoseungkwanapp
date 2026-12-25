import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { helperCounts, helperStatus, type HelperEmr, type HelperKind, type HelperSeen } from '@/lib/autoUpload/helperSeen'
import { LATEST_UIS_HELPER } from '@/lib/bridge/uisVersions'
import { LATEST_HELPER } from '@/lib/bridge/versions'
import type { EmrKind } from '@/types/clinicProfile'

// 가입 승인 '승인' 표의 '도우미' 칸과 표 위 안내 줄 (specs/helper-status REQ-18404, 시안 docs/mockups/helper-status). props만 받는다(네트워크 · 저장소 없음).
// 비트 · 의사랑(specs/uis-helper-status REQ-20503)을 쓰는 의원마다 그 PC에 깔린 도우미의 판과 마지막으로 연결된 때를 보인다. 셈은 lib/autoUpload/helperSeen.ts

const CHIP: Record<HelperKind, { text: string; className: string; tip: string }> = {
  new: { text: '새 판', className: ds.chip.positive, tip: '가장 새 도우미예요.' },
  old: { text: '옛 판', className: ds.chip.warning, tip: '저절로 새 판으로 바뀌어요. 하루가 지나도 그대로면 그 PC에서 웹앱을 모두 닫고 PC를 켠 채 15분쯤 두세요.' },
  manual: { text: '손으로 설치', className: ds.chip.negative, tip: '이 판은 저절로 안 바뀌어요. 자료실의 새 도우미를 그 PC에 한 번 설치해 주세요.' },
}

/** 프로그램마다 다른 글과 가장 새 판. '옛 판'의 까닭이 다르다: 의사랑 도우미는 웹앱이 열려 있어도 PC를 쉬는 동안 바뀐다 */
const HELPERS: Record<HelperEmr, { name: string; latest: string; old: string; none: string }> = {
  bit: { name: '비트를', latest: LATEST_HELPER, old: CHIP.old.tip, none: '아직 이 의원 비트 PC가 연결된 적이 없어요. 그 PC에서 웹앱을 한 번 열면 나와요.' },
  uisarang: {
    name: '의사랑을',
    latest: LATEST_UIS_HELPER,
    old: '저절로 새 판으로 바뀌어요. 하루가 지나도 그대로면 그 PC를 켠 채 15분쯤 쓰지 말고 두세요.',
    none: '아직 이 의원 의사랑 PC가 연결된 적이 없어요. 그 PC에서 웹앱을 한 번 열면 나와요.',
  },
}

/** 프로그램마다 병원 id → 판과 때, emrs = 병원 id → 지금 쓰는 프로그램. null = 그 목록을 읽지 못함 */
export type HelperLists = Readonly<Record<HelperEmr, ReadonlyMap<string, HelperSeen> | null>> & { readonly emrs: ReadonlyMap<string, EmrKind> | null }
type ClinicRow = { id: string; emr: EmrKind }

/** 지금 쓰는 프로그램. 줄의 emr은 가입 때 고른 값이라 병원 정보에서 바꾼 병원은 다르다. 못 읽었거나 목록에 없으면 가입 때 값 */
const emrNow = ({ id, emr }: ClinicRow, { emrs }: HelperLists): EmrKind => emrs?.get(id) ?? emr

/** 칸 하나. emr = 가입 때 고른 프로그램, today = 한국 오늘 */
export function HelperState({ id, emr: signup, lists, today }: ClinicRow & { lists: HelperLists; today: string }) {
  const emr = emrNow({ id, emr: signup }, lists)
  const word = (text: string, tip?: string) => (
    <span title={tip} className="text-small text-muted">
      {text}
    </span>
  )
  if (emr !== 'bit' && emr !== 'uisarang') return word('–', '비트나 의사랑을 쓰는 의원만 보여요.')
  const list = lists[emr]
  if (list === null) return word('—')
  const seen = list.get(id)
  if (seen === undefined) return word('기록 없음', HELPERS[emr].none)
  const { kind, when, stale } = helperStatus(seen, today, emr)
  const chip = CHIP[kind]
  return (
    <div title={kind === 'old' ? HELPERS[emr].old : chip.tip} className="flex min-w-0 flex-col">
      <span className="flex items-center gap-1.5 text-small text-ink">
        <span className="tabular-nums">{seen.version}</span>
        <span className={chip.className}>{chip.text}</span>
      </span>
      <span className={`truncate text-caption ${stale ? 'font-medium text-warning' : 'text-muted'}`}>{when}</span>
    </div>
  )
}

/** 표 위 안내 줄. rows = 지금 보이는 의원 줄. 읽은 쪽만 세고(의사랑은 쓰는 의원이 있을 때만), 셀 것이 없으면 그리지 않는다 */
export function HelperNote({ rows, lists }: { rows: readonly ClinicRow[]; lists: HelperLists }) {
  const now = rows.map((row) => ({ id: row.id, emr: emrNow(row, lists) }))
  const counts = (['bit', 'uisarang'] as const).flatMap((emr) => {
    const list = lists[emr]
    if (list === null) return []
    const { all, fresh, old, none } = helperCounts(now, list, emr)
    const { name, latest } = HELPERS[emr]
    return emr === 'uisarang' && all === 0 ? [] : [`${name} 쓰는 의원 ${all}곳 가운데 새 판(${latest}) ${fresh}곳 · 옛 판 ${old}곳 · 기록 없음 ${none}곳. `]
  })
  if (counts.length === 0) return null
  return (
    <p className="flex max-w-230 items-start gap-2 text-small text-ink-2">
      <Icon name="monitor" size={16} className="mt-0.5 shrink-0 text-muted" />
      <span>
        <b className="font-semibold text-ink">도우미</b>
        {` · ${counts.join('')}그 의원 PC가 사이트에 마지막으로 연결됐을 때의 판과 때예요. PC가 여러 대면 가장 최근에 연결된 PC 것이에요.`}
      </span>
    </p>
  )
}
