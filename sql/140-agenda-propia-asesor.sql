-- 140: Un asesor (rol "asesor", no administrador) puede ver horarios y asignarse sus propias citas.
-- Problema: las funciones de horarios y de crear cita corren con los permisos de quien llama (SECURITY INVOKER) y la
-- tabla agenda_asesores solo la lee un administrador (sql/002). Para un asesor la lista de asesores llegaba vacía:
-- "Ver horarios" no devolvía nada y crear la cita fallaba con "Asesor no válido para esta empresa".
-- Solución: (1) permiso editable por el administrador por asesor; (2) funciones SECURITY DEFINER que validan ellas
-- mismas quién es la persona y qué permiso tiene. Administradores y coordinadores no cambian de comportamiento.

-- 1) Permiso por asesor (lo edita el administrador en Administración > Equipo). De planta: activado, como mover/cancelar.
alter table public.agenda_asesores add column if not exists permiso_asignar_citas boolean not null default false;
update public.agenda_asesores set permiso_asignar_citas = true where tipo_vinculacion = 'planta' and not permiso_asignar_citas;

-- 2) Valida a quien llama. Devuelve el id de asesor al que queda limitado (null = administrador/coordinador, sin límite).
create or replace function public.agenda_validar_agenda_propia(p_empresa_id uuid, p_asesor_id uuid default null)
 returns uuid
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_rol text;
  v_id uuid;
  v_permiso boolean;
begin
  select m.rol into v_rol from public.agenda_miembros m
   where m.empresa_id = p_empresa_id and m.usuario_id = auth.uid() and m.activo limit 1;
  if not found then
    raise exception 'No perteneces a esta empresa';
  end if;
  if v_rol <> 'asesor' then
    return null;
  end if;
  select a.id, a.permiso_asignar_citas into v_id, v_permiso from public.agenda_asesores a
   where a.empresa_id = p_empresa_id and a.activo and a.usuario_id = auth.uid() limit 1;
  if not found or not coalesce(v_permiso, false) then
    raise exception 'Tu administrador aún no te dio permiso para asignarte citas.';
  end if;
  if p_asesor_id is not null and p_asesor_id <> v_id then
    raise exception 'Solo puedes asignarte citas a ti mismo.';
  end if;
  return v_id;
end;
$function$;
revoke all on function public.agenda_validar_agenda_propia(uuid, uuid) from public, anon;
grant execute on function public.agenda_validar_agenda_propia(uuid, uuid) to authenticated, service_role;

-- 3) Horarios para la agenda interna (los portales públicos siguen usando agenda_sugerir_horarios sin cambios).
--    A un asesor solo le devuelve los horarios de su propia agenda.
create or replace function public.agenda_sugerir_horarios_asesor(p_empresa_id uuid, p_inmueble_id uuid, p_fecha date, p_intervalo_minutos integer default 30)
 returns table(asesor_id uuid, asesor_nombre text, tipo_vinculacion text, prioridad integer, hora_inicio time without time zone, hora_fin time without time zone, distancia_km_mas_cercana numeric, tipo_slot text)
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_propio uuid;
begin
  v_propio := public.agenda_validar_agenda_propia(p_empresa_id, null);
  if not exists (select 1 from public.agenda_inmuebles i where i.id = p_inmueble_id and i.empresa_id = p_empresa_id) then
    raise exception 'Inmueble no válido para esta empresa';
  end if;
  return query
    select s.asesor_id, s.asesor_nombre, s.tipo_vinculacion, s.prioridad, s.hora_inicio, s.hora_fin, s.distancia_km_mas_cercana, s.tipo_slot
    from public.agenda_sugerir_horarios(p_empresa_id, p_inmueble_id, p_fecha, p_intervalo_minutos) s
    where v_propio is null or s.asesor_id = v_propio;
end;
$function$;
revoke all on function public.agenda_sugerir_horarios_asesor(uuid, uuid, date, integer) from public, anon;
grant execute on function public.agenda_sugerir_horarios_asesor(uuid, uuid, date, integer) to authenticated, service_role;

