# 설계: 앱 왼쪽 위 — 병원 이름 대신 병원 로고

## 개요
- 서버 쪽(guard · layout)은 바꾸지 않는다. 서버는 병원 이름만 읽는다는 규칙(ADR-033)을 그대로 두고, 로고는 브라우저가 RLS로 읽는다.
- 로고를 읽기 전에는 지금 모습(기본 그림 + 이름)이라, 로고가 없거나 실패한 병원은 아무것도 달라지지 않는다.

## 1. 저장 층 (TASK-1, `lib/storage/clinicProfile.ts` · `types/clinicProfile.ts`)
- `loadLogo(client): Promise<string | null>` — `clinic_profiles.logo_path` 한 칸만 읽고(RLS 내 병원) 있으면 `downloadLogo`. 줄 · 로고 없음, 읽기 실패, 던짐은 모두 null.
- `CLINIC_LOGO_CHANGED = 'clinic-logo:changed'`(`types/clinicProfile.ts`) — 로고가 바뀌었다는 창 안 알림 이름(`NOTICES_CHANGED`와 같은 방법).

## 2. 이름 자리 (TASK-1, `components/shell/HospitalBrand.tsx` 새로)
- 'use client'. `{ name, logo, children }` — `logo`가 거짓이면 읽지 않는다(다른 의원 보는 중), `children`은 기본 그림(LogoMark). LogoMark는 지금처럼 AppShell이 그린다(LogoMark AC-103.2).
- 켤 때와 `CLINIC_LOGO_CHANGED`마다: `loadLogo` → `readLogoBitmap` → `fitLogo` → `bitmapToPngUrl`. 그림을 못 풀거나 다듬고 남는 점이 없으면(`fitLogo` null) null(이름), PNG 만들기만 실패하면 올린 그림과 그 크기.
- 늦게 온 옛 읽기는 버린다. 다시 읽는 동안은 지금 보이는 것을 그대로 둔다.
- 긴 로고: `<img alt={name}>`만. 아니면 `<img alt="">` + 이름 글자(지금 클래스 그대로).
- 그림 클래스: `h-auto w-auto max-h-8 max-w-60`(32px · 240px). 긴 로고는 `min-w-0`(좁으면 줄어듦), 아니면 `shrink-0`(이름이 줄어듦).
- AppShell: 이름 자리 둘(LogoMark · span)을 `<HospitalBrand name={viewing?.name ?? hospitalName} logo={!viewing}><LogoMark … /></HospitalBrand>`로.

## 3. 설정 저장 뒤 알림 (TASK-1, `components/settings/ClinicProfileCard.tsx`)
- `applyLogo`가 올리기 · 빼기에 성공하면 `window.dispatchEvent(new Event(CLINIC_LOGO_CHANGED))`. 로고를 바꾸지 않은 저장은 알리지 않는다.

## 4. SQL (TASK-2, `supabase/migrations/20261212120000_desk_logo.sql`)
- `storage.objects` 읽기 정책 하나 더함: "데스크 병원 로고 읽기" — `bucket_id = 'clinic-logos' and (storage.foldername(name))[1] = (select public.my_desk_hospital_id())::text`. 데스크가 아니면 함수가 null이라 아무 파일과도 같지 않다.
- `drop policy if exists` 뒤 `create policy`라 두 번 실행해도 된다. 표 · 칸 · 함수 · 다른 정책은 건드리지 않는다.
- SQL이 들어가기 전에도 앱은 그대로 돈다(데스크는 로고를 못 읽어 이름이 보임).

## 결정과 트레이드오프
- 브라우저에 로고를 담아 두지 않음: 화면을 새로 열 때 이름이 잠깐 보인다. 한 PC에서 계정을 바꿔 쓰면 앞 병원 로고가 남는 일을 막는 쪽을 골랐다.
- 긴 로고 기준 2.5배: 그림 위 · 글자 아래로 쌓인 로고는 32px 높이에서 글자가 안 읽혀 이름을 함께 보인다.

## 위험 / 미해결 질문
- 로고 파일은 1MB까지라 화면을 새로 열 때마다 그만큼 받는다(메뉴를 옮겨 다닐 때는 다시 받지 않는다).
