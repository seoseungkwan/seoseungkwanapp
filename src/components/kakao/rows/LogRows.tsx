import { ds } from '@/components/ui/classes'
import { isTestText, phoneView, STAGE_LABEL, stateView, whoView, type KakaoPhones } from '@/lib/kakao/view'
import { stampLabel } from '@/lib/kakao/when'
import type { KakaoMsg } from '@/types/kakao'

// 보낸 기록 표(spec kakao-alimtalk AC-11304.1 · AC-11304.3 · AC-11304.4, 시안 ?s=log) [환자 줄 울타리]. 줄은 props로만 받고 차례는 받은 그대로다(새것이 위).
// 시험 번호로 간 줄은 환자 이름 · 번호 대신 '시험 번호 · 내 휴대폰'과 이 PC 도우미가 준 가린 시험 번호를 보인다

const HEADS = ['때', '받는 분', '휴대폰', '문구', '결과', '설명'] as const

/** 받는 분 칸에 보이는 글(찾기도 이 글로 거른다) */
export function logWho(msg: KakaoMsg, phones: KakaoPhones | null): { name: string; sub: string } {
  return isTestText(msg) ? { name: '시험 번호', sub: '내 휴대폰' } : whoView(msg, phones)
}

type Props = {
  rows: readonly KakaoMsg[]
  /** 비트 PC가 아니면 null */
  phones: KakaoPhones | null
  /** 이 PC 도우미의 가린 시험 번호. 모르면(다른 PC) null */
  testMask: string | null
}

export function LogRows({ rows, phones, testMask }: Props) {
  return (
    <div className={ds.table.wrap}>
      <table aria-label="보낸 기록" className={ds.table.table}>
        <thead>
          <tr>
            {HEADS.map((head) => (
              <th key={head} scope="col" className={ds.table.th}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((msg) => {
            const who = logWho(msg, phones)
            const phone = isTestText(msg) ? { text: testMask ?? '—', missing: false } : phoneView(msg, phones)
            const state = stateView(msg)
            return (
              <tr key={msg.id} className={ds.table.row}>
                <td className={ds.table.tdSub}>{stampLabel(msg.doneAt ?? msg.dueAt)}</td>
                <td className={ds.table.td}>
                  <b className="font-semibold">{who.name}</b>
                  {who.sub && <span className="block text-caption text-muted">{who.sub}</span>}
                </td>
                <td className={ds.table.tdSub}>{phone.missing ? <span className="text-negative">{phone.text}</span> : phone.text}</td>
                <td className={ds.table.tdSub}>{STAGE_LABEL[msg.stage]}</td>
                <td className={ds.table.td}>
                  <span className={ds.chip[state.tone]}>{state.label}</span>
                </td>
                <td className={ds.table.tdSub}>{state.note}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
