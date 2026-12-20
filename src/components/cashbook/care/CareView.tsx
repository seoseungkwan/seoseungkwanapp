'use client'

import Link from 'next/link'
import { useRef, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { careRows, caresOf, careTotals, hideCare, noPay } from '@/lib/cashbook/care'
import { monthShort, noCareText, ratioText, shortWon, won } from '@/lib/cashbook/format'
import { monthSum } from '@/lib/cashbook/month'
import type { CareCodes, CareRow, Cashbook, CashData, CashSay } from '@/types/cashbook'
import { DELETED, useSend } from '../book/useSend'
import { AskDelete } from '../parts/AskDelete'
import { Kpis } from '../parts/Kpis'
import { WonInput } from '../parts/WonInput'
import { NO_PAY, TD, TD_NUM, TEXT_BUTTON, TH, TH_NUM, tellSaved } from './bits'
import { CareDialog } from './CareDialog'
import { RecipeDialog } from './RecipeDialog'

// 치료별 재료비(specs/cashbook REQ-13511 · REQ-13513, design.md §6 · §7 · §10, 시안 docs/mockups/cashbook mat()). 셈은 lib/cashbook/care가 하고 여기서는 그리기만 한다.
// 모르는 값은 0이 아니라 '–'다

const BAR_END = 50 // 막대 오른쪽 끝(%). 목표가 여기 가까우면 목표 선이 끝에 붙지 않게 더 늘린다
const GOAL_MAX = 99

/** 줄에서 여는 창: 재료 적기 · 고치기 · 고치기(1건 받는 돈부터) · 지우기 */
type Act = 'recipe' | 'edit' | 'pay' | 'delete'
type Open = { act: Act; row: CareRow } | { act: 'add' } | null

type CareViewProps = { data: CashData; month: string; today: string; codes: CareCodes; book: Cashbook; say: CashSay }

export function CareView({ data, month, today, codes, book, say }: CareViewProps) {
  const [open, setOpen] = useState<Open>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const { busy, send } = useSend(say)
  const name = monthShort(month)
  const rows = codes.state === 'ready' ? careRows(codes.codes, data, { withEmpty: true }) : []
  const { gone } = caresOf(data)

  // 누른 단추가 그대로 있으면 창이 초점을 돌려주고, 줄 · 글과 함께 사라졌으면 [치료 추가]에 남는다
  const close = () => {
    addButton.current?.focus()
    setOpen(null)
  }
  async function remove(row: CareRow) {
    const result = await book.saveCares([hideCare(data, row.groupId)])
    if (result === 'ok') say(DELETED)
    return result
  }
  async function restore() {
    if (await send(() => book.saveCares(gone.map((care) => ({ ...care, hidden: false }))), '다시 넣었어요')) addButton.current?.focus()
  }

  return (
    <>
      <Totals name={name} rows={rows} material={monthSum(data, month, today).material} codes={codes} />
      <section className="min-w-0">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div>
            <h2 className="text-subtitle font-semibold text-ink">치료마다 재료비 비율</h2>
            <p className="text-small text-muted">비율이 높을수록 재료에 돈이 많이 들어요. 막대의 검은 선이 목표예요.</p>
          </div>
          <div className="flex items-center gap-4">
            <GoalField goal={data.goal} save={book.saveGoal} say={say} />
            <button ref={addButton} type="button" disabled={codes.codes.length === 0} onClick={() => setOpen({ act: 'add' })} className={ds.button.secondarySmall}>
              치료 추가
            </button>
          </div>
        </div>
        <CareBody name={name} data={data} codes={codes} rows={rows} goneCount={gone.length} onOpen={(act, row) => setOpen({ act, row })} />
        {codes.state === 'ready' && gone.length > 0 ? (
          <button type="button" aria-busy={busy || undefined} onClick={() => void restore()} className={`mt-1 -ml-1 ${TEXT_BUTTON}`}>
            지운 치료 {gone.length}개 다시 넣기
          </button>
        ) : null}
      </section>
      {open?.act === 'recipe' ? <RecipeDialog row={open.row} data={data} codes={codes.codes} save={book.saveRecipe} say={say} onClose={close} /> : null}
      {open?.act === 'add' ? <CareDialog care={null} data={data} codes={codes.codes} monthName={name} save={book.saveCares} say={say} onClose={close} /> : null}
      {open?.act === 'edit' || open?.act === 'pay' ? (
        <CareDialog
          care={{ id: open.row.groupId, name: open.row.name, codes: open.row.codes, pay: open.row.pay }}
          ownPay={open.act === 'pay'}
          data={data}
          codes={codes.codes}
          monthName={name}
          save={book.saveCares}
          say={say}
          onClose={close}
        />
      ) : null}
      {open?.act === 'delete' ? (
        <AskDelete
          title={`${open.row.name} 치료를 지울까요?`}
          text="이 표에서만 없어져요. 통계 탭은 그대로이고, 표 아래에서 다시 넣을 수 있어요."
          onClose={close}
          onDelete={() => remove(open.row)}
        />
      ) : null}
    </>
  )
}

const WAITING = { loading: '치료 자료를 불러오는 중이에요', failed: '치료 자료를 불러오지 못했어요', ready: '치료 자료가 있어야 셈해요' } as const

/** 위 칸 셋. 그달에 한 치료가 하나도 없으면 들어간 재료값은 0원이 아니라 모름이다 */
function Totals({ name, rows, material, codes }: { name: string; rows: readonly CareRow[]; material: number | null; codes: CareCodes }) {
  const { bought, used, gap } = careTotals(rows, material)
  const known = rows.some((row) => row.count > 0)
  const cell = (value: number | null) => (value === null ? { value: '–' } : { value: shortWon(value), unit: '원' })
  let gapNote = '재고로 남았거나, 재료를 안 적은 치료거나, 새는 돈이에요'
  if (!known) gapNote = WAITING[codes.state]
  else if (gap === null) gapNote = '산 재료비가 아직 없어서 셈하지 않았어요'
  else if (gap < 0) gapNote = '산 것보다 많이 썼어요. 전에 산 재고를 썼거나 쓰는 수가 많게 적혔어요'
  return (
    <Kpis
      label={`${name} 재료비`}
      items={[
        { name: `${name}에 산 재료비`, ...cell(bought), note: bought === null ? '재고 탭에서 거래명세서를 넣으면 저절로 들어와요' : '거래명세서와 장부의 재료비 합계' },
        { name: '치료에 들어간 재료값', ...cell(known ? used : null), note: known ? '치료 건수 × 1건 재료값' : WAITING[codes.state] },
        { name: '치료로 설명 안 되는 돈', ...cell(known ? gap : null), note: gapNote },
      ]}
    />
  )
}

/** 목표 비율: 칸을 나가거나 Enter를 누르면 저장한다. 안 되면 앞 목표로 돌아간다 */
function GoalField({ goal, save, say }: { goal: number; save: Cashbook['saveGoal']; say: CashSay }) {
  const [typing, setTyping] = useState<{ goal: number | null } | null>(null) // null이면 저장된 목표를 보인다
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  async function commit() {
    if (typing === null || sending.current) return
    const next = typing.goal
    if (next === null || next < 1 || next === goal) {
      setTyping(null)
      if (next !== goal) say(`목표는 1에서 ${GOAL_MAX}까지 적어 주세요`, 'bad')
      return
    }
    sending.current = true
    setBusy(true)
    const result = await save(next)
    sending.current = false
    setBusy(false)
    setTyping(null)
    tellSaved(say, result)
  }

  return (
    <label className="flex items-center gap-2 text-small text-ink">
      목표
      <WonInput
        aria-label="목표 비율"
        value={typing === null ? goal : typing.goal}
        max={GOAL_MAX}
        readOnly={busy}
        aria-busy={busy || undefined}
        onChange={(value) => setTyping({ goal: value })}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void commit()
        }}
        className="h-8 w-16"
      />
      % 아래
    </label>
  )
}

