'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { ruleFor, type OwnRule } from '@/lib/precheck/ownDx'
import type { DxPick } from '@/lib/precheck/sam/dxNames'
import type { Basis, DxPickRow, Finding } from '@/types/precheck'
import { copyText } from '../memo/copyMemo'
import { GRADE_LABEL, gradeChip, gradeEdge } from './grade'
import { OwnDxForm, type OwnDxSave, type OwnDxStart } from './OwnDxForm'

// 점검 경고 줄(AC-013.3, 목업 화면 3 '.warn-item'): 등급 칩 · 규칙 제목 → 내용 · 세부 → 근거 한 줄과 [근거 보기]. 줄은 props로만 받는다.
// 넣을 상병(dxPicks, specs/claim-dx-suggest)은 코드 · 이름 · 우리 의원 쓴 수와 [복사]를 줄마다 크게 보인다. 상병은 사람이 비트에 넣는다.
// 있어야 할 상병이 실린 줄(dxNeed)은 이 환자의 상병을 한 번 눌러 그 처방의 필요 상병으로 넣거나(specs/claim-easy AC-15303.1) [다른 상병 고르기]로 고친다(specs/claim-own-dx AC-15204.2). 저장은 own이 한다

/** 처방별 필요 상병 고치기: 병원 규칙 · 이 진료의 지금 상병 · 저장 · 한 번 눌러 넣기 */
export type OwnDxEdit = { rules: readonly OwnRule[]; picks: readonly DxPick[]; onSave: OwnDxSave; onAdd: (need: OwnDxStart, dx: DxPick) => Promise<string | null>; /** 다시 점검하는 중 */ busy?: boolean }

/** 처음 값: 그 상병만 보는 규칙이 있으면 그 규칙, 아니면 기본 기준(있어야 할 상병)을 둔 채 더한 상병(있으면). 등급은 '그 상병만'으로 바꿀 때의 처음 값이다 */
export function ownStart(finding: Finding, rules: readonly OwnRule[]): OwnDxStart | null {
  const need = finding.dxNeed
  if (!need) return null
  const known = need.codes.flatMap((code) => ruleFor(rules, { code, edi: code }) ?? [])
  for (const { code, dx, grade } of known) if (grade) return { codes: [code], name: need.name, dx, grade }
  return {
    codes: [...new Set(need.codes.map((code) => ruleFor(known, { code, edi: code })?.code ?? code))],
    name: need.name,
    base: need.dx,
    dx: [...new Set(known.flatMap((rule) => rule.dx))],
    grade: finding.grade,
    plus: true,
  }
}

const dxText = ({ code, name }: DxPick) => `${code} ${name}`.trim()

