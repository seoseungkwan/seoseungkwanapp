import { ds } from '@/components/ui/classes'
import type { FixVisit } from '../morning/plan'
import { FindingRows } from './FindingRows'
import { NO_DX_TEXT } from './FixRows'
import { MemoFixButton, VisitHead } from './VisitDetail'

// 고칠 환자 자세히(specs/claim-morning AC-20702.4): 처방 · 상병 → 고칠 것만 → 메모 초안. 나머지 경고 · 추천 상병은 [전체 결과 보기]에 있다. 줄은 props로만 받는다

export function FixDetail({ item: { visit, finds, noDx }, titles, onOpenMemo }: { item: FixVisit; titles: ReadonlyMap<string, string>; onOpenMemo(visitKey: string): void }) {
  return (
    <div className="flex flex-col gap-3">
      <VisitHead visit={visit} />
      <h3 className="mt-1 text-body font-semibold text-ink">
        고칠 것 <span className="text-small font-normal text-muted">{finds.length + (noDx ? 1 : 0)}개</span>
      </h3>
      {noDx && (
        <div className="flex flex-col gap-1 border-l-2 border-negative pl-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={ds.chip.negative}>상병 없음</span>
            <span className="min-w-0 flex-1 text-subtitle font-semibold text-ink">{NO_DX_TEXT[noDx]}</span>
          </div>
          <p className="text-body text-ink-2">비트에서 이 환자의 상병을 확인해 주세요. 환자에게 실제로 있는 상병일 때만 넣으세요.</p>
        </div>
      )}
      {finds.length > 0 && <FindingRows findings={finds} titles={titles} fix />}
      {visit.memo && (
        <>
          <h3 className="mt-1 text-body font-semibold text-ink">메모 초안</h3>
          {visit.memo.text ? (
            <>
              <p className="whitespace-pre-wrap break-words text-small text-ink-2">{visit.memo.text}</p>
              <MemoFixButton onOpen={() => onOpenMemo(visit.key)} />
            </>
          ) : (
            <p className="text-small text-muted">메모를 넣을 환자가 아니에요.</p>
          )}
        </>
      )}
    </div>
  )
}
