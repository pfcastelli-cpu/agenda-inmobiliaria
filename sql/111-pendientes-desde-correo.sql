-- 111 · Pendientes que llegan desde los correos (asambleas, terminaciones, entregas)
-- NO aplicado todavía en producción (pendiente de la orden de Felipe).
--
-- El vigilante de correos (Apps Script) manda cada hilo ya clasificado a la función `recibir-pendiente-correo`,
-- que llama a esta función con service_role. Idempotente: la misma `clave` actualiza, no duplica.
-- Lo que ya cerró o descartó una persona NO se reabre solo, pero sí se actualizan sus fechas y datos.
--
-- Convenciones de `datos` (jsonb) para estos tipos:
--   terminacion/entrega: direccion, contrato, fecha_aviso, clasificacion (SEGURA|ACUERDO|PRORROGA|EXTEMPORANEA|REVISAR),
--                        fecha_vencimiento_contrato, enlace_hoja
--   asamblea:            copropiedad, hora, lugar, modalidad, fecha_limite_poderes, propietarios, drive_pdf,
--                        drive_correo, confianza
--   todos:               por_confirmar (true = la IA no está segura; va a la bandeja «Por confirmar»)
-- `fecha_limite` guarda la fecha DEL EVENTO (entrega o asamblea); es la que ordena la vista por mes.

create or replace function public.agenda_pendiente_ingestar(p_empresa_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_item jsonb;
  v_resp text;
  v_uid uuid;
  v_num integer;
  v_nuevos integer := 0;
  v_actualizados integer := 0;
  v_ignorados integer := 0;
  v_existia boolean;
begin
  if jsonb_typeof(p_items) <> 'array' then raise exception 'p_items debe ser una lista'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item->>'tipo') not in ('asamblea','terminacion','entrega','respuesta','otro')
       or coalesce(v_item->>'clave','') = '' or coalesce(v_item->>'titulo','') = '' then
      v_ignorados := v_ignorados + 1; continue;
    end if;
    v_num := case when coalesce(v_item->>'numero_inmueble','') ~ '^[0-9]{1,9}$' then (v_item->>'numero_inmueble')::integer end;
    v_resp := '';
    v_uid := null;
    if v_num is not null then
      select coalesce(nullif(btrim(coalesce(i.asesor_comercializacion,'')),''), nullif(btrim(coalesce(i.asesor_captacion,'')),''), '')
        into v_resp from public.agenda_inmuebles i where i.empresa_id = p_empresa_id and i.numero_inmueble = v_num limit 1;
      v_resp := coalesce(v_resp, '');
      -- Solo hay cuenta de acceso si la ficha del asesor ya tiene usuario vinculado.
      select a.usuario_id into v_uid from public.agenda_asesores a
        where a.empresa_id = p_empresa_id and a.usuario_id is not null and v_resp <> ''
          and public.agenda_norm(a.nombre) = public.agenda_norm(v_resp) limit 1;
    end if;
    select exists(select 1 from public.agenda_pendientes where empresa_id = p_empresa_id and clave = v_item->>'clave') into v_existia;
    insert into public.agenda_pendientes (empresa_id, tipo, origen, numero_inmueble, titulo, detalle, clave,
                                          responsable_nombre, responsable_usuario_id, nivel, fecha_limite, datos)
    values (p_empresa_id, v_item->>'tipo', 'correo', v_num, left(v_item->>'titulo', 300), left(coalesce(v_item->>'detalle',''), 2000),
            v_item->>'clave', v_resp, v_uid, 1,
            case when coalesce(v_item->>'fecha_limite','') ~ '^\d{4}-\d{2}-\d{2}$' then (v_item->>'fecha_limite')::date end,
            coalesce(v_item->'datos', '{}'::jsonb))
    on conflict (empresa_id, clave) where clave is not null do update set
      tipo = excluded.tipo,   -- una terminación puede pasar a entrega en el mismo hilo
      titulo = excluded.titulo,
      detalle = excluded.detalle,
      fecha_limite = excluded.fecha_limite,
      numero_inmueble = coalesce(excluded.numero_inmueble, public.agenda_pendientes.numero_inmueble),
      responsable_nombre = case when public.agenda_pendientes.responsable_nombre = '' then excluded.responsable_nombre else public.agenda_pendientes.responsable_nombre end,
      responsable_usuario_id = coalesce(public.agenda_pendientes.responsable_usuario_id, excluded.responsable_usuario_id),
      datos = public.agenda_pendientes.datos || excluded.datos,
      actualizado_en = now();
    -- El hilo ya terminó (entregado / cancelado): se cierra solo, salvo que una persona ya lo haya gestionado.
    if (v_item->>'cerrar') = 'true' then
      update public.agenda_pendientes set estado = 'cerrado', cerrado_en = now(), cierre_tipo = 'automatico',
             nota_cierre = coalesce(nullif(left(v_item->>'nota_cierre', 300), ''), 'El correo indica que ya se entregó o se canceló.'), actualizado_en = now()
       where empresa_id = p_empresa_id and clave = v_item->>'clave' and estado in ('abierto','en_proceso');
    end if;
    if v_existia then v_actualizados := v_actualizados + 1; else v_nuevos := v_nuevos + 1; end if;
  end loop;
  return jsonb_build_object('nuevos', v_nuevos, 'actualizados', v_actualizados, 'ignorados', v_ignorados);
