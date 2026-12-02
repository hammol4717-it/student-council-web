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
