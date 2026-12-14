'use client'

import { useMemo, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import type { StaffBase } from '@/components/staff/useStaffBase'
import { jobLabel } from '@/components/staff/labels'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { downloadIncentiveExcel, incentiveBook } from '@/lib/staff/incentiveExcel'
import { copyPrev, newLine } from '@/lib/staff/pay'
import { employedIn } from '@/lib/staff/roster'
import { monthOvertime } from '@/lib/staff/schedule'
import { downloadTaxExcel, taxSheet } from '@/lib/staff/taxExcel'
import type { PayItem, PayLine } from '@/types/staff'
import { CareEditor } from './CareEditor'
import { IncentivePart } from './IncentivePart'
import { LaborCost } from './LaborCost'
import { MonthPay } from './MonthPay'
import { MonthNav, Reading, SEG_GROUP, ToolRow } from './parts'
import { monthLeaves, remainingIn, taxInput } from './payPeople'
import { RulesEditor } from './RulesEditor'
import { SlipPart } from './SlipPart'
import { TaxFiles } from './TaxFiles'
import { usePayData, type LoadRevenue } from './usePayData'

// 급여 화면 (staff REQ-7615, design.md 6절 '급여', 시안 pay.html ①~⑧). 작은 메뉴 다섯(이달 급여·인센티브·세무사 파일·인건비·명세서)이 한 화면 안에서 바뀌고
// 고른 칸은 주소 ?part= 하나로 기억한다(history.replaceState — 다시 그리지 않음). 달 고르기는 다섯 칸이 함께 쓴다(세무사 파일·규칙 고치기는 달이 없다).
// 자료는 usePayData(보는 달 기준)가 읽고 저장한다. 읽기 실패는 E-STAFF-READ-FAILED + [다시 불러오기], 저장 실패는 E-STAFF-SAVE-FAILED(값은 화면에 남음),
// [엑셀 받기] · 인센티브 [엑셀로 받기] 실패는 누른 칸에 E-STAFF-EXCEL-FAILED(AC-7615.7 · AC-13807.4).
// 보는 달의 줄은 여기서 한 번 만든다(AC-7615.11): 그달 재직자마다 '저장된 줄 ?? 새 줄(newLine — 고정 수당 포함)'을
// 이달 급여·인센티브·세무사 엑셀·인건비·명세서가 같이 쓴다. 인건비의 다른 달은 그 달 저장된 줄로 센다.
// 페이지 제목 '직원'과 탭 작은 메뉴는 staff/layout이 그린다

export const PAY_PARTS = ['month', 'incentive', 'files', 'cost', 'slip'] as const
export type PayPart = (typeof PAY_PARTS)[number]
const PART_LABEL: Record<PayPart, string> = { month: '이달 급여', incentive: '인센티브', files: '세무사 파일', cost: '인건비', slip: '명세서' }

const partOf = (value: string | null): PayPart => (PAY_PARTS as readonly string[]).find((part) => part === value) as PayPart | undefined ?? 'month'

export type PayViewProps = { base: StaffBase; today: string; initialPart: string | null; loadRevenue: LoadRevenue }

export function PayView({ base, today, initialPart, loadRevenue }: PayViewProps) {
  const [part, setPart] = useState<PayPart>(() => partOf(initialPart))
  const [month, setMonth] = useState(() => monthOf(today))
  // 인센티브 칸에서 연 고치기 화면(규칙 · 치료 항목)
  const [editing, setEditing] = useState<'rules' | 'care' | null>(null)
  const [excelFailed, setExcelFailed] = useState<PayPart | null>(null)
  const pay = usePayData(base, month, loadRevenue)
  const { data } = pay
  const { settings, clinic } = base
  const items = settings.payItems
  const prevMonth = addMonths(month, -1)

  const members = useMemo(() => base.members.filter((member) => employedIn(member, month)), [base.members, month])
  const overtime = useMemo(() => monthOvertime(data?.overtime ?? [], month), [data, month])

  const choose = (next: PayPart) => {
    setPart(next)
    setEditing(null)
    window.history.replaceState(window.history.state, '', `?part=${next}`)
  }

  const find = (m: string, staffId: string): PayLine | null => data?.lines.find((line) => line.month === m && line.staffId === staffId) ?? null
  // 보는 달 줄: 그달 재직자마다 저장된 줄, 없으면 새 줄(명단 차례)
  const monthLines = useMemo(
    () =>
      data === null
        ? []
        : members.map(
            (member) => data.lines.find((line) => line.month === month && line.staffId === member.id) ?? newLine({ month, staffId: member.id, rules: data.rules, care: data.care }),
          ),
    [data, members, month],
  )
  const lineOf = (staffId: string): PayLine => monthLines.find((line) => line.staffId === staffId) ?? newLine({ month, staffId, rules: data?.rules ?? [], care: data?.care ?? [] })
  const prevOf = (staffId: string) => find(prevMonth, staffId)
  const payMonth = data?.months.find((row) => row.month === month) ?? null

  const copyFromPrev = () => {
    for (const member of members) {
      const line = lineOf(member.id)
      const next = copyPrev(line, prevOf(member.id), items, month)
      if (JSON.stringify(next.amounts) !== JSON.stringify(line.amounts)) pay.saveLine(next)
    }
    void pay.saveMonth({ month, employerCost: payMonth?.employerCost ?? null, costSavedOn: payMonth?.costSavedOn ?? null, copiedOn: today })
  }

  const saveItems = async (next: PayItem[]): Promise<boolean> => {
    try {
      await base.store.saveSettings({ ...settings, payItems: next })
    } catch {
      return false
    }
    base.reload()
    return true
  }

  // 엑셀 만들기: 못 만들면 누른 칸에 안내, 되면 안내를 지운다
  const makeExcel = (make: () => void) => {
    try {
      make()
      setExcelFailed(null)
    } catch {
      setExcelFailed(part)
    }
  }
  const downloadExcel = () => {
    if (data === null) return
    makeExcel(() => {
      const input = taxInput({
        month,
        hospitalName: clinic.name,
        items,
        members,
        lines: monthLines,
        overtime,
        leaves: data.leaves,
        settings,
        days: { hours: clinic.profile.hours, closedDates: clinic.profile.closedDates },
      })
      downloadTaxExcel(taxSheet(input))
    })
  }
  const downloadIncentives = () => {
    if (data === null) return
    const people = members.map((member) => ({ staffId: member.id, name: member.name, job: jobLabel(member), incentives: lineOf(member.id).incentives }))
    makeExcel(() => downloadIncentiveExcel(incentiveBook({ month, hospitalName: clinic.name, people, care: data.care })))
  }

  const retry = () => {
    base.reload()
    pay.reload()
  }

  const monthTool = <ToolRow left={<MonthNav month={month} onMonth={setMonth} suffix={part === 'incentive' ? ' 실적' : ''} />} />

  const body = () => {
    if (part === 'files') return <TaxFiles files={base.files} month={month} />
    if (pay.state === 'failed')
      return (
        <div className="flex flex-col items-start gap-3">
          {monthTool}
          <ErrorCard code="E-STAFF-READ-FAILED" />
          <button type="button" className={ds.button.secondary} onClick={retry}>
            다시 불러오기
          </button>
        </div>
      )
    if (data === null)
      return (
        <div className="flex flex-col gap-3">
          {monthTool}
          <Reading />
        </div>
      )
    if (part === 'incentive' && editing === 'rules')
      return <RulesEditor members={members} rules={data.rules} onSave={pay.saveRules} onBack={() => setEditing(null)} />
    if (part === 'incentive' && editing === 'care')
      return <CareEditor month={month} members={members} kinds={data.care} saving={pay.careSaving} onSave={pay.saveCare} onBack={() => setEditing(null)} />
    if (part === 'incentive')
      return (
        <IncentivePart
          key={month}
          month={month}
          members={members}
          care={data.care}
          lineOf={lineOf}
          onMonth={setMonth}
          onSaveLine={pay.saveLine}
          onOpenRules={() => setEditing('rules')}
          onOpenCare={() => setEditing('care')}
          onDownloadExcel={downloadIncentives}
        />
      )
    if (part === 'cost')
      return (
        <LaborCost
          month={month}
          today={today}
          members={members}
          items={items}
          saved={data.lines}
          monthLines={monthLines}
          months={data.months}
          revenue={pay.revenue}
          onMonth={setMonth}
          onSaveMonth={pay.saveMonth}
        />
      )
    if (part === 'slip')
      return (
        <SlipPart
          month={month}
          hospital={clinic.name}
          members={members}
          items={items}
          lineOf={lineOf}
          overtimeOf={(staffId) => overtime.people[staffId]}
          leavesOf={(staffId) => monthLeaves(data.leaves, staffId, month)}
          remainingOf={(staffId) => {
            const member = members.find((m) => m.id === staffId)
            return member === undefined ? null : remainingIn(member, data.leaves, settings, month)
          }}
          onMonth={setMonth}
        />
      )
    return (
      <MonthPay
        month={month}
        members={members}
        items={items}
        lineOf={lineOf}
        prevOf={prevOf}
        overtime={overtime}
        payMonth={payMonth}
        onMonth={setMonth}
        onSaveLine={pay.saveLine}
        onCopyPrev={copyFromPrev}
        onSaveItems={saveItems}
        readAllLines={pay.allLines}
        onOpenIncentive={() => choose('incentive')}
        onDownloadExcel={downloadExcel}
      />
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div role="group" aria-label="급여 안 메뉴" className={`${SEG_GROUP} self-start print:hidden`}>
        {PAY_PARTS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={part === key}
            className={`${ds.segment.button} ${part === key ? ds.segment.on : ds.segment.off}`}
            onClick={() => choose(key)}
          >
            {PART_LABEL[key]}
          </button>
        ))}
      </div>
      {pay.saveFailed && part !== 'files' && (
        <div className="print:hidden">
          <ErrorCard code="E-STAFF-SAVE-FAILED" />
        </div>
      )}
      {excelFailed === part && editing === null && (
        <div className="print:hidden">
          <ErrorCard code="E-STAFF-EXCEL-FAILED" />
        </div>
      )}
      {body()}
    </div>
  )
}
