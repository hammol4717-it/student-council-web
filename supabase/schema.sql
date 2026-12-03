-- 학생회 재무 결산 웹 — 팀 공간 (여러 재무부원이 함께 정리)
-- Supabase 대시보드 → SQL Editor → 이 파일 내용을 붙여 넣고 Run. 여러 번 실행해도 된다.
--
-- 구조: 공간(workspace) = 한 학기 결산 (통장 파일 + 기준표), 공간마다 부원(이메일·역할), 정리 기록(거래 키 → 정한 내용), 수정 기록.
-- 권한: 부원 목록에 있는 이메일로 로그인한 사람만 그 공간을 본다. 국장 = 부원 관리, 부원 = 정리, 회장단 = 보기만.

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  dataset jsonb not null,                -- {kind, label, config: {파일이름: CSV 글자}, bank: [{name, text}]}
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role text not null default '부원' check (role in ('국장', '부원', '회장단')),
  added_at timestamptz not null default now(),
  primary key (workspace_id, email)
);
create table if not exists public.assignments (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null,                     -- 거래 키 (통장|거래일시|금액|순번) 또는 (코드별 비고)|결산단위|코드
  data jsonb not null,                   -- 정리 기록 한 줄 (R assignments.csv 와 같은 열)
  version int not null default 1,        -- 동시 수정 확인용
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);
create table if not exists public.audit_log (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null,
  before jsonb,
  after jsonb,
  by text,
  at timestamptz not null default now()
);
create index if not exists audit_ws_at on public.audit_log (workspace_id, at desc);

create or replace function public.my_email() returns text language sql stable
as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

-- 로그인한 사람의 그 공간 역할 (부원이 아니면 null)
create or replace function public.ws_role(ws uuid) returns text language sql stable security definer set search_path = public
as $$ select role from workspace_members where workspace_id = ws and lower(email) = my_email() $$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.assignments enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists ws_select on public.workspaces;
drop policy if exists ws_update on public.workspaces;
drop policy if exists ws_delete on public.workspaces;
create policy ws_select on public.workspaces for select using (ws_role(id) is not null);
create policy ws_update on public.workspaces for update using (ws_role(id) = '국장');
create policy ws_delete on public.workspaces for delete using (ws_role(id) = '국장');

drop policy if exists m_select on public.workspace_members;
drop policy if exists m_write on public.workspace_members;
create policy m_select on public.workspace_members for select using (ws_role(workspace_id) is not null);
create policy m_write on public.workspace_members for all using (ws_role(workspace_id) = '국장') with check (ws_role(workspace_id) = '국장');

drop policy if exists a_select on public.assignments;
create policy a_select on public.assignments for select using (ws_role(workspace_id) is not null);
-- 쓰기는 아래 save_assignments 함수로만 (버전 확인과 수정 기록을 같이 하려고)

drop policy if exists l_select on public.audit_log;
create policy l_select on public.audit_log for select using (ws_role(workspace_id) is not null);

