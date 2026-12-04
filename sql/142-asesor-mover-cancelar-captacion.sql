-- 142: Lo que le faltaba al asesor (rol "asesor") tras sql/140 y 141.
-- Hallazgo (probado simulando la sesión de Luis Jiménez): al «mover» o «cancelar» una cita propia, la pantalla decía que
-- se hizo pero la cita seguía igual. La app llama agenda_mover_cita / agenda_cancelar_cita con solicitante = null y el UPDATE
-- lo frenaba la política citas_edicion en silencio (su subconsulta a agenda_asesores no le devuelve filas), sin error.
-- Arreglo: ambas pasan a SECURITY DEFINER y ELLAS validan: un asesor se identifica por su sesión (se ignora lo que mande el
-- navegador), solo toca sus citas y solo si tiene permiso_mover_citas / permiso_eliminar_citas (los edita el administrador).
-- Administrador y coordinador conservan su comportamiento. Cualquier otro rol queda rechazado.

create or replace function public.agenda_asesor_tiene_permiso(p_asesor_id uuid, p_accion text)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_asesor record;
begin
  select * into v_asesor from public.agenda_asesores where id = p_asesor_id;
  if not found then
    return false;
  end if;
  if v_asesor.rol in ('admin','super_admin') then
    return true;
  end if;
  if p_accion = 'mover' then
    return v_asesor.permiso_mover_citas;
  elsif p_accion = 'eliminar' then
    return v_asesor.permiso_eliminar_citas;
  end if;
  return false;
end;
$function$;
revoke all on function public.agenda_asesor_tiene_permiso(uuid, text) from public, anon;
grant execute on function public.agenda_asesor_tiene_permiso(uuid, text) to authenticated, service_role;

