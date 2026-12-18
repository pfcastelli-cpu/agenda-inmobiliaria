# Plan de salida: «salir con todo» en un solo día

Decisión de Felipe (2-dic): mientras tanto se sigue en pruebas. El día que se decida, sale todo junto.

## Antes del día de salida (con el modo de pruebas ACTIVO)

### 1. Accesos y capacitación de Laura y Luisa
Primero crear el acceso, después capacitar: cada una aprende con su propio usuario y se descubre a tiempo si algo no le abre.
- [x] Configuración → Accesos → «Dar acceso» a Laura Salcedo y Luisa Restrepo. Nombre completo como lo conoce la aseguradora.
- [ ] Confirmar primer ingreso de ambas y suscripción personal en sus celulares.
- [ ] Asignar supervisor a cada asesor.
- [ ] Sesión de 1 hora: ver su agenda, «Mi disponibilidad», marcar visita realizada, cancelar y mover, enviar a radicar.
- [ ] Una semana de práctica solo con datos marcados `[PRUEBA]`.

### 2. Quién prueba y qué prueba
| Persona | Prueba |
|---|---|
| Laura y Luisa | Su agenda en el celular, disponibilidad, cerrar y mover visitas |
| Coordinación | Leads, enlaces con errores, Por atender, Casos |
| Alguien de fuera del equipo | Reservar como cliente desde su celular, cambiar y cancelar |
| Felipe | Correos (llegan al correo de pruebas), propietario, arrendatario, encuesta |

Cada fallo se reporta en «Ayuda» (ticket) con: pantalla, qué se pulsó, qué se esperaba y qué pasó. Lista completa: `docs/CHECKLIST-PRUEBAS.md`.

### 3. Limpiar errores de los portales
- [ ] Menú Leads → «Enlaces con errores»: despublicar o corregir cada anuncio de la lista.

### 4. Ensayo con el puente activo y los correos en pruebas

- [x] Comprobar la coincidencia por evento, asesor, fecha y horario. El 16-dic coincidían 12 de 12 citas individuales en la ventana de 90 días. Mantener el puente durante la transición.
- [ ] Con permiso, publicar los cambios de Apps Script sin reinstalar los disparadores. Revisar Ejecuciones, cuota, AVISO_CORREO y PRUEBA_sincronizarEnSeco(). No repetir la carga inicial.
- [ ] Revisar PRUEBA_interesesEnSeco() y el último registro importado. Con permiso, recuperar los pendientes del bot y comparar filas, contactos sin inmueble y duplicados.
- [ ] Tras autorizar la publicación de whatsapp-enviar, whatsapp-webhook y la bandeja, comprobar los números permitidos. Enviar una sola plantilla aprobada al número de prueba con autorización. Verificar registro, entrega en el celular y respuesta. Si falla, guardar código y hora antes de reintentar. 131047 indica plazo de respuesta y 131049 indica límite de marketing.
- [ ] Validar la plantilla de avisos urgentes con Meta y la configuración por empresa. Seguir el orden de SQL 146, avisos-asesor, SQL 147 e interfaz. Quedan inactivos mientras correo esté en pruebas. Acordar control del primer aviso tras activar.
- [ ] Probar desde celular con datos propios y prefijo [PRUEBA]. Verificar código de correo, reserva, nuevo horario, liberación del anterior, cancelación, destinatario original y entrega solo en el buzón de prueba. Cancelar en la plataforma. Las citas es_prueba no pasan a Calendar.
- [ ] Revisar Soporte > Fallos, practicar la vuelta atrás y anotar la configuración previa de cada canal y la versión publicada. No activar si falta una entrega crítica o hay diferencias de citas.

## Día de salida (en este orden)
1. [ ] Avisar al equipo la hora de corte. Desde ahí nadie crea citas en el sistema anterior.
2. [ ] Comprobar que los enlaces públicos conduzcan a la agenda nueva al hacer el cambio.
3. [ ] Apagar la macro vieja de leads (`actualizarNumeroInmueble` y sus activadores).
4. [ ] Cancelar las citas de prueba (no se borran; `docs/LIMPIAR-PRUEBAS.md`).
5. [ ] Verificar la última sincronización del puente y comparar cada cita futura por asesor, fecha y horario. No lanzar el importador antiguo.
6. [ ] Revisar en las visitas de los próximos días que tengan celular y correo.
7. [ ] Apagar el modo de pruebas de correo (**solo con orden de Felipe**).
8. [ ] Encender el correo a leads nuevos (`LEADS_ENVIAR_CORREO=si`). Los leads viejos no se reenvían.
9. [ ] WhatsApp: pasar de «pruebas» a «nuevo» y desactivar el bot anterior.
10. [ ] Cambiar los enlaces del sitio web y de los portales a `citas.patrimonios.co`.
11. [ ] Una reserva real de control y revisar Soporte → Fallos cada pocas horas.

## Cómo devolverse
Ante una incidencia, anotar hora, pantalla, operación y código en Soporte > Fallos, sin copiar credenciales. Evitar reintentos de envíos o reservas sin comprobar el resultado. Corregir en local, ejecutar las pruebas y solicitar permiso para publicar. Verificar el caso después de publicar.
Si la incidencia impide reservar, duplica citas o envía mensajes incorrectos, coordinar con Felipe la pausa del canal afectado. Con autorización, reactivar correo de pruebas, detener correo de interesados, devolver WhatsApp a su modo previo y comprobar quién responde antes de reactivar el sistema anterior. Recuperar enlaces y versión previos si corresponde. Comparar las citas del intervalo con la bitácora antes de recuperar solo las faltantes. Conservar los registros.
