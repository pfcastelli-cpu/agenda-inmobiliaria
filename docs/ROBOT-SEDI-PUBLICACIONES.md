# Robot de SEDI para cambios de publicación

Estado: **solo diseño y base de datos local (18-dic-2026)**. No hay robot escrito ni nada aplicado/desplegado. Código: `sql/149-cambios-publicacion.sql`,
`aplicacion/js/cambios-publicacion*.js`, `supabase/functions/avisar-cambio-publicacion`.

## Qué hace la plataforma y qué hace el robot
- Plataforma (Supabase): registra la solicitud, verifica quién la pide, la aprueba (sola solo si es contacto registrado del propietario y es
  descripción/características; precio, fotos, estado y «otro» siempre una persona), lleva el semáforo de plazo y avisa al propietario.
- Robot (por hacer): toma las solicitudes en estado `aprobada`, las pasa a SEDI, publica y verifica los portales. Solo escribe en la base con
  `service_role`, usando `agenda_cambio_avanzar` y `agenda_cambio_portal` (transiciones controladas por la base).

## Pasos validados por Felipe en SEDI (18-dic, inmueble 691)
1. SEDI → **Inmobiliaria → Captación → Gestión inmuebles CRM** (la app oficial no publica; las pantallas de «Inmuebles» tampoco sirven para esto).
2. Filtro (embudo): cambiar el asesor a **«todos»** y **Aplicar**; si no, no aparecen inmuebles de otros asesores.
3. Buscar el inmueble por dirección o por número.
4. Editar la ficha: solo los campos de la solicitud **y la descripción** (acordarse de ajustarla cuando cambian habitaciones, etc.). Guardar.
5. Publicar: clic derecho sobre el inmueble → publicación / actualizar publicaciones.
6. **Esperar unos 5 minutos.** Metrocuadrado y Finca Raíz muestran luego un botón «actualizar» que hay que pulsar para que SEDI traiga el código del anuncio.
7. Verificar cada portal abriendo el anuncio y comparando el texto cambiado. Registrar con `agenda_cambio_portal` (verificado / desactualizado / error + enlace).
8. Si todos los portales quedan verificados → `agenda_cambio_avanzar(..., 'verificada')`; la persona pulsa «Avisar al propietario».

## Reglas para el robot
- Si algo no coincide (inmueble distinto, campo inesperado, pantalla cambiada): **parar**, `agenda_cambio_avanzar(..., 'error', motivo)` y no tocar nada más.
- Cambiar solo lo que dice `cambios` / `texto_agregar`; comparar el valor actual antes de escribir y guardar el «antes» en el evento.
- Nunca avisar al propietario sin portales verificados (la base lo impide). Un portal que no se pueda actualizar lo marca una persona «no aplica» con motivo.
- Credenciales de SEDI: usuario dedicado, nunca en el repositorio ni en el navegador de nadie; guardarlas en Vault/secretos del servidor del robot.

## Opciones de ejecución (decidir)
| Opción | Corre sin su computador | Observación |
|---|---|---|
| API oficial de SEDI | Sí | Falta confirmar con SEDI si permite escribir (pregunta enviada/por enviar). La más estable. |
| Playwright en un servidor | Sí | Mantenimiento si SEDI cambia la pantalla. Necesita usuario dedicado de SEDI. |
| Claude/ChatGPT en Chrome | No (necesita su sesión y el equipo encendido) | Sirve para ensayar los pasos; ya existe `agenda_sedi_cola` para casos. |

## Verificado el 18-dic (solo lectura)
- SEDI conserva en el inmueble 691 la descripción con la frase de los parques, 2 habitaciones y 13 fotos; códigos de portal presentes en SEDI.
- ChatGPT dijo que «Patrimonios» daba error `Forbidden` al actualizar; Felipe lo ve en verde. **No confirmado**: revisar antes de darlo por error.
- ChatGPT dijo que Metrocuadrado seguía con la descripción anterior: **sin revisar** (hay que abrir el anuncio, el robot debe hacer justo esa comprobación).
