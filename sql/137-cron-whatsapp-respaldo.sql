-- 137 · Cada 5 minutos, de día, revisa quién pidió una persona y sigue sin respuesta.
-- Requiere sql/136 y la función whatsapp-respaldo desplegada (--no-verify-jwt; usa el mismo secreto de las encuestas).
-- Aplicar con autorización de Felipe. Para apagarlo: select cron.unschedule('whatsapp-respaldo');
select cron.unschedule(jobid) from cron.job where jobname = 'whatsapp-respaldo';
select cron.schedule(
  'whatsapp-respaldo',
  '*/5 0-2,12-23 * * *',  -- 7:00 a. m. a 9:55 p. m. de Bogotá
  $job$
  select net.http_post(
    url := 'https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/whatsapp-respaldo',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secreto', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_encuestas_secreto')
    ),
    body := '{}'::jsonb
  );
  $job$
);
