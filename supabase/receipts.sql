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
