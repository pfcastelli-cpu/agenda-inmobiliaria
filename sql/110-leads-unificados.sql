-- 110 · Leads unificados (Ciencuadras, Metrocuadrado, Fincaraíz y futuros canales)
-- Reemplaza la hoja «Contactos» + la macro actualizarNumeroInmueble. Cada lead se guarda UNA vez y el inmueble se
-- resuelve EN LA MISMA operación (una sola función, sin segundo paso), con estas garantías:
--   * Sin cruces: el número sale solo de una coincidencia exacta con el código del portal (o del número dentro del
--     código de Ciencuadras) y se verifica que la operación (arriendo/venta) del anuncio coincida con la del inmueble.
--   * Si no se puede asegurar, el lead queda en 'sin_inmueble', 'ambiguo' o 'revisar' y NO se envía correo.
--   * Sin duplicados: (empresa, portal, mensaje_id) es único y un mismo contacto sobre el mismo inmueble en 14 días
--     queda como 'duplicado' (cuenta como interés repetido, no se vuelve a escribir).
-- Solo aditivo: no toca tablas existentes. Aplicar con autorización de Felipe.

create table if not exists public.agenda_leads (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  portal text not null check (portal in ('ciencuadras', 'metrocuadrado', 'fincaraiz', 'web', 'whatsapp', 'otro')),
  mensaje_id text not null,                       -- id del correo en Gmail (o del canal): llave contra duplicados
  buzon text,                                     -- bandeja en la que llegó (info@, solicitudes@, ...)
  recibido_en timestamptz not null default now(),
  nombre text,
  telefono text,
  email text,
  telefono_norm text,                             -- últimos 10 dígitos
  email_norm text,
  mensaje text,
  codigo_portal text,                             -- código tal como lo trae el portal
  url_portal text,
  operacion_portal text check (operacion_portal in ('arriendo', 'venta')),
  inmueble_id uuid references public.agenda_inmuebles(id) on delete set null,
  numero_inmueble integer,
  metodo text,                                    -- 'codigo_portal' | 'numero_en_codigo' | 'manual'
  estado text not null default 'nuevo' check (estado in
    ('nuevo', 'enviado', 'sin_inmueble', 'ambiguo', 'revisar', 'no_disponible', 'duplicado', 'sin_correo', 'error')),
  motivo text,                                    -- explicación legible del estado
  duplicado_de uuid references public.agenda_leads(id) on delete set null,
  correo_enviado_en timestamptz,
  correo_error text,
  creado_en timestamptz not null default now(),
  unique (empresa_id, portal, mensaje_id)
);

create index if not exists agenda_leads_empresa_fecha on public.agenda_leads (empresa_id, recibido_en desc);
create index if not exists agenda_leads_inmueble on public.agenda_leads (empresa_id, numero_inmueble);
create index if not exists agenda_leads_contacto on public.agenda_leads (empresa_id, email_norm, telefono_norm);
create index if not exists agenda_leads_estado on public.agenda_leads (empresa_id, estado) where estado <> 'enviado';

alter table public.agenda_leads enable row level security;
drop policy if exists agenda_leads_lectura on public.agenda_leads;
create policy agenda_leads_lectura on public.agenda_leads
  for select to authenticated
  using (public.agenda_rol_actual(empresa_id) in ('administrador', 'coordinador'));

grant select on public.agenda_leads to authenticated;
grant select, insert, update, delete on public.agenda_leads to service_role;
revoke all on public.agenda_leads from anon;
revoke insert, update, delete, truncate, references, trigger on public.agenda_leads from authenticated;

-- Registra un lead y resuelve su inmueble de forma atómica. Solo service_role (la llama la Edge Function «registrar-lead»).
create or replace function public.agenda_lead_registrar(
  p_empresa_id uuid, p_portal text, p_mensaje_id text, p_buzon text, p_recibido_en timestamptz,
  p_nombre text, p_telefono text, p_email text, p_mensaje text,
  p_codigo_portal text, p_url_portal text, p_operacion text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existente public.agenda_leads;
  v_codigo text := nullif(upper(btrim(coalesce(p_codigo_portal, ''))), '');
  v_tel text := nullif(right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 10), '');
  v_mail text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_op text := case lower(btrim(coalesce(p_operacion, '')))
                 when 'arriendo' then 'arriendo' when 'venta' then 'venta' else null end;
  v_ids uuid[];
  v_metodo text;
  v_inm public.agenda_inmuebles;
  v_estado text := 'nuevo';
  v_motivo text;
  v_dup uuid;
  v_id uuid;
