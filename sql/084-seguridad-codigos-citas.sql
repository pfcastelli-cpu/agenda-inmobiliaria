-- 084 · Seguridad de los códigos de las citas (inspecciones y captaciones)
-- Preparado el 13-nov-2026. NO aplicado todavía (aplicar solo con orden de Felipe: toca la base de producción).
--
-- Qué hace:
--  1. Cierra un hueco: `authenticated` tenía UPDATE sobre toda la tabla `agenda_citas` (sql/003) y la política de edición deja al
--     asesor asignado modificar su cita. Con eso podía escribir a mano la llegada/salida o los códigos y saltarse el control.
--     Un trigger rechaza ahora cualquier escritura directa (desde el navegador) de las columnas de verificación; solo cambian
--     por las funciones del servidor.
--  2. El «código del asesor» (el que el asesor le dice al propietario o arrendatario al llegar) también se genera para CAPTACIONES.
--  3. Función `agenda_cita_codigo_asesor`: devuelve ese código solo al asesor de la cita o a quien tenga el permiso nuevo
--     «agenda.ver_codigos» (el superadministrador lo tiene siempre). Cada lectura de un tercero queda registrada.
--  4. Función `agenda_inspeccion_registrar_manual`: administrador/coordinador (o con el permiso) registra la llegada o la salida SIN
--     código cuando algo falló (arrendatario ausente, sin correo, código perdido). El motivo es obligatorio y queda en la cita y en el registro.
--  5. Los códigos de LLEGADA y SALIDA siguen sin poder leerse desde la agenda: solo los ve el arrendatario con su enlace.
-- Idempotente.

begin;

-- 0) Columnas nuevas ------------------------------------------------------------------------------------------------------------
alter table public.agenda_citas
  add column if not exists entrada_manual_motivo text,
  add column if not exists salida_manual_motivo text;
-- Solo la agenda puede mostrar QUÉ pasó (horas y si fue manual), nunca los códigos.
grant select (entrada_manual_motivo, salida_manual_motivo) on public.agenda_citas to authenticated;

-- 1) Permiso nuevo en el catálogo ---------------------------------------------------------------------------------------------
insert into public.agenda_permisos (clave, categoria, nombre, descripcion, orden) values
  ('agenda.ver_codigos', 'Agenda', 'Ver el código de seguridad del asesor en citas de otros',
   'Inspecciones y captaciones: el código que el asesor le dice al propietario o arrendatario. Cada consulta queda registrada. Los códigos de llegada y salida nunca se muestran.', 108)
on conflict (clave) do update set categoria = excluded.categoria, nombre = excluded.nombre, descripcion = excluded.descripcion, orden = excluded.orden;

-- 2) Registro de consultas ------------------------------------------------------------------------------------------------------
create table if not exists public.agenda_codigos_consultas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.agenda_empresas(id) on delete cascade,
  cita_id uuid not null references public.agenda_citas(id) on delete cascade,
  usuario_id uuid,
  accion text not null check (accion in ('ver_codigo_asesor', 'registro_manual_entrada', 'registro_manual_salida', 'envio_codigo_cliente')),
  detalle text,
  creado_en timestamptz not null default now()
);
create index if not exists agenda_codigos_consultas_cita_idx on public.agenda_codigos_consultas (cita_id, creado_en desc);
create index if not exists agenda_codigos_consultas_empresa_idx on public.agenda_codigos_consultas (empresa_id, creado_en desc);
alter table public.agenda_codigos_consultas enable row level security;
revoke all on public.agenda_codigos_consultas from public, anon, authenticated;
grant select on public.agenda_codigos_consultas to authenticated;
grant select, insert, update, delete on public.agenda_codigos_consultas to service_role;
drop policy if exists codigos_consultas_lectura on public.agenda_codigos_consultas;
create policy codigos_consultas_lectura on public.agenda_codigos_consultas for select to authenticated
  using (public.agenda_rol_actual(empresa_id) = 'administrador');

