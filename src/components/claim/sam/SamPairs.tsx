'use client'

import { useRef, useState, type FormEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { SamCut, SamPair } from '@/types/sam'
import { longCell, Section, Table } from './parts'
import { FindNeeds, SeenCodes } from './SamNeeds'
import type { Sam } from './useSam'
import { readPair } from './view'

// '처방별 상병' 칸(AC-13005.8 · REQ-13006): 찾기 · 올린 파일에 나온 처방 · 우리 의원이 더한 짝 · 통보서에서 깎인 처방. 환자 정보는 없다

const MODE: Record<SamPair['mode'], string> = { need: '이 상병이 있어야 해요', ok: '이 상병이면 괜찮아요' }
/** plus가 다르면 다른 짝이다: 청구 점검에서 한 번 눌러 더한 것을 여기서 같은 글의 짝과 함께 지우지 않는다 */
const pairKey = (pair: SamPair) => [pair.code, pair.mode, pair.plus ?? '', pair.dx.join()].join('|')
const samePair = (a: SamPair, b: SamPair) => pairKey(a) === pairKey(b)
const sameCut = (a: SamCut, b: SamCut) => a.code === b.code && a.reason === b.reason && a.dx3 === b.dx3

export function SamPairs({ sam }: { sam: Sam }) {
  const off = sam.own === null || sam.saving
  /** 올린 파일 표에서 [짝 더하기]를 누른 처방. 누를 때마다 적는 칸을 새로 채우고 그리로 간다 */
  const [pick, setPick] = useState({ code: '', n: 0 })
  const form = useRef<HTMLDivElement>(null)
  const add = (code: string) => {
    setPick((now) => ({ code, n: now.n + 1 }))
    form.current?.scrollIntoView?.({ block: 'center' })
  }
  return (
    <div className="flex flex-col gap-6">
      {sam.ownCode && (
        <div className="grid justify-items-start gap-3">
          <ErrorCard code={sam.ownCode} />
          {sam.own === null && (
            <button type="button" className={ds.button.secondary} onClick={() => void sam.reload()}>
              다시 불러오기
            </button>
          )}
        </div>
      )}
      <FindNeeds sam={sam} />
      {sam.result && <SeenCodes seen={sam.result.seen} off={off} onPick={add} />}
      <div ref={form}>
      <Section title="우리 의원 짝" note="처방마다 있어야 할 상병을 적어 두면, 그 상병이 없는 명세서를 알려요. 저장하면 올려 둔 파일을 바로 다시 점검해요.">
        <PairForm key={pick.n} start={pick.code} off={off} onAdd={(pair) => sam.save((now) => ({ ...now, pairs: [pair, ...now.pairs.filter((item) => !samePair(item, pair))] }))} />
        <Table heads={['처방', '상병', '뜻', '']} empty="아직 더한 짝이 없어요.">
          {(sam.own?.pairs ?? []).map((pair) => (
            <tr key={pairKey(pair)} className={ds.table.row}>
              <td className={ds.table.td}>{pair.code}</td>
              <td className={`${longCell} w-full not-print:max-md:min-w-32`}>{pair.dx.join(' · ')}</td>
              <td className={ds.table.tdSub}>{MODE[pair.mode]}</td>
              <td className={ds.table.td}>
                <button
                  type="button"
                  aria-label={`${pair.code} 짝 지우기`}
                  className={ds.button.secondarySmall}
                  disabled={off}
                  onClick={() => void sam.save((now) => ({ ...now, pairs: now.pairs.filter((item) => !samePair(item, pair)) }))}
                >
                  지우기
                </button>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      </div>
      <Section title="깎인 적 있는 처방" note="통보서에서 넣은 것이에요. 같은 처방 · 같은 상병이 청구 파일에 나오면 알려요.">
        <Table heads={['처방', '깎인 까닭', '주상병', '건수', '깎인 금액(원)', '넣은 날', '']} empty="아직 넣은 통보서가 없어요.">
          {(sam.own?.cuts ?? []).map((cut) => (
            <tr key={`${cut.code}|${cut.reason}|${cut.dx3}`} className={ds.table.row}>
              <td className={ds.table.td}>{cut.code}</td>
              <td className={`${longCell} w-full not-print:max-md:min-w-32`}>{cut.reason || '까닭 안 적힘'}</td>
              <td className={ds.table.tdSub}>{cut.dx3 || '모름'}</td>
              <td className={ds.table.tdNum}>{cut.n}</td>
              <td className={ds.table.tdNum}>{cut.amt.toLocaleString('ko-KR')}</td>
              <td className={ds.table.tdSub}>{cut.day}</td>
              <td className={ds.table.td}>
                <button
                  type="button"
                  aria-label={`${cut.code} 깎인 처방 지우기`}
                  className={ds.button.secondarySmall}
                  disabled={off}
                  onClick={() => void sam.save((now) => ({ ...now, cuts: now.cuts.filter((item) => !sameCut(item, cut)) }))}
                >
                  지우기
                </button>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
    </div>
  )
}

function PairForm({ start, off, onAdd }: { start: string; off: boolean; onAdd(pair: SamPair): Promise<boolean> }) {
  const [code, setCode] = useState(start)
  const [dx, setDx] = useState('')
  const [mode, setMode] = useState<SamPair['mode']>('need')
  const [wrong, setWrong] = useState<'code' | 'dx' | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const pair = readPair(code, dx, mode)
    setWrong(typeof pair === 'string' ? pair : null)
    if (typeof pair === 'string' || !(await onAdd(pair))) return
    setCode('')
    setDx('')
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-wrap items-start gap-4 border-t border-line px-5 py-4">
      <label className={`${ds.field} w-48`}>
        <span className={ds.label}>처방 코드</span>
        <input type="text" className={ds.input} value={code} placeholder="T6154" aria-invalid={wrong === 'code'} onChange={(event) => setCode(event.target.value)} />
        {wrong === 'code' && <span className={ds.fieldError}>처방 코드를 적어 주세요. 예: T6154</span>}
      </label>
      <label className={`${ds.field} w-96`}>
        <span className={ds.label}>
          상병 코드
          <span className={ds.labelHint}>앞자리만 적어도 돼요. 여러 개면 쉼표로 나눠요</span>
        </span>
        <input type="text" className={ds.input} value={dx} placeholder="S82, S93" aria-invalid={wrong === 'dx'} onChange={(event) => setDx(event.target.value)} />
        {wrong === 'dx' && <span className={ds.fieldError}>상병 코드를 적어 주세요. 예: S82, S93</span>}
      </label>
      <div className={ds.field}>
        <span className={ds.label}>뜻</span>
        <div className="flex h-11 items-center gap-3">
          <div role="group" aria-label="짝의 뜻" className={ds.segment.group}>
            {(['need', 'ok'] as const).map((item) => (
              <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className={`${ds.segment.button} ${mode === item ? ds.segment.on : ds.segment.off}`}>
                {MODE[item]}
              </button>
            ))}
          </div>
          <button type="submit" className={ds.button.primary} disabled={off}>
            더하기
          </button>
        </div>
      </div>
    </form>
  )
}
