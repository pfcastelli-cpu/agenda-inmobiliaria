-- 152 · Cada 15 minutos copia el inventario de SEDI (API) a sedi_inmuebles y, si está activado, lo aplica a agenda_inmuebles.
-- Requiere sql/150, 151, 153 y la función sedi-sincronizar desplegada (--no-verify-jwt; usa el mismo secreto de las encuestas).
-- Cada corrida: lista completa (2-4 llamadas), detalle de lo nuevo/cambiado y de los 40 más antiguos (el inventario completo se refresca en ~4 h).
-- Aplicado con autorización de Felipe (21-dic-2026).
-- Para apagar la sincronización:     select cron.unschedule('sedi-sincronizar');
-- Para que NO toque la agenda:       update sedi_sync_estado set aplicar_a_agenda = false;   (el espejo sigue llenándose)
select cron.unschedule(jobid) from cron.job where jobname = 'sedi-sincronizar';
select cron.schedule(
  'sedi-sincronizar',
  '*/15 * * * *',
  $job$
  select net.http_post(
    url := 'https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/sedi-sincronizar',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secreto', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_encuestas_secreto')
    ),
    body := '{"limite_detalle":40}'::jsonb,
    timeout_milliseconds := 100000
  );
  $job$
);

-- Encender la actualización de la agenda (etapa 3). Se hace después de comparar (sql/151) y de la prueba en seco de sql/153.
insert into public.sedi_sync_estado (empresa_id, aplicar_a_agenda)
select id, true from public.agenda_empresas where id = '61485327-cee6-42b1-a7a5-12204175c307'
on conflict (empresa_id) do update set aplicar_a_agenda = true;
