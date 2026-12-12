/**
 * Inspeccion visual del portal del paciente, con la API simulada.
 *
 * NO es un test: no afirma nada. Levanta un navegador real contra el dev server, responde `/api`
 * con datos sinteticos de un paciente y saca capturas de cada pantalla del portal en telefono y en
 * escritorio, para mirar el layout donde jsdom no llega.
 *
 * Uso: node scripts/mirar-portal.mjs [base]   (con `npm start` corriendo; base por defecto :4200)
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4200';
const SALIDA = 'test-results/mirar-portal';

const json = (cuerpo) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(cuerpo),
});

const enDias = (dias, hora) => {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() + dias);
  fecha.setHours(hora, 0, 0, 0);
  return fecha.toISOString();
};

const TURNO = {
  id: 1,
  cancelable: true,
  cancelableHasta: enDias(1, 9),
  consultorioId: 3,
  consultorioNombre: 'Sede Güemes',
  direccion: 'Av. Hipólito Yrigoyen 450, Córdoba',
  estado: 'RESERVADO',
  inicio: enDias(2, 10),
  fin: enDias(2, 11),
  ofertaId: 7,
  ofertaNombre: 'Kinesiología traumatológica',
  origen: 'PORTAL',
  profesionalNombre: 'Lic. Laura Gómez',
  timezone: 'America/Argentina/Cordoba',
};

const CLASE = {
  claseId: 4,
  consultorioId: 3,
  estado: 'INSCRIPTO',
  inicio: enDias(3, 18),
  fin: enDias(3, 19),
  titulo: 'Pilates reformer',
};

const TRATAMIENTO = {
  estado: 'ACTIVO',
  numeroCaso: 12,
  proximoTurno: TURNO,
  servicios: [
    { nombre: 'Kinesiología traumatológica', planificadas: 10, realizadas: 4 },
    { nombre: 'Magnetoterapia', planificadas: 10, realizadas: 3 },
  ],
};

const OFERTAS = [
  {
    ofertaId: 7,
    nombre: 'Kinesiología traumatológica',
    duracionMinutos: 45,
    consultorioId: 3,
    consultorioNombre: 'Sede Güemes',
    direccion: 'Av. Hipólito Yrigoyen 450, Córdoba',
    latitud: -31.4232,
    longitud: -64.1873,
    timezone: 'America/Argentina/Cordoba',
  },
  {
    ofertaId: 7,
    nombre: 'Kinesiología traumatológica',
    duracionMinutos: 45,
    consultorioId: 4,
    consultorioNombre: 'Sede Cerro',
    direccion: 'Av. Rafael Núñez 4200, Córdoba',
    latitud: -31.3638,
    longitud: -64.2361,
    timezone: 'America/Argentina/Cordoba',
  },
];

const TOKEN = {
  accessToken: 'token-sintetico',
  scope: 'context',
  organizationId: 1,
  consultorioId: 3,
  roleCode: 'PACIENTE',
  expiresIn: 3600,
};

const navegador = await chromium.launch();
const contexto = await navegador.newContext();
await contexto.route('**/api/v1/**', async (ruta) => {
  const camino = new URL(ruta.request().url()).pathname;
  if (camino === '/api/v1/auth/refresh' || camino === '/api/v1/auth/context') {
    return ruta.fulfill(json(TOKEN));
  }
  if (camino === '/api/v1/me/contexts') {
    return ruta.fulfill(
      json([
        {
          organizationId: 1,
          organizationName: 'Kinesia Córdoba',
          consultorioId: 3,
          consultorioName: 'Sede Güemes',
          roleCode: 'PACIENTE',
        },
      ]),
    );
  }
  if (camino === '/api/v1/me/permissions') {
    return ruta.fulfill(json({ permissions: [] }));
  }
  if (camino === '/api/v1/portal/inicio') {
    return ruta.fulfill(
      json({
        nombre: 'María',
        centro: 'Kinesia Córdoba',
        anticipacionMinimaHoras: 2,
        cancelacionHastaHoras: 24,
        creditosVigentes: 6,
        diasHaciaAdelante: 30,
        maxTurnosFuturos: 4,
        proximoTurno: TURNO,
        proximaClase: CLASE,
        tratamientos: [TRATAMIENTO],
      }),
    );
  }
  if (camino === '/api/v1/portal/turnos') {
    return ruta.fulfill(
      json([TURNO, { ...TURNO, id: 2, inicio: enDias(9, 15), fin: enDias(9, 16) }]),
    );
  }
  if (camino === '/api/v1/portal/tratamientos') {
    return ruta.fulfill(json([TRATAMIENTO]));
  }
  if (camino === '/api/v1/portal/clases') {
    return ruta.fulfill(
      json({
        inscripciones: [CLASE],
        asistencias: [
          { claseId: 2, inicio: enDias(-4, 18), resultado: 'PRESENTE', titulo: 'Pilates reformer' },
        ],
        pases: [
          {
            id: 1,
            nombre: 'Pase 8 clases',
            tipo: 'CREDITOS',
            estado: 'ACTIVO',
            creditosDisponibles: 6,
            vigenciaHasta: enDias(20, 0).slice(0, 10),
            vigente: true,
          },
        ],
      }),
    );
  }
  if (camino === '/api/v1/portal/ofertas') {
    return ruta.fulfill(json(OFERTAS));
  }
  if (camino === '/api/v1/portal/disponibilidad') {
    return ruta.fulfill(json([]));
  }
  return ruta.fulfill(json({}));
});

const pagina = await contexto.newPage();
pagina.on('console', (m) => m.type() === 'error' && console.log(`  [consola] ${m.text()}`));
mkdirSync(SALIDA, { recursive: true });

const PANTALLAS = [
  ['inicio', '/portal'],
  ['turnos', '/portal/turnos'],
  ['reservar', '/portal/reservar'],
  ['tratamiento', '/portal/tratamiento'],
  ['clases', '/portal/clases'],
  ['cuenta', '/portal/cuenta'],
];
const TAMANIOS = [
  ['telefono', 390, 844],
  ['escritorio', 1440, 900],
];

for (const [tamanio, ancho, alto] of TAMANIOS) {
  await pagina.setViewportSize({ width: ancho, height: alto });
  for (const [nombre, ruta] of PANTALLAS) {
    await pagina.goto(`${BASE}${ruta}`, { waitUntil: 'networkidle' });
    await pagina.waitForTimeout(500);
    await pagina.screenshot({ path: `${SALIDA}/${tamanio}-${nombre}.png` });
    const medidas = await pagina.evaluate(() => {
      const caja = (sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? `${Math.round(r.left)}..${Math.round(r.right)} (${Math.round(r.width)})` : null;
      };
      return {
        url: location.pathname,
        desborda: document.documentElement.scrollWidth > window.innerWidth + 1,
        cabecera: caja('.portal__cabecera'),
        contenido: caja('.portal__contenido'),
        nav: caja('.portal__nav'),
      };
    });
    console.log(tamanio, nombre, JSON.stringify(medidas));
  }
}

await navegador.close();
