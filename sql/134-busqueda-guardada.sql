-- 134 · «Cuéntanos qué buscas»: desde el correo de opciones, el interesado deja qué busca y autoriza que le avisemos
-- apenas haya algo parecido. Se guarda en agenda_avisos_similares (sql/080), con el mismo registro de autorización y baja.
-- Requiere sql/080, 085, 110 y 133. Solo aditivo. Aplicar con autorización de Felipe.
-- La tarea programada va aparte, en sql/135.

alter table public.agenda_leads add column if not exists token_busqueda uuid not null default gen_random_uuid();
create unique index if not exists agenda_leads_token_busqueda on public.agenda_leads (token_busqueda);

alter table public.agenda_avisos_similares
  add column if not exists busqueda jsonb,
  add column if not exists nombre text,
  add column if not exists lead_id uuid references public.agenda_leads(id) on delete set null,
  add column if not exists enviados integer[] not null default '{}',
  add column if not exists enviados_prueba integer[] not null default '{}';  -- en modo de pruebas no se «gasta» lo del cliente
alter table public.agenda_avisos_similares drop constraint if exists agenda_avisos_similares_frecuencia_check;
alter table public.agenda_avisos_similares add constraint agenda_avisos_similares_frecuencia_check
  check (frecuencia in ('inmediata', 'semanal', 'mensual'));
-- Una búsqueda por persona: si vuelve a llenar el formulario, se reemplaza.
create unique index if not exists agenda_avisos_similares_busqueda_uniq
  on public.agenda_avisos_similares (empresa_id, lower(email)) where busqueda is not null;

