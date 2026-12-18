-- Conserva permisos de la función 050. Identidad aproximada por correo, luego teléfono y por último token.
-- La huella sigue el formato de huella_ de Apps Script. No se devuelven datos de contacto.
create or replace function public.agenda_salud_inmuebles(p_empresa_id uuid, p_dias integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde date := current_date - greatest(coalesce(p_dias, 30), 1);
begin
  if not public.agenda_tiene_permiso(p_empresa_id, 'informes.ver') then
    raise exception 'No tienes permiso para ver los informes.';
  end if;
  return coalesce((
    with visitas as (
      -- citas del sistema nuevo (no canceladas, no de prueba)
      select i.numero_inmueble as numero, c.fecha as dia, case when contacto.valor is null then c.token_cliente::text
             else left(encode(sha256(convert_to(c.empresa_id::text || '|' || contacto.valor, 'UTF8')), 'hex'), 24)
             end as persona
        from public.agenda_citas c join public.agenda_inmuebles i on i.id = c.inmueble_id and i.empresa_id = c.empresa_id
        cross join lateral (
          select coalesce(
            nullif(regexp_replace(lower(c.cliente_email), '[[:space:]]+', '', 'g'), ''),
            case when length(t.digitos) between 7 and 15 then regexp_replace(t.digitos, '^57(3[0-9]{9})$', '\1') end
          ) as valor
          from (select regexp_replace(c.cliente_telefono, '[^0-9]', '', 'g') as digitos) t
        ) contacto
       where c.empresa_id = p_empresa_id and c.estado <> 'cancelada' and not c.es_prueba and c.fecha between v_desde and current_date
      union all
      -- citas importadas de Calendar (se omiten las que el sistema nuevo ya refleja, para no contarlas dos veces)
      select cc.numero_inmueble, (cc.inicio at time zone 'America/Bogota')::date, nullif(cc.cliente_huella, '')
        from public.agenda_citas_calendar cc
       where cc.empresa_id = p_empresa_id and cc.estado = 'activa' and cc.numero_inmueble is not null
         and (cc.inicio at time zone 'America/Bogota')::date between v_desde and current_date
         and not exists (select 1 from public.agenda_citas c2 where c2.empresa_id = cc.empresa_id and c2.evento_calendar_id = cc.evento_id)
    ),
    por_visita as (
      select numero, count(*) as visitas, count(distinct persona) as personas, max(dia) as ultima
        from visitas group by numero
    ),
    por_interes as (
      select numero_inmueble as numero, count(*) as intereses, count(distinct nullif(contacto_huella, '')) as personas_interes
        from public.agenda_intereses_bot
       where empresa_id = p_empresa_id and numero_inmueble is not null and (fecha at time zone 'America/Bogota')::date >= v_desde
       group by numero_inmueble
    ),
    base as (
      select i.numero_inmueble, i.ciudad, i.tipo_oferta, i.tipo_inmueble, i.valor_canon, i.valor_venta,
             extract(day from now() - i.creado_en)::int as dias_en_sistema,
             coalesce(v.visitas, 0) as visitas, coalesce(v.personas, 0) as personas_visitas, v.ultima as ultima_visita,
             coalesce(t.intereses, 0) as intereses, coalesce(t.personas_interes, 0) as personas_interes
        from public.agenda_inmuebles i
        left join por_visita v on v.numero = i.numero_inmueble
        left join por_interes t on t.numero = i.numero_inmueble
       where i.empresa_id = p_empresa_id and i.disponible
    )
    select jsonb_agg(jsonb_build_object(
        'numero_inmueble', b.numero_inmueble, 'ciudad', b.ciudad, 'tipo_oferta', b.tipo_oferta, 'tipo_inmueble', b.tipo_inmueble,
        'valor_canon', b.valor_canon, 'valor_venta', b.valor_venta, 'dias_en_sistema', b.dias_en_sistema,
        'visitas', b.visitas, 'personas_visitas', b.personas_visitas, 'ultima_visita', b.ultima_visita,
        'intereses', b.intereses, 'personas_interes', b.personas_interes,
        'nivel', case when b.dias_en_sistema >= 30 and b.visitas = 0 and b.intereses = 0 then 'rojo'
                      when b.dias_en_sistema >= 30 and b.visitas <= 1 then 'amarillo'
                      else 'verde' end)
      order by case when b.dias_en_sistema >= 30 and b.visitas = 0 and b.intereses = 0 then 0
                    when b.dias_en_sistema >= 30 and b.visitas <= 1 then 1 else 2 end, b.visitas, b.numero_inmueble)
      from base b
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.agenda_salud_inmuebles(uuid, integer) from public, anon;
grant execute on function public.agenda_salud_inmuebles(uuid, integer) to authenticated, service_role;