-- 3) Blindaje: el navegador no puede escribir las columnas de verificación ----------------------------------------------------
-- Las funciones SECURITY DEFINER corren como su dueño (no como `authenticated`), así que siguen pudiendo; `service_role` también.
create or replace function public.agenda_citas_blindar_codigos()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.codigo_entrada is not null or new.codigo_salida is not null or new.codigo_asesor is not null
         or new.entrada_verificada_en is not null or new.entrada_verificada_por is not null or new.salida_verificada_en is not null
         or new.codigo_intentos <> 0 or new.codigo_bloqueado_hasta is not null or new.inspeccion_asesor_avisado_en is not null
         or new.entrada_manual_motivo is not null or new.salida_manual_motivo is not null then
        raise exception 'Los códigos y la verificación de llegada y salida los maneja el sistema; no se pueden escribir a mano.' using errcode = '42501';
      end if;
    elsif new.codigo_entrada is distinct from old.codigo_entrada or new.codigo_salida is distinct from old.codigo_salida
       or new.codigo_asesor is distinct from old.codigo_asesor
       or new.entrada_verificada_en is distinct from old.entrada_verificada_en
       or new.entrada_verificada_por is distinct from old.entrada_verificada_por
       or new.salida_verificada_en is distinct from old.salida_verificada_en
       or new.codigo_intentos is distinct from old.codigo_intentos
       or new.codigo_bloqueado_hasta is distinct from old.codigo_bloqueado_hasta
       or new.inspeccion_asesor_avisado_en is distinct from old.inspeccion_asesor_avisado_en
       or new.entrada_manual_motivo is distinct from old.entrada_manual_motivo
       or new.salida_manual_motivo is distinct from old.salida_manual_motivo then
      raise exception 'Los códigos y la verificación de llegada y salida los maneja el sistema; no se pueden escribir a mano.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

-- El nombre empieza por «b» para que corra ANTES del trigger que genera los códigos (trg_agenda_citas_codigos_inspeccion).
drop trigger if exists trg_agenda_citas_blindar_codigos on public.agenda_citas;
create trigger trg_agenda_citas_blindar_codigos
  before insert or update on public.agenda_citas
  for each row execute function public.agenda_citas_blindar_codigos();

-- 4) El código del asesor también para captaciones ----------------------------------------------------------------------------
create or replace function public.agenda_citas_codigos_inspeccion()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_e text;
  v_s text;
  v_a text;
begin
  if new.tipo_cita = 'inspeccion' and new.codigo_entrada is null then
    v_e := lpad((floor(random() * 10000))::int::text, 4, '0');
    loop
      v_s := lpad((floor(random() * 10000))::int::text, 4, '0');
      exit when v_s <> v_e;
    end loop;
    new.codigo_entrada := v_e;
    new.codigo_salida := v_s;
  end if;
  if new.tipo_cita in ('inspeccion', 'captacion') and new.codigo_asesor is null then
    loop
      v_a := lpad((floor(random() * 10000))::int::text, 4, '0');
      exit when v_a is distinct from new.codigo_entrada and v_a is distinct from new.codigo_salida;
    end loop;
    new.codigo_asesor := v_a;
  end if;
  return new;
end;
$function$;

-- Captaciones que ya existan: se les genera su código.
update public.agenda_citas set tipo_cita = tipo_cita where tipo_cita = 'captacion' and codigo_asesor is null;

