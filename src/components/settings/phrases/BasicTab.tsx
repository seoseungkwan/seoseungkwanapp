'use client'

import { Fragment, useId } from 'react'
import { ds } from '@/components/ui/classes'
import { gapOrder, LINE_GAP_LABELS, LINE_GAPS, type PhraseTemplates } from '@/lib/precheck/memo'
import { TemplateField } from './TemplateField'
import { CheckField, errorOf, SelectField, TextField, withTpl, type TabProps } from './fields'

// '기본' 묶음(memo-settings AC-3007.1, 시안 #basic): 메모 모양. 지난 화면의 '메모 모양' 칸 그대로다.
// '줄 나눔' 다음 '빈 줄'(memo-blank-choice REQ-18804), 그 아래 '한 줄 문장 틀'(memo-auto AC-10717.7): 비우면 엔진이 시술마다 줄을 나눈다

type Key = keyof PhraseTemplates

const SHAPE_SELECTS: { key: Key; label: string; options: { value: string; label: string }[] }[] = [
  { key: 'sideStyle', label: '좌우 표기', options: [{ value: 'Rt', label: 'Rt·Lt·both' }, { value: 'upper', label: 'RT·LT·BOTH' }, { value: 'dot', label: 'Rt.·Lt.·Both' }, { value: 'bil', label: 'Rt·Lt·Bil' }, { value: 'ko', label: '우측·좌측·양측' }, { value: 'koShort', label: '우·좌·양' }] },
  { key: 'cartilageSideLang', label: '연골주사 좌우 표기', options: [{ value: 'ko', label: '한글' }, { value: 'en', label: '영어' }] },
  { key: 'levelSep', label: '레벨 이어 쓰기', options: [{ value: 'comma', label: '쉼표' }, { value: 'dash', label: '붙임표' }, { value: 'repeat', label: '글자 반복' }] },
  { key: 'lineJoin', label: '줄 나눔', options: [{ value: 'lines', label: '줄마다 나누기' }, { value: 'oneLine', label: '한 줄로 이어쓰기' }] },
  { key: 'drugWrap', label: '약 모양', options: [{ value: 'paren', label: '괄호' }, { value: 'plain', label: '괄호 없음' }] },
]

/** 보기 메모(지어낸 글, 첫째 모양). 줄 앞 기호는 고치는 중인 값을 쓴다. 엔진과 같은 gapOrder로 모양을 바꾼다 */
const SAMPLE = ['◈Lt L4,5 MBB', '◈Lt L5 PDNB', '', '◈Rt SSNB', '', '◈IA injection of - knee', '', '환자 스케쥴상 다른 날 내원이 어려워 금일 주사시행.']
const sampleOf = (gap: string, mark: string) =>
  gapOrder(SAMPLE, gap, SAMPLE.length - 1)
    .map((at) => (at < 0 ? '' : SAMPLE[at].replace('◈', () => mark)))
    .join('\n')

/** 빈 줄 고르기와 보기(시안 docs/mockups/memo-blank-choice). 처음 값을 고르면 칸을 지운다(앞 판 웹은 모르는 칸을 거절한다, design.md 3절) */
function LineGapField({ draft, errors, onChange }: TabProps) {
  const id = useId()
  const helpId = useId()
  const sampleId = useId()
  const gap = String(draft.TPL.lineGap ?? LINE_GAPS[0])
  const off = draft.TPL.lineJoin === 'oneLine' || String(draft.TPL.sentence ?? '').trim() !== ''
  const error = errorOf(errors, 'TPL.lineGap')
  const pick = (value: string) => {
    const next = withTpl(draft, 'lineGap', value)
    if (value === LINE_GAPS[0]) delete next.TPL.lineGap
    onChange(next)
  }
  return (
    <>
      <div className={ds.field}>
        <label className={ds.label} htmlFor={id}>
          빈 줄
        </label>
        <select id={id} className={ds.input} value={gap} disabled={off} aria-invalid={error ? true : undefined} aria-describedby={helpId} onChange={(event) => pick(event.target.value)}>
          {LINE_GAPS.map((value) => (
            <option key={value} value={value}>
              {LINE_GAP_LABELS[value]}
            </option>
          ))}
        </select>
        {error && <p className={ds.fieldError}>{error}</p>}
        <p id={helpId} className={ds.help}>
          {off ? '줄마다 나누어 쓸 때만 고를 수 있어요.' : '저장하면 다음에 만드는 메모부터 바뀌어요.'}
        </p>
      </div>
      {off ? (
        <div />
      ) : (
        <div role="group" aria-labelledby={sampleId} className="flex min-w-0 flex-col gap-1">
          <span id={sampleId} className={ds.label}>
            이렇게 나와요
          </span>
          <p className="min-h-19 whitespace-pre-wrap rounded-control border border-line bg-canvas px-3 py-2 text-body text-ink">{sampleOf(gap, String(draft.TPL.mark ?? '◈'))}</p>
        </div>
      )}
    </>
  )
}

export function BasicTab({ draft, errors, onChange }: TabProps) {
  const set = (key: Key, value: unknown) => onChange(withTpl(draft, key, value))
  return (
    <div className="flex flex-col gap-3">
      <div className="max-w-80">
        <TextField label="줄 앞 기호" value={String(draft.TPL.mark ?? '')} error={errorOf(errors, 'TPL.mark')} onChange={(value) => set('mark', value)} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {SHAPE_SELECTS.map(({ key, label, options }) => (
          <Fragment key={key}>
            <SelectField label={label} value={String(draft.TPL[key] ?? options[0].value)} options={options} error={errorOf(errors, `TPL.${String(key)}`)} onChange={(value) => set(key, value)} />
            {key === 'lineJoin' ? (
              <>
                <LineGapField draft={draft} errors={errors} onChange={onChange} />
                <div className="flex flex-col gap-1 md:col-span-2">
                  <TemplateField label="한 줄 문장 틀" path="TPL.sentence" value={String(draft.TPL.sentence ?? '')} draft={draft} error={errorOf(errors, 'TPL.sentence')} onChange={(value) => set('sentence', value)} />
                  <p className={ds.help}>(비우면 시술마다 줄을 나눠요 · 예: {'{좌우} {시술목록} 시행함'})</p>
                </div>
              </>
            ) : null}
          </Fragment>
        ))}
        <TextField label="약 양 단위" value={String(draft.TPL.drugUnit ?? '')} error={errorOf(errors, 'TPL.drugUnit')} onChange={(value) => set('drugUnit', value)} />
      </div>
      <CheckField label="양도 쓰기 (비트 처방의 투여량)" checked={draft.TPL.drugQty === true} error={errorOf(errors, 'TPL.drugQty')} onChange={(checked) => set('drugQty', checked)} />
    </div>
  )
}
