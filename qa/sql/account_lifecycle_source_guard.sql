-- Refuse to replace a drifted privileged implementation.
do $guard$
begin
  if to_regprocedure('public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)') is not null or to_regprocedure('public.iberfit_reconcile_confirmed_account_decommission_v1()') is not null or md5(pg_get_functiondef('public.iberfit_admin_decommission_user_v1(jsonb,jsonb)'::regprocedure))
      <> '5f9ccab68639f062d14e16b24de8b083'
     or md5(pg_get_functiondef('public.iberfit_admin_set_training_service_v1(jsonb,jsonb)'::regprocedure))
      <> '158b20c28a8043a34d1abd91c2e5e2f1' then
    raise exception 'ACCOUNT_LIFECYCLE_SOURCE_DRIFT';
  end if;
end
$guard$;
