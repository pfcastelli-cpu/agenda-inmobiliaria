-- 149 · Cambios de publicación pedidos por propietarios (solicitud -> SEDI -> portales -> aviso al propietario).
-- APLICADO 2026-12-18 con permiso de Felipe (migración «cambios_publicacion»).
-- Flujo: recibida -> por_validar -> aprobada -> en_proceso -> guardada_en_sedi -> esperando_portales -> verificada -> notificada
--        (rechazada y error son salidas). El robot/robot-asistido usa service_role; las personas, las funciones de abajo.
-- Reglas de negocio que impone la base (no solo el front):
--   * Solo se aprueba solo (auto) si quien pide es un contacto verificado del propietario de ESE inmueble Y el cambio es de
--     descripción o características. Precio, estado de publicación, fotos y «otro» siempre los valida una persona.
--   * No se puede avisar al propietario («notificada») mientras algún portal siga pendiente, desactualizado o con error.
-- Datos personales (Ley 1581): los contactos autorizados se guardan solo como huella (sha256 recortado), nunca en claro.
-- La huella de correo es la misma de huella_() del Apps Script; en celular se normaliza (quita 57 y símbolos).

-- ------------------------------------------------------------------ 1) huella de contacto
create or replace function public.agenda_huella_contacto(p_empresa_id uuid, p_tipo text, p_valor text)
returns text language sql immutable set search_path = '' as $$
  select case when y.v is null then null
              else left(encode(sha256(convert_to(p_empresa_id::text || '|' || y.v, 'UTF8')), 'hex'), 24) end
    from (
      select case
        when p_tipo = 'correo' then nullif(regexp_replace(lower(coalesce(p_valor, '')), '[[:space:]]+', '', 'g'), '')
        when p_tipo = 'celular' then (
          select case when length(x.d) between 7 and 15 then regexp_replace(x.d, '^57(3[0-9]{9})$', '\1') end
            from (select regexp_replace(coalesce(p_valor, ''), '[^0-9]', '', 'g') as d) x)
      end as v
    ) y
$$;
revoke all on function public.agenda_huella_contacto(uuid, text, text) from public, anon;
grant execute on function public.agenda_huella_contacto(uuid, text, text) to authenticated, service_role;

-- ------------------------------------------------------------------ 2) contactos autorizados del propietario
create table if not exists public.agenda_propietarios_contactos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  numero_inmueble integer not null,
  tipo text not null check (tipo in ('correo', 'celular')),
  huella text not null,
  fuente text not null default 'manual',
  activo boolean not null default true,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  unique (empresa_id, numero_inmueble, tipo, huella)
);
create index if not exists agenda_prop_contactos_idx on public.agenda_propietarios_contactos (empresa_id, numero_inmueble) where activo;

-- ------------------------------------------------------------------ 3) solicitudes de cambio
create table if not exists public.agenda_cambios_publicacion (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  numero_inmueble integer not null,
  inmueble_id uuid references public.agenda_inmuebles(id) on delete set null,
  canal text not null check (canal in ('whatsapp', 'correo', 'formulario', 'telefono', 'interno')),
  tipo_cambio text not null check (tipo_cambio in ('descripcion', 'caracteristicas', 'precio', 'fotos', 'estado_publicacion', 'otro')),
  cambios jsonb not null default '{}'::jsonb,            -- p. ej. {"habitaciones": {"antes": 1, "despues": 2}}
  texto_agregar text,                                      -- frase que el propietario pidió sumar a la descripción
  texto_original text,                                     -- lo que escribió el propietario (evidencia)
  contacto_tipo text check (contacto_tipo in ('correo', 'celular')),
  contacto_huella text,
  notificar_a text,                                        -- correo donde se avisa al propietario (el que escribió o el del contacto)
  verificado boolean not null default false,
  verificado_metodo text check (verificado_metodo in ('contacto_autorizado', 'manual')),
  verificado_por uuid,
  requiere_validacion boolean not null default true,
  auto_aprobada boolean not null default false,
  estado text not null default 'recibida' check (estado in (
    'recibida', 'por_validar', 'aprobada', 'en_proceso', 'guardada_en_sedi', 'esperando_portales',
    'verificada', 'notificada', 'rechazada', 'error')),
  nota text,
  error text,
  intentos integer not null default 0,
  asignado_a uuid,
  aprobado_por uuid,
  aprobado_en timestamptz,
  vence_en timestamptz not null default (now() + interval '8 hours'),
  sedi_guardado_en timestamptz,
  portales_verificados_en timestamptz,
  propietario_avisado_en timestamptz,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists agenda_cambios_pub_idx on public.agenda_cambios_publicacion (empresa_id, estado, creado_en desc);
create index if not exists agenda_cambios_pub_inm_idx on public.agenda_cambios_publicacion (empresa_id, numero_inmueble);

create table if not exists public.agenda_cambios_publicacion_portales (
  id uuid primary key default gen_random_uuid(),
  cambio_id uuid not null references public.agenda_cambios_publicacion(id) on delete cascade,
  empresa_id uuid not null,
  portal text not null check (portal in ('patrimonios', 'fincaraiz', 'metrocuadrado', 'ciencuadras', 'mercadolibre')),
  codigo text,
  url text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'verificado', 'desactualizado', 'no_aplica', 'error')),
  detalle text,
  verificado_en timestamptz,
  unique (cambio_id, portal)
);

