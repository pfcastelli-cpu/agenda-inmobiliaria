-- 157 · Días en que la empresa no trabaja: festivos y fechas propias (24 y 31 de diciembre).
-- Se apoya en agenda_cruza_reunion (sql/145), que ya usan los horarios y el disparador de citas.
-- Reabrir una fecha: delete from public.agenda_dias_cerrados where fecha = '...';
-- Volver a atender festivos: update public.agenda_configuracion set cierra_festivos = false;
create table if not exists public.agenda_dias_cerrados (
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  fecha date not null,
  motivo text not null default '',
  primary key (empresa_id, fecha)
);
alter table public.agenda_dias_cerrados enable row level security;
grant select, insert, update, delete on public.agenda_dias_cerrados to authenticated, service_role;
drop policy if exists dias_cerrados_leer on public.agenda_dias_cerrados;
create policy dias_cerrados_leer on public.agenda_dias_cerrados for select to authenticated
  using (exists (select 1 from public.agenda_miembros m where m.empresa_id = agenda_dias_cerrados.empresa_id and m.usuario_id = auth.uid()));

alter table public.agenda_configuracion add column if not exists cierra_festivos boolean not null default false;
update public.agenda_configuracion c set cierra_festivos = true
  from public.agenda_empresas e where e.id = c.empresa_id and e.slug = 'patrimonios';

insert into public.agenda_dias_cerrados (empresa_id, fecha, motivo)
select e.id, make_date(a, 12, d), case d when 24 then 'Nochebuena' else 'Fin de año' end
  from public.agenda_empresas e, generate_series(2026, 2035) a, unnest(array[24, 31]) d
 where e.slug = 'patrimonios'
on conflict do nothing;

create or replace function public.agenda_dia_cerrado(p_empresa uuid, p_dia date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.agenda_dias_cerrados d where d.empresa_id = p_empresa and d.fecha = p_dia)
      or exists (select 1 from public.agenda_configuracion c where c.empresa_id = p_empresa and c.cierra_festivos
                 and public.agenda_es_festivo(c.pais, p_dia));
$$;
revoke all on function public.agenda_dia_cerrado(uuid, date) from public, anon;
grant execute on function public.agenda_dia_cerrado(uuid, date) to authenticated, service_role;

create or replace function public.agenda_cruza_reunion(p_empresa uuid, p_dia date, p_inicio time, p_fin time) returns boolean
language sql stable set search_path = '' as $$
  select public.agenda_dia_cerrado(p_empresa, p_dia) or
    case when extract(isodow from p_dia) = 1 and p_inicio < time '10:00' and p_fin > time '09:00'
      then exists (select 1 from public.agenda_configuracion c where c.empresa_id = p_empresa
        and c.reunion_lunes and not coalesce(public.agenda_es_festivo(c.pais, p_dia), false))
      else false end
$$;

do $mig$
declare d text := pg_get_functiondef('public.agenda_validar_reunion()'::regprocedure);
  a constant text := 'if public.agenda_cruza_reunion(';
begin
  if position('agenda_dia_cerrado' in d) = 0 then
    if position(a in d) = 0 then raise exception 'No se encontró el punto de cambio'; end if;
    execute replace(d, a, $x$if public.agenda_dia_cerrado(new.empresa_id, new.fecha) then
    raise exception 'La empresa no trabaja ese día. Elige otra fecha.' using errcode='23514';
  end if;
  $x$ || a);
  end if;
end
$mig$;
