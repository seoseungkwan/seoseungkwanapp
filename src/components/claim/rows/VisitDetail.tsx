import { useId, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { cleanDx, OWN_DX } from '@/lib/precheck/ownDx'
import type { DxPick } from '@/lib/precheck/sam/dxNames'
import type { ClaimVisitView, DxLine, DxRow, VisitDxView } from '@/types/precheck'
import { dayLabel } from '../dateList'
import { dxRole } from './dxRole'
import { FindingRows, type OwnDxEdit } from './FindingRows'

// 환자 자세히(AC-013.3, 목업 화면 3 오른쪽 칸): 이름 → 처방·상병 → 추천 상병·상병 확인(claim-dx-suggest AC-16102.3, 덜 내리게) → 점검 경고. 줄은 props로만 받는다.
// 아래에 메모 초안과 [메모 확인에서 고치기]가 있다(TASK-18). 메모를 만들지 않는 병원은 없다(AC-018.18)

/** 추천 상병 칸에 줄마다 보일 수(claim-dx-suggest AC-16101.5). 더 있으면 마지막 줄이 '외 N개'다 */
const SHOWN = 8

/** 필요한 상병: 코드 · 이름을 옆으로 이어 8개까지(좁은 칸에서 덜 내리게). 없으면 줄표 */
function RecommendList({ list }: { list: readonly DxRow[] }) {
  if (!list.length) return <>—</>
  const rest = list.length - SHOWN
  return (
    <ul aria-label="필요한 상병" className="m-0 flex list-none flex-wrap gap-1 p-0">
      {list.slice(0, SHOWN).map((row) => (
        <li key={row.dx} className="rounded-control bg-canvas px-2 py-0.5">
          <b className="font-semibold text-ink">{row.dx}</b> {row.nm}
        </li>
      ))}
      {rest > 0 && <li className="px-1 py-0.5 text-muted">외 {rest}개</li>}
    </ul>
  )
}

/** 이 진료의 상병 가운데 추천에 드는 것(원본 covers: 앞자리가 같으면 그 묶음이다) */
const matching = (now: readonly DxLine[], list: readonly DxRow[]) => now.find((line) => list.some((row) => line.c.toUpperCase().startsWith(row.dx.toUpperCase())))

/** 결과 칸: 상병 없음 · 배제상병만(규칙 · 추천만) · 맞음 · 판단 안 함 */
type DxResult = 'missing' | 'ruledOut' | 'ruledHint' | 'ok' | null
type DxTableRow = { code: string; name: string; recommend: readonly DxRow[]; now: string; result: DxResult; record: boolean; own?: boolean }

/**
 * 표 줄: 상병 경고가 있는 처방이 먼저다. 추천만 있는 처방은 지금 상병(배제 말고)이 추천에 들면 '맞음', 배제상병만 들면 '배제상병만'(AC-16103.3), 아니면 판단하지 않은 것이라 줄표다.
 * 맞는 상병이 배제상병으로만 있어 걸린 줄(ruledOut)은 지금 상병 칸에 그 배제상병을 적는다(AC-16103.1)
 */
function dxTableRows(dx: VisitDxView, now: readonly DxLine[]): DxTableRow[] {
  const issues = new Map(dx.issues.map((issue) => [issue.code, issue]))
  const rows: DxTableRow[] = dx.issues.map((issue) => {
    // 처방별 필요 상병 줄(own)은 병원이 정한 상병을 보인다(specs/claim-own-dx AC-15202.3)
    const list = issue.own ? issue.rec : (dx.recommendations.find((item) => item.code === issue.code)?.list ?? issue.rec)
    const ruled = issue.ruledOut?.length ? issue.ruledOut : null
    return { code: issue.code, name: issue.name, recommend: list, now: ruled ? `배제상병 ${ruled.join('·')}` : '없음', result: ruled ? 'ruledOut' : 'missing', record: issue.record && !issue.gosi, own: issue.own === true }
  })
  for (const item of dx.recommendations) {
    if (issues.has(item.code)) continue
    const hit = matching(
      now.filter((line) => line.m !== 'x'),
      item.list,
    )
    const ruled = hit ? undefined : matching(now, item.list)
    rows.push({ code: item.code, name: item.name, recommend: item.list, now: hit ? dxRole(hit) : ruled ? dxRole(ruled) : '—', result: hit ? 'ok' : ruled ? 'ruledHint' : null, record: false })
  }
  return rows
}

const RESULT_CHIP: Record<Exclude<DxResult, null>, [string, string]> = {
  missing: [ds.chip.negative, '상병 없음'],
  ruledOut: [ds.chip.negative, '배제상병만'],
  ruledHint: [ds.chip.warning, '배제상병만'],
  ok: [ds.chip.positive, '맞음'],
}
function ResultChip({ result }: { result: Exclude<DxResult, null> }) {
  const [chip, label] = RESULT_CHIP[result]
  return <span className={`${chip} shrink-0 whitespace-nowrap`}>{label}</span>
}

/** 묶음 차례: 걸린 처방(상병 없음 · 배제상병만) → 추천에서 배제상병만 → 맞음 → 판단 안 함 */
const ORDER: Record<`${DxResult}`, number> = { missing: 0, ruledOut: 0, ruledHint: 1, ok: 2, null: 3 }

/**
 * 추천 상병 묶음(claim-dx-suggest AC-16101.5). 오른쪽 칸이 좁아(화면의 2/5) 네 칸 표 대신 처방마다 묶음으로 보인다.
 * 걸린 처방만 크게(왼쪽 선 · 지금 상병 · 필요한 상병), 맞음은 한 줄, 판단 안 함은 접어 둔다
 */
function DxTable({ visit }: { visit: ClaimVisitView }) {
  const rows = dxTableRows(visit.dx, visit.dxNow)
    .map((row, index) => ({ row, index }))
    .sort((a, b) => ORDER[`${a.row.result}`] - ORDER[`${b.row.result}`] || a.index - b.index)
    .map(({ row }) => row)
  return (
    <>
      <ul aria-label="추천 상병" className="m-0 flex list-none flex-col gap-2 p-0 text-body">
        {rows.map((row) => {
          // 맞음 · 판단 안 함 줄은 걸린 처방 줄(테두리 2px + pl-3)과 글자를 맞추되 간격 단계 안에서: 투명 테두리 2px + pl-3
          if (row.result === 'ok')
            return (
              <li key={row.code} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-l-2 border-transparent pl-3">
                <span className="min-w-0 break-all text-ink">{row.name}</span>
                <ResultChip result="ok" />
                <span className="text-ink-2">{row.now}</span>
              </li>
            )
          if (row.result === null)
            return (
              <li key={row.code} className="border-l-2 border-transparent pl-3">
                {row.recommend.length ? (
                  <details>
                    <summary className="cursor-pointer">
                      <span className="break-all text-ink">{row.name}</span>
                      <span className="ml-2 text-small text-muted">추천 {row.recommend.length}개 보기</span>
                    </summary>
                    <div className="mt-1 text-ink-2">
                      <RecommendList list={row.recommend} />
                    </div>
                  </details>
                ) : (
                  <span className="break-all text-ink">{row.name}</span>
                )}
              </li>
            )
          return (
            <li key={row.code} className={`flex flex-col gap-1 border-l-2 pl-3 ${row.result === 'ruledHint' ? 'border-warning' : 'border-negative'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-all font-semibold text-ink">{row.name}</span>
                <ResultChip result={row.result} />
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                <dt className="whitespace-nowrap text-muted">지금 상병</dt>
                <dd className="min-w-0 text-ink-2">{row.now}</dd>
                <dt className="whitespace-nowrap text-muted">필요한 상병</dt>
                <dd className="min-w-0 text-ink-2">
                  <RecommendList list={row.recommend} />
                </dd>
              </dl>
            </li>
          )
        })}
      </ul>
      {rows.some((row) => row.record) && <p className="text-small text-ink-2">평소 기록과 달라요</p>}
      {rows.some((row) => row.own) && <p className="text-small text-ink-2">우리 의원이 정한 상병이 없어요. 환자에게 실제로 있는 상병일 때만 넣으세요.</p>}
      {rows.some((row) => row.result === 'ruledOut' || row.result === 'ruledHint') && (
        <p className="text-small text-ink-2">배제상병은 처방의 근거로 보지 않아요. 환자에게 실제로 있는 상병이면 주상병 · 부상병으로 넣으세요.</p>
      )}
      <p className={ds.help}>추천 상병은 고시 기준과 우리 병원 12개월 기록으로 골라요. 상병은 자동으로 넣지 않아요. 비트에서 직접 고치세요.</p>
    </>
  )
}

function DxSection({ visit, hasDx }: { visit: ClaimVisitView; hasDx: boolean }) {
  if (!hasDx) return <p className="text-small text-muted">상병 자료가 없어 상병을 확인하지 못했어요.</p>
  const hasRows = visit.dx.issues.length > 0 || visit.dx.recommendations.length > 0
  return (
    <>
      {visit.dx.missingDx && <p className="text-small font-medium text-negative">이 진료에 상병이 없어요.</p>}
      {visit.dx.onlyRuledOut && <p className="text-small font-medium text-negative">이 진료에 배제상병만 있어요. 주상병 · 부상병이 없어요.</p>}
      {hasRows ? <DxTable visit={visit} /> : !visit.dx.missingDx && !visit.dx.onlyRuledOut && <p className="text-small text-muted">이 환자는 처방과 상병이 맞아요.</p>}
    </>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  const id = useId()
  return (
    <>
      <dt id={id} className="text-muted">
        {name}
      </dt>
      <dd aria-labelledby={id} className="min-w-0 text-ink">
        {children}
      </dd>
    </>
  )
}

const dxNowText = (now: readonly DxLine[]) => (now.length ? now.map((line) => `${dxRole(line)} ${line.c} ${line.n}`).join(' · ') : '없음')

/** 처방별 필요 상병 고치기(specs/claim-own-dx): 병원 규칙과 저장. 이 진료의 지금 상병(배제 말고)은 여기서 더한다 */
export type VisitOwnDx = Omit<OwnDxEdit, 'picks'>

/** 한 번 눌러 넣을 수 있는 이 진료의 상병: 배제상병 말고, 모양이 맞는 코드마다 하나 */
function dxPicks(now: readonly DxLine[]): DxPick[] {
  const picks = new Map<string, DxPick>()
  for (const line of now) {
    const code = cleanDx(line.c)
    if (line.m !== 'x' && OWN_DX.test(code) && !picks.has(code)) picks.set(code, { code, name: line.n })
  }
  return [...picks.values()]
}

/** 이름 · 차트번호 · 진료일과 그날 처방 · 상병. 고칠 환자(rows/FixDetail)도 같이 쓴다 */
export function VisitHead({ visit }: { visit: ClaimVisitView }) {
  return (
    <>
      <h2 className="text-heading-m font-semibold text-ink">
        {visit.name}{' '}
        <span className="text-small font-normal text-muted">
          {visit.chart} · {dayLabel(visit.date)} 진료
        </span>
      </h2>
      <dl className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 gap-y-1 text-small">
        <Fact name="처방">{visit.rx.length ? visit.rx.join(' · ') : '없음'}</Fact>
        <Fact name="상병">{dxNowText(visit.dxNow)}</Fact>
      </dl>
    </>
  )
}

export const MemoFixButton = ({ onOpen }: { onOpen(): void }) => (
  <div>
    <button type="button" className={ds.button.secondarySmall} onClick={onOpen}>
      메모 확인에서 고치기
    </button>
  </div>
)

export function VisitDetail({ visit, hiddenCount = 0, titles, hasDx, onOpenMemo, onHide, own }: { visit: ClaimVisitView; hiddenCount?: number; titles: ReadonlyMap<string, string>; hasDx: boolean; onOpenMemo?: (visitKey: string) => void; /** 이 규칙 안 보기 */ onHide?: (ruleId: string) => void; own?: VisitOwnDx }) {
  return (
    <div className="flex flex-col gap-3">
      <VisitHead visit={visit} />
      <h3 className="mt-1 text-body font-semibold text-ink">추천 상병 · 상병 확인</h3>
      <DxSection visit={visit} hasDx={hasDx} />
      <h3 className="mt-1 text-body font-semibold text-ink">
        점검 경고 <span className="text-small font-normal text-muted">{visit.findings.length}개{hiddenCount > 0 && ` · 안 보는 경고 ${hiddenCount}개`}</span>
      </h3>
      {visit.findings.length ? (
        <FindingRows findings={visit.findings} titles={titles} onHide={onHide} own={own && { ...own, picks: dxPicks(visit.dxNow) }} />
      ) : (
        <p className="text-small text-muted">{hiddenCount ? '선택한 규칙에 해당하는 경고가 없어요.' : '걸린 규칙이 없어요.'}</p>
      )}
      {visit.memo && (
        <>
          <h3 className="mt-1 text-body font-semibold text-ink">메모 초안</h3>
          <p className="whitespace-pre-wrap break-words text-small text-ink-2">{visit.memo.text || '메모가 없어요.'}</p>
          {onOpenMemo && <MemoFixButton onOpen={() => onOpenMemo(visit.key)} />}
        </>
      )}
    </div>
  )
}
