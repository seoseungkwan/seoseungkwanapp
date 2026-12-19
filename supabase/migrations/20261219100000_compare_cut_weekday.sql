-- 신환 재방문 요일별(spec fresh-weekday AC-16603.1): 의원 비교 자르기 도우미 compare_board_cut에 재방문 합계의 새 칸 freshWd를 더한다.
--   기간 조각: 요일 칸의 원장님 나눔(freshWd.cur.byDoc · freshWd.prev.byDoc)을 비운다(다른 나눔과 같이 비교가 쓰지 않음). 병원 전체 요일 칸은 남긴다
--   달 조각: 달 카드가 쓰지 않아 freshWd를 통째로 뺀다
--   freshWd가 없는 옛 저장본은 그대로 지나간다(jsonb_set의 false · 없는 열쇠 빼기는 아무것도 안 함)
-- 함수 이름 · 인자 · 돌려주는 모양 · 권한(거두기만, 20261212000000_compare_all.sql)은 그대로다. 두 번 넣어도 같다(create or replace)
create or replace function public.compare_board_cut(p_totals jsonb, p_part text, p_month boolean)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  v_out jsonb := jsonb_build_object('v', p_totals -> 'v', 'summary', null, 'revenue', null, 'patients', null, 'retention', null,
                                    'rx', null, 'people', null, 'ops', null);
  v_month boolean := p_month is true;
  v_none constant jsonb := '{}';
  v_tab text;
  v_body jsonb;
  v_follow jsonb;
  v_blank record;
