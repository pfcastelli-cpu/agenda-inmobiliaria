# Manual: lo que no se puede borrar

Revisado el 22-dic-2026 en la cuenta de Google de Felipe (solo consulta; no se apagó nada).

**Regla general:** no borre proyectos, hojas ni propiedades del script. Si algo sobra, se **apaga el activador**; así se puede volver atrás.

## Dónde encontrarlos
- Scripts: [script.google.com](https://script.google.com) → «Todos los proyectos».
- Activadores (lo que corre solo): [script.google.com/home/triggers](https://script.google.com/home/triggers).
- Cada persona ve solo **sus** activadores. Los instalados con otra cuenta no salen en la lista de Felipe.

## 1. Nunca apagar ni borrar

| Proyecto de Apps Script | Función | Para qué sirve |
|---|---|---|
| Vigilante de correos | `ejecutarLectorLeadsGmail` | Trae los leads de los portales al sistema nuevo |
| Vigilante de correos | `corrida`, `corridaDiariaAsambleas`, `archivarCorreos`, `resumenDiario`, `vigilarLatido` | Correos importantes, asambleas y casos |
| Script Whatsapp (unidad «25. Sistemas automatizados») | La aplicación web del bot | Meta le entrega los mensajes y él los pasa al bot nuevo |
| Sincroniza el inventario de Sedi a supabase | `sincronizarArrendatariosConAvisoDeError` | Trae los arrendatarios. La conexión directa con SEDI solo cubre inmuebles |
| Respaldo supabase | `respaldarSupabaseConAvisoDeError` | Copia semanal de la base de datos |

La cuenta de servicio que lee Gmail (`SA_EMAIL` y `SA_PRIVATE_KEY`, en las propiedades del script) tampoco se toca.

## 2. Mantener durante la transición

| Proyecto | Función | Para qué sirve |
|---|---|---|
| SEDI A SUPABASE | `puenteCalendar`, `puenteRapido`, `alCambiarCalendar`, `importarCitasCalendar` | Mantiene iguales Google Calendar y la agenda nueva |
| SEDI A SUPABASE | `importarInteresesBot` | Trae los intereses del bot anterior. **Hoy está fallando** (ver punto 6) |

## 3. Apagar el día de salida (sin borrar)

Antes de eliminar un activador, anote su frecuencia (lápiz «Editar»): para volver atrás hay que crearlo de nuevo.

| Cuenta | Proyecto | Función | Por qué |
|---|---|---|---|
| info@ | Extraer Metrocuadrado | `enviarCorreosPrueba` | Es la que envía el correo a los leads, pese al nombre |
| info@ | Extraer Metrocuadrado | `actualizarCitasConDireccionBTA2` y `...BQA3` | Escriben a cliente y propietario y cancelan citas del sistema anterior |
| info@ | Extraer Metrocuadrado | `cancelarCitasSinTelefono` | Borra citas del calendario |
| info@ | Encuestas2.0 | `enviarEncuestasDelDiaNueva` | El sistema nuevo ya envía encuestas (decidido por el nombre; código sin revisar) |
| Felipe | Script Whatsapp | `revisarPendientesPortal` | El bot anterior le escribe a clientes por WhatsApp |
| Felipe | Sincroniza el inventario… | `sincronizarInmuebles` | Los inmuebles ya llegan directo de SEDI |

`procesarCorreosCiencuadras` (soporte@), `procesarCorreosFincaRaizFR` (publicidad@), `extraerDatosMetrocuadrado` (solicitudes@) y `actualizarNumeroInmueble` (info@) solo llenan la hoja «Contactos». Se dejan por ahora. El sistema nuevo lee los portales directo del correo.

## Páginas de reservas viejas (cuenta info@, Google Calendar)
El día de salida se dejan sin horarios y con el aviso: «Ahora las visitas se agendan en https://citas.patrimonios.co/inmuebles/ . Escriba allí el código del inmueble.»

Horarios semanales que tenían el 22-dic (para volver atrás). Domingo: no disponible.

| Día | Bogotá (rojo) | Barranquilla (amarillo) | Medellín (azul) |
|---|---|---|---|
| Lunes | 10:00–17:00 | 11:00–12:00 y 13:00–17:00 | 8:30–15:30 |
| Martes | 8:00–17:00 | 8:00–12:00 y 13:00–17:00 | No disponible |
| Miércoles | 8:00–17:00 | 8:00–12:00 y 13:00–17:00 | No disponible |
| Jueves | 8:00–17:00 | 8:00–12:00 y 13:00–17:00 | 8:30–15:30 |
| Viernes | 8:00–17:00 | 8:00–12:00 y 13:00–17:00 | No disponible |
| Sábado | 8:00–13:00 | 8:00–13:30 | 8:30–12:30 |

El sistema nuevo quedó con estos mismos horarios para visitas (22-dic, `agenda_asesores.horario_semanal`, `sql/156`). **Mientras esa columna tenga datos, manda sobre lo que se ponga en la ficha del asesor o en «Mi disponibilidad».** Para cambiarlos hoy hay que pedirlo; para quitarlos: `update agenda_asesores set horario_semanal = null;`. No cambia los horarios de captación.

## 4. No tienen que ver con el cambio (no tocar)
Copiar Base de datos, Historico Pagos Aseguradoras, Historico Inmuebles, Marcar Emails de mas de 14, Simulador Arriendos, Proyecto sin título (`timestamp`) e Informe Inmuebles.

Los demás activadores de «Script Whatsapp» (reportes, avisos, limpieza y vigilancia del calendario) no se han revisado. No apagarlos sin revisar qué envía cada uno.

## 5. Hojas y otros sistemas

| Qué | Dónde está |
|---|---|
| Hoja «Contactos» | Unidad compartida «1. Asesores» |
| Hoja «Logs Bot WhatsApp» | Unidad «25. Sistemas automatizados» |
| Hoja «Informe_general_inmuebles» | Unidad «4. Arrendamientos» |
| Hojas de inventario y arrendados | Su identificador está en las propiedades `HOJA_INMUEBLES_ID` y `HOJA_ARRENDADOS_ID` del script |
| Base de datos, funciones y claves | Supabase, proyecto `ykiuuxludyonkhywtmgu` |
| Página citas.patrimonios.co | Netlify, publica la rama `main` |
| WhatsApp | Meta, cuenta 1605200234111118 |
| Permisos de la conexión con SEDI | SEDI → Configuración → Avanzada → Panel de integraciones → «OTROS» |
| Código del sistema | Carpeta `Documents\agenda-inmobiliaria` (scripts de Google en `sincronizacion\`) |

## 6. Pendiente encontrado
`importarInteresesBot` falla con: «value "5077247279" is out of range for type integer». Un número largo llega donde va el número del inmueble. El código de la carpeta `sincronizacion\` ya filtra ese caso, así que parece que Google tiene una versión anterior. Se corrige publicando la versión nueva del script.
