-- Aplicar en una transacción. Para desactivar, poner reunion_lunes=false
-- en agenda_configuracion de la empresa. No mueve ni cancela reservas existentes.
begin;
alter table public.agenda_configuracion add column if not exists reunion_lunes boolean;
update public.agenda_configuracion c set reunion_lunes = (e.slug='patrimonios')
from public.agenda_empresas e where e.id=c.empresa_id and c.reunion_lunes is null;
alter table public.agenda_configuracion alter column reunion_lunes set default false;

create or replace function public.agenda_cruza_reunion(p_empresa uuid,p_dia date,p_inicio time,p_fin time)
returns boolean language sql stable security invoker set search_path='' as $$
  select case when extract(isodow from p_dia)=1 and p_inicio < time '10:00' and p_fin > time '09:00'
    then exists(select 1 from public.agenda_configuracion c where c.empresa_id=p_empresa
      and c.reunion_lunes and not coalesce(public.agenda_es_festivo(c.pais,p_dia),false))
    else false end
$$;
revoke all on function public.agenda_cruza_reunion(uuid,date,time,time) from public,anon;
grant execute on function public.agenda_cruza_reunion(uuid,date,time,time) to authenticated,service_role;

-- Conservar firmas, permisos y ajustes ya instalados. Si las definiciones
-- de 139 o 092 cambiaron, detener la migración en vez de sustituirlas a ciegas.
do $migration$
declare
  fuente text;
  ancla text;
begin
  fuente := pg_get_functiondef('public.agenda_slot_disponible(uuid,uuid,uuid,date,time,time,uuid)'::regprocedure);
  ancla := 'select * into v_cfg from public.agenda_configuracion where empresa_id = p_empresa_id;';
  if position('public.agenda_cruza_reunion(' in fuente)=0 then
    if array_length(string_to_array(fuente,ancla),1)<>2 then raise exception 'Revisar definición de horarios de visita (139)'; end if;
    execute replace(fuente,ancla,'if public.agenda_cruza_reunion(p_empresa_id,p_fecha,p_hora_inicio,p_hora_fin) then return false; end if; '||ancla);
  end if;
  fuente := pg_get_functiondef('public.agenda_sugerir_horarios_captacion_ciudad(uuid,uuid,date,integer,uuid,integer)'::regprocedure);
  ancla := 'and public.agenda_slot_disponible_captacion(';
  if position('public.agenda_cruza_reunion(' in fuente)=0 then
    if array_length(string_to_array(fuente,ancla),1)<>2 then raise exception 'Revisar definición de captaciones (092)'; end if;
    execute replace(fuente,ancla,'and not public.agenda_cruza_reunion(p_empresa_id,v_fecha,v_slot_inicio,v_slot_inicio+make_interval(mins=>v_dur)) '||ancla);
  end if;
end
$migration$;

create or replace function public.agenda_validar_reunion() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.estado <> 'confirmada' or new.fecha < (now() at time zone 'America/Bogota')::date then return new; end if;
  if tg_op='UPDATE' and (old.empresa_id,old.fecha,old.hora_inicio,old.hora_fin,old.estado)
    is not distinct from (new.empresa_id,new.fecha,new.hora_inicio,new.hora_fin,new.estado) then return new; end if;
  if public.agenda_cruza_reunion(new.empresa_id,new.fecha,new.hora_inicio,new.hora_fin) then
    raise exception 'Reunión general del lunes de 9 a 10 a. m. Elige otra hora.' using errcode='23514';
  end if;
  return new;
end
$$;
revoke all on function public.agenda_validar_reunion() from public,anon,authenticated;
create or replace trigger agenda_validar_reunion_trg before insert or update of empresa_id,fecha,hora_inicio,hora_fin,estado
on public.agenda_citas for each row execute function public.agenda_validar_reunion();
commit;
