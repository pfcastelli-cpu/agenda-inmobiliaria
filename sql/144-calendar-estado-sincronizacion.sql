-- 144: estado de la sincronización con Google Calendar (puente de dos sentidos).
-- Guarda, por cita, cómo estaba la cita la última vez que Calendar y la plataforma quedaron iguales
-- (huella de fecha, hora, título, descripción y cancelación). Con eso el sincronizador sabe QUIÉN cambió:
--   solo cambió Calendar  -> se aplica en la plataforma
--   solo cambió la plataforma -> se aplica en Calendar
--   cambiaron los dos -> manda la plataforma y queda anotado en la bitácora.
-- Solo la usa el script de Apps Script con la service_role; por eso no lleva políticas para usuarios.
-- Tabla aparte (y no una columna en agenda_citas) para no llenar la bitácora de «editada» en cada sincronización.

create table if not exists public.agenda_calendar_sync (
  cita_id uuid primary key references public.agenda_citas(id) on delete cascade,
  empresa_id uuid not null,
  huella text not null,
  actualizado_en timestamptz not null default now()
);

create index if not exists agenda_calendar_sync_empresa_idx on public.agenda_calendar_sync (empresa_id);

alter table public.agenda_calendar_sync enable row level security;

revoke all on public.agenda_calendar_sync from anon;
grant select, insert, update, delete on public.agenda_calendar_sync to authenticated;
grant select, insert, update, delete on public.agenda_calendar_sync to service_role;
