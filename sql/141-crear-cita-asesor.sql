-- 141: «Nueva visita» desde un inmueble usa agenda_crear_cita (no la «interna»). Seguía siendo SECURITY INVOKER y para un
-- asesor (rol "asesor") la tabla agenda_asesores no es legible (RLS), así que fallaba con «Asesor no válido para esta empresa».
-- Igual que sql/140: pasa a SECURITY DEFINER y valida el permiso (solo para sí mismo, y solo si el administrador lo dio).
-- Cuerpo idéntico al actual; solo cambia SECURITY DEFINER y la línea de agenda_validar_agenda_propia.
create or replace function public.agenda_crear_cita(p_empresa_id uuid, p_inmueble_id uuid, p_asesor_id uuid, p_fecha date, p_hora_inicio time without time zone, p_cliente_nombre text, p_cliente_telefono text DEFAULT ''::text, p_cliente_email text DEFAULT ''::text, p_notas text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cfg record;
  v_hora_fin time;
  v_id uuid;
begin
  if not exists (
    select 1 from public.agenda_miembros m
    where m.empresa_id = p_empresa_id and m.usuario_id = auth.uid() and m.activo
  ) then
    raise exception 'No perteneces a esta empresa';
  end if;
  perform public.agenda_validar_agenda_propia(p_empresa_id, p_asesor_id);
  if (p_fecha + p_hora_inicio) < (now() at time zone 'America/Bogota') then
    raise exception 'Esa hora ya pasó. Elige una fecha y hora posteriores a la actual.';
  end if;

  select * into v_cfg from public.agenda_configuracion where empresa_id = p_empresa_id;
  if not found then
    raise exception 'No hay configuración para esta empresa';
  end if;

  if not exists (select 1 from public.agenda_asesores a where a.id = p_asesor_id and a.empresa_id = p_empresa_id and a.activo) then
    raise exception 'Asesor no válido para esta empresa';
  end if;

  if not exists (select 1 from public.agenda_inmuebles i where i.id = p_inmueble_id and i.empresa_id = p_empresa_id) then
    raise exception 'Inmueble no válido para esta empresa';
  end if;

  v_hora_fin := p_hora_inicio + (v_cfg.duracion_visita_minutos || ' minutes')::interval;

  if not public.agenda_slot_disponible(p_empresa_id, p_asesor_id, p_inmueble_id, p_fecha, p_hora_inicio, v_hora_fin) then
    raise exception 'Ese horario ya no está disponible';
  end if;

  insert into public.agenda_citas (
    empresa_id, inmueble_id, asesor_id, fecha, hora_inicio, hora_fin,
    cliente_nombre, cliente_telefono, cliente_email, notas, creado_por
  ) values (
    p_empresa_id, p_inmueble_id, p_asesor_id, p_fecha, p_hora_inicio, v_hora_fin,
    p_cliente_nombre, p_cliente_telefono, p_cliente_email, p_notas, auth.uid()
  ) returning id into v_id;

  return v_id;
end;
$function$;
revoke all on function public.agenda_crear_cita(uuid, uuid, uuid, date, time, text, text, text, text) from public, anon;
grant execute on function public.agenda_crear_cita(uuid, uuid, uuid, date, time, text, text, text, text) to authenticated, service_role;
