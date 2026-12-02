-- 135 · Cada hora (en horario de día) revisa las búsquedas guardadas y envía lo nuevo que coincida.
-- Requiere sql/134 y la función enviar-avisos-busqueda desplegada (--no-verify-jwt; usa el mismo secreto de las encuestas).
-- Aplicar con autorización de Felipe. Para apagarlo: select cron.unschedule('avisos-busqueda');
select cron.unschedule(jobid) from cron.job where jobname = 'avisos-busqueda';
select cron.schedule(
  'avisos-busqueda',
  '20 13-23 * * *',  -- 8:20 a. m. a 6:20 p. m. de Bogotá
  $job$
  select net.http_post(
    url := 'https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/enviar-avisos-busqueda',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secreto', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_encuestas_secreto')
    ),
    body := '{}'::jsonb
  );
  $job$
);
