import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// En producción (Vercel/Netlify) una regla de hosting reescribe /inmuebles/:numero
// hacia reservar.html. Este plugin hace lo mismo en el servidor de desarrollo local,
// para que el link que le llega al cliente (citas.patrimonios.co/inmuebles/245) se
// vea igual mientras se prueba en localhost.
function reescrituraInmuebles() {
  return {
    name: 'reescritura-inmuebles',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url && /^\/inmuebles\/\d+/.test(req.url)) {
          req.url = '/reservar.html';
        } else if (req.url && /^\/propietario\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/propietario.html';
        } else if (req.url && /^\/opinion\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/opinion.html';
        } else if (req.url && /^\/radicar\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/radicar.html';
        } else if (req.url && /^\/inspeccion\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/inspeccion.html';
        } else if (req.url && /^\/responder\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/responder.html';
        } else if (req.url && /^\/como-comprar\/?(\?.*)?$/.test(req.url)) {
          req.url = '/como-comprar.html';
        } else if (req.url && /^\/negociacion\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/negociacion.html';
        } else if (req.url && /^\/avisos\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/avisos.html';
        } else if (req.url && /^\/busco\/(demo|[0-9a-f-]+)/i.test(req.url)) {
          req.url = '/busco.html';
        } else if (req.url && /^\/preferencias\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/preferencias.html';
        } else if (req.url && /^\/(arrendatario|visita)\/[0-9a-f-]+/i.test(req.url)) {
          req.url = '/arrendatario.html';
        } else if (req.url && /^\/correos\/?(\?.*)?$/.test(req.url)) {
          req.url = '/correos.html';
        } else if (req.url && /^\/soporte\/?(\?.*)?$/.test(req.url)) {
          req.url = '/soporte.html';
        } else if (req.url && /^\/consignar\/?(\?.*)?$/.test(req.url)) {
          req.url = '/consignar.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: 'aplicacion',
  envDir: '..',
  plugins: [reescrituraInmuebles()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'aplicacion/index.html'),
        reservar: resolve(__dirname, 'aplicacion/reservar.html'),
        propietario: resolve(__dirname, 'aplicacion/propietario.html'),
        opinion: resolve(__dirname, 'aplicacion/opinion.html'),
        inspeccion: resolve(__dirname, 'aplicacion/inspeccion.html'),
        responder: resolve(__dirname, 'aplicacion/responder.html'),
        preferencias: resolve(__dirname, 'aplicacion/preferencias.html'),
        avisos: resolve(__dirname, 'aplicacion/avisos.html'),
        busco: resolve(__dirname, 'aplicacion/busco.html'),
        negociacion: resolve(__dirname, 'aplicacion/negociacion.html'),
        comocomprar: resolve(__dirname, 'aplicacion/como-comprar.html'),
        asambleasEnsayo: resolve(__dirname, 'aplicacion/asambleas-ensayo.html'),
        radicar: resolve(__dirname, 'aplicacion/radicar.html'),
        arrendatario: resolve(__dirname, 'aplicacion/arrendatario.html'),
        correos: resolve(__dirname, 'aplicacion/correos.html'),
        soporte: resolve(__dirname, 'aplicacion/soporte.html'),
        consignar: resolve(__dirname, 'aplicacion/consignar.html'),
      },
    },
  },
});
