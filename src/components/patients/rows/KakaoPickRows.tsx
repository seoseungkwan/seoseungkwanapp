import { TalkPreview, type SaveBody } from '@/components/kakao/TalkPreview'
import { ds } from '@/components/ui/classes'
import { templateValues } from '@/lib/kakao/template'
import type { KakaoPickRow, KakaoPickWhy } from '@/lib/patients/kakaoPick'
import type { KakaoTemplate } from '@/types/kakao'
import { CheckMark } from './FollowupRows'

// 환자 탭 [카톡 보내기] 칸의 환자 줄과 미리 보기(spec kakao-alimtalk AC-11317.1 · 11317.2, 시안 ?s=fu · ?s=picksend). 이름 · 차트번호 · 원장님이 쓴 말은 여기서만 그린다.
// 줄은 props로만 받고 밖으로 내보내지 않는다(고르기는 차트번호만 알린다). 번호는 lib/patients/kakaoPick이 이미 가린 글이다

const HEADS = ['받는 분', '휴대폰', '구분', '문구', '원장님이 쓴 말']
const WHY_CHIP: Record<KakaoPickWhy['kind'], string> = { appt: ds.chip.neutral, made: ds.chip.warning, phone: ds.chip.negative, chart: ds.chip.negative }

// 몸 칸: ds.table.td와 같은 크기 · 여백이고 글자색은 줄(tr)이 정한다(보낼 수 없는 줄은 흐리게)
const CELL = 'h-11 whitespace-nowrap border-b border-line px-3 py-1 first:pl-5 last:pr-5'
const NOTE_CELL = `${CELL} max-w-60 overflow-clip text-ellipsis`

export function KakaoPickRows({
  rows,
  off,
  templateNames,
  onPick,
}: {
  rows: readonly KakaoPickRow[]
  /** 사람이 뺀 분의 차트번호 */
  off: ReadonlySet<string>
  /** 문구 칸 글(주사 예정일 · 진료 예정일) */
  templateNames: Record<KakaoPickRow['template'], string>
  onPick(chart: string, on: boolean): void
}) {
  return (
    <div className={ds.table.wrap}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            <th scope="col" className={ds.table.th}>
              <span className="sr-only">고르기</span>
            </th>
            {HEADS.map((head) => (
              <th key={head} scope="col" className={ds.table.th}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.chart} className={row.why ? 'text-muted' : 'text-ink'}>
              <td className={CELL}>
                <span className={ds.checkboxWrap}>
                  <input
                    type="checkbox"
                    className={ds.checkbox}
                    aria-label={`${row.name} 고르기`}
                    checked={row.why === null && !off.has(row.chart)}
                    disabled={row.why !== null}
                    onChange={(event) => onPick(row.chart, event.target.checked)}
                  />
                  <CheckMark />
                </span>
              </td>
              <td className={CELL}>
                <b className="font-semibold">{row.name}</b>
                <span className="block text-caption text-muted">차트 {row.chart}</span>
              </td>
              <td className={`${CELL} tabular-nums`}>{row.phone || <span className="text-muted">번호 없음</span>}</td>
              <td className={CELL}>{row.kind}</td>
              <td className={CELL}>{row.why ? <span className={WHY_CHIP[row.why.kind]}>{row.why.text}</span> : templateNames[row.template]}</td>
              <td className={NOTE_CELL}>{row.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 오른쪽 미리 보기: 그분께 갈 글(예정일은 시각 없이 날만) */
export function KakaoPickPreview({
  name,
  count = 1,
  day,
  template,
  clinic,
  saveBody,
}: {
  name: string
  /** 같은 글을 받는 분 수. 둘부터 제목 뒤에 적는다 */
  count?: number
  day: string
  template: KakaoTemplate
  clinic: { name: string; tel: string | null }
  saveBody?: SaveBody
}) {
  const values = templateValues({ name, hospital: clinic.name, tel: clinic.tel, day, start: null, kinds: null })
  const title = (
    <>
      {name}님께 갈 카톡{count > 1 && <span className="font-normal text-muted"> (같은 글 {count}명)</span>}
    </>
  )
  return <TalkPreview title={title} clinic={clinic.name} template={template} values={values} saveBody={saveBody} />
}