begin
  if p_portal not in ('ciencuadras', 'metrocuadrado', 'fincaraiz', 'web', 'whatsapp', 'otro') then
    raise exception 'Portal no válido: %', p_portal;
  end if;
  if nullif(btrim(coalesce(p_mensaje_id, '')), '') is null then
    raise exception 'Falta el identificador del mensaje';
  end if;

  select * into v_existente from public.agenda_leads
   where empresa_id = p_empresa_id and portal = p_portal and mensaje_id = p_mensaje_id;
  if found then
    return jsonb_build_object('ya_existia', true, 'id', v_existente.id, 'estado', v_existente.estado, 'enviar', false);
  end if;

  -- La operación también se deduce de la dirección del anuncio cuando el correo no la trae.
  if v_op is null and p_url_portal is not null then
    v_op := case when p_url_portal ~* '(^|[/-])arriendo([/-]|$)' then 'arriendo'
                 when p_url_portal ~* '(^|[/-])venta([/-]|$)' then 'venta' else null end;
  end if;

  -- 1) Coincidencia exacta con el código del portal.
  if v_codigo is not null then
    select array_agg(i.id) into v_ids from public.agenda_inmuebles i
     where i.empresa_id = p_empresa_id
       and case p_portal
             when 'ciencuadras' then upper(btrim(coalesce(i.codigo_ciencuadras, ''))) = v_codigo
             when 'metrocuadrado' then upper(btrim(coalesce(i.codigo_metrocuadrado, ''))) = v_codigo
             when 'fincaraiz' then upper(btrim(coalesce(i.codigo_fincaraiz, ''))) = v_codigo
             else false end;
    v_metodo := 'codigo_portal';
    -- 2) Ciencuadras: el código es «<prefijo>-<número de inmueble>»; solo se acepta si ese prefijo es el de la empresa.
    if coalesce(array_length(v_ids, 1), 0) = 0 and p_portal = 'ciencuadras' and v_codigo ~ '^\d+-\d{1,6}$' then
      if exists (select 1 from public.agenda_inmuebles i where i.empresa_id = p_empresa_id
                  and i.codigo_ciencuadras like split_part(v_codigo, '-', 1) || '-%') then
        select array_agg(i.id) into v_ids from public.agenda_inmuebles i
         where i.empresa_id = p_empresa_id and i.numero_inmueble = split_part(v_codigo, '-', 2)::int;
        v_metodo := 'numero_en_codigo';
      end if;
    end if;
  end if;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    v_estado := 'sin_inmueble';
    v_motivo := case when v_codigo is null then 'El correo no trae código de inmueble.'
                     else 'No hay un inmueble con el código ' || v_codigo || ' en ' || p_portal || '.' end;
    v_metodo := null;
  elsif array_length(v_ids, 1) > 1 then
    v_estado := 'ambiguo';
    v_motivo := 'El código ' || v_codigo || ' coincide con ' || array_length(v_ids, 1) || ' inmuebles.';
    v_ids := null;
    v_metodo := null;
  else
    select * into v_inm from public.agenda_inmuebles where id = v_ids[1];
    if v_op is not null and lower(coalesce(v_inm.tipo_oferta, '')) <> v_op then
      v_estado := 'revisar';
      v_motivo := 'El anuncio es de ' || v_op || ' pero el inmueble ' || v_inm.numero_inmueble || ' está en ' || lower(coalesce(v_inm.tipo_oferta, '?')) || '.';
    elsif not coalesce(v_inm.disponible, false) then
      v_estado := 'no_disponible';
      v_motivo := 'El inmueble ' || v_inm.numero_inmueble || ' ya no está disponible.';
    elsif v_mail is null then
      v_estado := 'sin_correo';
      v_motivo := 'El lead no trae un correo válido para escribirle.';
    else
      select l.id into v_dup from public.agenda_leads l
       where l.empresa_id = p_empresa_id and l.inmueble_id = v_inm.id
         and l.estado in ('enviado', 'nuevo') and l.recibido_en > coalesce(p_recibido_en, now()) - interval '14 days'
         and ((v_mail is not null and l.email_norm = v_mail) or (v_tel is not null and l.telefono_norm = v_tel))
       order by l.recibido_en desc limit 1;
      if v_dup is not null then
        v_estado := 'duplicado';
        v_motivo := 'Mismo contacto y mismo inmueble en los últimos 14 días.';
      end if;
    end if;
  end if;

  insert into public.agenda_leads (empresa_id, portal, mensaje_id, buzon, recibido_en, nombre, telefono, email,
      telefono_norm, email_norm, mensaje, codigo_portal, url_portal, operacion_portal,
      inmueble_id, numero_inmueble, metodo, estado, motivo, duplicado_de)
  values (p_empresa_id, p_portal, p_mensaje_id, left(p_buzon, 120), coalesce(p_recibido_en, now()),
      left(btrim(coalesce(p_nombre, '')), 200), left(btrim(coalesce(p_telefono, '')), 40), left(v_mail, 254),
      v_tel, v_mail, left(coalesce(p_mensaje, ''), 1000), left(v_codigo, 80), left(p_url_portal, 1000), v_op,
      case when v_estado in ('nuevo', 'duplicado', 'sin_correo', 'no_disponible', 'revisar') then v_inm.id end,
      case when v_estado in ('nuevo', 'duplicado', 'sin_correo', 'no_disponible', 'revisar') then v_inm.numero_inmueble end,
      v_metodo, v_estado, v_motivo, v_dup)
  on conflict (empresa_id, portal, mensaje_id) do nothing
  returning id into v_id;

  if v_id is null then   -- otra ejecución simultánea lo guardó primero
    select * into v_existente from public.agenda_leads
     where empresa_id = p_empresa_id and portal = p_portal and mensaje_id = p_mensaje_id;
    return jsonb_build_object('ya_existia', true, 'id', v_existente.id, 'estado', v_existente.estado, 'enviar', false);
  end if;

  return jsonb_build_object('ya_existia', false, 'id', v_id, 'estado', v_estado, 'motivo', v_motivo,
    'enviar', v_estado = 'nuevo',
    'inmueble', case when v_estado = 'nuevo' then jsonb_build_object(
        'numero', v_inm.numero_inmueble, 'ciudad', v_inm.ciudad, 'barrio', v_inm.barrio, 'localidad', v_inm.localidad,
        'tipo_inmueble', v_inm.tipo_inmueble, 'tipo_oferta', v_inm.tipo_oferta, 'habitaciones', v_inm.habitaciones,
        'banos', v_inm.banos, 'parqueaderos', v_inm.parqueaderos, 'valor_canon', v_inm.valor_canon,
        'valor_venta', v_inm.valor_venta) end);
