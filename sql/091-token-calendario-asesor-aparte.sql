-- Paso 1 de 2 · El token del calendario de cada asesor (agenda_asesores.calendario_token) pasa a su propia tabla, solo administradores
-- (mismo patrón que sql/055 con el calendario de la empresa). Así se podrá dejar que los miembros lean la ficha básica de sus compañeros
-- (sql/092) sin exponer ese «llavín». En este paso SOLO se crea y se copia; la columna vieja no se toca hasta el paso 2.
create table if not exists public.agenda_asesores_calendario (
  asesor_id uuid primary key references public.agenda_asesores(id) on delete cascade,
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex')
);
alter table public.agenda_asesores_calendario enable row level security;
drop policy if exists asesores_calendario_admin on public.agenda_asesores_calendario;
create policy asesores_calendario_admin on public.agenda_asesores_calendario for all to authenticated
  using (public.agenda_es_admin(empresa_id)) with check (public.agenda_es_admin(empresa_id));
grant select, insert, update, delete on public.agenda_asesores_calendario to authenticated;
grant select, insert, update, delete on public.agenda_asesores_calendario to service_role;

insert into public.agenda_asesores_calendario (asesor_id, empresa_id, token)
select a.id, a.empresa_id, coalesce(a.calendario_token, encode(extensions.gen_random_bytes(16), 'hex'))
  from public.agenda_asesores a
on conflict (asesor_id) do nothing;
