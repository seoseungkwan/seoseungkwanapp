import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { helperCounts, helperStatus, type HelperKind, type HelperSeen } from '@/lib/autoUpload/helperSeen'
import { LATEST_HELPER } from '@/lib/bridge/versions'
import type { EmrKind } from '@/types/clinicProfile'

// 가입 승인 '승인' 표의 '도우미' 칸과 표 위 안내 줄 (specs/helper-status REQ-18404, 시안 docs/mockups/helper-status). props만 받는다(네트워크 · 저장소 없음).
// 비트를 쓰는 의원마다 비트 PC에 깔린 도우미의 판과 마지막으로 연결된 때를 보인다. 셈은 lib/autoUpload/helperSeen.ts

const CHIP: Record<HelperKind, { text: string; className: string; tip: string }> = {
  new: { text: '새 판', className: ds.chip.positive, tip: '가장 새 도우미예요.' },
  old: { text: '옛 판', className: ds.chip.warning, tip: '저절로 새 판으로 바뀌어요. 하루가 지나도 그대로면 그 PC에서 웹앱을 모두 닫고 PC를 켠 채 15분쯤 두세요.' },
  manual: { text: '손으로 설치', className: ds.chip.negative, tip: '이 판은 저절로 안 바뀌어요. 자료실의 새 도우미를 그 PC에 한 번 설치해 주세요.' },
}

type SeenList = ReadonlyMap<string, HelperSeen>

/** 칸 하나. list = 병원 id마다 판과 때(null = 목록을 읽지 못함), today = 한국 오늘 */
export function HelperState({ id, emr, list, today }: { id: string; emr: EmrKind; list: SeenList | null; today: string }) {
  const word = (text: string, tip?: string) => (
    <span title={tip} className="text-small text-muted">
      {text}
    </span>
  )
  if (emr !== 'bit') return word('–', '비트를 쓰는 의원만 보여요.')
  if (list === null) return word('—')
  const seen = list.get(id)
  if (seen === undefined) return word('기록 없음', '아직 이 의원 비트 PC가 연결된 적이 없어요. 그 PC에서 웹앱을 한 번 열면 나와요.')
  const { kind, when, stale } = helperStatus(seen, today)
  const chip = CHIP[kind]
  return (
    <div title={chip.tip} className="flex min-w-0 flex-col">
      <span className="flex items-center gap-1.5 text-small text-ink">
        <span className="tabular-nums">{seen.version}</span>
        <span className={chip.className}>{chip.text}</span>
      </span>
      <span className={`truncate text-caption ${stale ? 'font-medium text-warning' : 'text-muted'}`}>{when}</span>
    </div>
  )
}

/** 표 위 안내 줄. rows = 지금 보이는 의원 줄 */
export function HelperNote({ rows, list }: { rows: readonly { id: string; emr: EmrKind }[]; list: SeenList }) {
  const { bit, fresh, old, none } = helperCounts(rows, list)
  return (
    <p className="flex max-w-230 items-start gap-2 text-small text-ink-2">
      <Icon name="monitor" size={16} className="mt-0.5 shrink-0 text-muted" />
      <span>
        <b className="font-semibold text-ink">도우미</b>
        {` · 비트를 쓰는 의원 ${bit}곳 가운데 새 판(${LATEST_HELPER}) ${fresh}곳 · 옛 판 ${old}곳 · 기록 없음 ${none}곳. 그 의원 비트 PC가 사이트에 마지막으로 연결됐을 때의 판과 때예요. 비트 PC가 여러 대면 가장 최근에 연결된 PC 것이에요.`}
      </span>
    </p>
  )
}
