-- 151 · Espejo del inventario de SEDI (leído por su API) y comparación con agenda_inmuebles.
-- Lo llena la función sedi-sincronizar (reloj en sql/152). No toca agenda_inmuebles: solo la compara.
-- Sin datos personales: no guarda propietarios, cuentas bancarias, exarrendatarios ni la copropiedad.
-- Aplicado con autorización de Felipe (18-dic-2026). Para volver atrás: drop table sedi_inmuebles, sedi_sync_estado cascade.

create table if not exists public.sedi_inmuebles (
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  inmueble_id integer not null,              -- InmuebleID de SEDI
  consecutivo integer not null,              -- = agenda_inmuebles.numero_inmueble
  -- Listado general (api_gbi InmueblesConsultar)
  estado_inmueble text,                      -- Libre / Arrendado / Retirado por el propietario
  activo boolean,
  en_crm boolean,
  cantidad_fotos integer,
  -- Publicaciones (API_CRM InmueblesPublicacionesConsultar)
  en_publicaciones boolean not null default false,
  estado_crm text,                           -- Disponible / Rentando / Arrendado / Vendido / Retirado / Alistamiento comercial / En Tramite
  fecha_publicacion timestamptz,
  cod_fincaraiz text, cod_metrocuadrado text, cod_ciencuadras text, cod_paxzu text, cod_proppit text, cod_mercadolibre text,
  -- Comunes (listado y detalle)
  tipo_oferta text, tipo_inmueble text, direccion text, ciudad text, localidad text, barrio text,
  habitaciones smallint, banos smallint, parqueaderos smallint, valor_canon numeric, valor_venta numeric,
  -- Detalle (api_gbi InmueblesDetalladoConsultar)
  uso_inmueble text, pais text, latitud numeric, longitud numeric,
  asesor_captacion text, asesor_comercializacion text,
  ubicacion_llave text, restricciones_visita text, descripcion text,
  canon_tarifa_etiqueta text, canon_tarifa_pct numeric,
  administracion_tarifa_etiqueta text, venta_tarifa_etiqueta text, venta_tarifa_pct numeric,
  tiene_administracion boolean, administracion_incluida boolean,
  valor_admin_1 numeric, valor_admin_2 numeric, valor_admin_3 numeric,
  dias_admin_1 smallint, dias_admin_2 smallint, dias_admin_3 smallint,
  responsable_pago_administracion text,
  asegura_canon boolean, asegura_administracion_ph boolean, pago_predial boolean, pago_anticipado boolean,
  area_construida numeric, area_privada numeric, estrato text,
  -- Control de la sincronización
  huella_lista text,                         -- cambia cuando el listado cambia: pide de nuevo el detalle
  visto_en_lista boolean not null default true,
  lista_en timestamptz,
  detalle_en timestamptz,
  creado_en timestamptz not null default now(),
  primary key (empresa_id, inmueble_id)
);
create unique index if not exists sedi_inmuebles_consecutivo_uq on public.sedi_inmuebles (empresa_id, consecutivo);
create index if not exists sedi_inmuebles_detalle_idx on public.sedi_inmuebles (empresa_id, detalle_en nulls first);

create table if not exists public.sedi_sync_estado (
  empresa_id uuid primary key references public.agenda_empresas(id) on delete cascade,
  aplicar_a_agenda boolean not null default false,   -- sql/152: cuando es true, cada corrida actualiza agenda_inmuebles
  ultima_corrida_en timestamptz,
  ultima_corrida jsonb,
  ultimo_error text,
  ultimo_error_en timestamptz
);

alter table public.sedi_inmuebles enable row level security;
alter table public.sedi_sync_estado enable row level security;
drop policy if exists sedi_inmuebles_leer on public.sedi_inmuebles;
create policy sedi_inmuebles_leer on public.sedi_inmuebles for select to authenticated using (public.agenda_es_admin_o_coord(empresa_id));
drop policy if exists sedi_sync_estado_leer on public.sedi_sync_estado;
create policy sedi_sync_estado_leer on public.sedi_sync_estado for select to authenticated using (public.agenda_es_admin_o_coord(empresa_id));
grant select on public.sedi_inmuebles, public.sedi_sync_estado to authenticated;
grant select, insert, update, delete on public.sedi_inmuebles, public.sedi_sync_estado to service_role;

