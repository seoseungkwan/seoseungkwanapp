import { ds } from '@/components/ui/classes'
import { dayLabel } from '../dateList'
import type { FixVisit } from '../morning/plan'
import { fixLabel } from './FindingRows'

// 고칠 환자 표의 줄(specs/claim-morning AC-20702.3): 진료일 · 차트번호 · 환자 · 무엇을 고칠지. 고칠 것마다 까닭 칩 · 제목 · 한 줄 내용. 줄은 props로만 받는다

/** 진료에 상병이 아예 없을 때의 글(규칙 이름이 없다) */
export const NO_DX_TEXT = { none: '이 진료에 상병이 없어요', ruledOut: '이 진료에 배제상병만 있어요' } as const

function What({ chip, title, note }: { chip: string; title: string; note: string }) {
  return (
    <span className="flex min-w-0 items-start gap-2">
      <span className={ds.chip.negative}>{chip}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate leading-6 font-medium">{title}</span>
        <span className="truncate text-muted">{note}</span>
      </span>
    </span>
  )
}

export function FixRows({ list, titles, selected, onSelect }: { list: readonly FixVisit[]; titles: ReadonlyMap<string, string>; selected: string | null; onSelect(key: string): void }) {
  return list.map(({ visit, finds, noDx }) => {
    const on = visit.key === selected
    const now = visit.dxNow.length ? visit.dxNow.map((line) => `${line.c} ${line.n}`).join(' · ') : '없음'
    return (
      <tr key={visit.key} className={`cursor-pointer ${ds.table.row} ${on ? 'bg-canvas' : ''}`} onClick={() => onSelect(visit.key)}>
        <td className={ds.table.tdSub}>{dayLabel(visit.date)}</td>
        <td className={ds.table.tdSub}>{visit.chart}</td>
        <td className={ds.table.td}>
          <button type="button" aria-pressed={on} className={`inline-flex cursor-pointer items-center text-small text-ink hover:underline ${ds.focusRing} ${on ? 'font-semibold' : ''}`}>
            {visit.name}
          </button>
        </td>
        {/* 남는 폭을 모두 쓰되 글이 길어도 표를 밀지 않는다(말줄임) */}
        <td className="h-11 w-full max-w-0 border-b border-line px-3.5 py-2.5 text-ink last:pr-6">
          <span className="flex flex-col gap-2">
            {noDx && <What chip="상병 없음" title={NO_DX_TEXT[noDx]} note={visit.rx.join(' · ')} />}
            {finds.map((finding, index) => (
              <What key={`${index}|${finding.ruleId}`} chip={fixLabel(finding)} title={titles.get(finding.ruleId) ?? finding.ruleId} note={finding.dxNeed ? `지금 상병 ${now}` : finding.message} />
            ))}
          </span>
        </td>
      </tr>
    )
  })
}