end;
$$;
revoke all on function public.agenda_pendiente_ingestar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.agenda_pendiente_ingestar(uuid, jsonb) to service_role;

-- Nota: lo vencido NO se archiva solo (Felipe quiere ver lo pasado que sigue pendiente). Lo cierra una persona, o la función
-- de ingesta cuando el hilo pasa a ENTREGADO/CANCELADA (el vigilante manda cerrado=true en `datos`; ver recibir-pendiente-correo).

-- Los asesores con acceso necesitan ver los pendientes de correo con «por_confirmar» solo si son suyos: ya lo cubre
-- agenda_puede_ver_pendiente (responsable = su usuario). La bandeja «Por confirmar» la ve solo administración y coordinación
-- porque la vista la oculta a los asesores y, sin responsable, la base ya no se los entrega.

-- Recibido automático: una terminación/entrega cuya fecha ya llegó se cierra sola cuando Sedi (agenda_inmuebles, que se
-- sincroniza) ya muestra el inmueble como «Disponible», es decir, el arrendatario lo entregó. Si el inmueble sigue «Rentando»
-- o la fecha no ha llegado, no se toca. La corrida diaria va a las 6:45 a. m. de Bogotá, justo después de re-evaluar portales.
create or replace function public.agenda_pendientes_cerrar_recibidos(p_empresa_id uuid default null)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare v_n integer;
begin
  update public.agenda_pendientes p set estado = 'cerrado', cerrado_en = now(), cierre_tipo = 'automatico', actualizado_en = now(),
         nota_cierre = 'Sedi ya muestra el inmueble como Disponible: se recibió.'
   where p.origen = 'correo' and p.tipo in ('terminacion','entrega') and p.estado in ('abierto','en_proceso')
     and (p_empresa_id is null or p.empresa_id = p_empresa_id)
     and p.fecha_limite is not null and p.fecha_limite <= (now() at time zone 'America/Bogota')::date
     and exists (select 1 from public.agenda_inmuebles i
                  where i.empresa_id = p.empresa_id and i.numero_inmueble = p.numero_inmueble
                    and public.agenda_norm(i.estado_crm) = 'disponible');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.agenda_pendientes_cerrar_recibidos(uuid) from public, anon, authenticated;
grant execute on function public.agenda_pendientes_cerrar_recibidos(uuid) to service_role;
select cron.schedule('pendientes-cerrar-recibidos', '45 11 * * *', $job$ select public.agenda_pendientes_cerrar_recibidos(); $job$);
