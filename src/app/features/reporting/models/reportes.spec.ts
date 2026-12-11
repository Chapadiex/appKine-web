import { HttpErrorResponse } from '@angular/common/http';

import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { traducirErrorReporte } from './reporte-errors';
import {
  agruparReportes,
  celdaEnPalabras,
  esImporteEnCelda,
  faltaParaVer,
  permisoQueFalta,
  reporteInicial,
  reportesAlAlcance,
  tipoDeColumna,
  nombreDeArchivo,
  nombreDeReporte,
  REPORTES,
  permisoEnPalabras,
  problemaDelRango,
  rangoDelAtajo,
  valorDeIndicador,
} from './reportes';

/** Reglas del periodo (las mismas que `ReporteService` del backend) y formato de indicadores. */
describe('reportes', () => {
  describe('problemaDelRango', () => {
    it('acepta un periodo en orden de hasta 366 días contando los dos extremos', () => {
      expect(problemaDelRango('2026-01-01', '2026-01-01')).toBeNull();
      expect(problemaDelRango('2024-01-01', '2024-12-31')).toBeNull(); // bisiesto: 366
    });

    it('rechaza extremos vacios, fechas imposibles, el periodo invertido y el demasiado ancho', () => {
      expect(problemaDelRango('', '2026-01-01')).toContain('primer y el último día');
      expect(problemaDelRango('2026-02-30', '2026-03-01')).toContain('no es válida');
      expect(problemaDelRango('2026-03-02', '2026-03-01')).toContain('termina antes de empezar');
      expect(problemaDelRango('2025-01-01', '2026-01-02')).toContain('367 días');
    });
  });

  it('formatea el valor según el tipo, sin sumar nada', () => {
    expect(valorDeIndicador({ tipo: 'DINERO', valor: 4500.5, moneda: 'ARS' })).toMatch(/4\.500,50/);
    expect(valorDeIndicador({ tipo: 'DINERO', valor: 10, moneda: 'XX' })).toBe('10,00 XX');
    expect(valorDeIndicador({ tipo: 'PORCENTAJE', valor: 12.34 })).toBe('12,3 %');
    // El mismo formato que la celda de una columna de porcentaje.
    expect(valorDeIndicador({ tipo: 'PORCENTAJE', valor: 75 })).toBe(
      celdaEnPalabras('75', 'Ocupacion %'),
    );
    // Plata sin moneda declarada: con centavos igual.
    expect(valorDeIndicador({ tipo: 'DINERO', valor: 1500 })).toBe('1.500,00');
    expect(valorDeIndicador({ tipo: 'CONTEO', valor: 1234 })).toBe('1.234');
    expect(valorDeIndicador({ valor: 7 })).toBe('7');
    expect(valorDeIndicador({ clave: 'x' })).toBe('—');
  });

  it('agrupa los reportes del desplegable y saca los grupos vacíos', () => {
    const todos = agruparReportes(REPORTES);
    expect(todos.map((g) => [g.nombre, g.reportes.map((r) => r.codigo)])).toEqual([
      ['Resumen', ['OPERATIVO']],
      ['Plata', ['ECONOMICO', 'FINANCIADORES', 'SERVICIOS']],
      ['Agenda y clases', ['TURNOS', 'CLASES', 'PASES']],
      ['Clínica', ['CLINICO', 'CONTINUIDAD']],
    ]);
    // Cada reporte en un solo grupo, y los nueve.
    expect(todos.flatMap((g) => g.reportes).length).toBe(REPORTES.length);
    const algunos = REPORTES.filter((r) => r.codigo === 'TURNOS' || r.codigo === 'CLINICO');
    expect(agruparReportes(algunos).map((g) => g.nombre)).toEqual(['Agenda y clases', 'Clínica']);
  });

  it('dice lo que falta para ver una sección en una frase natural', () => {
    expect(faltaParaVer('hc:read')).toBe('hace falta poder leer historia clínica');
    expect(faltaParaVer('reporte:read')).toBe('hace falta poder ver los reportes de toda la sede');
    // Sin traduccion no queda "hace falta poder un permiso que no tenés".
    expect(faltaParaVer('pase:read')).toBe('hace falta un permiso que no tenés');
    expect(faltaParaVer(undefined)).toBe('hace falta un permiso que no tenés');
    expect(faltaParaVer('pase:read')).not.toContain('poder un permiso');
  });

  describe('lo que el actor puede ver', () => {
    const lector = (permisos: string[], propios: string[] = []) => ({
      cargados: true,
      tiene: (p: string) => permisos.includes(p),
      soloPropio: (p: string) => propios.includes(p),
    });
    const kine = lector(
      [
        'clase:read',
        'hc:read',
        'inscripcion:read',
        'reporte:read',
        'sesion:register',
        'turno:read',
      ],
      ['reporte:read'],
    );
    const catalogo = [
      {
        reporte: 'OPERATIVO',
        secciones: [
          { seccion: 'turnos', permisoRequerido: 'turno:read' },
          { seccion: 'sesiones', permisoRequerido: 'sesion:register', clinica: true },
          { seccion: 'economia', permisoRequerido: 'cobro:register' },
        ],
      },
      {
        reporte: 'ECONOMICO',
        secciones: [{ seccion: 'economia', permisoRequerido: 'cobro:register' }],
      },
      { reporte: 'TURNOS', secciones: [{ seccion: 'turnos', permisoRequerido: 'turno:read' }] },
      {
        reporte: 'CONTINUIDAD',
        secciones: [{ seccion: 'continuidad', permisoRequerido: 'hc:read', clinica: true }],
      },
    ];

    it('con reporte:read propio, una sección que no se recorta a lo propio falta', () => {
      expect(permisoQueFalta({ seccion: 'continuidad', permisoRequerido: 'hc:read' }, kine)).toBe(
        'reporte:read',
      );
      expect(
        permisoQueFalta({ seccion: 'turnos', permisoRequerido: 'turno:read' }, kine),
      ).toBeNull();
      expect(
        permisoQueFalta({ seccion: 'economia', permisoRequerido: 'cobro:register' }, kine),
      ).toBe('cobro:register');
    });

    it('un reporte se ve si alguna sección se ve; es clínico solo si una clínica se ve', () => {
      expect(reportesAlAlcance(catalogo, kine)).toEqual([
        { codigo: 'OPERATIVO', visible: true, clinico: true },
        { codigo: 'ECONOMICO', visible: false, clinico: false },
        { codigo: 'TURNOS', visible: true, clinico: false },
        { codigo: 'CONTINUIDAD', visible: false, clinico: false },
      ]);
    });

    it('el inicial: Económico, Turnos, Clases, el resto; si todos son clínicos, el primero', () => {
      expect(reporteInicial(reportesAlAlcance(catalogo, kine))).toBe('TURNOS');
      const todo = lector(['cobro:register', 'turno:read', 'sesion:register', 'hc:read']);
      expect(reporteInicial(reportesAlAlcance(catalogo, todo))).toBe('ECONOMICO');
      expect(
        reporteInicial([
          { codigo: 'CLINICO', visible: true, clinico: true },
          { codigo: 'OPERATIVO', visible: true, clinico: true },
        ]),
      ).toBe('CLINICO');
      expect(
        reporteInicial([
          { codigo: 'PASES', visible: true, clinico: false },
          { codigo: 'CLINICO', visible: true, clinico: true },
        ]),
      ).toBe('PASES');
      // Con reportes pero ninguno visible no hay nada que pedir; sin catalogo, el Economico.
      expect(reporteInicial([{ codigo: 'CLINICO', visible: false, clinico: false }])).toBeNull();
      expect(reporteInicial([])).toBe('ECONOMICO');
    });
  });

  it('nombra reportes, permisos y el archivo', () => {
    expect(nombreDeReporte('TURNOS')).toBe('Turnos');
    expect(nombreDeReporte('OTRO')).toBe('OTRO');
    // El código FINANCIADORES no cambia; lo que se lee, sí.
    expect(nombreDeReporte('FINANCIADORES')).toBe('Obras sociales y prepagas');
    // El permiso en palabras, sin el código.
    expect(permisoEnPalabras('hc:read')).toBe('leer historia clínica');
    expect(permisoEnPalabras('x:y')).toBe('un permiso que no tenés');
    expect(permisoEnPalabras(undefined)).toBe('');
    expect(nombreDeArchivo('ECONOMICO', '2026-09-01', '2026-09-30')).toBe(
      'reporte-economico-2026-09-01-a-2026-09-30.csv',
    );
  });

  describe('atajos de período', () => {
    it('cuenta cada atajo desde el hoy de la sede, con los dos extremos incluidos', () => {
      expect(rangoDelAtajo('mes', '2026-12-10')).toEqual({
        desde: '2026-12-01',
        hasta: '2026-12-10',
      });
      expect(rangoDelAtajo('mes-pasado', '2026-12-10')).toEqual({
        desde: '2026-11-01',
        hasta: '2026-11-30',
      });
      expect(rangoDelAtajo('ultimos-30', '2026-12-10')).toEqual({
        desde: '2026-11-11',
        hasta: '2026-12-10',
      });
      expect(rangoDelAtajo('anio', '2026-12-10')).toEqual({
        desde: '2026-01-01',
        hasta: '2026-12-10',
      });
    });

    it('cruza el año y febrero sin salirse del máximo', () => {
      expect(rangoDelAtajo('mes-pasado', '2026-01-15')).toEqual({
        desde: '2025-12-01',
        hasta: '2025-12-31',
      });
      expect(rangoDelAtajo('mes-pasado', '2024-03-31')).toEqual({
        desde: '2024-02-01',
        hasta: '2024-02-29',
      });
      expect(rangoDelAtajo('ultimos-30', '2026-03-01').desde).toBe('2026-01-31');
      const { desde, hasta } = rangoDelAtajo('anio', '2024-12-31');
      expect(problemaDelRango(desde, hasta)).toBeNull();
    });
  });

  describe('traducirErrorReporte', () => {
    it('el rango invalido suma el máximo que publica el servidor', () => {
      const error = new AkineHttpError(
        400,
        {
          type: 'https://akine.app/problems/rango-de-reporte-invalido',
          detail: 'El periodo esta invertido',
          maximoDias: 366,
        } as never,
        false,
      );
      expect(traducirErrorReporte(error)).toEqual({
        causa: 'rango-invalido',
        mensaje: 'El periodo esta invertido. Un reporte abarca como máximo 366 días.',
      });
    });

    it('distingue red, permiso, sede inexistente y lo desconocido', () => {
      expect(traducirErrorReporte(new AkineHttpError(0, null, true)).causa).toBe('red');
      expect(traducirErrorReporte(new AkineHttpError(403, null, false)).causa).toBe('sin-permiso');
      expect(traducirErrorReporte(new AkineHttpError(404, null, false)).causa).toBe(
        'no-encontrado',
      );
      expect(traducirErrorReporte(new AkineHttpError(500, null, false)).causa).toBe('otro');
      expect(traducirErrorReporte(new HttpErrorResponse({ status: 500 })).causa).toBe('otro');
    });
  });

  describe('celdas del detalle', () => {
    it('una columna de porcentaje se lee "75 %", en es-AR', () => {
      expect(celdaEnPalabras('75.00', 'Ocupacion %')).toBe('75,0 %');
      expect(celdaEnPalabras('62.5', 'Ocupacion %')).toBe('62,5 %');
      expect(celdaEnPalabras('-', 'Ocupacion %')).toBe('-');
    });

    it('formatea solo los importes de escala 2 y deja lo demas como vino', () => {
      expect(celdaEnPalabras('1200.00')).toBe('1.200,00');
      expect(celdaEnPalabras('-35.50')).toBe('-35,50');
      expect(celdaEnPalabras('2026')).toBe('2026');
      expect(celdaEnPalabras('12.5')).toBe('12.5');
    });

    it('formatea una columna entera igual: los ceros de plata y los porcentajes', () => {
      // La api manda BigDecimal.ZERO como "0": en una columna de plata se lee "0,00".
      expect(tipoDeColumna('Otro medio', ['0', '0'])).toBe('plata');
      expect(tipoDeColumna('Egresos imputados', ['0', '180000.00'])).toBe('plata');
      // Una columna sin titulo conocido es de plata si alguna celda es un importe.
      expect(tipoDeColumna('Saldo', ['0', '35.50'])).toBe('plata');
      expect(tipoDeColumna('Ocupacion %', ['75.00', ''])).toBe('porcentaje');
      expect(tipoDeColumna('Créditos vendidos', ['40', '0'])).toBe('texto');
      expect(celdaEnPalabras('0', 'Otro medio', 'plata')).toBe('0,00');
      expect(celdaEnPalabras('-180000', 'Resultado', 'plata')).toBe('-180.000,00');
      expect(celdaEnPalabras('0', 'Ocupacion %', 'porcentaje')).toBe('0,0 %');
      // Una cantidad no se toca.
      expect(celdaEnPalabras('0', 'Créditos vendidos', 'texto')).toBe('0');
      expect(celdaEnPalabras('(sin imputar)', 'Servicio', 'texto')).toBe('(sin servicio)');
    });

    it('pasa a palabras el tipo de pase de Créditos por servicio', () => {
      expect(celdaEnPalabras('PACK', 'Producto')).toBe('Pack');
      expect(celdaEnPalabras('ABONO', 'Producto')).toBe('Abono');
      // En Pases y abonos "Producto" es el nombre que cargó el centro: se deja.
      expect(celdaEnPalabras('PILATES 10', 'Producto')).toBe('PILATES 10');
      expect(celdaEnPalabras('PACK', 'Tipo')).toBe('Pack');
      expect(celdaEnPalabras('VENCIMIENTO', 'Movimiento')).toBe('Vencimiento');
      expect(celdaEnPalabras('DEVOLUCION', 'Movimiento')).toBe('Devolución');
      expect(celdaEnPalabras('REALIZADA', 'Estado')).toBe('Realizada');
      expect(celdaEnPalabras('TERAPEUTICO', 'Naturaleza')).toBe('Terapéutico');
    });

    it('pone las fechas como se leen y el vocabulario en palabras, solo en sus columnas', () => {
      expect(celdaEnPalabras('2026-12-01')).toBe('01/12/2026');
      expect(celdaEnPalabras('CANCELADO', 'Estado')).toBe('Cancelado');
      expect(celdaEnPalabras('EN_CURSO', 'Estado')).toBe('En curso');
      expect(celdaEnPalabras('CLINICO', 'Naturaleza')).toBe('Clínico');
      // Un nombre propio en mayúsculas no es vocabulario: se deja como lo cargó el centro.
      expect(celdaEnPalabras('OSDE', 'Financiador')).toBe('OSDE');
      expect(celdaEnPalabras('OSDE')).toBe('OSDE');
      expect(celdaEnPalabras('Kinesio')).toBe('Kinesio');
      expect(celdaEnPalabras(undefined)).toBe('');
      // Las filas que no son de un servicio, en claro.
      expect(celdaEnPalabras('(egresos sin oferta)', 'Oferta')).toBe('(gastos generales)');
      expect(celdaEnPalabras('(sin imputar)', 'Servicio')).toBe('(sin servicio)');
      expect(esImporteEnCelda('0.00')).toBe(true);
      expect(esImporteEnCelda(undefined)).toBe(false);
    });
  });
});