end;
$$;

revoke all on function public.agenda_lead_registrar(uuid, text, text, text, timestamptz, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.agenda_lead_registrar(uuid, text, text, text, timestamptz, text, text, text, text, text, text, text) to service_role;

-- Marca el resultado del envío del correo.
create or replace function public.agenda_lead_marcar_envio(p_id uuid, p_ok boolean, p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.agenda_leads
     set estado = case when p_ok then 'enviado' else 'error' end,
         correo_enviado_en = case when p_ok then now() end,
         correo_error = case when p_ok then null else left(p_error, 500) end
   where id = p_id;
$$;
revoke all on function public.agenda_lead_marcar_envio(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.agenda_lead_marcar_envio(uuid, boolean, text) to service_role;

-- Estadísticas para administrador/coordinador: por portal, por estado y los inmuebles con más interés.
create or replace function public.agenda_leads_resumen(p_empresa_id uuid, p_dias integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rol text := public.agenda_rol_actual(p_empresa_id);
  v_desde timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 365)));
begin
  if v_rol is null or v_rol not in ('administrador', 'coordinador') then
    raise exception 'Solo administrador o coordinador ven los leads';
  end if;
  return jsonb_build_object(
    'por_portal', coalesce((select jsonb_agg(x) from (
      select portal, count(*) total, count(*) filter (where estado = 'enviado') enviados,
             count(*) filter (where estado in ('sin_inmueble', 'ambiguo', 'revisar')) por_revisar
        from public.agenda_leads where empresa_id = p_empresa_id and recibido_en >= v_desde group by portal order by total desc) x), '[]'),
    'por_estado', coalesce((select jsonb_agg(x) from (
      select estado, count(*) total from public.agenda_leads
       where empresa_id = p_empresa_id and recibido_en >= v_desde group by estado order by total desc) x), '[]'),
    'top_inmuebles', coalesce((select jsonb_agg(x) from (
      select l.numero_inmueble, i.ciudad, i.tipo_oferta, count(*) leads, count(distinct coalesce(l.email_norm, l.telefono_norm)) personas
        from public.agenda_leads l join public.agenda_inmuebles i on i.id = l.inmueble_id
       where l.empresa_id = p_empresa_id and l.recibido_en >= v_desde
       group by l.numero_inmueble, i.ciudad, i.tipo_oferta order by leads desc limit 15) x), '[]'));
end;
$$;
revoke all on function public.agenda_leads_resumen(uuid, integer) from public, anon;
grant execute on function public.agenda_leads_resumen(uuid, integer) to authenticated, service_role;
