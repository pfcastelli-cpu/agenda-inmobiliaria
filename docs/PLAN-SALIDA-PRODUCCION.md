# Plan de salida: «salir con todo» en un solo día

Decisión de Felipe (2-dic): mientras tanto se sigue en pruebas. El día que se decida, sale todo junto.

## Antes del día de salida (con el modo de pruebas ACTIVO)

### 1. Accesos y capacitación de Laura y Luisa
Primero crear el acceso, después capacitar: cada una aprende con su propio usuario y se descubre a tiempo si algo no le abre.
- [ ] Configuración → Accesos → «Dar acceso» a Laura Salcedo y Luisa Restrepo. Nombre completo como lo conoce la aseguradora.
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

### 4. Ensayo de importación
- [ ] Exportar el calendario actual (.ics) y subirlo en Configuración → Importar citas **solo hasta la vista previa**: revisar cuántas quedan sin inmueble.

Límites del importador que hay que conocer:
- Las citas importadas **no traen celular ni correo del cliente**: no recibirán recordatorio, enlace de la visita ni encuesta.
- Se omiten las repetitivas, canceladas y de todo el día; máximo 500 por archivo.
- Una cita sin número de inmueble solo entra como captación.
- Volver a importar salta las ya importadas, pero **no actualiza** las que se movieron o cancelaron. Por eso la importación definitiva se hace una sola vez, el día de salida.

## Día de salida (en este orden)
1. [ ] Avisar al equipo la hora de corte. Desde ahí nadie crea citas en el sistema anterior.
2. [ ] Cerrar la reserva del sistema anterior (formulario / enlaces del sitio web).
3. [ ] Apagar la macro vieja de leads (`actualizarNumeroInmueble` y sus activadores).
4. [ ] Cancelar las citas de prueba (no se borran; `docs/LIMPIAR-PRUEBAS.md`).
5. [ ] Importar el calendario actual (.ics), asesor por asesor, y comparar el número de citas futuras.
6. [ ] Completar celular y correo en las visitas de los próximos días.
7. [ ] Apagar el modo de pruebas de correo (**solo con orden de Felipe**).
8. [ ] Encender el correo a leads nuevos (`LEADS_ENVIAR_CORREO=si`). Los leads viejos no se reenvían.
9. [ ] WhatsApp: pasar de «pruebas» a «nuevo» y desactivar el bot anterior.
10. [ ] Cambiar los enlaces del sitio web y de los portales a `citas.patrimonios.co`.
11. [ ] Una reserva real de control y revisar Soporte → Fallos cada pocas horas.

## Cómo devolverse
Si algo grave falla el primer día: volver a encender el modo de pruebas, devolver WhatsApp a «anterior», reactivar el formulario y la macro anteriores y pasar a mano las citas creadas ese día. No borrar nada.
