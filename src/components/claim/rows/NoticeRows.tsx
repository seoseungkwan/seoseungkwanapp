import { ds } from '@/components/ui/classes'
import type { NoticeRow } from '@/types/sam'

// 통보서에서 깎인 처방 표(specs/sam-check AC-13003.4). 이름은 이 화면에만 보이고 저장하지 않는다. 줄은 props로만 받는다

const NAMES = 3

export function NoticeRows({ rows }: { rows: readonly NoticeRow[] }) {
  return (
    <div className={`${ds.table.wrap} border-t border-line`}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            <th className={ds.table.th}>처방</th>
            <th className={ds.table.th}>처방 이름</th>
            <th className={`${ds.table.th} w-full`}>깎인 까닭</th>
            <th className={ds.table.th}>주상병</th>
            <th className={ds.table.th}>건수</th>
            <th className={ds.table.th}>깎인 금액(원)</th>
            <th className={ds.table.th}>누구</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const names = [...new Set(row.who.map((who) => who.name).filter(Boolean))]
            return (
              <tr key={`${row.code}|${row.reason}|${row.dx3}`} className={ds.table.row}>
                <td className={ds.table.td}>{row.code}</td>
                <td className={ds.table.tdSub}>{row.codeName}</td>
                <td className="min-w-48 border-b border-line px-3 py-2 text-ink-2">{row.reason || '까닭 안 적힘'}</td>
                <td className={ds.table.tdSub}>{row.dx3 || '모름'}</td>
                <td className={ds.table.tdNum}>{row.n}</td>
                <td className={ds.table.tdNum}>{row.amt.toLocaleString('ko-KR')}</td>
                <td className={ds.table.tdSub}>
                  {names.slice(0, NAMES).join(', ')}
                  {names.length > NAMES && ` 외 ${names.length - NAMES}명`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
