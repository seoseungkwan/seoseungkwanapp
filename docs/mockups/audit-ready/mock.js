// 실사 대비 시안 그리기. 자료는 모두 지어낸 예시다
const $ = (q) => document.querySelector(q)
const s = new URLSearchParams(location.search).get('s') || 'check'
const won = (n) => n.toLocaleString('ko-KR')
const TABS = ['대시보드', '통계', '청구', '고시·공지', '환자', '수납일지', '예약', '일정', 'MediAi', 'ERP 마감', '수입지출', '공지사항', '컨설팅']
$('#tabs').innerHTML = `<div class="tabs">${TABS.map((t) => `<a href="#" ${t === '청구' ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</div><div class="morewrap"><button class="more" type="button">더보기</button></div>`

const STATES = [['start', '처음'], ['check', '1. 위험한 곳'], ['report', '자진신고서'], ['drug', '2. 주사약 맞추기'], ['docs', '3. 서류 챙기기'], ['notice', '4. 통보 받았을 때(현지조사)'], ['notice-self', '통보 받았을 때(자율점검)'], ['cases', '5. 실사 사례']]
$('#seg').innerHTML = `<span class="cap">화면</span>${STATES.map(([k, t]) => `<a href="?s=${k}" ${k === s ? 'aria-current="true"' : ''}>${t}</a>`).join('')}`

const view = { start: 'check', report: 'check', 'notice-self': 'notice' }[s] || s
const SEG = [['check', '위험한 곳'], ['drug', '주사약 맞추기'], ['docs', '서류 챙기기'], ['notice', '통보 받았을 때'], ['cases', '실사 사례']]
const DESC = {
  check: '실사가 나오기 전에, 지난 청구에서 걸릴 만한 곳을 미리 찾아요. 환자 자료는 이 컴퓨터 안에서만 읽어요.',
  drug: '산 주사약보다 청구한 주사약이 많으면 실사 대상이 되기 쉬워요. 둘을 맞춰 봐요.',
  docs: '실사 때 내야 하는 서류예요. 평소에 어디 있는지 적어 두면 그날 바로 낼 수 있어요.',
  notice: '통보를 받은 날부터 끝날 때까지 할 일을 차례로 알려 드려요.',
  cases: '다른 의원이 실제로 걸린 일이에요. 우리 의원에도 있는지 같이 봐요.',
}
const head = () => `
  <div class="phead"><h1>청구</h1></div>
  <nav class="snav" aria-label="청구 안 메뉴"><a href="#">청구메모</a><a href="#">SAM점검</a><a href="?s=check" aria-current="page" class="mark-new">실사 대비</a></nav>
  <div class="bar"><p>${DESC[view]}</p><div class="segg" role="group" aria-label="실사 대비 안 메뉴">${SEG.map(([k, t]) => `<a href="?s=${k}" ${k === view ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</div></div>`

/* ── 1. 위험한 곳 ── */
const ITEMS = [
  { t: '관절 주사와 관절천자를 같은 날 같은 관절에 청구', n: 14, w: 462000, last: '11월에도 있어요', still: 1 },
  { t: '상처 처치 날 리도카인만 쓰고 신경차단으로 청구', n: 11, w: 318000, last: '11월에도 있어요', still: 1 },
  { t: '정맥주사와 수액줄 주사를 같은 날 같이 청구', n: 9, w: 27000, last: '10월에도 있어요', still: 1 },
  { t: '신경차단 부위 · 좌우 · 약이 차트에 없음', n: 7, w: 241000, last: '11월에도 있어요', still: 1 },
  { t: '진찰 없이 물리치료만 한 날 진찰료 전부 청구', n: 5, w: 55000, last: '7월이 마지막' },
  { t: '약도 배액도 없는데 치료 천자로 청구', n: 3, w: 84000, last: '5월이 마지막' },
]
const ZERO = ['목 · 가로막 · 교감신경 차단 코드를 잘못 고름', '필름값과 영상 저장비를 같이 청구']
const MON = [0, 1, 0, 1, 2, 0, 1, 1, 2, 2, 1, 3]
const MN = ['12월', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월']
const ROWS = [['11월 26일', '90014', '예시환자 1', 33000, ''], ['11월 19일', '90127', '예시환자 2', 33000, 'no'], ['11월 5일', '90033', '예시환자 3', 33000, 'no'], ['10월 22일', '90258', '예시환자 4', 33000, 'ok'], ['9월 24일', '90014', '예시환자 1', 33000, 'no'], ['9월 3일', '90311', '예시환자 5', 33000, ''], ['8월 27일', '90076', '예시환자 6', 33000, '']]
const sumN = ITEMS.reduce((a, b) => a + b.n, 0), sumW = ITEMS.reduce((a, b) => a + b.w, 0)
const period = (btn) => `<div class="bar"><div class="right"><span class="mut">살펴볼 기간</span><div class="segg" role="group" aria-label="살펴볼 기간"><button type="button">최근 6달</button><button type="button" aria-pressed="true">최근 1년</button><button type="button">최근 3년</button></div>${btn ? '<span class="mut">2025년 12월 ~ 2026년 11월 · 진료 14,820건 · 오늘 19:40에 살펴봄</span>' : ''}</div>${btn ? '<button class="btn" type="button">다시 살펴보기</button>' : ''}</div>`

const check = () => `${period(true)}
  <div class="sumline">
    <div class="lead"><b>정부 자율점검에서 걸렸던 항목 7가지 중 6가지가 우리 의원에도 있어요</b><p>이 가운데 4가지는 10월이나 11월에도 나왔어요. 먼저 멈추는 것이 좋아요.</p></div>
    <dl><dt>걸린 진료</dt><dd>${sumN}건</dd></dl><dl><dt>한 달 평균</dt><dd>${Math.round(sumN / 12)}건</dd></dl>
  </div>
  <section class="panel two">
    <div>
      <p class="gh">자율점검에서 걸렸던 항목</p>
      ${ITEMS.map((x, i) => `<button type="button" class="it" aria-pressed="${i === 0}"><b>${x.t}</b><span class="n">${x.n}건</span><span class="s ${x.still ? 'still' : ''}">${x.last}</span></button>`).join('')}
      ${ZERO.map((t) => `<div class="it zero"><b>${t}</b><span class="n">없음</span></div>`).join('')}
      <p class="gh">그 밖의 점검 규칙</p>
      <button type="button" class="it"><b>확인이 필요한 규칙 18가지</b><span class="n">62건</span><span class="s">눌러서 펼치기</span></button>
    </div>
    <div style="display:flex;flex-direction:column">
      <div class="det" style="flex:1">
        <h2>${ITEMS[0].t}</h2>
        <dl class="facts"><dt>고치는 법</dt><dd>같은 관절이면 관절 주사 값을 빼고, 치료 천자와 약값만 청구하세요.</dd><dt>근거</dt><dd>보건복지부 고시 제2020-19호 · 2023년 예방형 자율점검 항목</dd></dl>
        <div class="mon" aria-label="달마다 걸린 수">${MON.map((n, i) => `<div><em>${n || ''}</em><i class="${n ? '' : 'z'}" style="${n ? `height:${n * 16}px` : ''}"></i>${MN[i]}</div>`).join('')}</div>
        <table><thead><tr><th>진료일</th><th>차트번호</th><th>이름</th><th>걸린 내용</th><th class="r">확인 결과</th></tr></thead>
        <tbody>${ROWS.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>관절강내주사 + 관절천자(치료)</td><td class="r"><span class="pick"><button type="button" class="${r[4] === 'ok' ? 'ok' : ''}">문제 없음</button><button type="button" class="${r[4] === 'no' ? 'no' : ''}">잘못 청구</button></span></td></tr>`).join('')}</tbody></table>
        <p style="padding:8px 0 16px"><button class="tbtn" type="button">나머지 7건 더 보기</button></p>
      </div>
      <div class="pf"><p class="mut">'잘못 청구'로 고른 3건</p><div class="right"><button class="btn" type="button">엑셀 받기</button><a class="btn primary" href="?s=report">자진신고서 만들기</a></div></div>
    </div>
  </section>`

const start = () => `${period(false)}
  <section class="panel"><div class="startbox">
    <div><h2 style="font-size:18px;line-height:26px;font-weight:600">아직 살펴본 적이 없어요</h2><p class="mut">비트에서 지난 1년 진료를 한 달씩 읽어요. 읽는 동안 다른 탭을 써도 돼요.</p></div>
    <ol><li>정부 자율점검에서 실제로 걸렸던 항목부터 찾아요.</li><li>걸린 환자를 보고 '문제 없음'인지 '잘못 청구'인지 골라요.</li><li>잘못 청구한 것은 자진신고서로 만들 수 있어요.</li></ol>
    <button class="btn primary" type="button">비트에서 살펴보기</button>
  </div></section>`

const report = () => `<div class="veil"><section class="dlg" role="dialog" aria-label="자진신고서">
  <div><h2>자진신고서 만들기</h2><p class="mut">복지부 지침의 자진신고서 양식에 맞춰 채웠어요. 내용을 보고 고쳐 주세요.</p></div>
  <div><dl class="form">
    <dt>신고 항목</dt><dd>주사료, 처치 및 수술료</dd>
    <dt>신고 기간</dt><dd>2026년 9월 ~ 2026년 11월</dd>
    <dt>잘못 청구한 내용</dt><dd><textarea class="winp" style="height:88px;padding:8px 10px;resize:none">같은 날 같은 관절에 관절천자(치료목적)와 관절강내주사를 함께 청구함. 관절강내주사 3건을 잘못 청구함.</textarea></dd>
    
    <dt>붙임</dt><dd>세부내역 엑셀 1부 (진료일 · 차트번호 · 이름 · 항목 · 걸린 내용 · 빈 금액 칸)</dd>
  </dl></div>
  <div><label style="display:flex;gap:10px"><input type="checkbox" class="ck"><span>공단 · 심평원이 알아내기 전이고, 민원이나 수사 때문에 하는 신고가 아니에요.</span></label>
  <p class="mut" style="margin-top:8px;font-size:13px;line-height:20px">이럴 때 업무정지나 과징금을 면제받을 수 있어요. 잘못 받은 돈은 돌려줘야 하고, 일부러 거짓으로 청구한 것은 면제되지 않아요.</p></div>
  <div class="foot"><span class="mut" style="margin-right:auto">웹앱이 대신 보내지 않아요. 원장님이 확인하고 직접 내세요.</span><a class="btn" href="?s=check">닫기</a><button class="btn primary" type="button">인쇄하고 붙임 받기</button></div>
</section></div>`

/* ── 2. 주사약 맞추기 ── */
const DRUG = [['국소마취제', [['예시 리도카인 1% 앰플', 40, 1200, 1312], ['예시 리도카인 2% 바이알', 10, 300, 288]]], ['스테로이드', [['예시 트리암시놀론 앰플', 20, 600, 611], ['예시 덱사메타손 앰플', 0, 400, 352]]], ['조영제', [['예시 조영제 10mL 바이알', 5, 60, 118]]]]
const BUY = [10, 0, 10, 0, 10, 0, 0, 10, 0, 10, 10, 0], USE = [8, 9, 10, 9, 11, 9, 10, 10, 11, 10, 10, 11]
const drug = () => `
  <div class="band"><div class="t"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 2 1.5 13.5h13L8 2Zm0 4.5v3.2M8 11.6v.1"/></svg><div><p><b>주사약 2가지는 산 것보다 청구한 것이 더 많아요</b></p><p>약을 실제보다 많이 청구한 것으로 의심되면 미리 알리지 않고 실사가 나올 수 있어요.</p></div></div></div>
  <section class="panel">
    <div class="ph"><div><h2>산 약 엑셀</h2><p>심평원 업무포털 › 의약품 입고 조회에서 받은 엑셀이에요. 여러 달을 한 번에 올려도 돼요.</p></div><button class="btn" type="button">엑셀 올리기</button></div>
    <div style="padding:0 20px 16px" class="mch">${MN.map((m, i) => i === 10 ? `<span class="miss">${m} 없음</span>` : `<span>✓ ${m}</span>`).join('')}</div>
  </section>
  <section class="panel pad">
    <div class="ph"><div><h2>산 것과 청구한 것</h2><p>2025년 12월 ~ 2026년 11월 · 10월은 산 약 엑셀이 없어 빠져 있어요.</p></div><button class="btn" type="button">엑셀 받기</button></div>
    <div class="tw"><table><thead><tr><th>주사약</th><th class="r">시작할 때 남은 것</th><th class="r">산 것</th><th class="r">청구한 것</th><th class="r">남아야 할 것</th><th>결과</th></tr></thead><tbody>
    ${DRUG.map(([g, rows]) => `<tr class="grow"><td colspan="6">${g}</td></tr>${rows.map(([n, a, b, c]) => { const d = a + b - c; return `<tr class="${n.includes('조영제') ? 'sel' : ''}"><td><b>${n}</b></td><td class="r"><input class="ninp" value="${a}" aria-label="${n} 시작할 때 남은 것"></td><td class="r">${won(b)}개</td><td class="r">${won(c)}개</td><td class="r ${d < 0 ? 'over' : ''}">${d < 0 ? `${-d}개 모자람` : `${d}개`}</td><td>${d < 0 ? '<span class="chip warning">청구가 더 많음</span>' : '<span class="chip positive">맞음</span>'}</td></tr>` }).join('')}`).join('')}
    </tbody></table></div>
  </section>
  <section class="panel pad">
    <div class="ph"><div><h2>예시 조영제 10mL 바이알, 달마다</h2><p>한 병을 여러 분에게 나눠 쓰고 사람마다 한 병씩 청구하면 이렇게 나와요. 실제로 쓴 양으로 청구했는지 확인하세요.</p></div></div>
    <div class="tw"><table class="mt"><thead><tr><th></th>${MN.map((m) => `<th>${m}</th>`).join('')}<th>합</th></tr></thead><tbody>
      <tr><td>산 것</td>${BUY.map((n, i) => `<td>${i === 10 ? '<span class="mut">없음</span>' : n || '-'}</td>`).join('')}<td><b>50</b></td></tr>
      <tr><td>청구한 것</td>${USE.map((n) => `<td>${n}</td>`).join('')}<td><b>118</b></td></tr></tbody></table></div>
  </section>`

/* ── 3. 서류 챙기기 ── */
const DOC = [
  ['꼭 내야 하는 서류', [
    ['진료기록부 · 엑스레이 사진 · 처방전', '조사 기간', '비트 차트, 영상 프로그램', '12월 10일', 1],
    ['본인부담금 수납대장 · 접수대장', '조사 기간', '비트 › 수납대장 인쇄', '12월 10일', 1],
    ['비급여 항목 · 비급여 받은 기록', '조사 기간', '', '', 0],
    ['약 · 재료 산 서류 (거래명세서, 구입 목록)', '조사 기간 + 그 앞 6달', '재고 탭 입고 사진, 총무과 파일 2번', '12월 3일', 1],
    ['병원 현황 · 직원 현황', '조사 기간 + 그 앞 6달', '심평원 업무포털', '', 0]]],
  ['신고한 것과 실제가 같은지', [
    ['직원 입사 · 퇴사 · 근무 시간', '지금', '직원 탭과 심평원 신고 비교', '12월 3일', 1],
    ['물리치료 · 충격파 · 엑스레이 장비', '지금', '', '', 0]]],
]
const docs = () => `<section class="panel pad">
  <div class="ph"><div><h2>7가지 중 4가지를 챙겼어요</h2><p>앞의 다섯 가지는 복지부가 실사 때 보내는 서류 제출요구서에 적힌 것이에요. 청구 서류는 5년 동안 보관해야 해요.</p></div><button class="btn" type="button">목록 인쇄</button></div>
  <div class="tw"><table><colgroup><col style="width:56px"><col style="width:30%"><col style="width:17%"><col><col style="width:13%"></colgroup><thead><tr><th>챙김</th><th>서류</th><th>언제 것</th><th>있는 곳</th><th>확인한 날</th></tr></thead><tbody>
  ${DOC.map(([g, rows]) => `<tr class="grow"><td colspan="5">${g}</td></tr>${rows.map((r) => `<tr><td><input type="checkbox" class="ck" aria-label="${r[0]} 챙김" ${r[4] ? 'checked' : ''}></td><td><b>${r[0]}</b></td><td>${r[1]}</td><td><input class="winp" value="${r[2]}" placeholder="어디 있는지 적어 두세요" aria-label="${r[0]} 있는 곳"></td><td>${r[3] || '<span class="mut">아직</span>'}</td></tr>`).join('')}`).join('')}
  </tbody></table></div></section>`

/* ── 4. 통보 받았을 때 ── */
const step = (t, p, o = {}) => `<div class="st ${o.done ? 'done' : ''}"><input type="checkbox" class="ck" ${o.done ? 'checked' : ''} aria-label="${t}"><b>${t}</b><p>${p}</p>${o.btn ? `<a class="btn sm" href="?s=${o.to}">${o.btn}</a>` : ''}</div>`
const kind = () => `<div class="segg" role="group" aria-label="받은 통보"><a href="?s=notice" ${s === 'notice' ? 'aria-current="page"' : ''}>현지조사(실사)</a><a href="?s=notice-self" ${s === 'notice-self' ? 'aria-current="page"' : ''}>자율점검</a></div>`
const dont = `<section class="panel dont"><div class="ph"><h2>이것만은 하지 마세요</h2></div><ul>
  <li><div>차트나 장부를 고치거나 지우기<span>잘못 청구한 것보다 더 크게 문제가 돼요.</span></div></li>
  <li><div>조사를 막거나 자리를 피하기<span>업무정지 1년 이내, 1천만 원 이하 벌금을 받을 수 있어요.</span></div></li>
  <li><div>읽지 않고 확인서에 서명하기<span>나중에 처분의 근거가 돼요.</span></div></li></ul></section>`
const notice = () => `<div class="nt"><section class="panel">
  <div class="ph"><h2>어떤 통보를 받으셨나요</h2>${kind()}</div>
  <div class="dates"><label>전화 · 팩스 받은 날<input class="inp" value="2026-12-17"></label><label>조사 시작하는 날<input class="inp" value="2026-12-24"></label><label>조사하는 진료 기간<input class="inp" style="width:200px" value="2026-06 ~ 2026-11"></label><p class="dday">조사까지 7일</p></div>
  <p class="when">오늘</p>
  ${step('팩스로 온 통지서 읽기', '조사 시작일, 뽑힌 까닭, 낼 서류를 확인해요.', { done: 1 })}
  ${step('의료 변호사와 의사협회에 연락하기', '주소록에 적어 둔 곳으로 먼저 전화하세요.', { btn: '주소록 열기', to: 'notice' })}
  ${step('조사하는 기간만 다시 살펴보기', '무엇이 걸릴지 미리 알고 설명을 준비해요. 차트는 고치지 않아요.', { btn: '그 기간 살펴보기', to: 'check' })}
  <p class="when">조사 전날까지</p>
  ${step('서류 다섯 가지 모으기', '약 산 서류와 직원 현황은 조사 기간보다 6달 앞 것까지 필요해요.', { btn: '서류 챙기기', to: 'docs' })}
  ${step('답할 사람 한 명 정하기', '원장님이 못 하시면 대리자를 정할 수 있어요.')}
  <p class="when">조사하는 날 (의원은 보통 1주 안에 끝나요)</p>
  ${step('신분증과 조사명령서 확인하기', '조사 기간과 범위가 통지서와 같은지 봐요.')}
  ${step('낸 서류를 목록으로 적고 사본 남기기', '무엇을 냈는지 우리도 알고 있어야 해요.')}
  ${step('확인서는 끝까지 읽고 서명하기', '사실과 다르면 고쳐 달라고 하고, 마지막 확인서는 한 부 받아 두세요.')}
  <p class="when">조사가 끝난 뒤</p>
  ${step('처분 예고가 오면 기한 안에 의견 내기', '기한은 온 문서에 적혀 있어요. 이의신청과 소송은 변호사와 정하세요.')}
</section><div class="side">${dont}
  <section class="panel"><div class="ph"><h2>알아 두면 좋은 것</h2></div><ul>
  <li><div>입원, 해외 출국, 가족 사망이면 조사를 미뤄 달라고 신청할 수 있어요.</div></li>
  <li><div>조사 과정을 녹음할 수 있어요.<span>복지부에 미리 알리고, 조사 나온 분과 범위를 정해야 해요.</span></div></li>
  <li><div>조사 중에 거짓 청구가 나오면 최대 3년 치까지 늘어날 수 있어요.</div></li></ul></section>
  <p class="ref">근거: 보건복지부 요양기관 현지조사 지침(2026년 10월)</p></div></div>`
const noticeSelf = () => `<div class="nt"><section class="panel">
  <div class="ph"><h2>어떤 통보를 받으셨나요</h2>${kind()}</div>
  <div class="dates"><label>통보서 받은 날<input class="inp" value="2026-12-17"></label><label>점검할 항목<input class="inp" style="width:260px" value="국소마취제 구입 · 청구 불일치"></label><p class="dday">1월 16일까지 내기 (30일)</p></div>
  <p class="when">이번 주</p>
  ${step('통보서에서 항목과 기간 확인하기', '어떤 청구를 언제 것까지 보라는지 적혀 있어요.', { done: 1 })}
  ${step('그 항목만 살펴보기', '통보서의 환자 명단과 우리 결과를 맞춰 봐요.', { btn: '주사약 맞추기', to: 'drug' })}
  <p class="when">내기 전까지</p>
  ${step('맞게 청구한 것은 증거 서류 모으기', '진료기록부, 수납대장, 약 산 서류가 필요해요.', { btn: '서류 챙기기', to: 'docs' })}
  ${step('잘못 청구한 것은 건수와 금액 정리하기', '돌려주는 데 동의한다는 서류를 같이 내요.')}
  ${step('심평원 업무포털로 결과 내기', '날짜를 못 맞추면 30일 안에서 늦춰 달라고 할 수 있어요.')}
  <p class="when">낸 뒤</p>
  ${step('더 내라는 자료가 오면 10일 안에 보내기', '답하지 않으면 실사로 이어질 수 있어요.')}
</section><div class="side">${dont}<p class="ref">근거: 자율점검제 운영 기준(보건복지부 고시), 현지조사 지침(2026년 10월) 붙임</p></div></div>`

/* ── 5. 실사 사례 ── */
const CASES = [
  ['엑스레이', '양쪽 무릎을 한 번에 찍고 두 번으로 청구', '양쪽 무릎을 같이 한 번 찍었는데 오른쪽 · 왼쪽을 따로 찍은 것으로 청구했어요.', '한 번에 양쪽을 찍었으면 한 번으로 청구하세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 39쪽', '우리 의원 3건 보기'],
  ['물리치료', '도수치료만 하고 표층열 · 전기치료도 청구', '허리 환자에게 도수치료만 했는데 표층열과 TENS를 했다고 적고 청구했어요.', '도수치료를 받은 날 같이 청구한 물리치료를 실제로 했는지 보세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 30쪽', ''],
  ['주사약', '조영제 4mL를 쓰고 10mL로 청구', '신경차단 때 조영제를 4mL 썼는데 10mL로 청구했어요.', '한 병을 나눠 썼으면 실제 쓴 양으로 청구하세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 80쪽', '주사약 맞추기'],
  ['진찰료', '진찰 없이 물리치료만 한 날 재진료를 전부 청구', '어깨 환자가 3일 중 2일은 물리치료만 받았는데 재진 진찰료(AA254)를 100% 청구했어요.', '진찰이 없던 날은 AA222로 청구하세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 42쪽', '우리 의원 5건 보기'],
]
const cases = () => `<div class="bar"><div class="segg" role="group" aria-label="사례 묶음">${['모두', '신경차단', '물리치료', '직원과 시설', '엑스레이', '주사약', '진찰료', '소식과 판결'].map((x, i) => `<button type="button" ${i ? '' : 'aria-pressed="true"'}>${x}</button>`).join('')}</div></div>
  <section class="panel pad"><div class="tw"><table><colgroup><col style="width:110px"><col><col style="width:34%"><col style="width:180px"></colgroup><thead><tr><th>묶음</th><th>무슨 일</th><th>우리가 볼 것</th><th>우리 의원</th></tr></thead><tbody>
  ${CASES.map(([g, t, x, c, src, us]) => `<tr><td>${g}</td><td><b>${t}</b><p style="margin-top:4px">${x}</p><p class="mut" style="margin-top:4px;font-size:13px">${src}</p></td><td>${c}</td><td>${us ? `<a class="btn sm" href="?s=${us.startsWith('주사약') ? 'drug' : 'check'}">${us}</a>` : ''}</td></tr>`).join('')}
  </tbody></table></div></section>`

$('#main').innerHTML = head() + { start, check, report: check, drug, docs, notice, 'notice-self': noticeSelf, cases }[s]()
if (s === 'report') $('#dlg').innerHTML = report()
