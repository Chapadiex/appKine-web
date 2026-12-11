import { IndicadorDeReporteResponse } from '../../../api/generated/model/indicador-de-reporte-response';
import { ReporteResponse } from '../../../api/generated/model/reporte-response';
import {
  CONFIGURACION,
  FRASE_EN_CERO,
  Numero,
  armarVista,
  fraseDeContinuidad,
} from './vista-de-reporte';
import { REPORTES } from './reportes';
import { advertenciaClara, textoClaro } from './textos-claros';

const dinero = (clave: string, valor: number, extra: Partial<IndicadorDeReporteResponse> = {}) => ({
  clave,
  etiqueta: `Etiqueta técnica de ${clave}`,
  tipo: 'DINERO',
  moneda: 'ARS',
  valor,
  fuente: 'Deudas de pacientes y financiadores',
  criterioDeFecha: 'Por el día del lote.',
  ...extra,
});
const conteo = (clave: string, valor: number) => ({
  clave,
  etiqueta: clave,
  tipo: 'CONTEO',
  valor,
});

const ECONOMIA = {
  seccion: 'economia',
  titulo: 'Economía',
  indicadores: [
    dinero('devengado', 5096000),
    dinero('cobrado', 3522400),
    dinero('deuda-vigente', 2370200),
    dinero('devengado-anulado', 0),
    dinero('caja-ingresos-efectivo', 1033400),
    dinero('caja-egresos-efectivo', 5000),
    dinero('caja-diferencias-de-arqueo', -1000),
    dinero('egresos-confirmados', 2595000),
    dinero('egresos-saldo-pendiente', 0),
    dinero('conciliacion-cobrado-efectivo', 1000),
    dinero('conciliacion-caja-de-cobros', 1000),
    dinero('conciliacion-diferencia', 0),
  ],
};

function economico(diferencia = 0): ReporteResponse {
  return {
    reporte: 'ECONOMICO',
    secciones: [
      {
        ...ECONOMIA,
        indicadores: ECONOMIA.indicadores.map((i) =>
          i.clave === 'conciliacion-diferencia'
            ? { ...i, valor: diferencia }
            : i.clave === 'conciliacion-caja-de-cobros'
              ? { ...i, valor: 1000 - diferencia }
              : i,
        ),
      },
    ],
  };
}

function numerosDe(vista: ReturnType<typeof armarVista>, pestana: string): Numero[] {
  return (vista.pestanas.find((p) => p.id === pestana)?.bloques ?? []).flatMap((b) =>
    b.tipo === 'numeros' ? b.numeros : [],
  );
}

/**
 * Como se arma la pantalla de cada reporte: por clave de indicador, sin perder nada de la api y
 * sin mostrar sueltos los indicadores de control.
 */
