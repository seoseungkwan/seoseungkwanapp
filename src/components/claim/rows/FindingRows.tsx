'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { OwnRule } from '@/lib/precheck/ownDx'
import type { Basis, Finding } from '@/types/precheck'
import { GRADE_LABEL, gradeChip, gradeEdge } from './grade'
import { OwnDxForm, type OwnDxSave, type OwnDxStart } from './OwnDxForm'

// 점검 경고 줄(AC-013.3, 목업 화면 3 '.warn-item'): 등급 칩 · 규칙 제목 → 내용 · 세부 → 근거 한 줄과 [근거 보기]. 줄은 props로만 받는다.
// 있어야 할 상병이 실린 줄(dxNeed)은 [필요 상병 추가]로 그 처방의 처방별 필요 상병을 적는다(specs/claim-own-dx AC-15204.2). 저장은 own.onSave가 한다

/** 처방별 필요 상병 고치기: 병원 규칙 · 이 진료의 지금 상병 코드 · 저장 */
export type OwnDxEdit = { rules: readonly OwnRule[]; picks: readonly string[]; onSave: OwnDxSave }

/** 처음 값: 그 처방에 규칙이 있으면 그 규칙, 없으면 걸린 처방 · 있어야 할 상병 · 이 줄의 등급 */
export function ownStart(finding: Finding, rules: readonly OwnRule[]): OwnDxStart | null {
  const need = finding.dxNeed
  if (!need) return null
  const rule = rules.find((item) => need.codes.includes(item.code))
  return rule ? { code: rule.code, dx: rule.dx, grade: rule.grade, was: rule.code } : { code: need.codes[0] ?? '', dx: need.dx, grade: finding.grade }
}

// ds.textButton은 body 글자라 caption 줄에 맞춘 작은 글자 단추를 따로 둔다(같은 속성 클래스를 겹치지 않는다)
const smallLink = `inline-flex cursor-pointer items-center rounded-control text-caption font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing} max-md:min-h-11`

const basisLine = (basis: Basis) => `${basis.doc} · ${basis.number}${basis.effective ? ` (${basis.effective})` : ''}`
const isWebLink = (url: string | undefined): url is string => url !== undefined && /^https?:\/\//.test(url)

function FindingRow({ finding, title, own }: { finding: Finding; title: string; own?: OwnDxEdit }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [first, ...rest] = finding.basis
  const start = own ? ownStart(finding, own.rules) : null
  return (
    <li className={`flex flex-col gap-1 border-l-2 pl-3 ${gradeEdge(finding.grade)}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={gradeChip(finding.grade)}>{GRADE_LABEL[finding.grade]}</span>
        <span className="text-small font-semibold text-ink">{title}</span>
      </div>
      <p className="text-small text-ink-2">{finding.message}</p>
      {finding.detail && <p className="text-caption text-muted">{finding.detail}</p>}
      {first && (
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted">
          <span>
            근거: {first.number}
            {rest.length > 0 && ` 외 ${rest.length}건`}
          </span>
          <button type="button" className={smallLink} aria-expanded={open} onClick={() => setOpen(!open)}>
            근거 보기
          </button>
        </div>
      )}
      {open && (
        <ul className="flex flex-col gap-1 rounded-control bg-canvas px-3 py-2 text-caption text-ink-2">
          {finding.basis.map((basis) => (
            <li key={`${basis.doc}|${basis.number}`} className="flex flex-wrap items-center gap-2">
              <span>{basisLine(basis)}</span>
              {isWebLink(basis.url) && (
                <a href={basis.url} target="_blank" rel="noreferrer noopener" className={smallLink}>
                  원문 열기
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {own && start && !editing && (
        <div>
          <button type="button" className={ds.button.secondarySmall} onClick={() => setEditing(true)}>
            {start.was ? '필요 상병 고치기' : '필요 상병 추가'}
          </button>
        </div>
      )}
      {own && start && editing && (
        <OwnDxForm
          start={start}
          picks={own.picks}
          saveLabel="저장하고 다시 점검"
          onCancel={() => setEditing(false)}
          onSave={async (rule, was) => {
            const error = await own.onSave(rule, was)
            if (error === null) setEditing(false)
            return error
          }}
        />
      )}
    </li>
  )
}

export function FindingRows({ findings, titles, own }: { findings: readonly Finding[]; titles: ReadonlyMap<string, string>; own?: OwnDxEdit }) {
  return (
    <ul className="flex flex-col gap-2">
      {findings.map((finding, index) => (
        // 같은 규칙이 같은 글로 두 번 걸릴 수 있어 차례를 함께 쓴다. 고른 진료가 바뀌면 부모가 key로 새로 그린다
        <FindingRow key={`${index}|${finding.ruleId}`} finding={finding} title={titles.get(finding.ruleId) ?? finding.ruleId} own={own} />
      ))}
    </ul>
  )
}
