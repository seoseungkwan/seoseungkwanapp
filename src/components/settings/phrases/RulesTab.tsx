'use client'

import { useId, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { RG_EN, type SiteWord } from '@/lib/precheck/memo'
import { REGIONS, SITE_FALLBACK } from './constants'
import { CheckField, ErrorList, errorOf, errorsUnder, Group, SelectField, TextField, withRule, withTpl, type TabProps } from './fields'

// '표기 규칙' 묶음(memo-settings AC-3007.2, 시안 #rules): 좌우 기본 표기·앞 좌우 적용·켜고 끄기(원본 칸 + memoRules 두 칸)·코드별 좌우·부위 영어 표기 12칸·표기 바꾸기.
// 켜기 칸의 처음 값은 지금 엔진 동작이다(splitCpb·splitSnb·kneeSetSkipIa는 칸이 없으면 켬, memoRules 두 칸은 없으면 끔)
// 켜고 끄기 맨 끝 '레벨 글자를 숫자에 붙여 쓰기'(TPL.levelTight, claim-memo-tune AC-9402.5, 시안 ?s=rules)는 칸이 없으면 끔이고 풀이 글이 없다
// claim-memo-tune AC-9420.12(시안 ?s=sitewords): 'IA·건초내주사 줄에 좌우 넣기' 다음 '건초내주사 부위마다 한 줄로 쓰기'(TPL.tsEach, 칸 없음 = 끔),
// '부위 영어 표기' 다음 '부위로 알아볼 차트 말'(TPL.siteWords) 표. 레벨 글자 칸은 맨 끝 그대로다

const SIDE_MODES = [
  { value: 'quantity', label: '총투여량 1.5 이상만 both' },
  { value: 'chart', label: '차트 Lt/Rt/both 그대로' },
  { value: 'quantityChart', label: '1이면 차트 Lt/Rt, 1.5 이상이면 both' },
]
const SIDE_SPREADS = [
  { value: 'all', label: '뒤 시술 모두에 적용' },
  { value: 'adjacent', label: '바로 옆 시술만' },
]
const SIDE_POLICIES = [
  { value: 'omit', label: '좌우 안 씀' },
  { value: 'quantity', label: '1.5 이상만 both' },
  { value: 'keep', label: '차트 그대로' },
  { value: 'quantityChart', label: '1이면 차트 좌우 · 1.5 이상 both' },
]

const th = 'h-10 whitespace-nowrap border-b border-line px-2 text-left font-medium text-muted first:pl-0 last:pr-0'
const td = 'border-b border-line px-2 py-2 first:pl-0 last:pr-0 text-ink'

function SideByCode({ draft, errors, onChange }: TabProps) {
  const map = draft.TPL.sideByCode ?? {}
  const [code, setCode] = useState('')
  const [policy, setPolicy] = useState('omit')
  const [note, setNote] = useState('')
  const codeId = useId()
  const policyId = useId()
  const set = (next: Record<string, string>) => onChange(withTpl(draft, 'sideByCode', next))
  function add() {
    const key = code.trim().toUpperCase()
    if (!key) return
    if (Object.keys(map).some((existing) => existing.toUpperCase() === key)) {
      setNote('이미 있는 코드예요')
      return
    }
    setNote('')
    setCode('')
    set({ ...map, [key]: policy })
  }
  return (
    <Group title="코드별 좌우">
      {Object.keys(map).length > 0 && (
        <div className={ds.table.wrap}>
          <table aria-label="코드별 좌우" className={ds.table.table}>
            <thead>
              <tr>
                <th className={th}>코드</th>
                <th className={th}>좌우</th>
                <th className={th}>
                  <span className="sr-only">지우기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(map).map(([key, value]) => (
                <tr key={key}>
                  <td className={td}>{key}</td>
                  <td className={td}>
                    <select aria-label={`${key} 좌우`} className={ds.input} value={value} onChange={(event) => set({ ...map, [key]: event.target.value })}>
                      {SIDE_POLICIES.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={td}>
                    <button
                      type="button"
                      className={ds.button.secondarySmall}
                      aria-label={`${key} 지우기`}
                      onClick={() => {
                        const next = { ...map }
                        delete next[key]
                        set(next)
                      }}
                    >
                      지우기
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className={ds.field}>
          <label className={ds.label} htmlFor={codeId}>
            더할 코드
          </label>
          <input id={codeId} className={ds.input} autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} />
        </div>
        <div className={ds.field}>
          <label className={ds.label} htmlFor={policyId}>
            더할 코드의 좌우
          </label>
          <select id={policyId} className={ds.input} value={policy} onChange={(event) => setPolicy(event.target.value)}>
            {SIDE_POLICIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className={ds.button.secondary} onClick={add}>
          + 코드 더하기
        </button>
      </div>
      {note && <p className={ds.fieldError}>{note}</p>}
      <ErrorList errors={errorsUnder(errors, 'TPL.sideByCode')} />
    </Group>
  )
}

const SITE_WORDS_TITLE = '부위로 알아볼 차트 말'
const SITE_WORDS_NOTE = '적은 처방코드의 메모 줄 부위를 찾을 때만 써요. 차트에 이 말이 있으면 그 부위로 보고, 메모에는 부위 이름만 써요. 처방코드는 쉼표로 여럿 적을 수 있어요.'
const tdTop = `${td} align-top`
/** 줄 전체·표 전체 오류(TPL.siteWords·TPL.siteWords.{i})는 표 아래에 */
const SITE_WORDS_WHOLE = /^TPL\.siteWords(?:\.\d+)?$/
/** 처방코드 칸 글 → codes: 쉼표·빈칸으로 나누고 빈 것을 빼 대문자로(빈 칸 → []) */
const codesOf = (text: string) => text.split(/[\s,]+/).filter(Boolean).map((code) => code.toUpperCase())

/** '부위로 알아볼 차트 말' 표(claim-memo-tune AC-9420.12·AC-9420.13, design.md 14-6): 줄마다 처방코드·차트 말·부위·메모에 쓸 글을 그 자리에서 고친다 */
function SiteWords({ draft, errors, onChange }: TabProps) {
  const rows: readonly SiteWord[] = Array.isArray(draft.TPL.siteWords) ? draft.TPL.siteWords : []
  // 처방코드 칸은 고치는 동안 친 글 그대로 보인다(칸 밖으로 나가면 codes를 다시 잇는다). 줄을 지워 차례가 바뀌어도 글이 섞이지 않게 초점이 있는 칸 하나만 든다
  const [typing, setTyping] = useState<{ index: number; text: string } | null>(null)
  function set(next: SiteWord[]) {
    if (next.length > 0) {
      onChange(withTpl(draft, 'siteWords', next))
      return
    }
    const TPL = { ...draft.TPL }
    delete TPL.siteWords // 마지막 줄을 빼면 칸을 없앤다
    onChange({ ...draft, TPL })
  }
  const edit = (index: number, row: SiteWord) => set(rows.map((old, at) => (at === index ? row : old)))
  function withText(row: SiteWord, text: string): SiteWord {
    const next = { ...row }
    if (text === '') delete next.text // 비우면 부위 영어 이름을 쓴다(text 칸 없음)
    else next.text = text
    return next
  }
  const fieldError = (index: number, field: keyof SiteWord) => errorOf(errors, `TPL.siteWords.${index}.${field}`)
  const invalid = (message: string | undefined) => (message ? true : undefined)

  return (
    <Group title={SITE_WORDS_TITLE}>
      <p className={ds.help}>{SITE_WORDS_NOTE}</p>
      {rows.length > 0 && (
        <div className={ds.table.wrap}>
          <table aria-label={SITE_WORDS_TITLE} className={ds.table.table}>
            <thead>
              <tr>
                <th className={th}>처방코드</th>
                <th className={th}>차트 말</th>
                <th className={th}>부위</th>
                <th className={th}>메모에 쓸 글</th>
                <th className={th}>
                  <span className="sr-only">지우기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const n = index + 1
                const errs = { codes: fieldError(index, 'codes'), word: fieldError(index, 'word'), site: fieldError(index, 'site'), text: fieldError(index, 'text') }
                const english = RG_EN[row.site]
                return (
                  <tr key={index}>
                    <td className={tdTop}>
                      <input
                        aria-label={`${n}번째 줄 처방코드`}
                        className={`${ds.input} min-w-30`}
                        autoComplete="off"
                        placeholder="예 KK062"
                        value={typing?.index === index ? typing.text : row.codes.join(', ')}
                        aria-invalid={invalid(errs.codes)}
                        onFocus={() => setTyping({ index, text: row.codes.join(', ') })}
                        onBlur={() => setTyping(null)}
                        onChange={(event) => {
                          setTyping({ index, text: event.target.value })
                          edit(index, { ...row, codes: codesOf(event.target.value) })
                        }}
                      />
                      {errs.codes && <p className={ds.fieldError}>{errs.codes}</p>}
                    </td>
                    <td className={tdTop}>
                      <input
                        aria-label={`${n}번째 줄 차트 말`}
                        className={`${ds.input} min-w-30`}
                        autoComplete="off"
                        placeholder="예 FNB"
                        value={row.word}
                        aria-invalid={invalid(errs.word)}
                        onChange={(event) => edit(index, { ...row, word: event.target.value })}
                      />
                      {errs.word && <p className={ds.fieldError}>{errs.word}</p>}
                    </td>
                    <td className={tdTop}>
                      <select aria-label={`${n}번째 줄 부위`} className={`${ds.input} min-w-30`} value={row.site} aria-invalid={invalid(errs.site)} onChange={(event) => edit(index, { ...row, site: event.target.value })}>
                        <option value="">부위 고르기</option>
                        {REGIONS.map(({ key, ko }) => (
                          <option key={key} value={key}>
                            {`${ko} (${RG_EN[key]})`}
                          </option>
                        ))}
                      </select>
                      {errs.site && <p className={ds.fieldError}>{errs.site}</p>}
                    </td>
                    <td className={tdTop}>
                      <input
                        aria-label={`${n}번째 줄 메모에 쓸 글`}
                        className={`${ds.input} min-w-30`}
                        autoComplete="off"
                        placeholder={english ? `비우면 ${english}` : '비우면 부위 영어 이름'}
                        value={row.text ?? ''}
                        aria-invalid={invalid(errs.text)}
                        onChange={(event) => edit(index, withText(row, event.target.value))}
                      />
                      {errs.text && <p className={ds.fieldError}>{errs.text}</p>}
                    </td>
                    <td className={tdTop}>
                      <button type="button" className={ds.button.secondarySmall} aria-label={`${n}번째 줄 지우기`} onClick={() => set(rows.filter((_, at) => at !== index))}>
                        지우기
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div>
        <button type="button" className={ds.button.secondary} onClick={() => set([...rows, { codes: [], word: '', site: '' }])}>
          + 줄 더하기
        </button>
      </div>
      <ErrorList errors={errors.filter((error) => SITE_WORDS_WHOLE.test(error.path))} />
    </Group>
  )
}

export function RulesTab({ draft, errors, onChange }: TabProps) {
  const T = draft.TPL
  const R = draft.memoRules ?? {}
  const sites = T.siteNames && typeof T.siteNames === 'object' ? T.siteNames : SITE_FALLBACK
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-2">
        <SelectField label="좌우 기본 표기" value={T.sideMode ?? 'quantity'} options={SIDE_MODES} error={errorOf(errors, 'TPL.sideMode')} onChange={(value) => onChange(withTpl(draft, 'sideMode', value))} />
        <SelectField label="앞에 한 번 적힌 좌우" value={T.sideSpread ?? 'all'} options={SIDE_SPREADS} error={errorOf(errors, 'TPL.sideSpread')} onChange={(value) => onChange(withTpl(draft, 'sideSpread', value))} />
      </div>
      <Group title="켜고 끄기">
        <CheckField label="경추 CPB 따로 쓰기" checked={T.splitCpb !== false} error={errorOf(errors, 'TPL.splitCpb')} onChange={(on) => onChange(withTpl(draft, 'splitCpb', on))} />
        <CheckField label="요추 SNB 따로 쓰기" checked={T.splitSnb !== false} error={errorOf(errors, 'TPL.splitSnb')} onChange={(on) => onChange(withTpl(draft, 'splitSnb', on))} />
        <CheckField label="시술 줄 나누기" checked={T.splitEach === true} error={errorOf(errors, 'TPL.splitEach')} onChange={(on) => onChange(withTpl(draft, 'splitEach', on))} />
        <CheckField label="무릎 세트(FNB·SNB + IA)면 IA 줄 생략" checked={T.kneeSetSkipIa !== false} error={errorOf(errors, 'TPL.kneeSetSkipIa')} onChange={(on) => onChange(withTpl(draft, 'kneeSetSkipIa', on))} />
        <CheckField
          label="무릎 세트 날에 트리암·덱사가 있으면 IA 줄 쓰기"
          help="끄면 지금처럼 IA 줄을 생략하고 [약 확인]을 남겨요"
          checked={R.kneeSetIaWithDrug === true}
          error={errorOf(errors, 'memoRules.kneeSetIaWithDrug')}
          onChange={(on) => onChange(withRule(draft, 'kneeSetIaWithDrug', on))}
        />
        <CheckField
          label="IA·건초내주사 줄에 좌우 넣기"
          help={
            <>
              켜면 IA injection of - <b>Rt</b> knee(triam)
            </>
          }
          checked={R.iaSide === true}
          error={errorOf(errors, 'memoRules.iaSide')}
          onChange={(on) => onChange(withRule(draft, 'iaSide', on))}
        />
        <CheckField
          label="건초내주사 부위마다 한 줄로 쓰기"
          help="켜면 건초내주사 부위가 둘 이상일 때 부위마다 한 줄로 써요."
          checked={T.tsEach === true}
          error={errorOf(errors, 'TPL.tsEach')}
          onChange={(on) => onChange(withTpl(draft, 'tsEach', on))}
        />
        <CheckField label="레벨 글자를 숫자에 붙여 쓰기 (L 4,5 → L4,5)" checked={T.levelTight === true} error={errorOf(errors, 'TPL.levelTight')} onChange={(on) => onChange(withTpl(draft, 'levelTight', on))} />
        <ErrorList errors={errors.filter((error) => error.path === 'memoRules' || error.path === 'memoRules.singleOwnerDrug')} />
      </Group>
      <SideByCode draft={draft} errors={errors} onChange={onChange} />
      <Group title="부위 영어 표기">
        <div className="grid gap-3 md:grid-cols-3">
          {REGIONS.map(({ key, ko }) => (
            <TextField
              key={key}
              label={ko}
              value={String(sites[key] ?? '')}
              error={errorOf(errors, `TPL.siteNames.${key}`)}
              onChange={(value) => onChange(withTpl(draft, 'siteNames', { ...SITE_FALLBACK, ...sites, [key]: value }))}
            />
          ))}
        </div>
        <ErrorList errors={errors.filter((error) => error.path === 'TPL.siteNames')} />
      </Group>
      <SiteWords draft={draft} errors={errors} onChange={onChange} />
      <TextField label="표기 바꾸기" hint="(한 줄에 하나: 찾을 표기 > 바꿀 표기)" rows={2} value={String(T.rename ?? '')} error={errorOf(errors, 'TPL.rename')} onChange={(value) => onChange(withTpl(draft, 'rename', value))} />
    </div>
  )
}
