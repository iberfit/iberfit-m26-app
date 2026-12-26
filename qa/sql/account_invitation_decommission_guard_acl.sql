-- Installed helper privileges and fixed search path must be private.
begin;
do $verify$
declare fn text; oid oid; role_name text;
begin
 foreach fn in array array['public.iberfit_account_invitation_v4_preflight()','public.iberfit_account_invitation_identity_retired_v1(uuid)','public.iberfit_reconcile_confirmed_account_decommission_v1()','public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)'] loop
  oid:=to_regprocedure(fn);
  if oid is null then raise exception 'ACCOUNT_PRIVATE_HELPER_MISSING: %',fn; end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(role_name,oid,'EXECUTE') then raise exception 'ACCOUNT_PRIVATE_HELPER_ACL: % %',fn,role_name; end if;
  end loop;
 end loop;
end
$verify$;
rollback;