const Blank = ({ children }: { children: ReactNode }) => <div className="flex flex-col items-start gap-3 border-t border-line py-4 text-body text-ink-2">{children}</div>

type CareBodyProps = { name: string; data: CashData; codes: CareCodes; rows: readonly CareRow[]; goneCount: number; onOpen(act: Act, row: CareRow): void }

function CareBody({ name, data, codes, rows, goneCount, onOpen }: CareBodyProps) {
  if (codes.state === 'failed')
    return (
      <Blank>
        <ErrorCard code="E-CASH-READ" />
        <button type="button" onClick={codes.reload} className={ds.button.secondarySmall}>
          다시 불러오기
        </button>
      </Blank>
    )
  if (codes.state === 'ready' && codes.codes.length === 0)
    return (
      <Blank>
        <p>{noCareText(name, false)}</p>
      </Blank>
    )
  if (caresOf(data).list.length === 0)
    return goneCount > 0 ? (
      <Blank>
        <p>치료를 모두 지웠어요. [치료 추가]로 넣거나 지운 치료를 다시 넣을 수 있어요.</p>
      </Blank>
    ) : (
      <Blank>
        <p>[치료 추가]로 넣거나, 통계 탭 › 처방별 추세에서 치료 묶음을 만들면 여기에 보여요.</p>
        <Link href="/stats" className={`${ds.button.secondarySmall} no-underline`}>
          통계로 가기
        </Link>
      </Blank>
    )
  if (codes.state === 'loading')
    return (
      <Blank>
        <p aria-busy="true">{name} 치료 자료를 불러오는 중이에요</p>
      </Blank>
    )
  return (
    <>
      <div className={`relative ${ds.table.wrap}`}>
        <table className={ds.table.table}>
          <caption className="sr-only">{name} 치료마다 재료비 비율</caption>
          <thead>
            <tr>
              <th scope="col" className={TH}>치료</th>
              <th scope="col" className={TH_NUM}>건수</th>
              <th scope="col" className={TH_NUM}>받은 돈(원)</th>
              <th scope="col" className={TH_NUM}>1건 재료값(원)</th>
              <th scope="col" className={TH_NUM}>재료비(원)</th>
              <th scope="col" className={`w-1/5 ${TH}`}>비율</th>
              <th scope="col" className={TH_NUM}>
                <span className="sr-only">비율 숫자</span>
              </th>
              <th scope="col" className={`break-keep whitespace-normal! ${TH_NUM}`}>재료 빼고 남는 돈(원)</th>
              <th scope="col" className={TH_NUM}>
                <span className="sr-only">재료 · 고치기 · 지우기</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <CareLine key={row.groupId} row={row} goal={data.goal} monthName={name} onOpen={(act) => onOpen(act, row)} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 text-small text-muted">
        <p>남는 돈은 재료비만 뺀 값이에요. 급여와 월세는 들어 있지 않아요. 여기서 치료를 바꿔도 통계 탭은 그대로예요.</p>
        <p>건수는 처방 수예요. 한 번 치료에 처방이 여럿 든 묶음은 실제보다 많게 보일 수 있어요.</p>
      </div>
    </>
  )
}

