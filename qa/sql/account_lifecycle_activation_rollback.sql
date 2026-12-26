-- PRE-USE ONLY. Never run after new lifecycle mutations have been accepted.
-- Requires independent maintenance authorization and exact baseline verification.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
-- RESTRICT deliberately fails closed if dependent objects prevent restoration.
drop function public.iberfit_reconcile_confirmed_account_decommission_v1() restrict;
drop function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) restrict;
alter function public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)
 rename to iberfit_admin_decommission_user_v1;
revoke all on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb)
 from public,anon,authenticated;
grant execute on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb)
 to service_role;
-- Operator must compare restored definition and ACL with preflight baseline.
commit;
