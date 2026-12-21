-- 153 · Pasa lo que SEDI dice (sedi_inmuebles, sql/151) a agenda_inmuebles. Reemplaza el trabajo de la hoja de Google + Apps Script.
-- La llama sedi-sincronizar al final de cada corrida SOLO si sedi_sync_estado.aplicar_a_agenda = true.
-- Reglas (iguales a sincronizacion/sincronizar-inmuebles.gs, ya contrastadas contra la hoja el 21-dic-2026):
--  · estado_crm: «Arrendado» y «Vendido» de SEDI se guardan como «Arrendado o Vendido»; vacío si no está en publicaciones.
--  · habitaciones, baños y parqueaderos: el valor de SEDI tal cual (0 se queda en 0); valor_administracion = primera fecha que tenga valor (NO se suma).
--  · disponible = estado CRM Disponible/Rentando Y al menos un código de portal (FincaRaíz, Metrocuadrado, Mercado Libre, Cien Cuadras).
--  · Retirado por el propietario o inactivo: no_visto (visto_en_ultima_sincronizacion = false), disponible = false y se limpian códigos de portal.
-- NUNCA toca: no_disponible_*, horarios, tokens, citas_desde, tope_citas_activas, sin_aviso_arrendatario, enlace_ciencuadras.
-- Seguridad: solo service_role; no corre si el espejo está incompleto (menos de 300 inmuebles) o tiene más de 3 horas.
-- Aplicado con autorización de Felipe (21-dic-2026). Para apagarlo: update sedi_sync_estado set aplicar_a_agenda = false.