-- 4) Crear cita interna: misma función de sql/092, ahora SECURITY DEFINER y con la validación del permiso.
create or replace function public.agenda_crear_cita_interna(p_empresa_id uuid, p_asesor_id uuid, p_fecha date, p_hora_inicio time without time zone, p_inmueble_id uuid DEFAULT NULL::uuid, p_cliente_nombre text DEFAULT ''::text, p_cliente_telefono text DEFAULT ''::text, p_cliente_email text DEFAULT ''::text, p_notas text DEFAULT ''::text, p_tipo_cita text DEFAULT 'visita_cliente'::text, p_titulo text DEFAULT ''::text, p_direccion_libre text DEFAULT ''::text, p_ciudad_libre text DEFAULT ''::text, p_duracion_minutos integer DEFAULT NULL::integer, p_cobertura_id uuid DEFAULT NULL::uuid, p_tipo_inmueble_captacion text DEFAULT NULL::text, p_valor_estimado_captacion numeric DEFAULT NULL::numeric, p_mandato_exclusivo boolean DEFAULT NULL::boolean, p_origen_captacion text DEFAULT NULL::text, p_forzar boolean DEFAULT false, p_modalidad text DEFAULT 'presencial'::text, p_enlace_virtual text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cfg record;
  v_asesor record;
  v_hora_fin time;
  v_id uuid;
  v_duracion int;
  v_alm_activo boolean;
  v_alm_inicio time;
  v_alm_fin time;
  v_minimo timestamp;
  v_forzar boolean := coalesce(p_forzar, false);
begin
  if not exists (
    select 1 from public.agenda_miembros m
    where m.empresa_id = p_empresa_id and m.usuario_id = auth.uid() and m.activo
  ) then
    raise exception 'No perteneces a esta empresa';
  end if;
  -- Un asesor solo puede asignarse citas a sí mismo y solo si el administrador le dio el permiso.
  perform public.agenda_validar_agenda_propia(p_empresa_id, p_asesor_id);
  if p_tipo_cita not in ('visita_cliente','inventario','inspeccion','captacion','otro','entrega_inmueble','llaves','firma_contrato','fotografia','mantenimiento','reunion_cliente','tramite','reunion_interna') then
    raise exception 'Tipo de cita no válido: %', p_tipo_cita;
  end if;
  if coalesce(p_modalidad, 'presencial') not in ('presencial','virtual') then
    raise exception 'Modalidad no válida';
  end if;
  if v_forzar and not public.agenda_puede_cruzar(p_empresa_id) then
    raise exception 'Tu empresa no permite agendar sobre un horario ocupado. Pide a un administrador que lo haga.';
  end if;
  if (p_fecha + p_hora_inicio) < (now() at time zone 'America/Bogota') then
    raise exception 'Esa hora ya pasó. Elige una fecha y hora posteriores a la actual.';
  end if;

  select * into v_cfg from public.agenda_configuracion where empresa_id = p_empresa_id;
  if not found then
    raise exception 'No hay configuración para esta empresa';
  end if;
  select * into v_asesor from public.agenda_asesores a where a.id = p_asesor_id and a.empresa_id = p_empresa_id and a.activo;
  if not found then
    raise exception 'Asesor no válido para esta empresa';
  end if;
  if p_tipo_cita = 'visita_cliente' and (p_cliente_nombre is null or p_cliente_nombre = '') then
    raise exception 'El nombre del cliente es obligatorio para una visita con cliente';
  end if;
  if p_inmueble_id is not null then
    if not exists (select 1 from public.agenda_inmuebles i where i.id = p_inmueble_id and i.empresa_id = p_empresa_id) then
      raise exception 'Inmueble no válido para esta empresa';
    end if;
  elsif p_tipo_cita in ('visita_cliente','inventario','inspeccion','entrega_inmueble','fotografia','mantenimiento') then
    raise exception 'Este tipo de cita requiere un inmueble existente';
  end if;

  v_duracion := coalesce(p_duracion_minutos, case p_tipo_cita when 'captacion' then 90 when 'fotografia' then 90 when 'entrega_inmueble' then 60 when 'firma_contrato' then 60 when 'mantenimiento' then 60 when 'tramite' then 60 when 'reunion_interna' then 60 when 'reunion_cliente' then 45 when 'llaves' then 30 else v_cfg.duracion_visita_minutos end);
  if v_duracion is null or v_duracion <= 0 then
    raise exception 'La duración debe ser mayor a cero minutos';
  end if;
  v_hora_fin := p_hora_inicio + (v_duracion || ' minutes')::interval;

  perform public.agenda_bloquear_dia(p_empresa_id, p_fecha);

  if not v_forzar then
    if p_inmueble_id is not null then
      if not public.agenda_slot_disponible(p_empresa_id, p_asesor_id, p_inmueble_id, p_fecha, p_hora_inicio, v_hora_fin) then
        raise exception 'Ese horario ya no está disponible';
      end if;
    else
      v_alm_activo := coalesce(v_asesor.almuerzo_activo, v_cfg.almuerzo_activo);
      v_alm_inicio := coalesce(v_asesor.almuerzo_inicio, v_cfg.almuerzo_inicio);
      v_alm_fin := coalesce(v_asesor.almuerzo_fin, v_cfg.almuerzo_fin);
      if v_alm_activo and p_hora_inicio < v_alm_fin and v_hora_fin > v_alm_inicio then
        raise exception 'Ese horario cae en el horario de almuerzo del asesor';
      end if;
      v_minimo := (now() at time zone 'America/Bogota') + (case when p_tipo_cita = 'captacion' then coalesce(v_asesor.horas_minimas_anticipacion_captacion, v_cfg.horas_minimas_anticipacion_captacion, v_cfg.horas_minimas_anticipacion, 0) else coalesce(v_asesor.horas_minimas_anticipacion, v_cfg.horas_minimas_anticipacion, 0) end || ' hours')::interval;
      if (p_fecha + p_hora_inicio) < v_minimo then
        raise exception 'Ese horario no cumple la anticipación mínima configurada';
      end if;
      if not public.agenda_slot_disponible_captacion(p_empresa_id, p_asesor_id, p_fecha, p_hora_inicio, v_hora_fin) then
        raise exception 'Ese horario ya no está disponible';
      end if;
    end if;
  else
    perform set_config('agenda.cruce_autorizado', 'on', true);
  end if;

  insert into public.agenda_citas (
    empresa_id, inmueble_id, asesor_id, fecha, hora_inicio, hora_fin,
    cliente_nombre, cliente_telefono, cliente_email, notas, creado_por,
    tipo_cita, titulo, direccion_libre, ciudad_libre,
    cobertura_id, tipo_inmueble_captacion, valor_estimado_captacion, mandato_exclusivo, origen_captacion,
    cruce_autorizado, cruce_autorizado_por, modalidad, enlace_virtual
  ) values (
    p_empresa_id, p_inmueble_id, p_asesor_id, p_fecha, p_hora_inicio, v_hora_fin,
    nullif(coalesce(p_cliente_nombre, ''), ''), coalesce(p_cliente_telefono, ''), coalesce(p_cliente_email, ''), p_notas, auth.uid(),
    p_tipo_cita, p_titulo, p_direccion_libre, p_ciudad_libre,
    p_cobertura_id, p_tipo_inmueble_captacion, p_valor_estimado_captacion, p_mandato_exclusivo, p_origen_captacion,
    v_forzar, case when v_forzar then auth.uid() end, coalesce(p_modalidad, 'presencial'), nullif(btrim(coalesce(p_enlace_virtual, '')), '')
  ) returning id into v_id;

  return v_id;
end;
$function$;
revoke all on function public.agenda_crear_cita_interna(uuid, uuid, date, time, uuid, text, text, text, text, text, text, text, text, integer, uuid, text, numeric, boolean, text, boolean, text, text) from public, anon;
grant execute on function public.agenda_crear_cita_interna(uuid, uuid, date, time, uuid, text, text, text, text, text, text, text, text, integer, uuid, text, numeric, boolean, text, boolean, text, text) to authenticated, service_role;