create table if not exists public.agenda_cambios_publicacion_eventos (
  id uuid primary key default gen_random_uuid(),
  cambio_id uuid not null references public.agenda_cambios_publicacion(id) on delete cascade,
  empresa_id uuid not null,
  evento text not null,
  detalle text,                                            -- sin datos personales
  actor uuid default auth.uid(),
  creado_en timestamptz not null default now()
);
create index if not exists agenda_cambios_pub_ev_idx on public.agenda_cambios_publicacion_eventos (cambio_id, creado_en);

alter table public.agenda_propietarios_contactos enable row level security;
alter table public.agenda_cambios_publicacion enable row level security;
alter table public.agenda_cambios_publicacion_portales enable row level security;
alter table public.agenda_cambios_publicacion_eventos enable row level security;

-- Lectura: administrador y coordinador. Escritura: solo por las funciones de abajo (nada de insert/update directo).
do $$
declare t text;
begin
  foreach t in array array['agenda_cambios_publicacion', 'agenda_cambios_publicacion_portales', 'agenda_cambios_publicacion_eventos'] loop
    execute format('drop policy if exists %I on public.%I', t || '_leer', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.agenda_gestiona_casos(empresa_id))', t || '_leer', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
-- Los contactos (aunque sean huellas) no se leen desde el navegador: solo service_role y las funciones.
revoke all on public.agenda_propietarios_contactos from anon, authenticated;
grant select, insert, update, delete on public.agenda_propietarios_contactos to service_role;

-- ------------------------------------------------------------------ 4) funciones
create or replace function public.agenda_cambio_es_servicio()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(auth.role(), '') = 'service_role'
$$;

