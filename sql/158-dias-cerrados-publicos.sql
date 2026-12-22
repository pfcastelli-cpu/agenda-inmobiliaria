-- 158 · Las páginas públicas piden los días no laborales para no mostrarlos (complementa sql/157).
create or replace function public.agenda_dias_no_laborales_publicos(p_host text) returns setof date
language sql stable security definer set search_path = '' as $$
  with e as (select public.agenda_resolver_empresa_publica(null, p_host) as id),
       h as (select (now() at time zone 'America/Bogota')::date as hoy)
  select g::date from e, h, generate_series(h.hoy, h.hoy + 400, interval '1 day') as g
   where public.agenda_dia_cerrado(e.id, g::date);
$$;
revoke all on function public.agenda_dias_no_laborales_publicos(text) from public;
grant execute on function public.agenda_dias_no_laborales_publicos(text) to anon, authenticated, service_role;
