-- 156 · Horario distinto por día para cada asesor (visitas del portal y reserva pública)
-- horario_semanal = {"1":{"desde":"10:00","hasta":"17:00","pausa":["12:00","13:00"]}, ...}  (1 = lunes ... 7 = domingo)
-- Si la columna es null, todo funciona como antes (jornada_inicio / jornada_fin / almuerzo).
-- Si tiene valor: un día que no aparece no se ofrece, y la pausa del día reemplaza al almuerzo.
-- Volver atrás: update public.agenda_asesores set horario_semanal = null;
-- No cambia los horarios de captación.
alter table public.agenda_asesores add column if not exists horario_semanal jsonb;

do $mig$
declare
  d text := pg_get_functiondef('public.agenda_sugerir_horarios_portal_base(uuid,uuid,date,integer,uuid)'::regprocedure);
  a1 constant text := 'v_jornada_inicio := v_asesor.jornada_inicio;';
  a2 constant text := 'v_alm_fin := coalesce(v_asesor.almuerzo_fin, v_cfg.almuerzo_fin);';
begin
  if position('horario_semanal' in d) > 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'No se encontró el punto de cambio'; end if;
  d := replace(d, a1, a1 || $x$
    if v_asesor.horario_semanal is not null then
      if (v_asesor.horario_semanal -> (v_isodow::text)) is null then continue; end if;
      v_jornada_inicio := (v_asesor.horario_semanal -> (v_isodow::text) ->> 'desde')::time;
      v_jornada_fin := (v_asesor.horario_semanal -> (v_isodow::text) ->> 'hasta')::time;
    end if;$x$);
  d := replace(d, a2, a2 || $x$
    if v_asesor.horario_semanal is not null then
      v_alm_inicio := (v_asesor.horario_semanal -> (v_isodow::text) -> 'pausa' ->> 0)::time;
      v_alm_fin := (v_asesor.horario_semanal -> (v_isodow::text) -> 'pausa' ->> 1)::time;
      v_alm_activo := v_alm_inicio is not null and v_alm_fin is not null;
    end if;$x$);
  execute d;
end
$mig$;
