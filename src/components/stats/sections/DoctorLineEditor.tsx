'use client'

import { useState } from 'react'
import { codeKey, type RxLine } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { errorInfo } from '@/lib/errors'
import type { NewDoctorLine, SavedDoctorLine } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import type { DoctorLineKind } from './useDoctorLines'

// 줄 만들기 상자 (spec room-rx AC-9905.10, 시안 docs/mockups/room-rx 7판 lineEditor). 신환 재방문(fresh)·총투여량(dose) 부분에 하나씩 있다.
// 코드 찾기 → 고른 코드 → [한 줄로 묶어 더하기]·[하나씩 더하기]·[줄로 더하기] → 지금 줄([빼기]). 저장·다시 읽기는 useDoctorLines가 한다.
// 고른 코드는 저장했을 때만 비운다(실패하면 그대로 두어 다시 누를 수 있다). 실패는 상자 아래 오류 문구 한 줄이다

const EMPTY = '아직 없어요. 위에서 코드를 찾아 더해 주세요.'
const HITS_MAX = 6
const LINES_MAX = 20 // 종류마다
const CODES_MAX = 30 // 줄마다
const NAME_MAX = 40
const READ_FAILED: ErrorCode = 'E-STATS-LINE-READ-FAILED'

const BOX = 'mt-2 grid gap-2 rounded-control bg-canvas px-4 py-3'
const ROW = 'flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-st-muted'
const ROW_LABEL = 'min-w-21 font-semibold text-st-ink-2'
const FIELD = `h-7.5 min-w-0 rounded-control border border-line-strong bg-surface px-2 text-small text-ink placeholder:text-muted hover:border-muted ${ds.focusRing}`
const CHIP = `inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small whitespace-nowrap text-ink-2 transition hover:bg-canvas ${ds.focusRing}`
const LINE_CHIP = 'inline-flex h-7 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small whitespace-nowrap text-ink-2'
const TEXT_BUTTON = `inline-flex cursor-pointer items-center rounded-control text-small font-medium whitespace-nowrap text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`

const cut = (text: string) => [...text].slice(0, NAME_MAX).join('')

type Props = {
  kind: DoctorLineKind
  lines: readonly SavedDoctorLine[] // 이 종류의 지금 줄(만든 차례)
  catalog: readonly RxLine[] // 처방 코드·이름(rxCatalog)
  ready: boolean // 줄을 읽었다(읽기 전에는 '아직 없어요'를 보이지 않는다)
  error: ErrorCode | null // 이 상자에 보일 실패 번호
  onAdd(lines: NewDoctorLine[]): Promise<boolean>
  onRemove(line: SavedDoctorLine): void
  onReread(): void
}

export function DoctorLineEditor({ kind, lines, catalog, ready, error, onAdd, onRemove, onReread }: Props) {
  const [find, setFind] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [name, setName] = useState('')

  const query = find.trim().toLowerCase()
  const pickedKeys = new Set(picked.map(codeKey))
  const hits =
    query === ''
      ? []
      : catalog.filter((line) => !pickedKeys.has(codeKey(line.code)) && (line.code.toLowerCase().includes(query) || line.name.toLowerCase().includes(query))).slice(0, HITS_MAX)
  const room = LINES_MAX - lines.length

  const pick = (code: string) => {
    setPicked((now) => (now.some((c) => codeKey(c) === codeKey(code)) ? now : [...now, code]))
    setFind('')
  }
  const drop = (code: string) => setPicked((now) => now.filter((c) => c !== code))
  const submit = async (next: NewDoctorLine[]) => {
    if (await onAdd(next)) {
      setPicked([])
      setName('')
    }
  }
  const one = (code: string): NewDoctorLine => ({ kind, name: cut(code), codes: [code] })
  const bundle = (): NewDoctorLine => ({ kind, name: cut(name.trim() || picked.join('·')), codes: picked })

  return (
    <>
      <div className={BOX}>
        <div className={ROW}>
          <span className={ROW_LABEL}>줄 만들기</span>
          <label className="inline-flex items-center gap-2 whitespace-nowrap">
            코드 찾기
            <input type="text" value={find} placeholder="코드나 이름" className={`w-55 ${FIELD}`} onChange={(e) => setFind(e.target.value)} />
          </label>
          {hits.map((line) => (
            <button key={line.code} type="button" className={TEXT_BUTTON} onClick={() => pick(line.code)}>
              {`+ ${line.code} ${line.name}`}
            </button>
          ))}
        </div>
        {picked.length > 0 && (
          <div className={ROW}>
            <span className={ROW_LABEL}>고른 코드</span>
            {picked.map((code) => (
              <button key={code} type="button" aria-label={`${code} 빼기`} className={CHIP} onClick={() => drop(code)}>
                {`${code} ×`}
              </button>
            ))}
            {picked.length > 1 ? (
              <>
                <label className="inline-flex items-center gap-2">
                  묶은 줄 이름
                  <input type="text" value={name} placeholder="예: 주사" maxLength={NAME_MAX} className={`w-32.5 ${FIELD}`} onChange={(e) => setName(e.target.value)} />
                </label>
                {picked.length <= CODES_MAX && room >= 1 && (
                  <button type="button" className={CHIP} onClick={() => void submit([bundle()])}>
                    한 줄로 묶어 더하기
                  </button>
                )}
                {picked.length <= room && (
                  <button type="button" className={CHIP} onClick={() => void submit(picked.map(one))}>
                    하나씩 더하기
                  </button>
                )}
              </>
            ) : (
              room >= 1 && (
                <button type="button" className={CHIP} onClick={() => void submit([one(picked[0]!)])}>
                  줄로 더하기
                </button>
              )
            )}
          </div>
        )}
        <div className={ROW}>
          <span className={ROW_LABEL}>지금 줄</span>
          {lines.map((line) => (
            <span key={line.id} className={LINE_CHIP}>
              {line.name}
              {line.codes.length > 1 && (
                <span data-codes="" className="text-st-muted">
                  {line.codes.join('·')}
                </span>
              )}
              <button type="button" aria-label={`${line.name} 빼기`} className={TEXT_BUTTON} onClick={() => onRemove(line)}>
                빼기
              </button>
            </span>
          ))}
          {ready && lines.length === 0 && <span>{EMPTY}</span>}
        </div>
      </div>
      {error !== null && <ErrorLine code={error} onReread={onReread} />}
    </>
  )
}

// 실패 한 줄: '무엇이 · 어떻게 고치나 · 오류 번호'. 읽기 실패면 옆에 [다시 읽기]
function ErrorLine({ code, onReread }: { code: ErrorCode; onReread(): void }) {
  const { what, fix } = errorInfo(code)
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <p role="alert" className="text-small text-negative">{`${what} · ${fix} · 오류 번호 ${code}`}</p>
      {code === READ_FAILED && (
        <button type="button" className={TEXT_BUTTON} onClick={onReread}>
          다시 읽기
        </button>
      )}
    </div>
  )
}