/** 넣을 상병 칸(AC-16101.3 · AC-16101.4): 줄마다 코드 · 이름 · 우리 의원 쓴 수 · [복사] */
function DxPicks({ picks }: { picks: readonly DxPickRow[] }) {
  const [copied, setCopied] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  // 복사는 청구 화면의 한 곳(memo/copyMemo.ts)으로만 한다(AC-3107.3)
  const copy = async (code: string) => {
    const done = await copyText(code)
    setCopied(done ? code : null)
    setFailed(!done)
  }
  return (
    <div role="group" aria-label="넣을 상병" className="mt-1 flex flex-col gap-2 rounded-control border border-accent bg-accent-soft px-3 py-3">
      <p className="text-body font-semibold text-ink">
        넣을 상병 <span className="text-small font-normal text-ink-2">우리 의원이 이 처방에 많이 쓴 차례예요</span>
      </p>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {picks.map((pick) => (
          <li key={pick.code} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control bg-surface px-3 py-2">
            <b className="min-w-16 font-semibold text-subtitle text-ink">{pick.code}</b>
            {/* 칸이 좁으면(1024) 쓴 수와 [복사]가 다음 줄로 내려간다: 이름 위에 겹치지 않게 */}
            <span className="min-w-32 flex-1 text-subtitle text-ink">
              {pick.name}
              {pick.more && <span className="text-small text-muted"> · 세부 코드로 넣으세요</span>}
            </span>
            <span className="text-small text-ink-2">{pick.n > 0 ? `우리 의원 ${pick.n}번` : '기준 상병'}</span>
            <button type="button" className={`${ds.button.secondarySmall} shrink-0`} aria-label={`${pick.code} ${copied === pick.code ? '복사됨' : '복사'}`} onClick={() => void copy(pick.code)}>
              {copied === pick.code ? '복사됨' : '복사'}
            </button>
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className={ds.fieldError}>
          복사하지 못했어요. 코드를 직접 적어 주세요.
        </p>
      )}
      <p className={ds.help}>환자에게 실제로 있는 상병만 넣으세요. 청구메모 화면의 [넣을 상병]에서 고르면 함께 들어가요.</p>
    </div>
  )
}

/** 시안 2의 상자: 이 환자의 상병마다 단추 하나 */
function OwnDxAsk({ start, own, onMore }: { start: OwnDxStart; own: OwnDxEdit; onMore(): void }) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = start.name || start.codes.join(' · ')
  const add = async (dx: DxPick) => {
    if (adding) return
    setAdding(true)
    setError(await own.onAdd(start, dx))
    setAdding(false)
  }
  return (
    <div role="group" aria-label={`${name} 필요 상병`} className="mt-1 flex flex-col gap-2 rounded-control border border-line bg-canvas px-3 py-3">
      <p className="text-body text-ink-2">
        {own.picks.length > 0 ? (
          <>
            이 환자의 상병을 <b className="font-semibold text-ink">{name}</b>에 맞는 상병으로 넣을까요?
          </>
        ) : (
          <>
            이 환자에게 상병이 없어요. <b className="font-semibold text-ink">{name}</b>에 맞는 상병을 고를 수 있어요.
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {own.picks.map((dx) => (
          // 상병이 하나면 바로 누를 것이 분명하다. 여럿이면 어느 것이 맞는지 앱이 고르지 않는다
          <button key={dx.code} type="button" className={own.picks.length === 1 ? ds.button.primarySmall : ds.button.secondarySmall} disabled={adding || own.busy} onClick={() => void add(dx)}>
            + {dxText(dx)}
          </button>
        ))}
        <button type="button" className={ds.button.secondarySmall} disabled={adding} onClick={onMore}>
          다른 상병 고르기
        </button>
      </div>
      {error && (
        <p role="alert" className={ds.fieldError}>
          {error}
        </p>
      )}
      <p className={ds.help}>우리 의원 점검에서만 통과해요. 심사 기준이 바뀌는 것은 아니에요.</p>
    </div>
  )
}

// ds.textButton은 body 글자라 caption 줄에 맞춘 작은 글자 단추를 따로 둔다(같은 속성 클래스를 겹치지 않는다)
const smallLink = `inline-flex cursor-pointer items-center rounded-control text-caption font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing} max-md:min-h-11`

const basisLine = (basis: Basis) => `${basis.doc} · ${basis.number}${basis.effective ? ` (${basis.effective})` : ''}`
const isWebLink = (url: string | undefined): url is string => url !== undefined && /^https?:\/\//.test(url)

type HideRule = (ruleId: string) => void

/** 고칠 환자(specs/claim-morning AC-20702.4)의 칩 글: 있어야 할 상병이 없어 걸렸으면 '상병 없음', 아니면 '확인 필요' */
export const fixLabel = (finding: Finding) => (finding.dxNeed ? '상병 없음' : GRADE_LABEL.확인필요)

function FindingRow({ finding, title, fix, onHide, own }: { finding: Finding; title: string; fix?: boolean; onHide?: HideRule; own?: OwnDxEdit }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [first, ...rest] = finding.basis
  const start = own ? ownStart(finding, own.rules) : null
  return (
    <li className={`flex flex-col gap-1 border-l-2 pl-3 ${gradeEdge(fix ? '확인필요' : finding.grade)}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={gradeChip(fix ? '확인필요' : finding.grade)}>{fix ? fixLabel(finding) : GRADE_LABEL[finding.grade]}</span>
        <span className="min-w-0 flex-1 text-subtitle font-semibold text-ink">{title}</span>
        {onHide && (
          <button type="button" className={`${ds.button.secondarySmall} shrink-0`} aria-label={`${title} 안 보기`} onClick={() => onHide(finding.ruleId)}>
            이 규칙 안 보기
          </button>
        )}
      </div>
      <p className="text-body text-ink-2">{finding.message}</p>
      {finding.detail && <p className="text-small text-muted">{finding.detail}</p>}
      {finding.dxPicks && finding.dxPicks.length > 0 && <DxPicks picks={finding.dxPicks} />}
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
        <OwnDxAsk start={start} own={own} onMore={() => setEditing(true)} />
      )}
      {own && start && editing && (
        <OwnDxForm
          start={start}
          saveLabel="저장하고 다시 점검"
          onCancel={() => setEditing(false)}
          onSave={async (rules) => {
            const error = await own.onSave(rules)
            if (error === null) setEditing(false)
            return error
          }}
        />
      )}
    </li>
  )
}

/** fix = 고칠 환자의 '고칠 것' 줄: 등급 대신 왜 고칠지를 빨간 칩으로 보인다 */
export function FindingRows({ findings, titles, fix, onHide, own }: { findings: readonly Finding[]; titles: ReadonlyMap<string, string>; fix?: boolean; onHide?: HideRule; own?: OwnDxEdit }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {findings.map((finding, index) => (
        // 같은 규칙이 같은 글로 두 번 걸릴 수 있어 차례를 함께 쓴다. 고른 진료가 바뀌면 부모가 key로 새로 그린다
        <FindingRow key={`${index}|${finding.ruleId}`} finding={finding} title={titles.get(finding.ruleId) ?? finding.ruleId} fix={fix} onHide={onHide} own={own} />
      ))}
    </ul>
  )
}
