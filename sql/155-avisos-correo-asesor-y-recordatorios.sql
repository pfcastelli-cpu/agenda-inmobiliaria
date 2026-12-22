-- 155: correo al asesor (cita nueva, cambio, cancelación, reasignación), resumen diario y recordatorios cercanos.
-- La función `avisos-cita` (sin JWT, secreto de cron) procesa la cola. Apagar: select cron.unschedule('avisos-cita');
begin;

create table if not exists public.agenda_correos_asesor_cola (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  asesor_id uuid not null references public.agenda_asesores(id) on delete cascade,
  cita_id uuid not null references public.agenda_citas(id) on delete cascade,
  tipo text not null check (tipo in ('nueva','cambio','cancelada','retirada','asignada')),
  fecha date not null,
  hora time not null,
  anterior timestamp,
  creado_en timestamptz not null default clock_timestamp(),
  estado text not null default 'pendiente' check (estado in ('pendiente','procesando','enviado','fallido','omitido'))
);
create index if not exists correos_asesor_pendientes on public.agenda_correos_asesor_cola (creado_en) where estado = 'pendiente';

-- Marca de «ya enviado»: evita repetir un recordatorio o un resumen.
create table if not exists public.agenda_avisos_cita_enviados (
  clave text primary key,
  creado_en timestamptz not null default clock_timestamp()
);

alter table public.agenda_correos_asesor_cola enable row level security;
alter table public.agenda_avisos_cita_enviados enable row level security;
revoke all on public.agenda_correos_asesor_cola, public.agenda_avisos_cita_enviados from public, anon, authenticated;
grant select, insert, update, delete on public.agenda_correos_asesor_cola, public.agenda_avisos_cita_enviados to authenticated, service_role;

create or replace function public.agenda_encolar_correo_asesor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ahora timestamp := now() at time zone 'America/Bogota';
  motivo text;
  previa timestamp;
begin
  if new.fecha is null or new.hora_inicio is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.estado = 'confirmada' and new.fecha + new.hora_inicio > ahora then motivo := 'nueva'; end if;
  else
    if (old.fecha, old.hora_inicio, old.hora_fin, old.asesor_id, old.estado) is not distinct from
       (new.fecha, new.hora_inicio, new.hora_fin, new.asesor_id, new.estado) then return new; end if;
    previa := old.fecha + old.hora_inicio;
    update public.agenda_correos_asesor_cola set estado = 'omitido'
      where cita_id = new.id and estado = 'pendiente' and tipo <> 'retirada';
    if old.estado = 'confirmada' and new.estado = 'cancelada' and previa > ahora then
      motivo := 'cancelada';
    elsif new.estado = 'confirmada' and new.fecha + new.hora_inicio > ahora then
      if old.asesor_id is distinct from new.asesor_id then
        if old.asesor_id is not null and old.estado = 'confirmada' and previa > ahora then
          insert into public.agenda_correos_asesor_cola (empresa_id, asesor_id, cita_id, tipo, fecha, hora)
            values (old.empresa_id, old.asesor_id, old.id, 'retirada', old.fecha, old.hora_inicio);
        end if;
        motivo := 'asignada';
      elsif old.estado = 'confirmada' then
        motivo := 'cambio';
      end if;
    end if;
  end if;
  if motivo is not null and new.asesor_id is not null then
    insert into public.agenda_correos_asesor_cola (empresa_id, asesor_id, cita_id, tipo, fecha, hora, anterior)
      values (new.empresa_id, new.asesor_id, new.id, motivo, new.fecha, new.hora_inicio, previa);
  end if;
  return new;
end $$;
revoke all on function public.agenda_encolar_correo_asesor() from public, anon, authenticated;
create or replace trigger agenda_correo_asesor_trg
  after insert or update of estado, asesor_id, fecha, hora_inicio, hora_fin
  on public.agenda_citas for each row execute function public.agenda_encolar_correo_asesor();

commit;

select cron.schedule('avisos-cita', '*/2 * * * *', $job$
  select net.http_post(
    url := 'https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/avisos-cita',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secreto',
      (select decrypted_secret from vault.decrypted_secrets where name='cron_encuestas_secreto')),
    body := '{}'::jsonb, timeout_milliseconds := 50000
  );
$job$);