-- Registrar un contacto autorizado del propietario (administrador/coordinador).
create or replace function public.agenda_propietario_contacto_guardar(p_empresa_id uuid, p_numero integer, p_tipo text, p_valor text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_h text;
begin
  if not (public.agenda_cambio_es_servicio() or public.agenda_gestiona_casos(p_empresa_id)) then
    raise exception 'No tienes permiso para registrar contactos de propietarios.';
  end if;
  v_h := public.agenda_huella_contacto(p_empresa_id, p_tipo, p_valor);
  if v_h is null then raise exception 'El contacto no es válido.'; end if;
  insert into public.agenda_propietarios_contactos (empresa_id, numero_inmueble, tipo, huella)
  values (p_empresa_id, p_numero, p_tipo, v_h)
  on conflict (empresa_id, numero_inmueble, tipo, huella) do update set activo = true;
  return true;
end $$;
revoke all on function public.agenda_propietario_contacto_guardar(uuid, integer, text, text) from public, anon;
grant execute on function public.agenda_propietario_contacto_guardar(uuid, integer, text, text) to authenticated, service_role;

-- Crear la solicitud (la usa la pantalla con sesión de administrador/coordinador, y el bot/correo con service_role).
create or replace function public.agenda_cambio_crear(
  p_empresa_id uuid, p_numero integer, p_canal text, p_tipo text, p_cambios jsonb default '{}'::jsonb,
  p_texto_agregar text default null, p_texto_original text default null,
  p_contacto_tipo text default null, p_contacto_valor text default null, p_notificar_a text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_inm record; v_h text; v_ver boolean := false; v_auto boolean; v_estado text; v_id uuid;
begin
  if not (public.agenda_cambio_es_servicio() or public.agenda_gestiona_casos(p_empresa_id)) then
    raise exception 'No tienes permiso para registrar solicitudes de cambio.';
  end if;
  select id, codigo_fincaraiz, codigo_metrocuadrado, codigo_ciencuadras, enlace_ciencuadras into v_inm
    from public.agenda_inmuebles where empresa_id = p_empresa_id and numero_inmueble = p_numero;
  if not found then raise exception 'El inmueble % no existe en esta empresa.', p_numero; end if;

  if p_contacto_tipo is not null and p_contacto_valor is not null then
    v_h := public.agenda_huella_contacto(p_empresa_id, p_contacto_tipo, p_contacto_valor);
    v_ver := v_h is not null and exists (
      select 1 from public.agenda_propietarios_contactos c
       where c.empresa_id = p_empresa_id and c.numero_inmueble = p_numero and c.tipo = p_contacto_tipo and c.huella = v_h and c.activo);
  end if;
  v_auto := v_ver and p_tipo in ('descripcion', 'caracteristicas');
  v_estado := case when v_auto then 'aprobada' when v_ver then 'por_validar' else 'recibida' end;

  insert into public.agenda_cambios_publicacion (
    empresa_id, numero_inmueble, inmueble_id, canal, tipo_cambio, cambios, texto_agregar, texto_original,
    contacto_tipo, contacto_huella, notificar_a, verificado, verificado_metodo, requiere_validacion, auto_aprobada,
    estado, aprobado_en)
  values (
    p_empresa_id, p_numero, v_inm.id, p_canal, p_tipo, coalesce(p_cambios, '{}'::jsonb), nullif(trim(p_texto_agregar), ''), nullif(trim(p_texto_original), ''),
    p_contacto_tipo, v_h, nullif(lower(trim(p_notificar_a)), ''), v_ver, case when v_ver then 'contacto_autorizado' end, not v_auto, v_auto,
    v_estado, case when v_auto then now() end)
  returning id into v_id;

  insert into public.agenda_cambios_publicacion_portales (cambio_id, empresa_id, portal, codigo)
  values (v_id, p_empresa_id, 'patrimonios', p_numero::text),
         (v_id, p_empresa_id, 'fincaraiz', v_inm.codigo_fincaraiz),
         (v_id, p_empresa_id, 'metrocuadrado', v_inm.codigo_metrocuadrado),
         (v_id, p_empresa_id, 'ciencuadras', coalesce(v_inm.codigo_ciencuadras, v_inm.enlace_ciencuadras));

  insert into public.agenda_cambios_publicacion_eventos (cambio_id, empresa_id, evento, detalle)
  values (v_id, p_empresa_id, 'creada', 'canal=' || p_canal || '; tipo=' || p_tipo || '; verificado=' || v_ver::text || '; auto=' || v_auto::text);
  return v_id;
end $$;
revoke all on function public.agenda_cambio_crear(uuid, integer, text, text, jsonb, text, text, text, text, text) from public, anon;
grant execute on function public.agenda_cambio_crear(uuid, integer, text, text, jsonb, text, text, text, text, text) to authenticated, service_role;

-- Validar (aprobar o rechazar) una solicitud pendiente. Nunca se aprueba sin verificar a quien la pide.
create or replace function public.agenda_cambio_decidir(p_id uuid, p_aprobar boolean, p_nota text default null, p_verificado_manual boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; v_nuevo text;
begin
  select * into c from public.agenda_cambios_publicacion where id = p_id for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  if not public.agenda_gestiona_casos(c.empresa_id) then raise exception 'No tienes permiso para validar solicitudes.'; end if;
  if c.estado not in ('recibida', 'por_validar') then raise exception 'Esta solicitud ya no está pendiente de validar (%).', c.estado; end if;
  if p_aprobar and not (c.verificado or p_verificado_manual) then
    raise exception 'Primero verifica que quien pide el cambio es el propietario del inmueble.';
  end if;
  v_nuevo := case when p_aprobar then 'aprobada' else 'rechazada' end;
  update public.agenda_cambios_publicacion
     set estado = v_nuevo, nota = coalesce(nullif(trim(p_nota), ''), nota),
         verificado = verificado or p_verificado_manual,
         verificado_metodo = case when verificado then verificado_metodo when p_verificado_manual then 'manual' end,
         verificado_por = case when not verificado and p_verificado_manual then auth.uid() else verificado_por end,
         aprobado_por = case when p_aprobar then auth.uid() end, aprobado_en = case when p_aprobar then now() end,
         actualizado_en = now()
   where id = p_id;
  insert into public.agenda_cambios_publicacion_eventos (cambio_id, empresa_id, evento, detalle)
  values (p_id, c.empresa_id, case when p_aprobar then 'aprobada' else 'rechazada' end, nullif(trim(p_nota), ''));
  return v_nuevo;
end $$;
revoke all on function public.agenda_cambio_decidir(uuid, boolean, text, boolean) from public, anon;
grant execute on function public.agenda_cambio_decidir(uuid, boolean, text, boolean) to authenticated, service_role;

-- Avanzar el estado (robot / funciones con service_role). Solo transiciones permitidas.
create or replace function public.agenda_cambio_avanzar(p_id uuid, p_estado text, p_detalle text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; v_ok boolean;
begin
  if not public.agenda_cambio_es_servicio() then raise exception 'Solo el servicio automático puede avanzar este estado.'; end if;
  select * into c from public.agenda_cambios_publicacion where id = p_id for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  v_ok := (c.estado, p_estado) in (
    ('aprobada', 'en_proceso'), ('en_proceso', 'guardada_en_sedi'), ('guardada_en_sedi', 'esperando_portales'),
    ('esperando_portales', 'verificada'), ('verificada', 'notificada'), ('error', 'aprobada'),
    ('en_proceso', 'error'), ('guardada_en_sedi', 'error'), ('esperando_portales', 'error'));
  if not v_ok then raise exception 'Transición no permitida: % -> %.', c.estado, p_estado; end if;
  if p_estado in ('verificada', 'notificada') and exists (
       select 1 from public.agenda_cambios_publicacion_portales p
        where p.cambio_id = p_id and p.estado in ('pendiente', 'desactualizado', 'error')) then
    raise exception 'Hay portales sin verificar: no se confirma ni se avisa al propietario todavía.';
  end if;
  update public.agenda_cambios_publicacion
     set estado = p_estado, actualizado_en = now(),
         error = case when p_estado = 'error' then p_detalle else null end,
         intentos = intentos + case when p_estado = 'en_proceso' then 1 else 0 end,
         sedi_guardado_en = case when p_estado = 'guardada_en_sedi' then now() else sedi_guardado_en end,
         portales_verificados_en = case when p_estado = 'verificada' then now() else portales_verificados_en end,
         propietario_avisado_en = case when p_estado = 'notificada' then now() else propietario_avisado_en end
   where id = p_id;
  insert into public.agenda_cambios_publicacion_eventos (cambio_id, empresa_id, evento, detalle)
  values (p_id, c.empresa_id, p_estado, left(p_detalle, 500));
  return p_estado;
end $$;
revoke all on function public.agenda_cambio_avanzar(uuid, text, text) from public, anon, authenticated;
grant execute on function public.agenda_cambio_avanzar(uuid, text, text) to service_role;

-- Anotar el resultado de un portal (código, enlace y si el anuncio ya refleja el cambio).
-- Una persona puede marcar «no_aplica» (p. ej. un portal que no actualiza) con una nota; el resto, el servicio.
create or replace function public.agenda_cambio_portal(p_id uuid, p_portal text, p_estado text, p_codigo text default null, p_url text default null, p_detalle text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select * into c from public.agenda_cambios_publicacion where id = p_id;
  if not found then raise exception 'La solicitud no existe.'; end if;
  if not (public.agenda_cambio_es_servicio() or (public.agenda_gestiona_casos(c.empresa_id) and p_estado = 'no_aplica' and nullif(trim(p_detalle), '') is not null)) then
    raise exception 'No tienes permiso para cambiar este portal (para «no aplica» escribe el motivo).';
  end if;
  insert into public.agenda_cambios_publicacion_portales (cambio_id, empresa_id, portal, codigo, url, estado, detalle, verificado_en)
  values (p_id, c.empresa_id, p_portal, p_codigo, p_url, p_estado, left(p_detalle, 500), case when p_estado = 'verificado' then now() end)
  on conflict (cambio_id, portal) do update
    set codigo = coalesce(excluded.codigo, public.agenda_cambios_publicacion_portales.codigo),
        url = coalesce(excluded.url, public.agenda_cambios_publicacion_portales.url),
        estado = excluded.estado, detalle = excluded.detalle, verificado_en = excluded.verificado_en;
  insert into public.agenda_cambios_publicacion_eventos (cambio_id, empresa_id, evento, detalle)
  values (p_id, c.empresa_id, 'portal_' || p_portal, p_estado);
  return true;
end $$;
revoke all on function public.agenda_cambio_portal(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.agenda_cambio_portal(uuid, text, text, text, text, text) to authenticated, service_role;