const NOTE = 'h-11 border-b border-line px-3 text-center text-muted'
const orDash = (value: number | null) => (value === null ? '–' : won(value))

function CareLine({ row, goal, monthName, onOpen }: { row: CareRow; goal: number; monthName: string; onOpen(act: Act): void }) {
  return (
    <tr className="last:*:border-b-0 hover:bg-canvas">
      <td className={`min-w-28 wrap-anywhere ${TD}`}>{row.name}</td>
      <td className={TD_NUM}>{won(row.count)}</td>
      <Figures row={row} goal={goal} monthName={monthName} onPay={() => onOpen('pay')} />
      <td className={TD_NUM}>
        <span className="inline-flex items-center gap-1">
          {/* 재료를 처음 적고 저장해도 같은 단추로 남아, 창이 닫히면 초점이 돌아온다 */}
          <button type="button" aria-label={`${row.name} ${row.uses === null ? '재료 적기' : '재료 고치기'}`} onClick={() => onOpen('recipe')} className={row.uses === null ? ds.button.secondarySmall : TEXT_BUTTON}>
            {row.uses === null ? '재료 적기' : '재료'}
          </button>
          <button type="button" aria-label={`${row.name} 고치기`} onClick={() => onOpen('edit')} className={TEXT_BUTTON}>
            고치기
          </button>
          <button type="button" aria-label={`${row.name} 지우기`} onClick={() => onOpen('delete')} className={TEXT_BUTTON}>
            지우기
          </button>
        </span>
      </td>
    </tr>
  )
}