-- Lo que necesita el formulario. El token del correo es la credencial: no devuelve teléfono ni el correo completo.
create or replace function public.agenda_busqueda_obtener(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare l record; b record; v_nombre text;
begin
  select * into l from public.agenda_leads where token_busqueda = p_token and recibido_en > now() - interval '12 months';
  if not found or coalesce(l.email, '') = '' then return jsonb_build_object('error', 'no_encontrada'); end if;
  select coalesce(nombre_comercial, '') into v_nombre from public.agenda_configuracion where empresa_id = l.empresa_id;
  select busqueda, baja_en into b from public.agenda_avisos_similares
   where empresa_id = l.empresa_id and lower(email) = lower(trim(l.email)) and busqueda is not null;
  return jsonb_build_object(
    'empresa', v_nombre,
    'nombre', split_part(trim(coalesce(l.nombre, '')), ' ', 1),
    'correo', regexp_replace(lower(trim(l.email)), '^(.{2}).*(@.*)$', '\1***\2'),
    'actual', case when b.baja_en is null then b.busqueda end,
    'sugerida', coalesce((select jsonb_build_object('operacion', lower(i.tipo_oferta), 'ciudad', i.ciudad, 'tipo', i.tipo_inmueble, 'habitaciones', i.habitaciones)
        from public.agenda_inmuebles i where i.id = l.inmueble_id), jsonb_build_object('operacion', lower(coalesce(l.operacion_portal, '')))),
    'zonas', coalesce((select jsonb_agg(z) from (select distinct ciudad, tipo_inmueble as tipo, localidad
        from public.agenda_inmuebles where empresa_id = l.empresa_id and coalesce(ciudad, '') <> '') z), '[]'::jsonb));
end;
$function$;

create or replace function public.agenda_busqueda_guardar(p_token uuid, p_busqueda jsonb, p_autoriza boolean, p_texto text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l record;
  v jsonb;
  v_token uuid;
  v_operacion text := lower(trim(coalesce(p_busqueda->>'operacion', '')));
  v_ciudad text := left(trim(coalesce(p_busqueda->>'ciudad', '')), 60);
  v_presupuesto numeric := 0;
  v_habitaciones int := 0;
begin
  if coalesce(p_autoriza, false) is not true or length(trim(coalesce(p_texto, ''))) < 20 then
    raise exception 'Falta tu autorización para escribirte.';
  end if;
  if v_operacion not in ('arriendo', 'venta') or v_ciudad = '' then raise exception 'Dinos si es arriendo o venta, y en qué ciudad.'; end if;
  if coalesce(p_busqueda->>'presupuesto', '') ~ '^\d{1,12}$' then v_presupuesto := (p_busqueda->>'presupuesto')::numeric; end if;
  if coalesce(p_busqueda->>'habitaciones', '') ~ '^\d$' then v_habitaciones := (p_busqueda->>'habitaciones')::int; end if;
  select * into l from public.agenda_leads where token_busqueda = p_token and recibido_en > now() - interval '12 months';
  if not found or coalesce(l.email, '') = '' then raise exception 'Este enlace no funciona o ya venció.'; end if;
  v := jsonb_build_object(
    'operacion', v_operacion, 'ciudad', v_ciudad, 'tipo', left(trim(coalesce(p_busqueda->>'tipo', '')), 60),
    'localidades', coalesce((select jsonb_agg(left(x, 60)) from (select jsonb_array_elements_text(
        case when jsonb_typeof(p_busqueda->'localidades') = 'array' then p_busqueda->'localidades' else '[]'::jsonb end) as x limit 12) s), '[]'::jsonb),
    'barrio', left(trim(coalesce(p_busqueda->>'barrio', '')), 80),
    'presupuesto', v_presupuesto, 'habitaciones', v_habitaciones,
    'parqueadero', coalesce(p_busqueda->>'parqueadero', '') = 'true',
    'nota', left(trim(coalesce(p_busqueda->>'nota', '')), 300));
  insert into public.agenda_avisos_similares (empresa_id, email, nombre, lead_id, busqueda, frecuencia, texto_aceptado, canal, enviados)
  values (l.empresa_id, lower(trim(l.email)), l.nombre, l.id, v, 'inmediata', left(p_texto, 600), 'formulario_lead', coalesce(l.opciones_inmuebles, '{}'))
  on conflict (empresa_id, lower(email)) where busqueda is not null
  do update set busqueda = excluded.busqueda, nombre = excluded.nombre, lead_id = excluded.lead_id, frecuencia = 'inmediata',
     texto_aceptado = excluded.texto_aceptado, aceptado_en = now(), baja_en = null, actualizado_en = now()
  returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$function$;

-- La página /avisos/<token> ahora también sirve para las búsquedas.
create or replace function public.agenda_avisos_similares_obtener(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare v record; v_nombre text;
begin
  select * into v from public.agenda_avisos_similares where token = p_token;
  if not found then return jsonb_build_object('error', 'no_encontrada'); end if;
  select coalesce(nombre_comercial, '') into v_nombre from public.agenda_configuracion where empresa_id = v.empresa_id;
  return jsonb_build_object('frecuencia', v.frecuencia, 'activo', v.baja_en is null, 'empresa', v_nombre, 'busqueda', v.busqueda,
    'correo', regexp_replace(v.email, '^(.{2}).*(@.*)$', '\1***\2'));
end;
$function$;

create or replace function public.agenda_avisos_similares_guardar(p_token uuid, p_frecuencia text, p_baja boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_frecuencia is not null and p_frecuencia not in ('inmediata', 'semanal', 'mensual') then raise exception 'Opción no válida'; end if;
  update public.agenda_avisos_similares
     set frecuencia = case when p_frecuencia = 'inmediata' and busqueda is null then frecuencia else coalesce(p_frecuencia, frecuencia) end,
         baja_en = case when coalesce(p_baja, false) then now() else null end,
         actualizado_en = now()
   where token = p_token;
  if not found then raise exception 'Este enlace no funciona o ya venció.'; end if;
end;
$function$;

revoke all on function public.agenda_busqueda_obtener(uuid) from public;
revoke all on function public.agenda_busqueda_guardar(uuid, jsonb, boolean, text) from public;
grant execute on function public.agenda_busqueda_obtener(uuid) to anon, authenticated, service_role;
grant execute on function public.agenda_busqueda_guardar(uuid, jsonb, boolean, text) to anon, authenticated, service_role;