-- 5) Leer el código del asesor ---------------------------------------------------------------------------------------------------
create or replace function public.agenda_cita_codigo_asesor(p_cita_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v record;
  v_es_asesor boolean;
  v_permiso boolean;
begin
  select id, empresa_id, tipo_cita, estado, asesor_id, codigo_asesor into v from public.agenda_citas where id = p_cita_id;
  if not found or v.tipo_cita not in ('inspeccion', 'captacion') then
    return jsonb_build_object('ok', false, 'mensaje', 'Esta cita no tiene código de asesor.');
  end if;
  if public.agenda_rol_actual(v.empresa_id) is null then
    return jsonb_build_object('ok', false, 'mensaje', 'No tienes acceso a esta cita.');
  end if;
  if v.estado = 'cancelada' then
    return jsonb_build_object('ok', false, 'mensaje', 'La cita está cancelada.');
  end if;
  select exists(select 1 from public.agenda_asesores a where a.id = v.asesor_id and a.usuario_id = auth.uid()) into v_es_asesor;
  v_permiso := public.agenda_tiene_permiso(v.empresa_id, 'agenda.ver_codigos');
  if not (v_es_asesor or v_permiso) then
    return jsonb_build_object('ok', false, 'mensaje', 'Solo el asesor de la cita o quien tenga el permiso de ver códigos puede verlo.');
  end if;
  if v.codigo_asesor is null then
    return jsonb_build_object('ok', false, 'mensaje', 'Esta cita aún no tiene código.');
  end if;
  -- Lo que ve un tercero (no el asesor de la cita) queda registrado.
  if not v_es_asesor then
    insert into public.agenda_codigos_consultas (empresa_id, cita_id, usuario_id, accion) values (v.empresa_id, v.id, auth.uid(), 'ver_codigo_asesor');
  end if;
  return jsonb_build_object('ok', true, 'codigo', v.codigo_asesor);
end;
$function$;

-- 6) Registro manual de llegada o salida (sin código) --------------------------------------------------------------------------
create or replace function public.agenda_inspeccion_registrar_manual(p_cita_id uuid, p_momento text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v record;
  v_rol text;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_minutos integer;
begin
  if p_momento not in ('entrada', 'salida') then
    return jsonb_build_object('ok', false, 'mensaje', 'Momento no válido.');
  end if;
  if char_length(v_motivo) < 10 then
    return jsonb_build_object('ok', false, 'mensaje', 'Escribe el motivo (mínimo 10 letras): queda guardado en la cita.');
  end if;
  select * into v from public.agenda_citas where id = p_cita_id for update;
  if not found or v.tipo_cita <> 'inspeccion' then
    return jsonb_build_object('ok', false, 'mensaje', 'Esta cita no es una inspección.');
  end if;
  v_rol := public.agenda_rol_actual(v.empresa_id);
  if v_rol is null or not (v_rol in ('administrador', 'coordinador') or public.agenda_tiene_permiso(v.empresa_id, 'agenda.ver_codigos')) then
    return jsonb_build_object('ok', false, 'mensaje', 'Solo un coordinador o administrador puede registrar sin código.');
  end if;
  if v.estado = 'cancelada' then
    return jsonb_build_object('ok', false, 'mensaje', 'La cita está cancelada.');
  end if;
  if p_momento = 'entrada' then
    if v.entrada_verificada_en is not null then
      return jsonb_build_object('ok', true, 'mensaje', 'La llegada ya estaba registrada.');
    end if;
    update public.agenda_citas set entrada_verificada_en = now(), entrada_verificada_por = auth.uid(), entrada_manual_motivo = v_motivo, codigo_intentos = 0, codigo_bloqueado_hasta = null where id = v.id;
    insert into public.agenda_codigos_consultas (empresa_id, cita_id, usuario_id, accion, detalle) values (v.empresa_id, v.id, auth.uid(), 'registro_manual_entrada', v_motivo);
    return jsonb_build_object('ok', true, 'mensaje', 'Llegada registrada sin código. Quedó guardado el motivo.');
  end if;
  if v.entrada_verificada_en is null then
    return jsonb_build_object('ok', false, 'mensaje', 'Primero se registra la llegada.');
  end if;
  if v.salida_verificada_en is not null then
    return jsonb_build_object('ok', true, 'mensaje', 'La salida ya estaba registrada.');
  end if;
  update public.agenda_citas set salida_verificada_en = now(), salida_manual_motivo = v_motivo, codigo_intentos = 0, codigo_bloqueado_hasta = null where id = v.id;
  insert into public.agenda_codigos_consultas (empresa_id, cita_id, usuario_id, accion, detalle) values (v.empresa_id, v.id, auth.uid(), 'registro_manual_salida', v_motivo);
  v_minutos := greatest(0, round(extract(epoch from (now() - v.entrada_verificada_en)) / 60)::int);
  return jsonb_build_object('ok', true, 'mensaje', 'Salida registrada sin código (duró ' || v_minutos || ' min). Quedó guardado el motivo.');
end;
$function$;

-- 7) La función de registro con código también deja la hora de salida pasada la medianoche -------------------------------------
-- (sin cambios aquí: si la inspección se pasó de día, el coordinador la cierra con el registro manual de arriba).

revoke all on function public.agenda_cita_codigo_asesor(uuid) from public, anon;
revoke all on function public.agenda_inspeccion_registrar_manual(uuid, text, text) from public, anon;
grant execute on function public.agenda_cita_codigo_asesor(uuid) to authenticated, service_role;
grant execute on function public.agenda_inspeccion_registrar_manual(uuid, text, text) to authenticated, service_role;

commit;

-- Comprobaciones después de aplicar (en una transacción que se revierte):
--  · Como asesor (authenticated) intentar:  update public.agenda_citas set entrada_verificada_en = now() where id = '<cita>';   → debe fallar (42501).
--  · select public.agenda_cita_codigo_asesor('<cita de inspección>');   → ok:true con el código para el asesor de la cita; para otro usuario sin permiso, ok:false.
-- Para deshacer: drop trigger trg_agenda_citas_blindar_codigos on public.agenda_citas; (y borrar las dos funciones nuevas).
