-- 086 · ARREGLO URGENTE: agendar y reagendar desde la página pública fallaban con
--   «Could not find the function public.agenda_agendar_cita_publica(p_cliente_email, p_cliente_nombre, p_cliente_telefono, p_fecha,
--    p_hora_inicio, p_host, p_numero_inmueble) in the schema cache».
-- Causa: sql/058 creó las funciones envoltura SIN los valores por defecto que tenían las originales (p_cliente_telefono, p_cliente_email,
-- p_empresa_slug y p_host eran opcionales). La página de reserva (reservar.js) no envía p_empresa_slug, así que PostgREST ya no encuentra la función.
-- Aquí se vuelven a crear con los mismos cuerpos y los mismos valores por defecto que las originales. No cambia nada más.
-- Idempotente. NO aplicado todavía: aplicar con permiso de Felipe (pegar en el editor SQL de Supabase).

begin;

create or replace function public.agenda_agendar_cita_publica(
  p_numero_inmueble integer, p_fecha date, p_hora_inicio time,
  p_cliente_nombre text, p_cliente_telefono text default ''::text, p_cliente_email text default ''::text,
  p_empresa_slug text default null::text, p_host text default null::text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.agenda_validar_reserva_publica(p_cliente_email, p_cliente_telefono, p_empresa_slug, p_host, null);
  return public.agenda_agendar_cita_publica_base(
    p_numero_inmueble, p_fecha, p_hora_inicio,
    p_cliente_nombre, p_cliente_telefono, p_cliente_email, p_empresa_slug, p_host);
end;
$$;

create or replace function public.agenda_reagendar_cita_publica(
  p_cita_id uuid, p_numero_inmueble integer, p_fecha date, p_hora_inicio time,
  p_cliente_nombre text, p_cliente_telefono text default ''::text, p_cliente_email text default ''::text,
  p_empresa_slug text default null::text, p_host text default null::text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.agenda_validar_reserva_publica(p_cliente_email, p_cliente_telefono, p_empresa_slug, p_host, p_cita_id);
  return public.agenda_reagendar_cita_publica_base(
    p_cita_id, p_numero_inmueble, p_fecha, p_hora_inicio,
    p_cliente_nombre, p_cliente_telefono, p_cliente_email, p_empresa_slug, p_host);
end;
$$;

grant execute on function public.agenda_agendar_cita_publica(integer, date, time, text, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.agenda_reagendar_cita_publica(uuid, integer, date, time, text, text, text, text, text) to anon, authenticated, service_role;

commit;

-- Después de aplicar, agendar una visita de prueba desde /inmuebles/107 (marcada [PRUEBA]) y cancelarla.