describe('armarVista', () => {
  it('hay una configuración para cada uno de los nueve reportes', () => {
    for (const { codigo } of REPORTES) {
      expect(CONFIGURACION[codigo]?.grandes.length, codigo).toBe(4);
      expect(CONFIGURACION[codigo]?.pestanas.length, codigo).toBeGreaterThan(0);
    }
  });

  it('elige los cuatro números grandes por clave, con su nota y el saldo de hoy', () => {
    const vista = armarVista(economico());

    expect(vista.grandes.map((g) => g.clave)).toEqual([
      'devengado',
      'cobrado',
      'deuda-vigente',
      'egresos-confirmados',
    ]);
    const [producido, , deuda] = vista.grandes;
    // La etiqueta es la clara, no la técnica de la api.
    expect(producido.etiqueta).toBe('Producido');
    expect(producido.valor).toMatch(/5\.096\.000,00/);
    expect(producido.nota).toBe('Lo que se atendió o vendió, se haya cobrado o no');
    expect(producido.hoy).toBe(false);
    expect(deuda.hoy).toBe(true);
    // De dónde sale, sin jerga.
    expect(producido.origen.fuente).toBe('Deudas de pacientes y obras sociales y prepagas');
    expect(producido.origen.criterio).toBe('Por el día de la presentación.');
  });

  it('la configuración no depende del orden ni de la etiqueta que mande la api', () => {
    const base = economico();
    const vista = armarVista({
      ...base,
      secciones: [
        {
          ...base.secciones![0],
          indicadores: [...base.secciones![0].indicadores!]
            .reverse()
            .map((i) => ({ ...i, etiqueta: 'Otra cosa' })),
        },
      ],
    });
    expect(vista.grandes.map((g) => g.etiqueta)).toEqual([
      'Producido',
      'Cobrado',
      'Lo que te deben',
      'Gastos',
    ]);
  });

  it('los indicadores de control no se muestran sueltos: deciden si caja y cobros cuadran', () => {
    const cuadra = armarVista(economico(0));
    expect(cuadra.control?.cuadra).toBe(true);
    const todas = cuadra.pestanas
      .flatMap((p) => p.bloques)
      .flatMap((b) => (b.tipo === 'numeros' ? b.numeros.map((x) => x.clave) : []));
    expect(todas.some((c) => c.startsWith('conciliacion-'))).toBe(false);
    expect(cuadra.pestanas.some((p) => p.id.startsWith('seccion-'))).toBe(false);

    const noCuadra = armarVista(economico(250));
    expect(noCuadra.control).toMatchObject({ cuadra: false });
    expect(noCuadra.control?.diferencia).toMatch(/250,00/);
    expect(noCuadra.control?.cajaDeCobros).toMatch(/750,00/);
  });

  it('sin el valor de la diferencia no hay marca de caja, y los importes se muestran', () => {
    const sinValor = economico(0);
    const diferencia = sinValor.secciones
      ?.flatMap((s) => s.indicadores ?? [])
      .find((i) => i.clave === 'conciliacion-diferencia');
    delete diferencia!.valor;
    const vista = armarVista(sinValor);
    expect(vista.control).toBeNull();
    const todas = vista.pestanas
      .flatMap((p) => p.bloques)
      .flatMap((b) => (b.tipo === 'numeros' ? b.numeros.map((x) => x.clave) : []));
    expect(todas).toContain('conciliacion-cobrado-efectivo');
    expect(todas).toContain('conciliacion-caja-de-cobros');
  });

  it('sin la sección de economía no hay marca de caja', () => {
    expect(armarVista({ reporte: 'TURNOS', secciones: [] }).control).toBeNull();
  });

  it('un negativo marcado con signo se pinta como negativo', () => {
    const caja = numerosDe(armarVista(economico()), 'caja');
    expect(caja.find((x) => x.clave === 'caja-diferencias-de-arqueo')?.negativo).toBe(true);
    expect(caja.find((x) => x.clave === 'caja-ingresos-efectivo')?.negativo).toBe(false);
  });

  it('lo que la configuración no ubica va a una pestaña con el título de su sección', () => {
    const base = economico();
    const vista = armarVista({
      ...base,
      secciones: [
        {
          ...base.secciones![0],
          indicadores: [...base.secciones![0].indicadores!, dinero('nuevo-de-la-api', 7)],
        },
        {
          seccion: 'otra-cosa',
          titulo: 'Algo nuevo del devengado',
          indicadores: [conteo('otro-numero', 3)],
          columnas: ['Financiador', 'Total'],
          filas: [['OSDE', '1.00']],
        },
      ],
    });

    const economia = vista.pestanas.find((p) => p.id === 'seccion-economia');
    expect(economia?.etiqueta).toBe('Plata del período');
    expect(numerosDe(vista, 'seccion-economia').map((x) => x.clave)).toEqual(['nuevo-de-la-api']);

    const nueva = vista.pestanas.find((p) => p.id === 'seccion-otra-cosa');
    // El título de la api, sin jerga.
    expect(nueva?.etiqueta).toBe('Algo nuevo del producido');
    expect(nueva?.bloques.map((b) => b.tipo)).toEqual(['numeros', 'tabla']);
    const tabla = nueva?.bloques.find((b) => b.tipo === 'tabla');
    expect(tabla?.tipo === 'tabla' && tabla.encabezados).toEqual([
      'Obra social o prepaga',
      'Total',
    ]);
    expect(tabla?.tipo === 'tabla' && tabla.columnas).toEqual(['Financiador', 'Total']);
  });

  it('una pestaña sin nada que mostrar no aparece', () => {
    const vista = armarVista({
      reporte: 'OPERATIVO',
      secciones: [{ seccion: 'turnos', indicadores: [conteo('turnos-totales', 4)], columnas: [] }],
    });
    expect(vista.pestanas.map((p) => p.id)).toEqual(['evolucion', 'turnos']);
    expect(vista.grandes.map((g) => g.clave)).toEqual([]);
  });

  it('obras sociales: quién debe, en barras ordenadas desde la tabla', () => {
    const vista = armarVista({
      reporte: 'FINANCIADORES',
      secciones: [
        {
          seccion: 'financiadores',
          indicadores: [dinero('pendiente', 2010200), dinero('prestado', 1633400)],
          columnas: [
            'Financiador',
            'Prestado',
            'Presentado',
            'Facturado',
            'Debitado',
            'Cobrado',
            'Pendiente',
          ],
          filas: [
            ['Prepaga Demo Plus', '0.00', '0.00', '0.00', '0.00', '0.00', '718000.00'],
            ['Obra Social Demo Salud', '0.00', '0.00', '0.00', '0.00', '0.00', '1292200.00'],
          ],
        },
      ],
    });
    const quienDebe = vista.pestanas.find((p) => p.id === 'quien-debe');
    expect(quienDebe?.frase).toBe('Cuánto te debe cada obra social y prepaga.');
    const barras = quienDebe?.bloques[0];
    expect(barras?.tipo).toBe('barras');
    if (barras?.tipo === 'barras') {
      expect(barras.barras.map((b) => b.etiqueta)).toEqual([
        'Obra Social Demo Salud',
        'Prepaga Demo Plus',
      ]);
      expect(barras.barras[0].texto).toMatch(/1\.292\.200,00/);
    }
    expect(vista.grandes.find((g) => g.clave === 'pendiente')?.etiqueta).toBe('Falta cobrar');
  });

  it('las barras de "Quién debe" se escriben con el tipo del indicador: "0" es "$ 0,00"', () => {
    const vista = armarVista({
      reporte: 'FINANCIADORES',
      secciones: [
        {
          seccion: 'financiadores',
          indicadores: [dinero('pendiente', 0)],
          columnas: ['Financiador', 'Pendiente'],
          filas: [
            ['Obra Social Demo Salud', '0'],
            ['Prepaga Demo Plus', '0.00'],
          ],
        },
      ],
    });
    const quienDebe = vista.pestanas.find((p) => p.id === 'quien-debe');
    const barras = quienDebe?.bloques[0];
    expect(barras?.tipo).toBe('barras');
    if (barras?.tipo === 'barras') {
      expect(barras.barras.map((b) => b.texto.replace(/\s/g, ' '))).toEqual(['$ 0,00', '$ 0,00']);
      expect(barras.textoEnCero).toBe(
        'En este período no quedó nada pendiente de cobro con obras sociales ni prepagas.',
      );
    }
  });

  it('una pestaña sin texto propio para "todo en cero" usa el genérico', () => {
    const vista = armarVista({
      reporte: 'SERVICIOS',
      secciones: [
        {
          seccion: 'ingresos-por-servicio',
          indicadores: [dinero('servicios-devengado-prestaciones', 0)],
        },
      ],
    });
    const barras = vista.pestanas.find((p) => p.id === 'por-tipo')?.bloques[0];
    expect(barras?.tipo).toBe('barras');
    if (barras?.tipo === 'barras') {
      expect(barras.textoEnCero).toBe('En este período no hubo movimientos para mostrar acá.');
    }
  });

  it('"Saldo de hoy" solo en lo que la api calcula sin el período', () => {
    // Foto de hoy en la api: sus consultas no reciben desde/hasta.
    const deHoy = new Set([
      'deuda-vigente', // ObligacionRepository.sumarSaldoVigenteEnElReporte(org, sede)
      'egresos-saldo-pendiente', // EgresoRepository.sumarSaldoPendienteEnElReporte(org, sede)
      'casos-activos-al-corte', // CasoClinicoRepository.contarActivosEnElReporte(org, sede, …)
      'pases-packs-vigentes', // ActividadEnElReporteRepository.vigentesPorTipo(org, sede, hoy)
      'pases-abonos-vigentes',
      'pases-creditos-disponibles',
    ]);
    const marcadas = new Set<string>();
    for (const config of Object.values(CONFIGURACION)) {
      const numeros = [
        ...config.grandes,
        ...config.pestanas.flatMap((p) =>
          p.bloques.flatMap((b) => (b.tipo === 'numeros' ? b.numeros : [])),
        ),
      ];
      numeros.filter((x) => x.hoy).forEach((x) => marcadas.add(x.clave));
    }
    expect([...marcadas].sort()).toEqual([...deHoy].sort());
    // "Falta cobrar" depende del período (lotes del período) y los anticipos también (cobros
    // del período): no llevan la marca.
    expect(marcadas.has('pendiente')).toBe(false);
    expect(marcadas.has('servicios-anticipos-sin-imputar')).toBe(false);
  });

  it('clases: "29 de 34" y la asistencia apilada en tramos disjuntos', () => {
    const vista = armarVista({
      reporte: 'CLASES',
      secciones: [
        {
          seccion: 'clases',
          indicadores: [conteo('clases-dictadas', 29), conteo('clases-programadas', 34)],
        },
        {
          seccion: 'participacion',
          indicadores: [
            conteo('participacion-presentes', 140),
            conteo('participacion-presentes-tarde', 8),
            conteo('participacion-ausentes', 16),
          ],
        },
      ],
    });
    expect(vista.grandes[0]).toMatchObject({ etiqueta: 'Clases dictadas', valor: '29 de 34' });
    const apilada = vista.pestanas.find((p) => p.id === 'asistencia')?.bloques[0];
    expect(apilada?.tipo === 'apilada' && apilada.partes.map((x) => [x.etiqueta, x.valor])).toEqual(
      [
        ['Vinieron a horario', 140],
        ['Vinieron tarde', 8],
        ['Faltaron', 16],
      ],
    );
  });

  it('clases: la tabla de cada clase va en su propia pestaña "Detalle"', () => {
    const vista = armarVista({
      reporte: 'CLASES',
      secciones: [
        {
          seccion: 'clases',
          indicadores: [conteo('clases-programadas', 34), conteo('clases-dictadas', 29)],
          columnas: ['Fecha', 'Clase', 'Ocupacion %'],
          filas: [['2026-12-01', 'Pilates', '75.00']],
        },
      ],
    });
    const clases = vista.pestanas.find((p) => p.id === 'clases');
    const detalle = vista.pestanas.find((p) => p.id === 'detalle');
    expect(clases?.bloques.map((b) => b.tipo)).toEqual(['numeros']);
    expect(detalle?.etiqueta).toBe('Detalle');
    expect(detalle?.bloques.map((b) => b.tipo)).toEqual(['tabla']);
  });

  it('la pestaña que es solo una tabla va última, también la de respaldo', () => {
    const clases = armarVista({
      reporte: 'CLASES',
      secciones: [
        {
          seccion: 'clases',
          indicadores: [conteo('clases-programadas', 34)],
          columnas: ['Fecha', 'Clase'],
          filas: [['2026-12-01', 'Pilates']],
        },
        { seccion: 'participacion', indicadores: [conteo('participacion-presentes', 3)] },
      ],
    });
    expect(clases.pestanas.map((p) => p.etiqueta)).toEqual(['Clases', 'Asistencia', 'Detalle']);

    // Una tabla de respaldo (sección sin configuración) se suma al final, después de "Detalle".
    const conRespaldo = armarVista({
      reporte: 'TURNOS',
      secciones: [
        {
          seccion: 'turnos',
          indicadores: [conteo('turnos-totales', 4)],
          columnas: ['Día', 'Estado', 'Turnos'],
          filas: [['2026-12-01', 'AUSENTE', '1']],
        },
        { seccion: 'otra-cosa', columnas: ['A'], filas: [['1']] },
        { seccion: 'mas-numeros', indicadores: [conteo('numero-nuevo', 1)] },
      ],
    });
    const ids = conRespaldo.pestanas.map((p) => p.id);
    expect(ids.slice(-2)).toEqual(['detalle', 'seccion-otra-cosa']);
    expect(ids.indexOf('seccion-mas-numeros')).toBeLessThan(ids.indexOf('detalle'));
  });

  describe('ingresos por servicio, "Ganancia" sin gastos asignados', () => {
    const rentabilidad = (imputados: number) => ({
      seccion: 'rentabilidad-por-servicio',
      indicadores: [
        dinero('rentabilidad-ingresos', 1000),
        dinero('rentabilidad-egresos-imputados', imputados),
        dinero('rentabilidad-egresos-sin-imputar', 300),
      ],
      columnas: ['Servicio', 'Ingresos (devengado)', 'Egresos imputados', 'Resultado'],
      filas: [['Kinesiología', '1000.00', `${imputados}.00`, `${1000 - imputados}.00`]],
    });
    const ganancia = (vista: ReturnType<typeof armarVista>) =>
      vista.pestanas.find((p) => p.id === 'ganancia');
    const tablaDe = (vista: ReturnType<typeof armarVista>) =>
      ganancia(vista)?.bloques.find((b) => b.tipo === 'tabla');
    const AVISO =
      'Para ver la ganancia de cada servicio, al cargar un gasto elegí a qué servicio corresponde.';

    it('con la advertencia de la api: el aviso primero y la tabla plegada', () => {
      const vista = armarVista({
        reporte: 'SERVICIOS',
        secciones: [rentabilidad(0)],
        advertencias: [
          {
            seccion: 'rentabilidad-por-servicio',
            codigo: 'rentabilidad-sin-costos',
            detalle: 'Ningun egreso imputado',
          },
        ],
      });
      expect(ganancia(vista)?.avisoPrincipal).toBe(AVISO);
      expect(tablaDe(vista)?.tipo === 'tabla' && tablaDe(vista)).toMatchObject({ plegada: true });
      // La advertencia de la api no se repite debajo del aviso, ni arriba entre las generales.
      expect(ganancia(vista)?.avisos).toEqual([]);
      expect(vista.avisosGenerales).toEqual([]);
    });

    it('sin advertencia pero con los gastos asignados en cero, igual', () => {
      const vista = armarVista({ reporte: 'SERVICIOS', secciones: [rentabilidad(0)] });
      expect(ganancia(vista)?.avisoPrincipal).toBe(AVISO);
      expect(tablaDe(vista)).toMatchObject({ plegada: true });
    });

    it('con gastos asignados, la tabla a la vista y sin aviso', () => {
      const vista = armarVista({ reporte: 'SERVICIOS', secciones: [rentabilidad(200)] });
      expect(ganancia(vista)?.avisoPrincipal).toBeNull();
      expect(tablaDe(vista)).toMatchObject({ plegada: false });
    });
  });

  describe('la franja de números grandes sin ceros', () => {
    const continuidad = (valores: Record<string, number>) =>
      armarVista({
        reporte: 'CONTINUIDAD',
        secciones: [
          {
            seccion: 'continuidad',
            indicadores: [
              conteo('continuidad-altas', valores['altas'] ?? 0),
              conteo('continuidad-personas-con-alta', valores['personas'] ?? 0),
              conteo('continuidad-a-clinico', valores['clinico'] ?? 0),
              conteo('continuidad-a-terapeutico', valores['terapeutico'] ?? 0),
              conteo('continuidad-a-preventivo', valores['preventivo'] ?? 0),
              conteo('continuidad-a-bienestar', valores['bienestar'] ?? 0),
              {
                clave: 'continuidad-tasa-preventivo',
                tipo: 'PORCENTAJE',
                valor: valores['tasa'] ?? 0,
              },
            ],
          },
        ],
      });

    it('Continuidad casi en cero: una frase con los números reales y solo lo que tiene dato', () => {
      const vista = continuidad({ altas: 20, personas: 18, terapeutico: 4 });
      // preventivo vale 0: lo reemplaza terapeutico (alternativa con dato); la tasa sigue en 0,
      // y con altas y personas suman 1 cero: no hay frase todavía.
      expect(vista.grandes.map((g) => g.clave)).toEqual([
        'continuidad-altas',
        'continuidad-personas-con-alta',
        'continuidad-a-terapeutico',
        'continuidad-tasa-preventivo',
      ]);
      expect(vista.frasePrincipal).toBeNull();

      // Con altas y personas, preventivo y la tasa en cero (y nadie en otro servicio): dos
      // ceros alcanzan en Continuidad.
      const sinDestino = continuidad({ altas: 20, personas: 18 });
      expect(sinDestino.frasePrincipal).toBe(
        'De 18 personas con alta, ninguna siguió en otro servicio.',
      );
      expect(sinDestino.grandes.map((g) => g.clave)).toEqual([
        'continuidad-altas',
        'continuidad-personas-con-alta',
      ]);
      // Lo que la frase reemplazó no aparece en una pestaña de respaldo.
      expect(sinDestino.pestanas.map((p) => p.id)).toEqual(['adonde']);

      const casiNada = continuidad({ personas: 18 });
      expect(casiNada.frasePrincipal).toBe(
        'De 18 personas con alta, ninguna siguió en otro servicio.',
      );
      expect(casiNada.grandes.map((g) => g.clave)).toEqual(['continuidad-personas-con-alta']);
    });

    it('la frase de Continuidad nombra cada destino sin sumarlos', () => {
      const valores: Record<string, number> = {
        'continuidad-personas-con-alta': 18,
        'continuidad-a-preventivo': 4,
        'continuidad-a-clinico': 2,
      };
      expect(fraseDeContinuidad((c) => valores[c])).toBe(
        'De 18 personas con alta, 4 siguieron en algo preventivo y 2 en un servicio clínico.',
      );
      expect(
        fraseDeContinuidad((c) =>
          c === 'continuidad-personas-con-alta' ? 1 : c === 'continuidad-a-bienestar' ? 1 : 0,
        ),
      ).toBe('De 1 persona con alta, 1 siguió en un servicio de bienestar.');
      expect(fraseDeContinuidad(() => 0)).toBe('En este período nadie recibió el alta.');
    });

    it('tres ceros o más sin frase propia: la frase genérica y solo las tarjetas con dato', () => {
      const vista = armarVista({
        reporte: 'ECONOMICO',
        secciones: [
          {
            seccion: 'economia',
            indicadores: [
              dinero('devengado', 0),
              dinero('cobrado', 1500),
              dinero('deuda-vigente', 0),
              dinero('egresos-confirmados', 0),
              dinero('caja-ingresos-efectivo', 0),
            ],
          },
        ],
      });
      expect(vista.frasePrincipal).toBe(FRASE_EN_CERO);
      expect(vista.grandes.map((g) => g.clave)).toEqual(['cobrado']);
    });

    it('un cero con alternativa con dato se reemplaza; dos ceros sin alternativa se ven', () => {
      const vista = armarVista({
        reporte: 'ECONOMICO',
        secciones: [
          {
            seccion: 'economia',
            indicadores: [
              dinero('devengado', 0),
              dinero('cobrado', 0),
              dinero('deuda-vigente', 300),
              dinero('egresos-confirmados', 0),
              dinero('caja-ingresos-efectivo', 900),
            ],
          },
        ],
      });
      expect(vista.frasePrincipal).toBeNull();
      // El reemplazado (gastos) no cae en una pestaña de respaldo.
      expect(vista.pestanas.some((p) => p.id.startsWith('seccion-'))).toBe(false);
      expect(vista.grandes.map((g) => [g.clave, g.nota])).toEqual([
        ['devengado', 'Lo que se atendió o vendió, se haya cobrado o no'],
        ['cobrado', 'Los pagos que se registraron, por cualquier medio'],
        ['deuda-vigente', 'Lo que pacientes y obras sociales deben hoy'],
        ['caja-ingresos-efectivo', 'El efectivo que entró a la caja'],
      ]);
    });
  });

  it('ingresos por servicio no muestra la sección de clases que manda la api', () => {
    const vista = armarVista({
      reporte: 'SERVICIOS',
      secciones: [
        {
          seccion: 'ingresos-por-servicio',
          indicadores: [dinero('servicios-devengado-prestaciones', 1000)],
        },
        {
          seccion: 'clases',
          titulo: 'Clases',
          indicadores: [conteo('clases-programadas', 34)],
          columnas: ['Fecha', 'Clase'],
          filas: [['2026-12-01', 'Pilates']],
        },
      ],
    });
    expect(vista.pestanas.map((p) => p.etiqueta)).not.toContain('Clases');
    expect(vista.pestanas.some((p) => p.id === 'seccion-clases')).toBe(false);
    // En el reporte de Clases la sección sí está.
    const clases = armarVista({
      reporte: 'CLASES',
      secciones: [{ seccion: 'clases', indicadores: [conteo('clases-programadas', 34)] }],
    });
    expect(clases.pestanas.some((p) => p.id === 'clases')).toBe(true);
  });

  it('un indicador que ya está en la barra apilada no se repite como número chico', () => {
    const vista = armarVista({
      reporte: 'TURNOS',
      secciones: [
        {
          seccion: 'turnos',
          indicadores: [
            'turnos-reservados',
            'turnos-confirmados',
            'turnos-cancelados',
            'turnos-ausentes',
            'turnos-en-espera',
            'turnos-reprogramados',
          ].map((c, i) => conteo(c, i + 1)),
        },
      ],
    });
    const porEstado = vista.pestanas.find((p) => p.id === 'estados');
    const apilada = porEstado?.bloques.find((b) => b.tipo === 'apilada');
    const chicos = porEstado?.bloques.find((b) => b.tipo === 'numeros');
    const enLaBarra = apilada?.tipo === 'apilada' ? apilada.partes.map((p) => p.etiqueta) : [];
    const debajo = chicos?.tipo === 'numeros' ? chicos.numeros.map((n) => n.clave) : [];
    expect(enLaBarra).toEqual(['Reservados', 'Confirmados', 'Cancelados', 'Ausentes']);
    expect(debajo).toEqual(['turnos-en-espera', 'turnos-reprogramados']);
    // En todas las configuraciones: ninguna pestaña repite entre su apilada y sus números.
    for (const [codigo, config] of Object.entries(CONFIGURACION)) {
      for (const p of config.pestanas) {
        const claves = p.bloques.flatMap((b) =>
          b.tipo === 'apilada' ? b.partes.map((x) => x.clave) : [],
        );
        if (claves.length === 0) continue;
        const indicadores = claves.map((c) => conteo(c, 1));
        const otra = armarVista({
          reporte: codigo,
          secciones: [{ seccion: 'x', indicadores }],
        }).pestanas.find((x) => x.id === p.id);
        const repetidos = (otra?.bloques ?? [])
          .flatMap((b) => (b.tipo === 'numeros' ? b.numeros.map((n) => n.clave) : []))
          .filter((c) => claves.includes(c));
        expect(repetidos, `${codigo} › ${p.id}`).toEqual([]);
      }
    }
  });

  it('las advertencias van a la pestaña de su sección; la de pases es un aviso de control', () => {
    const vista = armarVista({
      reporte: 'PASES',
      secciones: [{ seccion: 'pases', indicadores: [conteo('pases-creditos-vendidos', 3)] }],
      advertencias: [
        { seccion: 'pases', codigo: 'saldo-de-pase-no-reconcilia', detalle: '2 pases de la sede…' },
        { seccion: 'pases', codigo: 'otra', detalle: 'Los lotes del financiador' },
        { codigo: 'general', detalle: 'Aviso de todo el reporte' },
        { codigo: 'alcance-actividad-propia', detalle: 'Solo lo tuyo' },
      ],
    });
    expect(vista.avisoDeControl).toContain('2 pases de la sede tienen un saldo de créditos');
    expect(vista.pestanas.find((p) => p.id === 'creditos')?.avisos).toEqual([
      'Las presentaciones de la obra social',
    ]);
    expect(vista.avisosGenerales).toEqual(['Aviso de todo el reporte']);
  });
});

describe('textos claros', () => {
  it('reemplaza la jerga conocida respetando la mayúscula', () => {
    expect(textoClaro('Devengado anulado')).toBe('Producido anulado');
    // Concuerda en genero y numero, y "al" no queda "al presentación".
    expect(textoClaro('prestaciones devengadas')).toBe('prestaciones producidas');
    expect(textoClaro('Lo cobrado al lote')).toBe('Lo cobrado a la presentación');
    expect(textoClaro('Egresos sin imputar')).toBe('Gastos generales');
    expect(textoClaro('Cobrado imputado: Clases')).toBe('Cobrado aplicado: Clases');
    expect(textoClaro('Lotes cuyo período')).toBe('Presentaciones cuyo período');
  });

  it('las advertencias conocidas, en palabras', () => {
    expect(advertenciaClara('rentabilidad-sin-costos', 'Ningun egreso…')).toContain(
      'Ningún gasto del período está asignado a un servicio',
    );
    expect(advertenciaClara('saldo-de-pase-no-reconcilia', '1 pase de la sede')).toMatch(
      /^1 pase /,
    );
  });
});
