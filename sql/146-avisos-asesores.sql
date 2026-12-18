-- Requiere WhatsApp nuevo y plantilla aprobada. Para pausar, dejar plantilla_avisos_asesor en null.
-- No recorre citas existentes. Una cola privada conserva los resultados para revisión.
begin;
alter table public.agenda_whatsapp_config add column if not exists plantilla_avisos_asesor text;
alter table public.agenda_whatsapp_config add column if not exists idioma_avisos_asesor text default 'es_CO';

create table if not exists public.agenda_avisos_asesor (
 id uuid primary key default gen_random_uuid(),
 empresa_id uuid not null references public.agenda_empresas(id),
 asesor_id uuid not null references public.agenda_asesores(id),
 cita_id uuid not null references public.agenda_citas(id),
 tipo text not null check(tipo in ('nueva','cambio','cancelada','retirada','asignada')),
 fecha date not null, hora time not null, anterior timestamp,
 creado_en timestamptz not null default clock_timestamp(),
 estado text not null default 'pendiente' check(estado in ('pendiente','procesando','aceptado','fallido','omitido')),
 resultado text
);
alter table public.agenda_avisos_asesor enable row level security;
revoke all on public.agenda_avisos_asesor from public,anon,authenticated;
grant select,insert,update,delete on public.agenda_avisos_asesor to authenticated,service_role;
-- Sin políticas de usuario. Solo el servicio procesa las filas.
create index if not exists avisos_asesor_pendientes on public.agenda_avisos_asesor(creado_en) where estado='pendiente';

create or replace function public.agenda_encolar_aviso_asesor() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 hoy date := (now() at time zone 'America/Bogota')::date;
 motivo text;
 previa timestamp;
begin
 if new.es_prueba is not false or new.asesor_id is null or new.fecha is null or new.hora_inicio is null then return new; end if;
 if not exists(select 1 from public.agenda_whatsapp_config w join public.agenda_configuracion c using(empresa_id)
   where w.empresa_id=new.empresa_id and w.modo='nuevo' and nullif(trim(w.plantilla_avisos_asesor),'') is not null
     and c.correo_modo_pruebas is false) then return new; end if;
 if tg_op='INSERT' then
   if new.estado='confirmada' and new.fecha=hoy and new.fecha+new.hora_inicio > (now() at time zone 'America/Bogota') then motivo:='nueva'; end if;
 else
   if old.empresa_id<>new.empresa_id or old.es_prueba is not false then return new; end if;
   if (old.fecha,old.hora_inicio,old.hora_fin,old.asesor_id,old.estado) is not distinct from
      (new.fecha,new.hora_inicio,new.hora_fin,new.asesor_id,new.estado) then return new; end if;
   previa:=old.fecha+old.hora_inicio;
   update public.agenda_avisos_asesor set estado='omitido',resultado='sustituido'
     where empresa_id=new.empresa_id and cita_id=new.id and estado='pendiente' and tipo<>'retirada';
   if old.estado='confirmada' and new.estado='cancelada' and old.fecha>=hoy then
     motivo:='cancelada';
   elsif new.estado='confirmada' and new.fecha>=hoy then
     if old.asesor_id is distinct from new.asesor_id then
       if old.asesor_id is not null and old.fecha>=hoy and old.estado='confirmada' then
         insert into public.agenda_avisos_asesor(empresa_id,cita_id,asesor_id,tipo,fecha,hora)
           values(old.empresa_id,old.id,old.asesor_id,'retirada',old.fecha,old.hora_inicio);
       end if;
       motivo:='asignada';
     elsif old.estado='confirmada' then motivo:='cambio';
     elsif new.fecha=hoy then motivo:='nueva';
     end if;
   end if;
 end if;
 if motivo is not null then
   insert into public.agenda_avisos_asesor(empresa_id,cita_id,asesor_id,tipo,fecha,hora,anterior)
     values(new.empresa_id,new.id,new.asesor_id,motivo,new.fecha,new.hora_inicio,previa);
 end if;
 return new;
end $$;
revoke all on function public.agenda_encolar_aviso_asesor() from public,anon,authenticated;
create or replace trigger agenda_avisos_asesor_trg after insert or update of estado,asesor_id,fecha,hora_inicio,hora_fin
on public.agenda_citas for each row execute function public.agenda_encolar_aviso_asesor();
commit;