create or replace function public.sedi_aplicar_a_agenda(p_empresa_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_total integer; v_max timestamptz; v_ins integer := 0; v_upd integer := 0; v_ret integer := 0; v_sin integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'No autorizado'; end if;
  select count(*), max(lista_en) into v_total, v_max from public.sedi_inmuebles where empresa_id = p_empresa_id and visto_en_lista;
  if v_total < 300 or v_max is null or v_max < now() - interval '3 hours' then
    return jsonb_build_object('omitido', 'espejo_incompleto_o_viejo', 'inmuebles', v_total);
  end if;

  -- 1) Inmuebles vigentes: crea los que falten y actualiza los que cambiaron.
  with fuente as (
    select s.empresa_id, s.consecutivo,
      coalesce(s.estado_inmueble, '') as estado_inmueble,
      case lower(coalesce(s.estado_crm, '')) when 'arrendado' then 'Arrendado o Vendido' when 'vendido' then 'Arrendado o Vendido' else coalesce(s.estado_crm, '') end as estado_crm,
      s.tipo_oferta, coalesce(s.tipo_inmueble, '') as tipo_inmueble, coalesce(s.uso_inmueble, '') as uso_inmueble, s.direccion,
      coalesce(s.pais, 'COLOMBIA') as pais, coalesce(s.ciudad, '') as ciudad, coalesce(s.localidad, '') as localidad, coalesce(s.barrio, '') as barrio,
      s.latitud, s.longitud, coalesce(s.asesor_captacion, '') as asesor_captacion, coalesce(s.asesor_comercializacion, '') as asesor_comercializacion,
      s.habitaciones, s.banos, s.parqueaderos,
      coalesce(s.ubicacion_llave, '') as ubicacion_llave, coalesce(s.restricciones_visita, '') as restricciones_visita, coalesce(s.descripcion, '') as descripcion,
      s.valor_canon, s.valor_venta, s.canon_tarifa_pct as canon_tarifa_comision, s.canon_tarifa_etiqueta,
      s.venta_tarifa_pct as venta_tarifa_comision, s.venta_tarifa_etiqueta,
      (lower(coalesce(s.estado_crm, '')) in ('disponible', 'rentando')
        and coalesce(s.cod_metrocuadrado, s.cod_fincaraiz, s.cod_mercadolibre, s.cod_ciencuadras) is not null) as disponible,
      s.cod_metrocuadrado as codigo_metrocuadrado, s.cod_fincaraiz as codigo_fincaraiz, s.cod_ciencuadras as codigo_ciencuadras,
      coalesce(s.tiene_administracion, false) as tiene_administracion, coalesce(s.administracion_incluida, false) as administracion_incluida,
      coalesce(s.valor_admin_1, s.valor_admin_2, s.valor_admin_3) as valor_administracion
    from public.sedi_inmuebles s
    where s.empresa_id = p_empresa_id and s.detalle_en is not null and s.visto_en_lista
      and coalesce(s.activo, false) and coalesce(s.estado_inmueble, '') not ilike 'Retirado%'
      and s.tipo_oferta in ('Venta', 'Arriendo') and length(btrim(coalesce(s.direccion, ''))) > 0
  ), hecho as (
    insert into public.agenda_inmuebles as a (
      empresa_id, numero_inmueble, estado_inmueble, estado_crm, tipo_oferta, tipo_inmueble, uso_inmueble, direccion, pais, ciudad, localidad, barrio,
      latitud, longitud, asesor_captacion, asesor_comercializacion, habitaciones, banos, parqueaderos, ubicacion_llave, restricciones_visita, descripcion,
      valor_canon, valor_venta, canon_tarifa_comision, canon_tarifa_etiqueta, venta_tarifa_comision, venta_tarifa_etiqueta, disponible,
      codigo_metrocuadrado, codigo_fincaraiz, codigo_ciencuadras, tiene_administracion, administracion_incluida, valor_administracion,
      visto_en_ultima_sincronizacion, veces_no_visto, sincronizado_en)
    select empresa_id, consecutivo, estado_inmueble, estado_crm, tipo_oferta, tipo_inmueble, uso_inmueble, direccion, pais, ciudad, localidad, barrio,
      latitud, longitud, asesor_captacion, asesor_comercializacion, habitaciones, banos, parqueaderos, ubicacion_llave, restricciones_visita, descripcion,
      valor_canon, valor_venta, canon_tarifa_comision, canon_tarifa_etiqueta, venta_tarifa_comision, venta_tarifa_etiqueta, disponible,
      codigo_metrocuadrado, codigo_fincaraiz, codigo_ciencuadras, tiene_administracion, administracion_incluida, valor_administracion,
      true, 0, now()
    from fuente
    on conflict (empresa_id, numero_inmueble) do update set
      estado_inmueble = excluded.estado_inmueble, estado_crm = excluded.estado_crm, tipo_oferta = excluded.tipo_oferta, tipo_inmueble = excluded.tipo_inmueble,
      uso_inmueble = excluded.uso_inmueble, direccion = excluded.direccion, pais = excluded.pais, ciudad = excluded.ciudad, localidad = excluded.localidad,
      barrio = excluded.barrio, latitud = excluded.latitud, longitud = excluded.longitud, asesor_captacion = excluded.asesor_captacion,
      asesor_comercializacion = excluded.asesor_comercializacion, habitaciones = excluded.habitaciones, banos = excluded.banos, parqueaderos = excluded.parqueaderos,
      ubicacion_llave = excluded.ubicacion_llave, restricciones_visita = excluded.restricciones_visita, descripcion = excluded.descripcion,
      valor_canon = excluded.valor_canon, valor_venta = excluded.valor_venta, canon_tarifa_comision = excluded.canon_tarifa_comision,
      canon_tarifa_etiqueta = excluded.canon_tarifa_etiqueta, venta_tarifa_comision = excluded.venta_tarifa_comision, venta_tarifa_etiqueta = excluded.venta_tarifa_etiqueta,
      disponible = excluded.disponible, codigo_metrocuadrado = excluded.codigo_metrocuadrado, codigo_fincaraiz = excluded.codigo_fincaraiz,
      codigo_ciencuadras = excluded.codigo_ciencuadras, tiene_administracion = excluded.tiene_administracion, administracion_incluida = excluded.administracion_incluida,
      valor_administracion = excluded.valor_administracion, visto_en_ultima_sincronizacion = true, veces_no_visto = 0, sincronizado_en = now()
    where (a.estado_inmueble, a.estado_crm, a.tipo_oferta, a.tipo_inmueble, a.uso_inmueble, a.direccion, a.pais, a.ciudad, a.localidad, a.barrio,
        a.latitud, a.longitud, a.asesor_captacion, a.asesor_comercializacion, a.habitaciones, a.banos, a.parqueaderos, a.ubicacion_llave, a.restricciones_visita,
        a.descripcion, a.valor_canon, a.valor_venta, a.canon_tarifa_comision, a.canon_tarifa_etiqueta, a.venta_tarifa_comision, a.venta_tarifa_etiqueta,
        a.disponible, a.codigo_metrocuadrado, a.codigo_fincaraiz, a.codigo_ciencuadras, a.tiene_administracion, a.administracion_incluida, a.valor_administracion,
        a.visto_en_ultima_sincronizacion, a.veces_no_visto)
      is distinct from
       (excluded.estado_inmueble, excluded.estado_crm, excluded.tipo_oferta, excluded.tipo_inmueble, excluded.uso_inmueble, excluded.direccion, excluded.pais,
        excluded.ciudad, excluded.localidad, excluded.barrio, excluded.latitud, excluded.longitud, excluded.asesor_captacion, excluded.asesor_comercializacion,
        excluded.habitaciones, excluded.banos, excluded.parqueaderos, excluded.ubicacion_llave, excluded.restricciones_visita, excluded.descripcion,
        excluded.valor_canon, excluded.valor_venta, excluded.canon_tarifa_comision, excluded.canon_tarifa_etiqueta, excluded.venta_tarifa_comision,
        excluded.venta_tarifa_etiqueta, excluded.disponible, excluded.codigo_metrocuadrado, excluded.codigo_fincaraiz, excluded.codigo_ciencuadras,
        excluded.tiene_administracion, excluded.administracion_incluida, excluded.valor_administracion, true, 0)
    returning (xmax = 0) as nuevo
  )
  select count(*) filter (where nuevo), count(*) filter (where not nuevo) into v_ins, v_upd from hecho;

  -- 2) Retirados por el propietario o inactivos: igual que cuando la hoja dejaba de traerlos.
  update public.agenda_inmuebles a set
    visto_en_ultima_sincronizacion = false, veces_no_visto = greatest(a.veces_no_visto, 1), disponible = false,
    codigo_metrocuadrado = s.cod_metrocuadrado, codigo_fincaraiz = s.cod_fincaraiz, codigo_ciencuadras = s.cod_ciencuadras, sincronizado_en = now()
  from public.sedi_inmuebles s
  where a.empresa_id = p_empresa_id and s.empresa_id = a.empresa_id and s.consecutivo = a.numero_inmueble and s.detalle_en is not null
    and (not coalesce(s.activo, false) or coalesce(s.estado_inmueble, '') ilike 'Retirado%')
    and (a.visto_en_ultima_sincronizacion or a.disponible or a.veces_no_visto < 1
         or a.codigo_metrocuadrado is distinct from s.cod_metrocuadrado or a.codigo_fincaraiz is distinct from s.cod_fincaraiz or a.codigo_ciencuadras is distinct from s.cod_ciencuadras);
  get diagnostics v_ret = row_count;

  -- 3) Inmuebles de la agenda que SEDI ya no lista (p. ej. de prueba): no vistos.
  update public.agenda_inmuebles a set visto_en_ultima_sincronizacion = false, veces_no_visto = greatest(a.veces_no_visto, 1), disponible = false, sincronizado_en = now()
  where a.empresa_id = p_empresa_id and a.visto_en_ultima_sincronizacion
    and not exists (select 1 from public.sedi_inmuebles s where s.empresa_id = a.empresa_id and s.consecutivo = a.numero_inmueble);
  get diagnostics v_sin = row_count;

  return jsonb_build_object('creados', v_ins, 'actualizados', v_upd, 'retirados', v_ret, 'sin_sedi', v_sin);
end $$;
revoke all on function public.sedi_aplicar_a_agenda(uuid) from public, anon, authenticated;
grant execute on function public.sedi_aplicar_a_agenda(uuid) to service_role;
