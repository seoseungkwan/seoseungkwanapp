import type { ReactNode } from 'react'
import { courseFacts, perHundred } from '@/lib/analytics/course/view'
import type { CourseDx } from '@/types/course'
import { NONE } from '../parts'

// 우리 의원 경험 숫자(spec dx-course AC-21804.2 · AC-21804.6): 보통 몇 번 · 언제까지 · 두 번째 · 다섯 나눔 · 치료. 병원 화면과 환자분 화면(big)이 함께 쓴다.
// 지난 숫자를 센 것뿐이다. 권하는 횟수 · 나은 비율은 없다

const SIZE = {
  normal: { name: 'text-body text-st-ink-2', number: 'text-metric', sub: 'text-small text-st-ink-2', head: 'text-st-15', line: 'text-body', bar: 'h-2.5' },
  big: { name: 'text-st-18 text-st-ink-2', number: 'text-st-40', sub: 'text-st-17 text-st-ink-2', head: 'text-st-22', line: 'text-st-18 max-md:text-body', bar: 'h-4' },
} as const
/** 이름 · 막대 · 몇 명 (· 보통 몇 번): 줄마다 막대 길이가 같은 자리 · 같은 폭이라 눈으로 견줄 수 있다 */
const COLS = { plain: 'grid-cols-[fit-content(9rem)_minmax(3rem,1fr)_max-content]', more: 'grid-cols-[fit-content(9rem)_minmax(3rem,1fr)_max-content_max-content]' } as const
type Size = (typeof SIZE)[keyof typeof SIZE]

function Tile({ size, name, value, sub }: { size: Size; name: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-st border border-st-line px-5 py-4">
      <span className={size.name}>{name}</span>
      <span className={`${size.number} font-semibold text-st-ink tabular-nums`}>{value}</span>
      <span className={size.sub}>{sub}</span>
    </div>
  )
}

function Bars({ size, title, lines, none }: { size: Size; title: string; lines: readonly { key: string; name: string; share: number; text: string; more?: string }[]; none?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p aria-hidden="true" className={`${size.head} font-semibold text-st-ink`}>
        {title}
      </p>
      {lines.length === 0 ? (
        none
      ) : (
        <ul aria-label={title} className={`grid list-none items-center gap-x-4 gap-y-3 tabular-nums max-md:gap-x-2 ${lines.some(({ more }) => more !== undefined) ? COLS.more : COLS.plain} ${size.line}`}>
          {lines.map(({ key, name, share, text, more }) => (
            <li key={key} className="contents">
              <span className="font-semibold text-st-ink">{name}</span>
              <span aria-hidden="true" className={`overflow-clip rounded-tag bg-st-h0 ${size.bar}`}>
                <span className={`block rounded-tag bg-accent ${size.bar}`} style={{ width: `${(share * 100).toFixed(1)}%` }} />
              </span>
              <span className="text-right text-st-ink">{text}</span>
              {more !== undefined && <span className="text-right text-st-ink-2">{more}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function CourseFacts({ one, names, big = false }: { one: CourseDx; names: Readonly<Record<string, string>>; big?: boolean }) {
  const size = SIZE[big ? 'big' : 'normal']
  const { n, usual, half, lastWeek, gap, bands, rx } = courseFacts(one, names)
  const times = half.from === half.to ? `${half.from}번` : `${half.from}~${half.to}번`
  return (
    <div className={`flex flex-col ${big ? 'gap-8' : 'gap-6'}`}>
      <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
        <Tile size={size} name="보통 몇 번" value={`${usual}번`} sub={`${perHundred(half.people, n)}은 ${times} 오셨어요`} />
        <Tile size={size} name="보통 언제까지" value={`${lastWeek}주째까지`} sub="새로 오신 날부터 12주 안에서" />
        <Tile size={size} name="두 번째는 보통" value={gap === null ? NONE : `${gap}일 뒤`} sub={gap === null ? '두 번 오신 분이 없어요' : '두 번 이상 오신 분들이'} />
      </div>
      <div className="grid grid-cols-2 gap-8 max-md:grid-cols-1">
        <Bars size={size} title="몇 번 오셨나요" lines={bands.map(({ name, people }) => ({ key: name, name, share: people / n, text: perHundred(people, n) }))} />
        <Bars
          size={size}
          title="무엇을 받으셨나요"
          lines={rx.map(({ id, name, people, days }) => ({ key: id, name, share: people / n, text: perHundred(people, n), more: `보통 ${days}번` }))}
          none={<p className={`${size.line} text-st-ink-2`}>보여 드릴 치료가 없어요</p>}
        />
      </div>
      <div className={`flex flex-col gap-1 ${big ? 'text-st-17' : 'text-small'} text-st-muted`}>
        <p>보통은 오신 분들을 차례로 세웠을 때 한가운데 분의 숫자예요</p>
        <p>새로 오신 분에는 이 병으로 석 달 넘게 안 오시다 다시 오신 분도 들어 있어요</p>
      </div>
    </div>
  )
}
