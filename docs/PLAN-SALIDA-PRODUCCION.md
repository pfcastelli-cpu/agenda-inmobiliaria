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
Hay dos vías y **las dos traen nombre, celular y correo del cliente**.

**A. Directo desde Google Calendar (recomendada).** Apps Script, proyecto «SEDI A SUPABASE».
- [ ] Pegar la versión nueva de `sincronizacion/importar-calendar-y-bot.gs`.
- [ ] Ejecutar `PRUEBA_agendaEnSeco()` (no guarda) y revisar cuántas quedan sin inmueble o sin asesor.
- `importarCitasAAgenda()` agrega las nuevas, mueve las que cambiaron de fecha u hora y cancela las futuras importadas que se borraron en Calendar. Solo mira desde `IMPORTAR_DESDE` (si falta: hoy) hasta 90 días adelante. Los eventos repetitivos no se mueven solos.

**B. Archivo .ics** (Configuración → Importar citas): para calendarios que no son de esos tres, p. ej. Outlook.
- Muestra nombre, celular y correo en la vista previa y se pueden corregir antes de importar.
- Omite las repetitivas, canceladas y de todo el día; máximo 500 por archivo. Sin número de inmueble solo entra como captación.
- Salta lo ya importado por cualquiera de las dos vías, pero no actualiza lo que se movió.

## Día de salida (en este orden)
1. [ ] Avisar al equipo la hora de corte. Desde ahí nadie crea citas en el sistema anterior.
2. [ ] Cerrar la reserva del sistema anterior (formulario / enlaces del sitio web).
3. [ ] Apagar la macro vieja de leads (`actualizarNumeroInmueble` y sus activadores).
4. [ ] Cancelar las citas de prueba (no se borran; `docs/LIMPIAR-PRUEBAS.md`).
5. [ ] Ejecutar `importarCitasAAgenda()` y comparar el número de citas futuras por asesor.
6. [ ] Revisar en las visitas de los próximos días que tengan celular y correo.
7. [ ] Apagar el modo de pruebas de correo (**solo con orden de Felipe**).
8. [ ] Encender el correo a leads nuevos (`LEADS_ENVIAR_CORREO=si`). Los leads viejos no se reenvían.
9. [ ] WhatsApp: pasar de «pruebas» a «nuevo» y desactivar el bot anterior.
10. [ ] Cambiar los enlaces del sitio web y de los portales a `citas.patrimonios.co`.
11. [ ] Una reserva real de control y revisar Soporte → Fallos cada pocas horas.

## Cómo devolverse
Si algo grave falla el primer día: volver a encender el modo de pruebas, devolver WhatsApp a «anterior», reactivar el formulario y la macro anteriores y pasar a mano las citas creadas ese día. No borrar nada.