-- Normaliza para comparar: mayúsculas, sin espacios sobrantes y números sin ceros de más.
create or replace function public.sedi_norm(v text) returns text language sql immutable as $$
  select case
    when v is null then ''
    when btrim(v) ~ '^-?[0-9]+(\.[0-9]+)?$' then trim_scale(btrim(v)::numeric)::text
    else upper(regexp_replace(btrim(v), '\s+', ' ', 'g'))
  end
$$;

-- Diferencias campo por campo entre SEDI (API) y agenda_inmuebles (hoja). Solo lee.
create or replace function public.sedi_diferencias(p_empresa_id uuid)
returns table (consecutivo integer, campo text, valor_sedi text, valor_agenda text)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.agenda_es_admin_o_coord(p_empresa_id) then
    raise exception 'No autorizado';
  end if;
  return query
  select s.consecutivo, v.campo, v.vs, v.va
  from public.sedi_inmuebles s
  join public.agenda_inmuebles a on a.empresa_id = s.empresa_id and a.numero_inmueble = s.consecutivo
  cross join lateral (values
    ('estado_inmueble', s.estado_inmueble, a.estado_inmueble),
    ('estado_crm', s.estado_crm, a.estado_crm),
    ('tipo_oferta', s.tipo_oferta, a.tipo_oferta),
    ('tipo_inmueble', s.tipo_inmueble, a.tipo_inmueble),
    ('uso_inmueble', s.uso_inmueble, a.uso_inmueble),
    ('direccion', s.direccion, a.direccion),
    ('pais', s.pais, a.pais),
    ('ciudad', s.ciudad, a.ciudad),
    ('localidad', s.localidad, a.localidad),
    ('barrio', s.barrio, a.barrio),
    ('latitud', round(s.latitud, 5)::text, round(a.latitud, 5)::text),
    ('longitud', round(s.longitud, 5)::text, round(a.longitud, 5)::text),
    ('asesor_captacion', s.asesor_captacion, a.asesor_captacion),
    ('asesor_comercializacion', s.asesor_comercializacion, a.asesor_comercializacion),
    ('habitaciones', s.habitaciones::text, a.habitaciones::text),
    ('banos', s.banos::text, a.banos::text),
    ('parqueaderos', s.parqueaderos::text, a.parqueaderos::text),
    ('ubicacion_llave', s.ubicacion_llave, a.ubicacion_llave),
    ('restricciones_visita', s.restricciones_visita, a.restricciones_visita),
    ('valor_canon', s.valor_canon::text, a.valor_canon::text),
    ('valor_venta', s.valor_venta::text, a.valor_venta::text),
    ('canon_tarifa_etiqueta', s.canon_tarifa_etiqueta, a.canon_tarifa_etiqueta),
    ('canon_tarifa_comision', s.canon_tarifa_pct::text, a.canon_tarifa_comision::text),
    ('venta_tarifa_etiqueta', s.venta_tarifa_etiqueta, a.venta_tarifa_etiqueta),
    ('venta_tarifa_comision', s.venta_tarifa_pct::text, a.venta_tarifa_comision::text),
    ('tiene_administracion', s.tiene_administracion::text, a.tiene_administracion::text),
    ('administracion_incluida', s.administracion_incluida::text, a.administracion_incluida::text),
    ('valor_administracion', coalesce(s.valor_admin_1, s.valor_admin_2, s.valor_admin_3)::text, a.valor_administracion::text),
    ('codigo_fincaraiz', s.cod_fincaraiz, a.codigo_fincaraiz),
    ('codigo_metrocuadrado', s.cod_metrocuadrado, a.codigo_metrocuadrado),
    ('codigo_ciencuadras', s.cod_ciencuadras, a.codigo_ciencuadras)
  ) as v(campo, vs, va)
  where s.empresa_id = p_empresa_id and s.detalle_en is not null
    and public.sedi_norm(v.vs) is distinct from public.sedi_norm(v.va);
end $$;
revoke all on function public.sedi_diferencias(uuid) from public, anon;
grant execute on function public.sedi_diferencias(uuid) to authenticated, service_role;
