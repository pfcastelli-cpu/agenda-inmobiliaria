// El puente con Calendar, con un Calendar y una base de mentira (no toca nada real).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const leer = (f) => fs.readFileSync(new URL(`../sincronizacion/${f}`, import.meta.url), 'utf8');
const dia = (n) => new Date(Date.now() - 5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

function montar(citas) {
  const cals = new Map(); let serie = 0;
  const calendario = (id) => {
    if (!cals.has(id)) cals.set(id, []);
    const lista = cals.get(id);
    return {
      lista,
      getEvents: () => [...lista],
      createEvent: (titulo, ini, fin, o = {}) => {
        const tags = {}; const ev = {
          id: `ev${++serie}`, titulo, ini, fin, desc: o.description || '',
          getId() { return this.id; }, getTitle() { return this.titulo; }, setTitle(t) { this.titulo = t; },
          getStartTime() { return this.ini; }, getEndTime() { return this.fin; }, setTime(a, b) { this.ini = a; this.fin = b; },
          getDescription() { return this.desc; }, getLocation: () => o.location || '',
          getTag: (k) => tags[k] || null, setTag: (k, v) => { tags[k] = v; },
          deleteEvent() { lista.splice(lista.indexOf(this), 1); },
        };
        lista.push(ev); return ev;
      },
    };
  };
  const ctx = vm.createContext({
    Logger: { log() {} }, CalendarApp: { getCalendarById: calendario },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ SUPABASE_URL: 'u', SUPABASE_SERVICE_KEY: 'k', EMPRESA_ID: 'e' }[k] || null), setProperty() {} }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { formatDate: (d, _z, f) => { const s = new Date(d.getTime() - 5 * 3600000).toISOString(); return f === 'HH:mm:ss' ? s.slice(11, 19) : s.slice(0, 10); } },
  });
  vm.runInContext(`${leer('importar-calendar-y-bot.gs')}\n${leer('puente-calendar.gs')}\nthis.CALENDARIOS = CALENDARIOS;`, ctx);
  ctx.rest_ = (_c, metodo, ruta, cuerpo) => {
    const tabla = ruta.split('?')[0]; const id = /[?&]id=eq\.([^&]+)/.exec(ruta)?.[1];
    if (tabla === 'agenda_asesores') return [{ id: 'a1', nombre: 'Luis Jiménez' }];
    if (tabla === 'agenda_inmuebles') return [{ id: 'i1', numero_inmueble: 10, direccion: 'Calle 1', ciudad: 'Bogotá' }];
    if (metodo === 'get') return citas.filter((c) => !id || c.id === id);
    if (metodo === 'patch') Object.assign(citas.find((c) => c.id === id), cuerpo);
    return null;
  };
  return { ctx, bogota: calendario(ctx.CALENDARIOS[0].id), exportar: () => vm.runInContext('exportarAgendaACalendar_(false)', ctx) };
}
const cita = (extra) => ({ id: 'c1', fecha: dia(3), hora_inicio: '10:00:00', hora_fin: '11:00:00', estado: 'confirmada', es_prueba: false, evento_calendar_id: null, notas: '', asesor_id: 'a1', inmueble_id: 'i1', cliente_nombre: 'Cliente', ...extra });

test('una cita de la plataforma se crea una sola vez, se mueve y se quita al cancelar', () => {
  const citas = [cita()]; const p = montar(citas);
  p.exportar(); p.exportar();
  assert.equal(p.bogota.lista.length, 1);
  assert.equal(citas[0].evento_calendar_id, p.bogota.lista[0].getId());
  citas[0].hora_inicio = '15:00:00'; citas[0].hora_fin = '16:00:00'; p.exportar();
  assert.equal(p.bogota.lista[0].getStartTime().toISOString().slice(11, 16), '20:00');
  citas[0].estado = 'cancelada'; p.exportar();
  assert.equal(p.bogota.lista.length, 0);
});
test('las pruebas no se escriben y lo nacido en Calendar nunca se borra', () => {
  const citas = [cita({ es_prueba: true })]; const p = montar(citas);
  p.exportar();
  assert.equal(p.bogota.lista.length, 0);
  const ajeno = p.bogota.createEvent('Visita de siempre', new Date(), new Date());
  citas.push(cita({ id: 'c2', estado: 'cancelada', evento_calendar_id: ajeno.getId(), notas: 'Importada de Google Calendar (Bogotá)' }));
  p.exportar(); p.exportar();
  assert.equal(p.bogota.lista.length, 1);
  assert.equal(ajeno.getTitle(), '[CANCELADA en la plataforma] Visita de siempre');
});
test('el importador no vuelve a traer lo que escribió el puente, aunque se pierda el enlace', () => {
  const citas = [cita()]; const p = montar(citas);
  p.exportar();
  citas[0].evento_calendar_id = null;
  let nuevas = 0; const base = p.ctx.rest_;
  p.ctx.rest_ = (c, m, r, b, x) => { if (m === 'post') nuevas++; return base(c, m, r, b, x); };
  vm.runInContext('importarCitasAAgenda()', p.ctx);
  assert.equal(nuevas, 0);
  p.exportar();
  assert.equal(p.bogota.lista.length, 1);
});
