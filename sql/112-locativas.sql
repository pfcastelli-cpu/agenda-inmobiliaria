-- 112 · Reparaciones locativas y PQR de un inmueble (módulo APARTE de terminaciones/entregas)
-- NO aplicado todavía en producción (pendiente de la orden de Felipe).
-- Una locativa pertenece al inmueble (numero_inmueble, el dato común con Sedi y WhatsApp), esté o no por entregarse.
-- No se mezcla con las terminaciones: aquellas son «qué me devuelven este mes»; esta es «qué le falta arreglar».

create table if not exists public.agenda_locativas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  numero_inmueble integer not null,
  tipo text not null default 'locativa' check (tipo in ('locativa','pqr')),
  descripcion text not null check (length(btrim(descripcion)) between 1 and 600),
  origen text not null default 'manual' check (origen in ('manual','whatsapp','sedi','correo')),
  referencia_externa text not null default '',      -- p. ej. número de solicitud en Sedi
  estado text not null default 'abierta' check (estado in ('abierta','en_proceso','resuelta','descartada')),
  nota_cierre text,
  responsable_nombre text not null default '',
  creado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  cerrado_en timestamptz
);
create index if not exists agenda_locativas_inmueble_idx on public.agenda_locativas (empresa_id, numero_inmueble, estado);

alter table public.agenda_locativas enable row level security;

-- Cualquier miembro activo de la empresa las ve y las crea; solo administración y coordinación las borran.
drop policy if exists locativas_lectura on public.agenda_locativas;
create policy locativas_lectura on public.agenda_locativas for select to authenticated
  using (public.agenda_rol_actual(empresa_id) is not null);
drop policy if exists locativas_alta on public.agenda_locativas;
create policy locativas_alta on public.agenda_locativas for insert to authenticated
  with check (public.agenda_rol_actual(empresa_id) is not null and creado_por = auth.uid());
drop policy if exists locativas_cambio on public.agenda_locativas;
create policy locativas_cambio on public.agenda_locativas for update to authenticated
  using (public.agenda_rol_actual(empresa_id) is not null)
  with check (public.agenda_rol_actual(empresa_id) is not null);
drop policy if exists locativas_baja on public.agenda_locativas;
create policy locativas_baja on public.agenda_locativas for delete to authenticated
  using (public.agenda_rol_actual(empresa_id) in ('administrador','coordinador'));

grant select, insert, update, delete on public.agenda_locativas to authenticated;
grant select, insert, update, delete on public.agenda_locativas to service_role;
