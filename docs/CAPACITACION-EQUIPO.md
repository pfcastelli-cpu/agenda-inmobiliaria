# Capacitación del equipo (1 hora + semana de práctica)

Para: asesores (Laura, Luis, Luisa), coordinación (Daniela) y directivos (Ángela, Gino, Felipe).
Práctica siempre con datos marcados `[PRUEBA]`; las citas de prueba se cancelan, no se borran.

## Parte 1 (10 min): cómo está armado
- Entrada: citas.patrimonios.co. Tres roles: asesor (su agenda), coordinador (varios asesores) y administrador.
- Los inmuebles vienen de SEDI por API cada 15 minutos. Ya no se depende de la hoja de Google para el inventario. Si algo está mal en un inmueble, se corrige en SEDI y la agenda lo recoge sola.
- Un inmueble se ofrece al público solo si SEDI lo tiene Disponible o Rentando y publicado en al menos un portal, y no tiene bloqueo manual.
- Todo supervisor recibe alertas (calificación baja, demanda). Hoy los supervisores de los tres asesores son Daniela, Gino y Felipe.

## Parte 2 (30 min): casos que se van a encontrar

### Caso A. Piden cita de un inmueble «arrendado»
1. **Rentando** (arrendado pero en proceso de salida): sí se puede visitar. El arrendatario elige sus franjas en su enlace. Si el arrendatario no puede recibir una visita, la hora original queda libre, el cliente conserva su cita y recibe un correo para elegir otra hora (reubicación).
2. **Arrendado o Vendido, o retirado en SEDI**: el inmueble deja de ofrecerse para citas. Si el cliente llegó por un anuncio, el lead aparece como «revisar» o «sin inmueble» y el asesor le responde ofreciendo alternativas.
3. Si el cliente abre el enlace de una visita y el inmueble ya no figura como arrendado, el portal le pide comunicarse con su asesor. El asesor confirma el estado real en SEDI antes de responder.
4. Un anuncio puede seguir publicado en un portal aunque SEDI ya diga «Arrendado»: llegan leads de ese inmueble. Se avisa al responsable de publicaciones para bajar el anuncio.

### Caso B. Un inmueble no recibe citas
- Qué hace el sistema hoy: en Informes aparece «requiere atención» cuando un inmueble disponible pasa el umbral de días sin citas (hoy configurable para Arriendo y para Venta). Eso es una alerta interna.
- Aviso automático al propietario por «sin movimiento»: está diseñado (SQL 051b) pero hoy no está activo, no hay envíos. El resumen semanal o mensual al propietario solo se manda si hubo visitas.
- Qué hace entonces el asesor: revisar Informes, llamar al propietario y proponer ajuste de precio, fotos o descripción. Todo cambio queda registrado como «cambio de publicación».
- Al revés, si hay demasiada demanda (muchas citas en 24 o 48 horas) el sistema envía cada hora un correo de atención o urgencia a quien supervisa: probablemente el precio está bajo.

### Caso C. El propietario pide un cambio (descripción, precio, fotos, estado)
1. La solicitud entra por la pestaña «Cambios de publicación» (Por atender).
2. Solo se aprueba sola si quien pide es un contacto verificado del propietario de ESE inmueble y el cambio es de descripción o características. Precio, estado, fotos y «otro» los valida una persona.
3. **Hoy ningún robot escribe en SEDI.** La integración con SEDI es de solo lectura: una persona actualiza SEDI, marca la solicitud como guardada en SEDI y la plataforma sigue el estado de cada portal. El robot de SEDI está en la lista de pendientes.
4. Al quedar verificado en los portales, el aviso al propietario sale automático. No se avisa si algún portal sigue pendiente, desactualizado o con error.

### Caso D. Un inmueble aparece bloqueado
- Un bloqueo manual saca el inmueble de lo ofrecible. Para quitarlo: en el inmueble, botón «Reactivar» (vuelve a su condición normal).
- Alerta: en Informes, la sección de inconsistencias con SEDI lista los inmuebles bloqueados a mano que SEDI sigue mostrando disponibles. Hoy dice «Todo coincide con SEDI»: ningún bloqueo contradice a SEDI. Los 29 bloqueos actuales son de octubre.
- Revisar esa sección cada semana.

### Caso E. WhatsApp
- El bot contesta con la información de la agenda y etiqueta la conversación (interés, consignar, contabilidad, entrega, humano). Si pide una persona, el asesor toma la conversación y pausa la IA desde la bandeja.
- El bot no inventa precios ni disponibilidad: si no encuentra el inmueble, pide código, dirección o enlace. El cliente puede dar el código de FincaRaíz, de Metrocuadrado o cualquiera de los dos de Ciencuadras.
- Datos de propietarios, arrendatarios, comisiones y nómina nunca se entregan por este canal.

## Parte 3 (20 min): práctica guiada
1. Reservar una cita `[PRUEBA]`, moverla y cancelarla.
2. Reservar y dejar que el arrendatario de prueba cambie de franjas: ver la reubicación.
3. Registrar un bloqueo manual, verlo en Informes y reactivarlo.
4. Abrir un cambio de publicación de descripción y seguir sus estados.
5. Leer una conversación de la bandeja y pasar una a humano.
6. Ubicar en Informes los inmuebles «sin citas» y los de demanda alta.

## Semana de práctica
- Lunes: reservas y cancelaciones. Martes: reubicaciones y arrendatarios. Miércoles: leads de portales y respuestas. Jueves: cambios de publicación y bloqueos. Viernes: repaso con Daniela y Felipe y lista de dudas.
- Criterio para salir: cada asesor completó los 6 ejercicios sin ayuda y no quedan fallos abiertos de la semana.

## Preguntas abiertas para Felipe
- Ángela ya tiene acceso (Administrador) y es supervisora de los tres asesores.
- El asesor recibe correo por cada cita nueva, cambio o cancelación, un recordatorio 1 hora antes y, a las 6 p. m., su agenda del día siguiente. Puede crear, mover y cancelar sus citas; queda en la bitácora quién y cuándo.
- Falta confirmar el primer ingreso de Laura y Luisa.
