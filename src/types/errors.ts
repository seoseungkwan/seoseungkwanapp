export type ErrorCode =
  | 'E-PARSE-COLUMN' | 'E-PARSE-ROW' | 'E-PARSE-EMPTY' | 'E-PARSE-TOO-BIG'
  | 'E-PARSE-RRN' | 'E-PARSE-UNREADABLE' | 'E-ANALYZE-TIMEOUT' | 'E-ANALYZE-FAILED'
  | 'E-AUTH-CALLBACK' | 'E-AUTH-START' | 'E-SIGNUP-FAILED' | 'E-ADMIN-FAILED' | 'E-ADMIN-ROLE' | 'E-PAGE-FAILED'
  // 가입 승인 목록의 의원 숨기기 · 삭제 · 남은 파일(spec clinic-remove)
  | 'E-ADMIN-HIDE' | 'E-ADMIN-DELETE' | 'E-ADMIN-FILES'
  // 청구 사전점검 연결(확장·도우미·통로, spec precheck design.md 4-5)
  | 'E-EXT-MISSING' | 'E-HELPER-MISSING' | 'E-HELPER-OLD' | 'E-EXT-OLD' | 'E-BRIDGE-BUSY'
  | 'E-BRIDGE-DISCONNECTED' | 'E-BRIDGE-REJECTED' | 'E-BRIDGE-BAD-REPLY' | 'E-HELPER-BAD-MESSAGE' | 'E-HELPER-UNKNOWN-COMMAND'
  // 비트 접속·등록(bit.check 단계와 등록 단계, 설치·연결 확인 화면 TASK-6)
  | 'E-BIT-NOT-FOUND' | 'E-BIT-DB-FAILED' | 'E-BIT-READ-FAILED' | 'E-BIT-NOT-REGISTERED' | 'E-BIT-HOSPITAL-MISMATCH'
  | 'E-STORE-FAILED' | 'E-STORE-BROKEN'
  // 청구 메모 학습·도우미가 일하는 중 멈춤(spec claim-learn design.md 14절)
  | 'E-HELPER-STOPPED' | 'E-LEARN-PERSONAL' | 'E-LEARN-SAVE'
  // 처음 등록이 막힌 곳(spec precheck AC-005.13·AC-005.14, TASK-43)
  | 'E-BIT-REG-NONE' | 'E-BIT-REG-MANY' | 'E-BIT-REG-PLACE'
  // 매출 탭 저장(spec revenue design.md 8절)
  | 'E-REVENUE-SAVE-FAILED'
  // 치료 묶음 저장·읽기(spec revenue design.md 8-2절)
  | 'E-REVENUE-GROUP-SAVE-FAILED' | 'E-REVENUE-GROUP-LOAD-FAILED'
  // 통계 도우미 자료(stats.rows, spec stats)
  | 'E-STATS-HISTORY' | 'E-STATS-TOO-BIG' | 'E-STATS-CHANGED'
  // 통계 숫자 저장·읽기(lib/storage/stats.ts, spec stats)
  | 'E-STATS-SAVE-FAILED' | 'E-STATS-READ-FAILED'
  // 통계 탭에서 고른 처방 저장·읽기(lib/storage/rxPicks.ts, spec rx-picker)
  | 'E-STATS-PICK-READ-FAILED' | 'E-STATS-PICK-SAVE-FAILED'
  // 통계 처방별 추세 묶음 읽기·저장(lib/storage/statsRxGroups.ts, spec treatment-trend)
  | 'E-STATS-GROUP-READ-FAILED' | 'E-STATS-GROUP-SAVE-FAILED'
  // 통계 요약 '이번 달 목표' 저장(components/stats/sections/GoalSection.tsx, spec stats-insights AC-6102.5)
  | 'E-STATS-GOAL-SAVE-FAILED'
  // 통계 '원장님별 진료' 만든 줄 읽기·저장(lib/storage/doctorLines.ts, spec room-rx AC-9904.4)
  | 'E-STATS-LINE-READ-FAILED' | 'E-STATS-LINE-SAVE-FAILED'
  // 통계 '환자가 머문 시간' 고른 처방 코드 읽기·저장(lib/storage/stayCodes.ts, spec new-stay AC-10904.4)
  | 'E-STATS-STAY-READ-FAILED' | 'E-STATS-STAY-SAVE-FAILED'
  // 관리자 보는 의원 카드에서 저장할 주사 묶음 바꾸기(lib/storage/injGroup.ts, spec inj-group AC-8302.5)
  | 'E-INJ-GROUP-SAVE-FAILED'
  // 점검 표 불러오기(Worker의 import(), TASK-7)
  | 'E-RULES-LOAD-FAILED'
  // 한 달 자료(claim.month): 도우미가 비트 통계 화면 표를 꺼내지 못함 · Worker가 조각·모양이 다 맞지 않아 멈춤(TASK-9)
  | 'E-BIT-EXPORT-FAILED' | 'E-CLAIM-PARTIAL'
  // 청구 설정 표를 읽거나 쓰지 못함(TASK-12)
  | 'E-SETTINGS-FAILED'
  // 병원 문구 설정이 없거나 틀려 메모를 만들지 않음(TASK-14)
  | 'E-MEMO-NO-SETTINGS'
  // 입력 건수를 서버에 올리거나 읽지 못함(TASK-19)
  | 'E-COUNTS-FAILED'
  // 날짜별 완료 표시를 저장·되돌리지 못함(lib/storage/claimDayCloses.ts, spec claim-day-done)
  | 'E-DAYCLOSE-FAILED'
  // 비트 입력이 멈춘 번호(도우미 끝 JSON의 code, AC-018.21): 입력 멈춤 · 저장 안 한 처방 창 · 비트 화면 칸이 달라짐
  // E-BIT-OPEN: 도우미가 비트를 켜거나 내원내역을 열지 못함(specs/bit-open AC-19601.4)
  | 'E-INPUT-STOPPED' | 'E-BIT-UNSAVED-RX' | 'E-BIT-UI-CHANGED' | 'E-BIT-OPEN'
  // AI 리포트(spec ai-report design.md '오류 문구')
  | 'E-AI-BUSY' | 'E-AI-LIMIT' | 'E-AI-FAILED' | 'E-AI-NO-DATA'
  // 저장한 AI 리포트 읽기(spec ai-report-screen REQ-701). POST가 쓰지 않아 AiErrorCode에는 없다
  | 'E-AI-READ'
  // 업무일지(specs/worklog)
  | 'E-WORKLOG-SAVE-FAILED' | 'E-WORKLOG-LOAD-FAILED' | 'E-WORKLOG-NOTE-PRIVATE'
  // 환자 탭(spec patients REQ-609). 이 명세는 E-PATIENTS-*만 더한다(규칙 C3)
  | 'E-PATIENTS-TEMPLATES-READ' | 'E-PATIENTS-TEMPLATES-SAVE' | 'E-PATIENTS-COUNTS-READ' | 'E-PATIENTS-COUNTS-SAVE' | 'E-PATIENTS-SOURCE'
  // 환자 탭 엑셀로 받기 · 리비짓 캘린더용 엑셀(specs/patients-excel design.md 3-4): 리비짓 설정 읽기 · 저장 · 엑셀 파일 만들기 실패
  | 'E-PATIENTS-SETTINGS-READ' | 'E-PATIENTS-SETTINGS-SAVE' | 'E-PATIENTS-EXCEL'
  // 비트 대시보드(spec bit-dashboard)
  | 'E-BIT-DATA-UNSURE' | 'E-BIT-IN-USE'
  // 서식 탭 휴진 안내(spec forms design.md 11절)
  | 'E-FORMS-PRIVATE' | 'E-FORMS-NO-DATE' | 'E-FORMS-SAVE-FAILED' | 'E-FORMS-READ-FAILED' | 'E-FORMS-IMAGE-FAILED'
  // 휴진 안내 AI 배경(specs/forms-themes design.md 12절): 하루 한도 · OpenAI 한도 · 만들기 실패 · 내 배경 저장·읽기 실패
  | 'E-FORMS-BG-LIMIT' | 'E-FORMS-BG-QUOTA' | 'E-FORMS-BG-FAILED' | 'E-FORMS-BG-STORE-FAILED'
  // 도우미·확장 설치 파일 받기(specs/helper-download design.md '오류'): 목록 읽기 · 받기 실패. 올리기 번호 넷은 자료실이 대신한다(specs/library AC-8109.4)
  | 'E-INSTALL-READ-FAILED' | 'E-INSTALL-DOWNLOAD-FAILED'
  // 설정 '데스크 계정' 칸(specs/desk-feedback design.md '③ 설정 데스크 계정 칸'): 목록 읽기 · 더하기·빼기 실패 · 메일 모양 · 병원 계정 메일 · 이미 데스크 메일 · 5개
  | 'E-DESK-READ-FAILED' | 'E-DESK-SAVE-FAILED' | 'E-DESK-EMAIL-BAD' | 'E-DESK-EMAIL-TAKEN' | 'E-DESK-EMAIL-USED' | 'E-DESK-LIMIT'
  // 설정 '병원 정보' 칸(specs/clinic-profile design.md 3절): 읽기 · 저장 · 로고 올리기 실패
  | 'E-CLINIC-READ-FAILED' | 'E-CLINIC-SAVE-FAILED' | 'E-CLINIC-LOGO-FAILED'
  // 직원 탭(spec staff AC-7610.1). 목록은 types/staff.ts STAFF_ERROR_CODES와 같다
  | 'E-STAFF-READ-FAILED' | 'E-STAFF-SAVE-FAILED' | 'E-STAFF-FILE-FAILED' | 'E-STAFF-EXCEL-FAILED' | 'E-STAFF-IMAGE-FAILED'
  // 처음 질문 저장 실패(specs/clinic-profile AC-6614.8)
  | 'E-FIRST-RUN-SAVE-FAILED'
  // 고시·공지 탭(specs/notices requirements 기본값 12·20): 목록·글 읽기 실패 · 별표·메모·규칙 확인 저장 실패 · 내 낱말 저장 실패
  | 'E-NOTICE-READ' | 'E-NOTICE-SAVE' | 'E-NOTICE-WORDS'
  // 점검 규칙 저절로 바꾸기(specs/rule-auto requirements 기본값 13): 글 화면 [되돌리기]·[다시 적용] 저장 실패
  | 'E-RULE-AUTO-SAVE'
  // 재고 탭(specs/inventory design.md 4절): 읽기 · 저장 · 이름 겹침 · 물품 있는 분류 · 세기 날짜 · 사진 · 명세서 줄 없음 · 엑셀 개인정보 모양 · 이름 칸 없음 · 엑셀 읽기 · 물품 지우기(specs/inv-item-delete)
  | 'E-INV-READ-FAILED' | 'E-INV-SAVE-FAILED' | 'E-INV-DUPLICATE' | 'E-INV-IN-USE' | 'E-INV-COUNT-DATE'
  | 'E-INV-PHOTO' | 'E-INV-NO-LINES' | 'E-INV-PRIVATE' | 'E-INV-NO-NAME' | 'E-INV-EXCEL' | 'E-INV-DELETE-FAILED'
  // 주소록(specs/contacts design.md '오류 번호'): 읽기 · 저장·지우기 · [넣기] 실패 · 올린 엑셀이 양식 아님 · xlsx 아님 · 비밀번호 걸림 · 적힌 줄 없음 · 너무 큼
  | 'E-CONTACTS-READ-FAILED' | 'E-CONTACTS-SAVE-FAILED' | 'E-CONTACTS-IMPORT-FAILED'
  | 'E-CONTACTS-FILE-FORM' | 'E-CONTACTS-FILE-NOT-XLSX' | 'E-CONTACTS-FILE-LOCKED' | 'E-CONTACTS-FILE-EMPTY' | 'E-CONTACTS-FILE-BIG'
  // 입지 분석(specs/location design.md 15절): 읽기 · 저장 · 바깥 자료 · 지도 · 사진 올리기 실패
  | 'E-LOC-READ-FAILED' | 'E-LOC-SAVE-FAILED' | 'E-LOC-SOURCE' | 'E-LOC-MAP' | 'E-LOC-PHOTO'
  // 다른 의원 보기·의원 비교(specs/admin-view design.md '화면 글자' 오류 표): 보기 시작 · 본 기록 읽기 · 지역 바꾸기 · 비교 숫자 읽기 · 보는 중 저장
  | 'E-VIEW-START' | 'E-VIEW-LOG' | 'E-REGION-SAVE' | 'E-COMPARE-READ' | 'E-VIEW-READONLY'
  // 저절로 올리기(specs/admin-view design.md '화면 글자' 2차 오류 셋): 채울 기간 바꾸기 · 올리기 실패(번호 없는 오류) · 다른 의원 비트 PC
  | 'E-AUTO-MONTHS' | 'E-AUTO-UPLOAD' | 'E-AUTO-OTHER-BIT'
  // 자료실(specs/library requirements.md '시안에 없어 이 명세가 정한 글'): 목록 읽기 · 크기 · 파일 이름 길이 · 같은 이름 · 올리기 · 받기 · 지우기 실패
  | 'E-LIBRARY-READ-FAILED' | 'E-LIBRARY-FILE-SIZE' | 'E-LIBRARY-FILE-NAME' | 'E-LIBRARY-FILE-EXISTS'
  | 'E-LIBRARY-UPLOAD-FAILED' | 'E-LIBRARY-DOWNLOAD-FAILED' | 'E-LIBRARY-DELETE-FAILED'
  // 예약 구글 캘린더(specs/google-link design.md 14절): 닿지 못함 · 비밀 글자 틀림 · 캘린더 없음 · 한도 · 로그인 화면 · 옛 판 · 서비스 꺼짐 · 주소 모양 · 비밀 글자 자리 그대로
  | 'E-GCAL-REACH' | 'E-GCAL-KEY' | 'E-GCAL-GONE' | 'E-GCAL-LIMIT' | 'E-GCAL-LOGIN'
  | 'E-GCAL-OLD' | 'E-GCAL-SERVICE' | 'E-GCAL-URL' | 'E-GCAL-NOKEY'
  // 수납일지 구글 시트(specs/google-link design.md 9-3): 도우미가 주는 번호 + 웹이 정하는 E-GSHEET-EXT
  | 'E-GSHEET-NET' | 'E-GSHEET-TIMEOUT' | 'E-GSHEET-CUT' | 'E-GSHEET-DENIED' | 'E-GSHEET-URL' | 'E-GSHEET-SERVER'
  | 'E-GSHEET-LOGIN' | 'E-GSHEET-NOKEY' | 'E-GSHEET-KEY' | 'E-GSHEET-BUSY' | 'E-GSHEET-TEMPLATE' | 'E-GSHEET-FOLDER'
  | 'E-GSHEET-DAY' | 'E-GSHEET-LAYOUT' | 'E-GSHEET-SHAPE' | 'E-GSHEET-EXT' | 'E-GSHEET-DECLINED' | 'E-GSHEET-SECRET'
  | 'E-GSHEET-NOURL' | 'E-GSHEET-NOTEMPLATE' | 'E-GSHEET-OLD' | 'E-GSHEET-FAILED'
  // 의사랑 엑셀 올리기(specs/uisarang-upload requirements.md '오류 번호'): 파일 받지 않음 열둘(types/uisarang.ts UisRefuseCode) + 100개 넘음 · 저장 · 읽기
  | 'E-UIS-KIND' | 'E-UIS-PERIOD' | 'E-UIS-ONE-DAY' | 'E-UIS-DATE' | 'E-UIS-FUTURE' | 'E-UIS-FILTER'
  | 'E-UIS-COLUMN' | 'E-UIS-ROW' | 'E-UIS-TOTAL' | 'E-UIS-TWICE' | 'E-UIS-TOO-MANY' | 'E-UIS-TOO-BIG'
  | 'E-UIS-UNREADABLE' | 'E-UIS-SAVE-FAILED' | 'E-UIS-READ-FAILED'
  // 의사랑 엑셀 합쳐 보기(specs/uis-merge requirements.md '오류 번호'): 파일 받지 않음 셋(합본 판 · 합본 장 · 처방 기록 칸 모양, UisRefuseCode) + 바꿈 알림 · 70만 줄 넘음(번 전체)
  | 'E-UIS-HAP-VERSION' | 'E-UIS-HAP-SHEET' | 'E-UIS-RXLOG-SHAPE' | 'E-UIS-REPLACED' | 'E-UIS-MERGE-BIG'
  // 의사랑 자료 불러오기(specs/uis-helper design.md 4 · 5 · 6절): 다른 병원 도우미 · 짝짓기 전 · 이 PC 자료 · 불러오기(번호 없는 실패) · 올리기 · 저장본 읽기 · 새 엑셀
  | 'E-UIS-OTHER-CLINIC' | 'E-UIS-NOT-PAIRED' | 'E-UIS-STORE' | 'E-UIS-PULL' | 'E-UIS-PUBLISH' | 'E-UIS-SPAN' | 'E-UIS-BOOK'
  // 의사랑 도우미가 주는 번호(helper/src/ErpAuto.Core/Contracts/AutoErrors.cs). 더 긴 번호(…-SCREEN-MENU 등)는 앞 번호로 줄여 쓴다
  | 'E-AUTO-UIS-LOGIN' | 'E-AUTO-UIS-SCREEN' | 'E-AUTO-UIS-BACKUP' | 'E-AUTO-UIS-WINDOW' | 'E-AUTO-UIS-DATE-SET'
  | 'E-AUTO-UIS-SAVE' | 'E-AUTO-UIS-READ' | 'E-AUTO-UIS-LEFT' | 'E-AUTO-UIS-SLOW'
  | 'E-AUTO-BUSY' | 'E-AUTO-FIRST' | 'E-AUTO-LOCKED' | 'E-AUTO-NOT-IDLE' | 'E-AUTO-AGENT'
  // 리비짓 넣기(specs/revisit-sync design.md 3-11): 열쇠 · 인터넷 주소 · 리비짓 번호 · 바쁨 · 닿지 못함 · 늦음 · 끝내지 못함 · 열쇠 없음 · 설정 읽기 · 설정 저장 · 꼬리표 판정
  | 'E-REVISIT-KEY' | 'E-REVISIT-IP' | 'E-REVISIT-HOSPITAL' | 'E-REVISIT-BUSY' | 'E-REVISIT-NET' | 'E-REVISIT-TIMEOUT'
  | 'E-REVISIT-FAILED' | 'E-REVISIT-NOKEY' | 'E-REVISIT-READ' | 'E-REVISIT-SAVE' | 'E-REVISIT-TAGS'
  // 공지사항(specs/announce requirements.md '화면 글자'·기본값 9): 목록 읽기 · 너무 큰 파일 · 파일 다섯 넘음 · 저장 · 받기 · 지우기 실패
  | 'E-ANNOUNCE-READ-FAILED' | 'E-ANNOUNCE-FILE-SIZE' | 'E-ANNOUNCE-FILE-COUNT'
  | 'E-ANNOUNCE-SAVE-FAILED' | 'E-ANNOUNCE-DOWNLOAD-FAILED' | 'E-ANNOUNCE-DELETE-FAILED'
  // 그 의원 지난 메모 읽기(lib/storage/memoBook.ts, specs/memo-book design.md 6-5): 설정 → 병원 문구 [지난 메모] 읽기 실패
  | 'E-MEMO-BOOK-FAILED'
  // 메모 설정 저절로 맞추기 기록(claim_memo_auto)을 읽거나 저장하지 못함(specs/memo-auto design.md 11-6): 청구 탭 띠 · 설정 [저절로 바뀐 것]의 오류 카드
  | 'E-MEMO-AUTO-FAILED'
  // SAM점검(specs/sam-check): 청구 파일 아님 · 너무 큼/많음 · 점검 실패 · 고른 파일이 자리에 없음(도우미) · 통보서 못 읽음 · 병원 설정 읽기/저장 실패
  | 'E-SAM-NOT-CLAIM' | 'E-SAM-TOO-BIG' | 'E-SAM-FAILED' | 'E-SAM-GONE' | 'E-SAM-NOTICE' | 'E-SAM-SETTINGS'
  // 실사 대비(specs/audit-ready): 산 약 엑셀 못 읽음 · 살펴보기 Worker 실패 · 서류와 할 일 읽기/저장 실패 · 더한 항목과 사례 읽기/저장 실패(specs/audit-own)
  | 'E-AUDIT-FILE' | 'E-AUDIT-FAILED' | 'E-AUDIT-PREP' | 'E-AUDIT-OWN'
  // 폰으로 청구메모 넣기(specs/phone-memo design.md 9절): 연결 자료 · 기다리는 PC 없음 · PC 쓰는 중 · PC 확인 필요 · 서명 · 도우미 짝 없음 · 폰 멈춤 · 너무 큼 · 못 풂 · 그새 바뀜 + 도우미 내원내역 창 없음
  | 'E-PHONE-LINK' | 'E-PHONE-NO-PC' | 'E-PHONE-BUSY' | 'E-PHONE-NEED-PC' | 'E-PHONE-SIGN' | 'E-PHONE-NOT-PAIRED' | 'E-PHONE-STOPPED' | 'E-PHONE-TOO-BIG' | 'E-PHONE-BAD' | 'E-PHONE-CHANGED' | 'E-PHONE-AWAY' | 'E-PHONE-RECHECK' | 'E-PHONE-GONE' | 'E-PHONE-HOST' | 'E-BIT-LIST-WINDOW'
  // 폰으로 ERP 마감일지 채우기(specs/phone-erp design.md 8절): 코드 설정 없음 · 옛 도우미 · 답 없는 옛 화면 · 이미 채우는 중 · ERP 창 못 엶 · 옛 숫자 · 서명 · 결과 모름 + 도우미 앞 판이 연 창
  | 'E-PHONE-ERP-SETUP' | 'E-PHONE-ERP-NAME' | 'E-PHONE-ERP-HELPER' | 'E-PHONE-ERP-OLD' | 'E-PHONE-ERP-BUSY' | 'E-PHONE-ERP-OPEN' | 'E-PHONE-ERP-CHANGED' | 'E-PHONE-ERP-SIGN' | 'E-PHONE-ERP-LOST' | 'E-ERP-WINDOW'
  // 의사랑 병원의 폰 ERP(specs/phone-erp-uis): 청구메모는 못 함 · 도우미가 다른 일 중 · PC 잠김 · PC를 계속 씀 + 비트용 글을 의사랑 PC 말로 바꾼 다섯(기다리는 PC 없음 · 답 없음 · 결과 모름 · ERP 창 못 엶 · 못 풂)
  | 'E-PHONE-UIS' | 'E-PHONE-UIS-BUSY' | 'E-PHONE-UIS-LOCKED' | 'E-PHONE-UIS-IDLE' | 'E-PHONE-UIS-NO-PC' | 'E-PHONE-UIS-OLD' | 'E-PHONE-UIS-LOST' | 'E-PHONE-UIS-OPEN' | 'E-PHONE-UIS-BAD' | 'E-PHONE-UIS-NONE' | 'E-PHONE-UIS-STOPPED' | 'E-PHONE-UIS-PULL' | 'E-PHONE-UIS-BACKUP' | 'E-PHONE-UIS-WINDOW' | 'E-PHONE-UIS-SLOW'
  // 카톡알림(specs/kakao-alimtalk design.md 7절): 도우미 · 솔라피 거절 열(열쇠 없음 · 열쇠 · 돈 · 발신번호 · 인터넷 · 그 밖 · 하루 10건 · 같은 줄 · 카톡 못 보냄 · 쓸 수 없는 문구) + 화면 읽기 · 저장
  | 'E-KAKAO-NOKEY' | 'E-KAKAO-KEY' | 'E-KAKAO-MONEY' | 'E-KAKAO-SENDER' | 'E-KAKAO-NET' | 'E-KAKAO-FAILED' | 'E-KAKAO-LIMIT' | 'E-KAKAO-AGAIN'
  | 'E-KAKAO-READ' | 'E-KAKAO-SAVE' | 'E-KAKAO-TALK' | 'E-KAKAO-TEMPLATE'
  // 환자에게 카톡 보내기(specs/kakao-fu-send design.md 5절): 밤 시간 · 카톡 안 쓰는 번호 · 비트에 휴대폰 없음 · 하루 한도
  | 'E-KAKAO-NIGHT' | 'E-KAKAO-NOTALK' | 'E-KAKAO-PHONE' | 'E-KAKAO-DAYMAX'
  // ERP 마감 탭(specs/erp-tab design.md 8절): 코드 설정 읽기 · 저장 · 도우미 erp.open(크롬·엣지 없음 · 채우는 중 · 창 못 엶 · 쪽지 모양) · closing.day 오늘 뒤 날짜
  | 'E-ERP-SETTINGS-READ' | 'E-ERP-SETTINGS-SAVE' | 'E-ERP-NO-BROWSER' | 'E-ERP-BUSY' | 'E-ERP-OPEN' | 'E-ERP-JOB'
  | 'E-CLOSING-FUTURE-DATE'
  // MediAi(specs/mediai design.md 6절): 질문 보내기 · 하루 한도 · 읽기 · 저장 · AI 컴퓨터 창 로그인 풀림
  | 'E-MEDIAI-ASK' | 'E-MEDIAI-LIMIT' | 'E-MEDIAI-READ' | 'E-MEDIAI-SAVE' | 'E-MEDIAI-LOGIN' | 'E-MEDIAI-NUMBERS'
  // 컨설팅 탭(specs/consulting REQ-13204): 읽기 · 저장 · 지우기 · 개인정보 모양 · 파일 크기 · 붙이기 · 열기와 받기
  | 'E-CONSULT-READ' | 'E-CONSULT-SAVE' | 'E-CONSULT-DELETE' | 'E-CONSULT-PRIVACY'
  | 'E-CONSULT-FILE-SIZE' | 'E-CONSULT-FILE' | 'E-CONSULT-DOWNLOAD' | 'E-CONSULT-AI'
  // 우리 의원 경험(specs/dx-course AC-21803.4): 도우미 답에 상병 줄 없음 · 센 숫자 저장
  | 'E-COURSE-NO-DX' | 'E-COURSE-NO-GROUPS' | 'E-COURSE-TOO-BIG' | 'E-COURSE-SAVE-FAILED'
  // 신환 1년(specs/fresh-year AC-21903.4): 도우미 답에 환자마다 금액 줄 없음
  | 'E-LIFE-NO-PAYS'
  // 수입지출 탭(specs/cashbook design.md 4절): 읽기 · 저장(지우기도)
  | 'E-CASH-READ' | 'E-CASH-SAVE'

export type ErrorInfo = { what: string; fix: string }