begin
  foreach v_tab in array array['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops'] loop
    continue when (p_part = v_tab or (p_part = 'names' and v_tab in ('summary', 'people'))) is not true;
    v_body := p_totals -> v_tab;
    continue when jsonb_typeof(v_body) is distinct from 'object'; -- 세지 못한 탭은 null 그대로

    -- 다음 달 또 온 비율(retention follow)은 달마다 전체(all)만 남긴다. 몸에서 가장 큰 칸이라 먼저 줄인다(아래가 남은 글만 옮기게)
    if v_tab = 'retention' and jsonb_typeof(v_body -> 'follow') = 'object' then
      select coalesce(jsonb_object_agg(f.key, case when jsonb_typeof(f.value) = 'object'
                                                   then jsonb_build_object('all', f.value -> 'all', 'byRx', v_none, 'byDoc', v_none, 'byDocRx', v_none)
                                                   else f.value end), v_none)
        into v_follow from jsonb_each(v_body -> 'follow') f;
      v_body := jsonb_set(v_body, '{follow}', v_follow, false);
    end if;

    for v_blank in
      select b.path, b.blank
        from (values
          -- 기간 조각: 원장님별·치료별·시행자별 나눔만 비운다(예약 지킴 keep.cur의 byDoc·byGrp은 카드가 써서 남긴다)
          ('summary', '{docs}'::text[], '[]'::jsonb),
          ('revenue', '{byDocRx}', '{}'),
          ('revenue', '{byRx}', '{}'),
          ('revenue', '{byDoc}', '{}'),
          ('patients', '{byDocRx}', '{}'),
          ('patients', '{byRx}', '{}'),
          ('patients', '{byDoc}', '{}'),
          ('patients', '{doc,byDoc}', '{}'),
          ('retention', '{fresh,cur,byDocRx}', '{}'),
          ('retention', '{fresh,cur,byRx}', '{}'),
          ('retention', '{fresh,cur,byDoc}', '{}'),
          ('retention', '{fresh,prev,byDocRx}', '{}'),
          ('retention', '{fresh,prev,byRx}', '{}'),
          ('retention', '{fresh,prev,byDoc}', '{}'),
          ('retention', '{again,cur,byDoc}', '{}'),
          ('retention', '{again,prev,byDoc}', '{}'),
          ('retention', '{gaps,byDoc}', '{}'),
          ('retention', '{dropoff,byDoc}', '{}'),
          ('retention', '{fates,cur,byRx}', '{}'),
          ('retention', '{fates,prev,byRx}', '{}'),
          ('retention', '{lost,byDoc}', '{}'),
          ('retention', '{keep,prev,byDoc}', '{}'),
          ('retention', '{keep,prev,byGrp}', '{}'),
          ('retention', '{freshWd,cur,byDoc}', '{}'),
          ('retention', '{freshWd,prev,byDoc}', '{}'),
          ('rx', '{byDoc}', '{}'),
          ('people', '{rx}', '{}'),
          ('people', '{hours,rx}', '{}'),
          ('people', '{once,rx}', '{}'),
          ('people', '{staff}', '[]'),
          ('ops', '{arrivals,byDocRx}', '{}'),
          ('ops', '{arrivals,byRx}', '{}'),
          ('ops', '{arrivals,byDoc}', '{}'),
          ('ops', '{prevArrivals,byDocRx}', '{}'),
          ('ops', '{prevArrivals,byRx}', '{}'),
          ('ops', '{prevArrivals,byDoc}', '{}'),
          -- 이름 조각: 원장님 표(docs)만
          ('names:summary', '{peer}', '{"visits":null,"newPatients":null,"revenuePerVisit":null,"revisit30":null,"onceRate":null,"perDay":null}'),
          ('names:summary', '{week}', 'null'),
          ('names:people', '{rx}', '{}'),
          ('names:people', '{long}', 'null'),
          ('names:people', '{hours}', '{"docs":[],"rx":{}}'),
          ('names:people', '{once}', '{"all":[],"rx":{}}'),
          ('names:people', '{inj}', '[]'),
          ('names:people', '{staff}', '[]'),
          -- 달 조각: 달마다 흐름 카드가 쓰는 칸만(retention follow·flow·cohort / rx all.plain·cohort / people docs·once.all·inj / ops appts)
          ('month:retention', '{fresh}', '{"cur":{"all":{"n":0,"d7":0,"d14":0,"d30":0,"later":0},"byRx":{},"byDoc":{},"byDocRx":{}},"prev":null}'),
          ('month:retention', '{again}', '{"cur":{"all":{},"byDoc":{}},"prev":null}'),
          ('month:retention', '{gaps}', '{"all":{},"byDoc":{}}'),
          ('month:retention', '{dropoff}', '{"all":[],"byDoc":{}}'),
          ('month:retention', '{fates}', '{"cur":{"all":[],"byRx":{}},"prev":null}'),
          ('month:retention', '{lost}', '{"all":{},"byDoc":{}}'),
          ('month:retention', '{keep}', '{"cur":{"all":{"n":0,"kept":0},"byDoc":{},"byGrp":{}},"prev":null}'),
          ('month:retention', '{comeBack}', '{"cur":{"n7":0,"k7":0,"n14":0,"k14":0,"n30":0,"k30":0},"prev":null}'),
          ('month:rx', '{byDoc}', '{}'),
          ('month:rx', '{all,lines}', '{}'),
          ('month:rx', '{all,together}', '{"base":{},"pairs":{}}'),
          ('month:rx', '{all,flow}', '{"base":{},"pairs":{}}'),
          ('month:rx', '{all,dx}', 'null'),
          ('month:people', '{rx}', '{}'),
          ('month:people', '{long}', 'null'),
          ('month:people', '{hours}', '{"docs":[],"rx":{}}'),
          ('month:people', '{once,rx}', '{}'),
          ('month:people', '{staff}', '[]'),
          ('month:ops', '{arrivals}', 'null'),
          ('month:ops', '{prevArrivals}', 'null'),
          ('month:ops', '{prevAppts}', 'null')
        ) as b (scope, path, blank)
       where b.scope = case when p_part = 'names' then 'names:' when v_month then 'month:' else '' end || v_tab
    loop
      v_body := jsonb_set(v_body, v_blank.path, v_blank.blank, false);
    end loop;

    if v_tab = 'retention' and v_month then
      v_body := v_body - 'freshWd';
    end if;
    if v_tab = 'ops' and v_month then
      v_body := v_body - '{stays,prevStays}'::text[];
    end if;
    v_out := v_out || jsonb_build_object(v_tab, v_body);
  end loop;
  return v_out;
end;
$$;

revoke all on function public.compare_board_cut(jsonb, text, boolean) from public, anon, authenticated;