-- 새 공간 만들기: 만든 사람이 국장이 된다
create or replace function public.create_workspace(p_name text, p_dataset jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if auth.uid() is null or my_email() = '' then raise exception '로그인이 필요합니다'; end if;
  insert into workspaces(name, dataset, created_by) values (p_name, p_dataset, auth.uid()) returning id into ws;
  insert into workspace_members(workspace_id, email, role) values (ws, my_email(), '국장');
  return ws;
end $$;

-- 정리 기록 저장: rows = [{key, data(null 이면 지움), expected(내가 본 버전, 새 줄이면 null)}]
-- 다른 부원이 그사이 고친 줄은 저장하지 않는다 (그 사람 값이 이긴다). 결과: {conflicts: [키…], versions: {키: 새 버전}}
drop function if exists public.save_assignments(uuid, jsonb);
create or replace function public.save_assignments(p_ws uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; cur record; conflicts text[] := '{}'; vers jsonb := '{}'; me text := my_email();
begin
  if coalesce(ws_role(p_ws), '') not in ('국장', '부원') then raise exception '이 공간에 쓸 권한이 없습니다'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select * into cur from assignments where workspace_id = p_ws and key = r->>'key' for update;
    if found and (r->'expected' is null or jsonb_typeof(r->'expected') = 'null' or cur.version <> (r->>'expected')::int) then
      conflicts := conflicts || (r->>'key'); continue;
    end if;
    if not found and r->'expected' is not null and jsonb_typeof(r->'expected') <> 'null' then
      conflicts := conflicts || (r->>'key'); continue;      -- 내가 본 줄을 누가 지웠음
    end if;
    if r->'data' is null or jsonb_typeof(r->'data') = 'null' then
      if found then
        delete from assignments where workspace_id = p_ws and key = r->>'key';
        insert into audit_log(workspace_id, key, before, after, by) values (p_ws, r->>'key', cur.data, null, me);
      end if;
      vers := vers || jsonb_build_object(r->>'key', 0);
    elsif found then
      update assignments set data = r->'data', version = cur.version + 1, updated_by = me, updated_at = now()
        where workspace_id = p_ws and key = r->>'key';
      insert into audit_log(workspace_id, key, before, after, by) values (p_ws, r->>'key', cur.data, r->'data', me);
      vers := vers || jsonb_build_object(r->>'key', cur.version + 1);
    else
      insert into assignments(workspace_id, key, data, version, updated_by) values (p_ws, r->>'key', r->'data', 1, me);
      insert into audit_log(workspace_id, key, before, after, by) values (p_ws, r->>'key', null, r->'data', me);
      vers := vers || jsonb_build_object(r->>'key', 1);
    end if;
  end loop;
  return jsonb_build_object('conflicts', to_jsonb(conflicts), 'versions', vers);
end $$;

grant execute on function public.create_workspace(text, jsonb) to authenticated;
grant execute on function public.save_assignments(uuid, jsonb) to authenticated;
revoke execute on function public.create_workspace(text, jsonb) from anon;
revoke execute on function public.save_assignments(uuid, jsonb) from anon;

-- 다른 부원이 정한 내용이 화면에 바로 오도록 (Realtime)
do $$ begin
  alter publication supabase_realtime add table public.assignments;
exception when duplicate_object then null; end $$;
alter table public.assignments replica identity full;

-- 표 접근 권한 (최근 Supabase 프로젝트는 새 표에 권한을 자동으로 주지 않는다)
-- 로그인한 사람(authenticated)만 읽을 수 있고, 무엇이 보이는지는 행 단위 권한(RLS)이 정한다. 로그인 안 한 사람(anon)은 아무것도 못 본다.
grant usage on schema public to authenticated;
grant select on public.workspaces, public.workspace_members, public.assignments, public.audit_log to authenticated;
grant update, delete on public.workspaces to authenticated;
grant insert, update, delete on public.workspace_members to authenticated;
revoke all on public.workspaces, public.workspace_members, public.assignments, public.audit_log from anon;

grant execute on function public.my_email() to authenticated;
grant execute on function public.ws_role(uuid) to authenticated;
grant execute on function public.create_workspace(text, jsonb) to authenticated;
grant execute on function public.save_assignments(uuid, jsonb) to authenticated;
revoke execute on function public.create_workspace(text, jsonb) from public, anon;
revoke execute on function public.save_assignments(uuid, jsonb) from public, anon;
revoke execute on function public.ws_role(uuid) from public, anon;

-- 팀 공간: 영수증 공유 + 학기 설정 바뀜 알림 (schema.sql 다음에 실행. 여러 번 실행해도 된다)
-- 영수증 = 읽은 결과(금액·날짜·가게·품목) 한 줄 + 사진(비공개 저장소). 그 공간 부원만 보고, 국장·부원만 올리고 지운다.

create table if not exists public.receipts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null,                     -- 행사/사진 이름
  data jsonb not null,                   -- 읽은 결과 (Receipt)
  photo text,                            -- 저장소 경로: <공간 id>/<파일>
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);
alter table public.receipts enable row level security;
drop policy if exists r_select on public.receipts;
drop policy if exists r_write on public.receipts;
create policy r_select on public.receipts for select using (ws_role(workspace_id) is not null);
create policy r_write on public.receipts for all using (ws_role(workspace_id) in ('국장', '부원')) with check (ws_role(workspace_id) in ('국장', '부원'));
grant select, insert, update, delete on public.receipts to authenticated;
revoke all on public.receipts from anon;

-- 영수증 사진 저장소 (비공개). 경로 첫 폴더 = 공간 id
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false) on conflict (id) do nothing;
drop policy if exists receipts_read on storage.objects;
drop policy if exists receipts_insert on storage.objects;
drop policy if exists receipts_delete on storage.objects;
create policy receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.ws_role(((storage.foldername(name))[1])::uuid) is not null);
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.ws_role(((storage.foldername(name))[1])::uuid) in ('국장', '부원'));
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.ws_role(((storage.foldername(name))[1])::uuid) in ('국장', '부원'));

-- 다른 부원이 올린 영수증·국장이 바꾼 학기 설정이 화면에 바로 오도록
do $$ begin alter publication supabase_realtime add table public.receipts; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.workspaces; exception when duplicate_object then null; end $$;
alter table public.receipts replica identity full;
