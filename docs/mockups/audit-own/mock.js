// 실사 대비에 내가 볼 것 · 사례 더하기 시안. 숫자와 환자는 모두 지어낸 예시다
const $ = (q) => document.querySelector(q)
const s = new URLSearchParams(location.search).get('s') || 'check'
const TABS = ['대시보드', '통계', '청구', '고시·공지', '환자', '수납일지', '예약', '일정', 'MediAi', 'ERP 마감', '수입지출', '공지사항', '컨설팅']
$('#tabs').innerHTML = `<div class="tabs">${TABS.map((t) => `<a href="#" ${t === '청구' ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</div><div class="morewrap"><button class="more" type="button">더보기</button></div>`
const STATES = [['check', '1. 위험한 곳'], ['add', '볼 것 더하기'], ['add-many', '볼 것 더하기(횟수)'], ['wait', '막 더했을 때'], ['cases', '2. 실사 사례'], ['case-put', '사례 더하기']]
$('#seg').innerHTML = `<span class="cap">화면</span>${STATES.map(([k, t]) => `<a href="?s=${k}" ${k === s ? 'aria-current="true"' : ''}>${t}</a>`).join('')}`

const onCases = s.startsWith('case')
const SEG = ['위험한 곳', '주사약 맞추기', '서류 챙기기', '통보 받았을 때', '실사 사례']
const head = () => `
  <div class="phead"><h1>청구</h1></div>
  <nav class="snav" aria-label="청구 안 메뉴"><a href="#">청구메모</a><a href="#">SAM점검</a><a href="#" aria-current="page">실사 대비</a></nav>
  <div class="bar"><p>실사가 나오기 전에 위험한 곳을 우리가 먼저 찾아요. 환자 자료는 이 컴퓨터 안에서만 읽어요.</p><div class="segg" role="group" aria-label="실사 대비 안 메뉴">${SEG.map((t, i) => `<a href="?s=${i === 4 ? 'cases' : 'check'}" ${i === (onCases ? 4 : 0) ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</div></div>`

/* 1. 위험한 곳 */
const OWN = [['유발점 주사 날 스트레치 기록 없음', 23, '12월에도 있어요'], ['복합운동치료 한 달 10번 넘음', 4, '10월이 마지막']]
const SELF = [['진찰 없이 물리치료만 한 날 진찰료 전부 청구', 35, '12월에도 있어요'], ['정맥주사와 수액줄 주사를 같은 날 같이 청구', 9, '10월이 마지막']]
const ROWS = [['2026-12-15', '90014', '예시환자 1', ''], ['2026-12-11', '90127', '예시환자 2', 'no'], ['2026-12-10', '90033', '예시환자 3', 'no'], ['2026-12-04', '90258', '예시환자 4', 'ok'], ['2026-11-27', '90311', '예시환자 5', ''], ['2026-11-20', '90076', '예시환자 6', '']]
const MON = [['7월', 3], ['8월', 4], ['9월', 2], ['10월', 5], ['11월', 6], ['12월', 3]]
const item = ([t, n, last], on, wait) => `<button type="button" class="it" aria-pressed="${on}"><b>${t}</b><span class="n">${wait ? '-' : `${n}건`}</span><span class="s ${wait ? 'wait' : last.includes('에도') ? 'still' : ''}">${wait ? '다시 살펴보면 건수가 나와요' : last}</span></button>`
const check = () => `<div class="bar"><div class="right"><span class="mut">살펴볼 기간</span><div class="segg" role="group" aria-label="살펴볼 기간"><button type="button" aria-pressed="true">최근 6달</button><button type="button">최근 1년</button><button type="button">최근 3년</button></div><span class="mut">2026년 7월 ~ 2026년 12월 · 진료 7,410건 · 오늘 09:40에 살펴봄</span></div><button class="btn ${s === 'wait' ? 'primary' : ''}" type="button">다시 살펴보기</button></div>
  <section class="panel two">
    <div>
      <div class="gh ghb mark-new"><span>내가 더한 항목</span><a class="btn sm" href="?s=add">볼 것 더하기</a></div>
      ${s === 'wait' ? item(['조영제 없이 투시 신경차단 청구', 0, ''], true, true) : ''}${OWN.map((x, i) => item(x, i === 0 && s !== 'wait')).join('')}
      <p class="gh">자율점검에서 걸렸던 항목</p>
      ${SELF.map((x) => item(x, false)).join('')}
      <div class="it zero"><b>관절 주사와 관절천자를 같은 날 같은 관절에 청구</b><span class="n">없음</span></div>
      <p class="gh">그 밖의 점검 규칙</p>
      <button type="button" class="it"><b>확인이 필요한 규칙 12가지</b><span class="n">62건</span><span class="s">눌러서 펼치기</span></button>
    </div>
    ${s === 'wait' ? waiting() : detail()}
  </section>`
const titleBar = (t) => `<div class="bar"><h2>${t}</h2><div class="right"><a class="btn sm" href="?s=add">고치기</a><button class="btn sm" type="button">빼기</button></div></div>`
const detail = () => `<div style="display:flex;flex-direction:column">
      <div class="det" style="flex:1">${titleBar(OWN[0][0])}
        <dl class="facts"><dt>찾는 것</dt><dd>근막동통유발점 주사자극치료(MM131)를 청구했는데 차트에 '스트레치'나 '스트레칭'이 없는 날</dd><dt>내 메모</dt><dd>스트레치운동을 안 한 날은 이 처방으로 청구하지 않기.</dd></dl>
        <div class="mon" style="grid-template-columns:repeat(6,64px)" aria-label="달마다 걸린 수">${MON.map(([m, n]) => `<div><em>${n}</em><i style="height:${n * 9}px"></i>${m}</div>`).join('')}</div>
        <table><thead><tr><th>진료일</th><th>차트번호</th><th>이름</th><th>걸린 내용</th><th class="r">확인 결과</th></tr></thead>
        <tbody>${ROWS.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>MM131 · 차트에 '스트레치' 없음</td><td class="r"><span class="pick"><button type="button" class="${r[3] === 'ok' ? 'ok' : ''}">문제 없음</button><button type="button" class="${r[3] === 'no' ? 'no' : ''}">잘못 청구</button></span></td></tr>`).join('')}</tbody></table>
        <p style="padding:8px 0 16px"><button class="tbtn" type="button">17건 더 보기</button></p>
      </div>
      <div class="pf"><p class="mut">'잘못 청구'로 고른 2건</p><div class="right"><button class="btn" type="button">엑셀 받기</button><button class="btn primary" type="button">자진신고서 만들기</button></div></div>
    </div>`
const waiting = () => `<div class="det" style="padding-bottom:24px">${titleBar('조영제 없이 투시 신경차단 청구')}
        <dl class="facts"><dt>찾는 것</dt><dd>척추후근신경절 차단(LA355)을 청구했는데 같은 날 조영제가 없는 날</dd></dl>
        <p class="say" style="margin-top:16px">아직 이 항목으로 살펴보지 않았어요. 위의 [다시 살펴보기]를 누르면 건수와 환자가 나와요.</p></div>`

const box = (title, body, back, ok) => `<div class="veil"><section class="dlg" role="dialog" aria-label="${title}" style="width:720px"><div><h2>${title}</h2></div>${body}<div class="foot"><span class="mut" style="margin-right:auto">우리 의원에만 저장해요.</span><a class="btn" href="?s=${back}">취소</a><a class="btn primary" href="?s=${ok}">더하기</a></div></section></div>`
const KINDS = ['이 처방을 청구한 날 모두', '두 처방을 같은 날 함께 청구', '이 처방은 있는데 다른 처방이 없음', '이 처방은 있는데 상병이 없음', '이 처방은 있는데 차트에 말이 없음', '한 사람에게 한 달에 몇 번 넘음']
const kinds = (on) => `<div class="kinds">${KINDS.map((k, i) => `<label><input type="radio" name="k" ${i === on ? 'checked' : ''}>${k}</label>`).join('')}</div>`
const codes = (list) => `<div><div class="tags">${list.map((c) => `<span><b>${c[0]}</b> ${c[1]}<button type="button" aria-label="${c[1]} 빼기">✕</button></span>`).join('')}</div><input class="inp" placeholder="처방 이름이나 코드로 찾기"></div>`
const add = () => box('볼 것 더하기', `<div class="own">
    <span class="l">무엇을 찾을까요</span>${kinds(4)}
    <span class="l">처방</span>${codes([['MM131', '근막동통유발점 주사자극치료']])}
    <label>차트에 없는 말</label><div><input class="inp" value="스트레치, 스트레칭"><p class="hint">여러 개면 쉼표로 나눠 적어요. 하나라도 차트에 있으면 괜찮은 것으로 봐요.</p></div>
    <label>이름</label><input class="inp" value="유발점 주사 날 스트레치 기록 없음">
    <label>내 메모</label><textarea style="height:60px" placeholder="어떻게 고칠지 적어 두세요. 안 적어도 돼요.">스트레치운동을 안 한 날은 이 처방으로 청구하지 않기.</textarea>
  </div><div><p class="say">근막동통유발점 주사자극치료를 청구했는데 차트에 '스트레치'나 '스트레칭'이 없는 날을 찾아요.</p></div>`, 'check', 'wait')
const addMany = () => box('볼 것 더하기', `<div class="own">
    <span class="l">무엇을 찾을까요</span>${kinds(5)}
    <span class="l">처방</span>${codes([['MM102', '복합운동치료']])}
    <label>한 달에</label><div style="display:flex;align-items:center;gap:8px"><input class="inp num" style="width:80px" value="10"><span>번 넘게</span></div>
    <label>이름</label><input class="inp" value="복합운동치료 한 달 10번 넘음">
    <label>내 메모</label><textarea style="height:60px" placeholder="어떻게 고칠지 적어 두세요. 안 적어도 돼요."></textarea>
  </div><div><p class="say">한 사람에게 한 달에 복합운동치료를 10번 넘게 청구한 것을 찾아요.</p></div>`, 'check', 'wait')

/* 2. 실사 사례 */
const MINE = ['물리치료', '치료사가 쉬는 날에도 물리치료를 청구', '같은 지역 의원에서 물리치료사 휴가 날에 다른 직원이 치료하고 청구했다가 걸렸어요.', '휴가 날 청구된 물리치료가 있는지 근무표와 맞춰 보세요.', '원장 모임에서 들음']
const CASES = [
  ['신경차단', '실제로 하지 않은 신경차단술을 청구', '허리 디스크로 온 환자에게 하지 않은 신경차단술을 했다고 차트에 적고 청구했어요.', '차단한 신경, 좌우, 쓴 약이 차트에 있는지 보세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 29쪽', ''],
  ['물리치료', '도수치료만 하고 표층열 · 전기치료도 청구', '허리 환자에게 도수치료만 했는데 표층열과 TENS를 했다고 적고 청구했어요.', '도수치료를 받은 날 같이 청구한 물리치료를 실제로 했는지 보세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 30쪽', ''],
  ['엑스레이', '양쪽 무릎을 한 번에 찍고 두 번으로 청구', '양쪽 무릎을 같이 한 번 찍었는데 오른쪽 · 왼쪽을 따로 찍은 것으로 청구했어요.', '한 번에 양쪽을 찍었으면 한 번으로 청구하세요.', '심평원 2025년 요양급여 청구 부당사례 모음집 39쪽', '우리 의원 8건 보기'],
]
const GROUPS = ['신경차단', '물리치료', '직원과 시설', '엑스레이', '주사약', '진찰료', '소식과 판결']
const line = ([g, t, x, c, src], last, chip) => `<tr><td>${g}</td><td style="padding-top:12px;padding-bottom:12px"><b>${t}</b>${chip}<p style="margin-top:4px">${x}</p><p class="mut" style="margin-top:4px">${src}</p></td><td>${c}</td><td class="nw">${last}</td></tr>`
const cases = () => `<div class="bar"><div class="segg" role="group" aria-label="사례 묶음">${['모두', '내가 더한 것', ...GROUPS].map((x, i) => `<button type="button" ${i ? '' : 'aria-pressed="true"'} class="${i === 1 ? 'mark-new' : ''}">${x}</button>`).join('')}</div><a class="btn mark-new" href="?s=case-put">사례 더하기</a></div>
  <section class="panel pad"><div class="tw"><table><colgroup><col style="width:110px"><col><col style="width:32%"><col style="width:180px"></colgroup><thead><tr><th>묶음</th><th>무슨 일</th><th>우리가 볼 것</th><th>우리 의원</th></tr></thead><tbody>
  ${line(MINE, '<div class="right" style="flex-wrap:nowrap"><button class="btn sm" type="button">고치기</button><button class="btn sm" type="button">빼기</button></div>', ' <span class="chip accent" style="margin-left:6px">내가 더함</span>')}
  ${CASES.map((c) => line(c, c[5] ? `<button class="btn sm" type="button">${c[5]}</button>` : '', '')).join('')}
  </tbody></table></div></section>`
const casePut = () => box('사례 더하기', `<div class="own">
      <label>묶음</label><div><select class="inp" style="width:200px">${GROUPS.map((g) => `<option ${g === MINE[0] ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
      <label>제목</label><input class="inp" value="${MINE[1]}">
      <label>무슨 일</label><div><textarea style="height:80px">${MINE[2]}</textarea><p class="hint">환자 이름, 주민번호, 전화번호는 적지 마세요.</p></div>
      <label>우리가 볼 것</label><textarea style="height:60px">${MINE[3]}</textarea>
      <label>어디서 봤나</label><input class="inp" value="${MINE[4]}" placeholder="안 적어도 돼요">
  </div>`, 'cases', 'cases')

$('#main').innerHTML = head() + (onCases ? cases() : check())
const dlg = { add, 'add-many': addMany, 'case-put': casePut }[s]
if (dlg) $('#dlg').innerHTML = dlg()