create or replace function public.agenda_cancelar_cita(p_cita_id uuid, p_solicitante_asesor_id uuid, p_motivo text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cita record;
  v_solicitante record;
  v_rol text;
begin
  select c.empresa_id, c.asesor_id, c.estado into v_cita from public.agenda_citas c where c.id = p_cita_id;
  if not found then
    raise exception 'Cita no encontrada';
  end if;

  select m.rol into v_rol from public.agenda_miembros m
   where m.empresa_id = v_cita.empresa_id and m.usuario_id = auth.uid() and m.activo limit 1;
  if not found then
    raise exception 'No perteneces a esta empresa';
  end if;
  if v_rol = 'asesor' then
    -- El asesor es quien dice su sesión, no lo que mande el navegador.
    select a.id into p_solicitante_asesor_id from public.agenda_asesores a
     where a.empresa_id = v_cita.empresa_id and a.activo and a.usuario_id = auth.uid() limit 1;
    if p_solicitante_asesor_id is null then
      raise exception 'Tu usuario no tiene una ficha de asesor activa.';
    end if;
  elsif not (public.agenda_es_admin(v_cita.empresa_id) or v_rol = 'coordinador') then
    raise exception 'No tienes permiso para modificar citas.';
  end if;

  if p_solicitante_asesor_id is not null then
    select * into v_solicitante from public.agenda_asesores where id = p_solicitante_asesor_id and empresa_id = v_cita.empresa_id and activo;
    if not found then
      raise exception 'Asesor solicitante no válido';
    end if;

    if v_solicitante.rol not in ('admin','super_admin') and v_solicitante.id <> v_cita.asesor_id then
      raise exception 'Solo puedes cancelar tus propias citas';
    end if;

    if not public.agenda_asesor_tiene_permiso(p_solicitante_asesor_id, 'eliminar') then
      raise exception 'No tienes permiso para cancelar citas. Pide a un administrador que la cancele.';
    end if;
  end if;

  if v_cita.estado = 'cancelada' then
    raise exception 'Esta cita ya está cancelada';
  end if;

  update public.agenda_citas
    set estado = 'cancelada', motivo_cancelacion = coalesce(p_motivo, ''), cancelado_por = auth.uid(), actualizado_en = now()
    where id = p_cita_id;
end;
$function$;
revoke all on function public.agenda_cancelar_cita(uuid, uuid, text) from public, anon;
grant execute on function public.agenda_cancelar_cita(uuid, uuid, text) to authenticated, service_role;

create or replace function public.agenda_mover_cita(p_cita_id uuid, p_solicitante_asesor_id uuid, p_nueva_fecha date, p_nueva_hora_inicio time without time zone, p_forzar boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cita record;
  v_solicitante record;
  v_rol text;
  v_duracion int;
  v_hora_fin time;
  v_forzar boolean := coalesce(p_forzar, false);
begin
  select c.empresa_id, c.asesor_id, c.inmueble_id, c.estado, c.hora_inicio, c.hora_fin
    into v_cita from public.agenda_citas c where c.id = p_cita_id;
  if not found then
    raise exception 'Cita no encontrada';
  end if;
  select m.rol into v_rol from public.agenda_miembros m
   where m.empresa_id = v_cita.empresa_id and m.usuario_id = auth.uid() and m.activo limit 1;
  if not found then
    raise exception 'No perteneces a esta empresa';
  end if;
  if v_rol = 'asesor' then
    -- El asesor es quien dice su sesión, no lo que mande el navegador.
    select a.id into p_solicitante_asesor_id from public.agenda_asesores a
     where a.empresa_id = v_cita.empresa_id and a.activo and a.usuario_id = auth.uid() limit 1;
    if p_solicitante_asesor_id is null then
      raise exception 'Tu usuario no tiene una ficha de asesor activa.';
    end if;
  elsif not (public.agenda_es_admin(v_cita.empresa_id) or v_rol = 'coordinador') then
    raise exception 'No tienes permiso para modificar citas.';
  end if;
  if p_solicitante_asesor_id is not null then
    select * into v_solicitante from public.agenda_asesores where id = p_solicitante_asesor_id and empresa_id = v_cita.empresa_id and activo;
    if not found then
      raise exception 'Asesor solicitante no válido';
    end if;
    if v_solicitante.rol not in ('admin','super_admin') and v_solicitante.id <> v_cita.asesor_id then
      raise exception 'Solo puedes mover tus propias citas';
    end if;
    if not public.agenda_asesor_tiene_permiso(p_solicitante_asesor_id, 'mover') then
      raise exception 'No tienes permiso para mover citas. Pide a un administrador que la reprograme.';
    end if;
  end if;
  if v_cita.estado = 'cancelada' then
    raise exception 'Esta cita ya está cancelada';
  end if;
  if v_forzar and not public.agenda_puede_cruzar(v_cita.empresa_id) then
    raise exception 'Tu empresa no permite agendar sobre un horario ocupado. Pide a un administrador que lo haga.';
  end if;
  if (p_nueva_fecha + p_nueva_hora_inicio) < (now() at time zone 'America/Bogota') then
    raise exception 'Esa hora ya pasó. Elige una fecha y hora posteriores a la actual.';
  end if;

  v_duracion := extract(epoch from (v_cita.hora_fin - v_cita.hora_inicio)) / 60;
  v_hora_fin := p_nueva_hora_inicio + (v_duracion || ' minutes')::interval;

  perform public.agenda_bloquear_dia(v_cita.empresa_id, p_nueva_fecha);

  if not v_forzar then
    if v_cita.inmueble_id is not null then
      if not public.agenda_slot_disponible(v_cita.empresa_id, v_cita.asesor_id, v_cita.inmueble_id, p_nueva_fecha, p_nueva_hora_inicio, v_hora_fin, p_cita_id) then
        raise exception 'Ese horario ya no está disponible';
      end if;
    else
      if exists (
        select 1 from public.agenda_citas c
        where c.asesor_id = v_cita.asesor_id and c.fecha = p_nueva_fecha and c.estado <> 'cancelada' and c.id <> p_cita_id
          and c.hora_inicio < v_hora_fin and c.hora_fin > p_nueva_hora_inicio
      ) then
        raise exception 'El asesor ya tiene una cita en ese horario';
      end if;
    end if;
  else
    perform set_config('agenda.cruce_autorizado', 'on', true);
  end if;

  update public.agenda_citas
    set fecha = p_nueva_fecha, hora_inicio = p_nueva_hora_inicio, hora_fin = v_hora_fin, actualizado_en = now(),
        cruce_autorizado = case when v_forzar then true else cruce_autorizado end,
        cruce_autorizado_por = case when v_forzar then auth.uid() else cruce_autorizado_por end
    where id = p_cita_id;
end;
$function$;
revoke all on function public.agenda_mover_cita(uuid, uuid, date, time, boolean) from public, anon;
grant execute on function public.agenda_mover_cita(uuid, uuid, date, time, boolean) to authenticated, service_role;

-- Horarios de captación para la agenda interna: a un asesor solo le devuelve los suyos.
create or replace function public.agenda_sugerir_horarios_captacion_ciudad_asesor(p_empresa_id uuid, p_ciudad_id uuid, p_fecha_desde date, p_dias integer DEFAULT 7, p_cobertura_id uuid DEFAULT NULL::uuid, p_intervalo_minutos integer DEFAULT 30)
 returns table(fecha date, asesor_id uuid, asesor_nombre text, tipo_vinculacion text, prioridad integer, hora_inicio time without time zone, hora_fin time without time zone)
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_propio uuid;
begin
  v_propio := public.agenda_validar_agenda_propia(p_empresa_id, null);
  return query
    select s.fecha, s.asesor_id, s.asesor_nombre, s.tipo_vinculacion, s.prioridad, s.hora_inicio, s.hora_fin
    from public.agenda_sugerir_horarios_captacion_ciudad(p_empresa_id, p_ciudad_id, p_fecha_desde, p_dias, p_cobertura_id, p_intervalo_minutos) s
    where v_propio is null or s.asesor_id = v_propio;
end;
$function$;
revoke all on function public.agenda_sugerir_horarios_captacion_ciudad_asesor(uuid, uuid, date, integer, uuid, integer) from public, anon;
grant execute on function public.agenda_sugerir_horarios_captacion_ciudad_asesor(uuid, uuid, date, integer, uuid, integer) to authenticated, service_role;
