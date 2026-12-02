-- 130 · Relleno de procedencia: a los casos creados por correo ANTES de que existiera datos.correos_origen (sql/128 versión 2)
-- se les anota qué correos los originaron (mismo inmueble y mismo tema, dentro de los 90 días anteriores a su creación).
-- Solo toca casos origen='correo' que aún no tienen correos_origen. Re-ejecutable sin efecto.
update public.agenda_casos k
   set datos = k.datos || jsonb_strip_nulls(jsonb_build_object(
         'correos_origen', to_jsonb(x.ids),
         'origen_datos', case k.tipo
            when 'terminacion' then jsonb_build_object('fecha_aviso', x.ids[1], 'solicitante', x.ids[1], 'fecha_entrega', case when k.datos ? 'fecha_entrega' then 'contrato' end)
            when 'pqr' then jsonb_build_object('plazo', x.ids[1], 'clase', x.ids[1])
            else null end))
  from (select k2.id caso_id,
               (select array_agg(m.id order by m.fecha) from public.agenda_inmueble_correos m
                 where m.empresa_id = k2.empresa_id and m.estado = 'activo' and m.inmueble_cod = k2.datos->>'n_inmueble'
                   and m.categoria = case k2.tipo when 'terminacion' then 'TERMINACION' when 'mantenimiento' then 'REPARACION' else 'PQR' end
                   and m.fecha > k2.creado_en - interval '90 days') ids
          from public.agenda_casos k2
         where k2.origen = 'correo' and not (k2.datos ? 'correos_origen')) x
 where k.id = x.caso_id and x.ids is not null;
