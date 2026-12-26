'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { SamNeed, SamSeen } from '@/types/sam'
import { DxNames } from './DxNames'
import { longCell, Section, Table } from './parts'
import type { Sam } from './useSam'

// 처방마다 있어야 할 상병(specs/sam-check AC-13006.6 · AC-13006.7): 찾기와 올린 파일에 나온 처방. 환자 정보는 없다

const STEP = 10
const FROM: Record<SamNeed['from'], string> = { 급여기준: '심평원 급여기준', 허가사항: '식약처 허가사항', 부위: '처방 부위로 맞춘 표', 갈래: '처방 이름으로 맞춘 표', '우리 의원 짝': '우리 의원이 더한 짝' }
/** 시술에 딸린 약 · 두루 쓰는 검사처럼 상병을 보지 않는 처방(AC-13006.11). 급여기준의 부위 규칙은 상병 목록이 없어도 부위를 본다 */
const notSeen = (need: SamNeed) => need.dx.length === 0 && need.from !== '급여기준'
const isWebLink = (url: string | undefined): url is string => url !== undefined && /^https?:\/\//.test(url)

export function FindNeeds({ sam }: { sam: Sam }) {
  const { needs, needsCode, findNeeds } = sam
  const [query, setQuery] = useState(needs?.query ?? '')
  const [limit, setLimit] = useState(STEP)
  const first = needs === null && needsCode === null
  useEffect(() => {
    if (first) void findNeeds('')
    // 처음 열 때 한 번만 부른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setLimit(STEP)
    void findNeeds(query.trim())
  }
  const list = needs?.list ?? []
  return (
    <Section
      title="처방별 상병 찾기"
      note="처방마다 어떤 상병이 있어야 하는지 찾아요. 코드는 앞자리라서 M17이면 M170 · M1716도 맞아요. 환자에게 실제로 있는 상병일 때만 넣어 주세요."
      side={
        <form onSubmit={submit} className="flex items-end gap-3">
          <label className={`${ds.field} w-80 not-print:max-md:w-full`}>
            <span className={ds.label}>처방 코드나 이름</span>
            <input type="text" className={ds.input} value={query} placeholder="T6154, 라베프라졸, 슬관절" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button type="submit" className={ds.button.primary}>
            찾기
          </button>
        </form>
      }
    >
      {needsCode ? (
        <div className="px-5 pb-5">
          <ErrorCard code={needsCode} />
        </div>
      ) : (
        <Table heads={['처방', '있어야 할 상병', '쓰임', '근거']} empty={needs ? '정해진 상병이 없어요. 아래 우리 의원 짝에 더하면 점검해요.' : '불러오고 있어요.'}>
          {list.slice(0, limit).map((need) => (
            <tr key={need.id} className={ds.table.row}>
              <td className="min-w-44 border-b border-line py-2 pr-3 pl-5 font-medium text-ink">{need.name}</td>
              <td className={`${longCell} min-w-72`}>{need.dx.length > 0 ? <DxNames dx={need.dx} also={need.also} /> : notSeen(need) ? <span className="text-muted">상병을 보지 않아요</span> : '시술한 부위와 같은 부위의 상병'}</td>
              <td className={`${longCell} min-w-56`}>
                {need.use}
                {need.tip && <span className="mt-1 block text-ink">{need.tip}</span>}
              </td>
              <td className={`${longCell} min-w-44`}>
                <span className="block">{FROM[need.from]}</span>
                {need.basis.map((item) =>
                  isWebLink(item.url) ? (
                    <a key={`${item.doc}|${item.number}`} href={item.url} target="_blank" rel="noreferrer noopener" aria-label={`${item.doc} 원문 열기`} className={`block rounded-control text-small font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`}>
                      {item.number || item.doc}
                    </a>
                  ) : null,
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {list.length > limit && (
        <div className="border-t border-line px-5 py-3">
          <button type="button" className={ds.button.secondarySmall} onClick={() => setLimit(limit + STEP)}>
            {Math.min(list.length - limit, STEP)}가지 더 보기
          </button>
        </div>
      )}
    </Section>
  )
}

/** 한 처방에 여러 표가 걸리면 상병을 겹치지 않게 모은다 */
const dxOf = (seen: SamSeen) => [...new Map(seen.needs.flatMap((need) => need.dx).map((item) => [item.code, item])).values()]

export function SeenCodes({ seen, off, onPick }: { seen: readonly SamSeen[]; off: boolean; onPick(code: string): void }) {
  const [only, setOnly] = useState(false)
  const [limit, setLimit] = useState(STEP)
  const known = seen.filter((item) => item.needs.some((need) => !notSeen(need))).length
  const skipped = seen.filter((item) => item.needs.length > 0 && item.needs.every(notSeen)).length
  const list = only ? seen.filter((item) => item.needs.length === 0) : seen
  return (
    <Section
      title="올린 파일에 나온 처방"
      note={`${seen.length}가지 가운데 ${known}가지는 있어야 할 상병이 정해져 있어요.${skipped ? ` ${skipped}가지는 상병을 보지 않는 처방이에요(두루 쓰는 검사 · 시술에 딸린 약).` : ''} 아직 안 정해진 처방은 필요하면 우리 의원 짝으로 더해 주세요.`}
      side={
        <div role="group" aria-label="처방 거르기" className={ds.segment.group}>
          {([false, true] as const).map((item) => (
            <button
              key={String(item)}
              type="button"
              aria-pressed={only === item}
              onClick={() => {
                setOnly(item)
                setLimit(STEP)
              }}
              className={`${ds.segment.button} ${only === item ? ds.segment.on : ds.segment.off}`}
            >
              {item ? '아직 안 정해진 처방' : '모두'}
            </button>
          ))}
        </div>
      }
    >
      <Table heads={['처방', '이름', '나온 수', '있어야 할 상병', '']} empty="남은 처방이 없어요.">
        {list.slice(0, limit).map((item) => (
          <tr key={item.code} className={ds.table.row}>
            <td className={ds.table.td}>{item.code}</td>
            <td className={`${longCell} min-w-52`}>{item.name || <span className="text-muted">이름 모름</span>}</td>
            <td className={ds.table.tdNum}>{item.n.toLocaleString('ko-KR')}</td>
            <td className={`${longCell} w-full min-w-72`}>
              {item.needs.length === 0 ? <span className="text-muted">아직 안 정해졌어요</span> : dxOf(item).length > 0 ? <DxNames dx={dxOf(item)} /> : item.needs[0].use}
            </td>
            <td className={ds.table.td}>
              <button type="button" aria-label={`${item.code} 짝 더하기`} className={ds.button.secondarySmall} disabled={off} onClick={() => onPick(item.code)}>
                짝 더하기
              </button>
            </td>
          </tr>
        ))}
      </Table>
      {list.length > limit && (
        <div className="border-t border-line px-5 py-3">
          <button type="button" className={ds.button.secondarySmall} onClick={() => setLimit(limit + STEP)}>
            {Math.min(list.length - limit, STEP)}가지 더 보기
          </button>
        </div>
      )}
    </Section>
  )
}
