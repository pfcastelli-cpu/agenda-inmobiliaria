-- 128 · Casos automáticos: cada día se crean y se cierran solos a partir de lo que ya llega (correos y datos de Sedi sincronizados).
-- Nadie tiene que revisar a mano:
--   * Terminación: correo TERMINACION con inmueble identificado -> caso; fecha de entrega = vencimiento del contrato (agenda_arrendatarios).
--   * Reparación locativa: correo REPARACION con inmueble -> caso. PQR: correo PQR con inmueble -> caso con plazo de 21 días.
--   * Se cierran solos: PQR con respuesta nuestra o de más de 45 días; terminación cuyo inmueble ya figura Disponible en Sedi y cuya
--     fecha de entrega ya llegó (queda «entregado_sin_acta»: el cierre definitivo sigue exigiendo el acta).
--   * No duplica: si ya hay un caso del mismo tipo para ese inmueble (de Sedi o manual) abierto o cerrado hace menos de 60 días, no crea otro.
-- Cada caso guarda en datos.correos_origen los ids de agenda_inmueble_correos que lo originaron (y origen_datos: qué dato salió de cuál correo).
-- Se programa con pg_cron (sql/129). A mano: select public.agenda_casos_autogenerar();
create or replace function public.agenda_casos_autogenerar(p_empresa uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare e uuid; n_t int := 0; n_m int := 0; n_p int := 0; n_cp int := 0; n_ct int := 0; k int;
begin
  for e in select id from public.agenda_empresas where p_empresa is null or id = p_empresa loop
    -- Terminaciones
    insert into public.agenda_casos (empresa_id, tipo, titulo, contrato_ref, estado, prioridad, fecha_limite, parte, origen, sincroniza_sedi, sedi_estado, datos)
    select e, 'terminacion', left('Terminación · ' || coalesce(i.direccion, 'inmueble ' || c.cod), 200), c.ct, 'aviso_recibido', 3,
           case when a.vencimiento_contrato >= c.primero::date then a.vencimiento_contrato end, 'ambos', 'correo', false, 'no_aplica',
           jsonb_strip_nulls(jsonb_build_object('n_inmueble', c.cod, 'ciudad', i.ciudad, 'fecha_aviso', c.primero::date,
             'fecha_entrega', case when a.vencimiento_contrato >= c.primero::date then a.vencimiento_contrato end,
             'solicitante', case when c.parte = 'propietario' then 'Propietario' else 'Arrendatario' end,
             'correos_origen', to_jsonb(c.ids),
             'origen_datos', jsonb_strip_nulls(jsonb_build_object('fecha_aviso', c.ids[1], 'solicitante', c.ids[1],
                'fecha_entrega', case when a.vencimiento_contrato >= c.primero::date then 'contrato' end))))
    from (select inmueble_cod cod, min(fecha) primero, max(nullif(contrato_ref, '')) ct, (array_agg(parte order by fecha))[1] parte, array_agg(id order by fecha) ids
            from public.agenda_inmueble_correos
           where empresa_id = e and estado = 'activo' and categoria = 'TERMINACION' and nullif(inmueble_cod, '') is not null and fecha > now() - interval '90 days'
           group by 1) c
    left join public.agenda_inmuebles i on i.empresa_id = e and i.numero_inmueble::text = c.cod
    left join public.agenda_arrendatarios a on a.empresa_id = e and a.numero_inmueble::text = c.cod
    where not exists (select 1 from public.agenda_casos k where k.empresa_id = e and k.tipo = 'terminacion' and k.datos->>'n_inmueble' = c.cod
                        and (k.cerrado_en is null or k.cerrado_en > now() - interval '60 days'));
    get diagnostics k = row_count; n_t := n_t + k;
    -- Reparaciones locativas
    insert into public.agenda_casos (empresa_id, tipo, titulo, contrato_ref, estado, prioridad, parte, origen, sincroniza_sedi, sedi_estado, datos)
    select e, 'mantenimiento', left('Reparación · ' || coalesce(i.direccion, 'inmueble ' || c.cod), 200), c.ct, 'inicial', 3, 'interno', 'correo', false, 'no_aplica',
           jsonb_strip_nulls(jsonb_build_object('n_inmueble', c.cod, 'ciudad', i.ciudad, 'correos_origen', to_jsonb(c.ids)))
    from (select inmueble_cod cod, max(nullif(contrato_ref, '')) ct, array_agg(id order by fecha) ids
            from public.agenda_inmueble_correos
           where empresa_id = e and estado = 'activo' and categoria = 'REPARACION' and nullif(inmueble_cod, '') is not null and fecha > now() - interval '60 days'
           group by 1) c
    left join public.agenda_inmuebles i on i.empresa_id = e and i.numero_inmueble::text = c.cod
    where not exists (select 1 from public.agenda_casos k where k.empresa_id = e and k.tipo = 'mantenimiento' and k.datos->>'n_inmueble' = c.cod
                        and (k.cerrado_en is null or k.cerrado_en > now() - interval '60 days'));
    get diagnostics k = row_count; n_m := n_m + k;
    -- PQR (21 días calendario de plazo)
    insert into public.agenda_casos (empresa_id, tipo, titulo, contrato_ref, estado, prioridad, fecha_limite, parte, origen, sincroniza_sedi, sedi_estado, datos)
    select e, 'pqr', left('PQR · ' || coalesce(i.direccion, 'inmueble ' || c.cod), 200), c.ct, 'radicado', 3, c.primero::date + 21, 'interno', 'correo', false, 'no_aplica',
           jsonb_strip_nulls(jsonb_build_object('n_inmueble', c.cod, 'ciudad', i.ciudad, 'canal', 'Correo', 'clase', case when c.peticion then 'peticion' else 'queja' end,
             'correos_origen', to_jsonb(c.ids), 'origen_datos', jsonb_build_object('plazo', c.ids[1], 'clase', c.ids[1])))
    from (select inmueble_cod cod, min(fecha) primero, max(nullif(contrato_ref, '')) ct, bool_or(asunto ~* 'derecho de petici') peticion, array_agg(id order by fecha) ids
            from public.agenda_inmueble_correos
           where empresa_id = e and estado = 'activo' and categoria = 'PQR' and nullif(inmueble_cod, '') is not null and fecha > now() - interval '60 days'
           group by 1) c
    left join public.agenda_inmuebles i on i.empresa_id = e and i.numero_inmueble::text = c.cod
    where not exists (select 1 from public.agenda_casos k where k.empresa_id = e and k.tipo = 'pqr' and k.datos->>'n_inmueble' = c.cod
                        and (k.cerrado_en is null or k.cerrado_en > now() - interval '60 days'));
    get diagnostics k = row_count; n_p := n_p + k;
    -- Cierre automático de PQR: respondida por nosotros (correo saliente) o sin movimiento 45 días
    update public.agenda_casos k set estado = 'respondido', cerrado_en = now()
     where k.empresa_id = e and k.tipo = 'pqr' and k.cerrado_en is null and k.origen = 'correo'
       and (exists (select 1 from public.agenda_inmueble_correos m where m.empresa_id = e and m.estado = 'activo' and m.categoria = 'PQR'
                      and m.inmueble_cod = k.datos->>'n_inmueble' and m.direccion = 'saliente')
            or k.creado_en < now() - interval '45 days');
    get diagnostics k = row_count; n_cp := n_cp + k;
    -- Terminación entregada: inmueble Disponible en Sedi y fecha de entrega cumplida (falta el acta para cerrar)
    update public.agenda_casos k set estado = 'entregado_sin_acta'
     where k.empresa_id = e and k.tipo = 'terminacion' and k.cerrado_en is null and k.estado in ('inicial', 'aviso_recibido', 'propuesta_enviada', 'entrega_programada')
       and (k.datos->>'fecha_entrega') is not null and (k.datos->>'fecha_entrega')::date <= current_date
       and exists (select 1 from public.agenda_inmuebles i where i.empresa_id = e and i.numero_inmueble::text = k.datos->>'n_inmueble' and i.estado_crm = 'Disponible');
    get diagnostics k = row_count; n_ct := n_ct + k;
  end loop;
  return jsonb_build_object('terminaciones_nuevas', n_t, 'reparaciones_nuevas', n_m, 'pqr_nuevas', n_p, 'pqr_cerradas', n_cp, 'terminaciones_entregadas', n_ct);
end $f$;
revoke all on function public.agenda_casos_autogenerar(uuid) from public, anon, authenticated;
grant execute on function public.agenda_casos_autogenerar(uuid) to service_role;
