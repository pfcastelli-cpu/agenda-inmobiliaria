# Plan de vuelta atrás (día de salida)

Regla: cada cambio del día de salida tiene un interruptor inverso. Antes de tocar nada se anota cómo está hoy cada canal;
volver atrás es restaurar esa nota. Nada de esto borra citas, encuestas ni leads ya guardados.

## 0. Antes del día de salida: anotar la configuración previa
Completar esta tabla con capturas o valores reales (Felipe o quien haga el cambio):

| Canal | Cómo está hoy (verificado 21-dic-2026) | Anotar el día del ensayo |
|---|---|---|
| Correos | `correo_modo_pruebas` ACTIVO: casi todo va a `correo_pruebas_destino` | destino actual |
| WhatsApp (plataforma) | Interruptor en «Pruebas» (WhatsApp → Ajustes) | |
| WhatsApp (bot anterior) | Apps Script «Script Whatsapp»: propiedad `PLATAFORMA_ACTIVA` | valor actual |
| Webhook de Meta | Apunta al Apps Script del bot anterior (probable; confirmar en Meta) | URL exacta |
| Inmuebles | Apps Script diario `sincronizarInmuebles` + sincronización SEDI→Supabase cada 15 min (SQL 152/153) | nombre y hora del activador |
| Arrendatarios | Apps Script `sincronizarArrendatarios` (hoja «InformeGeneralInmueblesArrendados») | activador |
| Calendar | Puente de dos sentidos activo (`puente-calendar.gs`) | activador |
| Enlaces web y portales | Apuntan al sistema anterior | URL de cada uno |
| Netlify | Último despliegue estable de `main` | identificador del despliegue |

## 1. Correos (inmediato)
- Volver a encender `correo_modo_pruebas` de la empresa. Desde ese momento todo vuelve al buzón de pruebas.
- Los correos ya enviados a clientes no se pueden retirar: por eso se enciende apenas aparezca un error de destinatario.

## 2. WhatsApp (10 segundos)
1. En el Apps Script del bot anterior, poner `PLATAFORMA_ACTIVA = no` (o borrar la propiedad): el bot anterior vuelve a contestar todo.
2. En WhatsApp → Ajustes de la plataforma, dejar el interruptor en «Anterior» (o «Observador» para seguir guardando mensajes sin contestar).
3. Si el día de salida se cambió el webhook de Meta a Supabase, volver a poner la URL anotada en la tabla (esto devuelve también las marcas de entrega al sistema anterior).
- Si la plataforma falla o tarda, el diseño ya hace que gane el bot anterior; no hace falta tocar nada.

## 3. Calendario
- El puente con Google Calendar trabaja en dos sentidos: toda cita creada en la plataforma ya está escrita en el calendario del asesor, y lo agendado en Calendar entra a la plataforma.
- Para volver a trabajar solo con Calendar basta con dejar de tomar citas en la plataforma. No apagar el puente (`apagarPuente()`) antes de revisar que no queden citas pendientes por escribirse.
- Una cita nacida en Calendar y cancelada en la plataforma queda marcada «[CANCELADA en la plataforma]»: revisarlas a mano al volver.

## 4. Inventario de inmuebles
- Reactivar el activador diario `sincronizarInmuebles` del Apps Script (hoja de Inmuebles).
- Apagar solo la escritura a la agenda: `update sedi_sync_estado set aplicar_a_agenda = false;`
- Si hace falta detener también el espejo: `select cron.unschedule('sedi-sincronizar');`
- La hoja de Inmuebles NO se borra hasta terminar la semana de práctica y un mes sin incidentes: es la ruta de regreso del inventario.

## 5. Enlaces de la web y de los portales
- Restaurar uno por uno las URL anotadas en la tabla. Es lo más lento de revertir (portales de terceros): hacerlo el día con más margen y con la lista a la mano.

## 6. Página (Netlify)
- En Netlify → Deploys, publicar el despliegue estable anterior si el problema es del front. No hace falta tocar Supabase.

## Avisos de citas y bot (22-dic)
- Apagar los correos al asesor y los recordatorios: `select cron.unschedule('avisos-cita');` (para volver a encender, la parte del reloj de `sql/155`).
- Desde Claude Code se puede pedir «vuelva atrás»: correo en pruebas, WhatsApp en «Anterior» e inventario sin escribir a la agenda. El Apps Script, el webhook de Meta y los enlaces de portales se cambian a mano.
- Revisado el 22-dic: correo en pruebas, WhatsApp en «pruebas», inventario escribiendo a la agenda, y el Apps Script del bot anterior reenviando mensajes a la plataforma. Sin ensayar con un teléfono.

## Como quedó al salir (22-dic 3:30 p. m.)
- Antes: correo en pruebas, WhatsApp «pruebas», secreto `LEADS_ENVIAR_CORREO` sin crear. Ahora: correo real, WhatsApp «nuevo», `LEADS_ENVIAR_CORREO=si`.
- Correo a leads: `npx --no-install supabase secrets set LEADS_ENVIAR_CORREO=no --project-ref ykiuuxludyonkhywtmgu --yes`.
- Activadores viejos: Felipe los eliminó; la lista y sus cuentas están en `MANUAL-NO-BORRAR.md`.

## 7. Qué no se revierte
- Citas, encuestas, leads y registros de cambios ya creados.
- Correos ya enviados a clientes reales.

## Ensayo (hacerlo un día de poco movimiento, con correos todavía en pruebas)
1. Anotar la tabla de la sección 0.
2. WhatsApp: poner `PLATAFORMA_ACTIVA = si`, interruptor en «Observador», escribir desde el celular de pruebas, ver que el bot anterior contesta y la bandeja muestra el mensaje. Volver a `no`.
3. Inventario: `aplicar_a_agenda=false`, esperar una corrida y confirmar que `agenda_inmuebles` no cambia; volver a `true`.
4. Anotar cuánto tardó cada paso y quién lo hizo.