/** 건수 뒤 여섯 칸. 그달에 안 나온 치료와 재료를 안 적은 치료는 글로 채운다 */
function Figures({ row, goal, monthName, onPay }: { row: CareRow; goal: number; monthName: string; onPay(): void }) {
  if (row.count <= 0)
    return (
      <td colSpan={6} className={NOTE}>
        {row.codes.length === 0 ? '세는 처방이 없어요' : `${monthName}에는 이 처방이 없어요`}
      </td>
    )
  return (
    <>
      <td className={TD_NUM}>{won(row.amount)}</td>
      {row.uses === null ? (
        <td colSpan={5} className={NOTE}>
          들어가는 재료를 아직 안 적었어요
        </td>
      ) : (
        <>
          <td className={TD_NUM}>
            {row.uses.length === 0 ? '재료 없음' : orDash(row.one)}
            {row.priceMissing ? (
              <span className="block text-caption text-warning">
                <span className="block">단가 없는 재료가 있어요</span>
                <span className="block break-keep whitespace-normal">재고 탭에서 단가를 적어 주세요</span>
              </span>
            ) : null}
          </td>
          <td className={TD_NUM}>{orDash(row.cost)}</td>
          {noPay(row) ? (
            <td colSpan={3} className={TD}>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
                <span>{NO_PAY}</span>
                <button type="button" aria-label={`${row.name} 1건 받는 돈 적기`} onClick={onPay} className={ds.button.secondarySmall}>
                  1건 받는 돈 적기
                </button>
              </span>
            </td>
          ) : (
            <>
              <td className={TD}>{row.amountMissing ? <span className="text-caption text-muted">금액을 모르는 처방이 섞여 있어요</span> : row.ratio === null ? null : <RatioBar ratio={row.ratio} goal={goal} over={row.over} />}</td>
              <td className={TD_NUM}>
                <span className="inline-flex flex-wrap items-center justify-end gap-x-1">
                  <span className="font-semibold">{ratioText(row.ratio)}</span>
                  {row.over ? <span className={ds.chip.warning}>목표 넘음</span> : null}
                </span>
              </td>
              <td className={TD_NUM}>{orDash(row.rest)}</td>
            </>
          )}
        </>
      )}
    </>
  )
}

/** 비율 막대(시안 .in)와 목표 선. 같은 값을 옆 칸 글이 말하므로 화면 읽기에는 숨긴다 */
function RatioBar({ ratio, goal, over }: { ratio: number; goal: number; over: boolean }) {
  const end = Math.max(BAR_END, goal + 10)
  return (
    <span data-bar aria-hidden="true" className="relative block h-2 min-w-20">
      <span className="absolute inset-0 overflow-clip rounded-control bg-canvas">
        <span data-fill className={`absolute inset-y-0 left-0 ${over ? 'bg-warning' : 'bg-chart-3'}`} style={{ width: `${Math.min(100, (ratio * 10) / end)}%` }} />
      </span>
      <span data-goal className={`absolute -inset-y-1 w-0.5 ${ds.tone.mark}`} style={{ left: `${(goal * 100) / end}%` }} />
    </span>
  )
}
