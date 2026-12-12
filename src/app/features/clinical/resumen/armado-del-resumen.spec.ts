import {
  AntecedenteResponseTipoEnum,
  AntecedenteResponseCodigoEnum,
  AntecedenteResponseOrigenEnum,
} from '../../../api/generated/model/antecedente-response';
import {
  EVOLUCION_LUCAS,
  EVOLUCION_MARTA,
  PERSONA_MARTA,
} from '../evolucion/pruebas/datos-de-prueba';
import {
  antecedentesDelResumen,
  casoActivoDelResumen,
  casoEnTratamiento,
  casosAnteriores,
  itemsParaHoy,
} from './armado-del-resumen';

const PERSONA = 12;

describe('armado del resumen clínico', () => {
  it('el caso en tratamiento es el abierto; los cerrados van del más reciente al más viejo', () => {
    expect(casoEnTratamiento(PERSONA_MARTA.casos!)?.casoId).toBe(40);
    const anteriores = casosAnteriores(PERSONA_MARTA.casos!, PERSONA);
    expect(anteriores.map((c) => c.casoId)).toEqual([30, 20, 10]);
    expect(anteriores[0]).toEqual({
      casoId: 30,
      zona: 'Hombro izquierdo',
      desde: '04/2025',
      hasta: '05/2025',
      sesiones: 16,
      cierre: 'deriva a traumatología',
      ruta: ['/historia-clinica', 'personas', PERSONA, 'casos', 30],
    });
    expect(anteriores[1].cierre).toBe('alta');
  });

  it('sin casos abiertos no hay caso en tratamiento', () => {
    expect(casoEnTratamiento([{ casoId: 1, estado: 'CERRADO' }])).toBeNull();
    expect(casoEnTratamiento([])).toBeNull();
  });

  it('la tarjeta del caso: título, nota, sesiones del plan, dolor y meta', () => {
    const caso = casoActivoDelResumen(PERSONA_MARTA.casos![0], EVOLUCION_MARTA, [], PERSONA);
    expect(caso.titulo).toBe('Rodilla derecha');
    // El diagnóstico es texto libre y suele ser largo: va en la página del caso, no en el título.
    expect(caso.nota).toBe('Caso 4 · desde 05/10/2026 · Lic. Gómez');
    expect(caso.ruta).toEqual(['/historia-clinica', 'personas', PERSONA, 'casos', 40]);
    expect(caso.sesiones).toEqual({
      rotulo: 'Sesiones del plan',
      valor: '13 de 16',
      detalle: 'Quedan 3',
    });
    expect(caso.dolor.valor).toMatch(/^\d+ → \d+$/);
    expect(caso.dolor.puntos.length).toBeGreaterThan(1);
    // La actividad del paciente, con su máximo de la escala como tope.
    expect(caso.meta).toEqual({
      rotulo: 'Meta · Subir escaleras',
      valor: '6 de 10',
      detalle: 'Empezó en 3',
    });
    expect(caso.ultimaSesion?.fecha).toBe('07/12');
    expect(caso.ultimaSesion?.texto).toContain('Próxima conducta: continúa');
  });

  it('sin actividades ni metas, la cifra lo dice; con actividades sin valores, la nombra', () => {
    const caso = PERSONA_MARTA.casos![0];
    const sinMedidas = { ...EVOLUCION_MARTA, indicadores: { mediciones: [] } };
    expect(casoActivoDelResumen(caso, sinMedidas, [], PERSONA).meta).toEqual({
      rotulo: 'Meta',
      valor: 'Sin metas cargadas',
      detalle: null,
    });
    expect(
      casoActivoDelResumen(
        caso,
        sinMedidas,
        [{ id: 1, nombre: 'Jugar al tenis', orden: 1 }],
        PERSONA,
      ).meta,
    ).toEqual({ rotulo: 'Meta · Jugar al tenis', valor: 'Sin valores todavía', detalle: null });
  });

  it('un caso sin plan activo lo dice en la cifra de sesiones', () => {
    const evolucion = {
      ...EVOLUCION_LUCAS,
      paraHoy: {
        items: [
          { clave: 'SESION_DEL_PLAN' as never, texto: 'Sin plan activo', requiereAccion: true },
        ],
      },
    };
    const caso = casoActivoDelResumen({ casoId: 70, numeroCaso: 1 }, evolucion, [], PERSONA);
    expect(caso.sesiones.valor).toBe('Sin plan activo');
  });

  it('«Para hoy» no repite la sesión del plan ni el turno, suma medidas atrasadas y avisos al final', () => {
    const aviso = {
      texto: 'Credencial vencida el 01/12',
      requiereAccion: true,
      ruta: ['/pacientes', PERSONA, 'coberturas'],
    };
    const items = itemsParaHoy(EVOLUCION_MARTA, PERSONA);
    expect(items.map((i) => i.texto)).toEqual([
      'Dolor ↓ en 3 sesiones (5 → 3)',
      'OSDE: quedan 2 autorizadas',
      'Reevaluar hoy',
      'Perímetro de rodilla medida hace 3 sesiones',
    ]);
    expect(items[0]).toMatchObject({
      requiereAccion: false,
      ruta: ['/historia-clinica', 'personas', PERSONA, 'evolucion'],
      query: { seccion: 'sesiones' },
    });
    expect(items[1]).toMatchObject({
      requiereAccion: true,
      ruta: ['/pacientes', PERSONA, 'coberturas'],
    });
    expect(items[1].query).toBeUndefined();
    expect(items[2].query).toEqual({ seccion: 'sesiones' });
    expect(items[3]).toMatchObject({
      requiereAccion: true,
      query: { medida: 'PERIMETRO_RODILLA-DERECHA' },
    });
    expect([...items, aviso].at(-1)).toBe(aviso);
  });

  it('una medida atrasada hace una sesión, en singular; sin caso no hay ítems', () => {
    const evolucion = {
      ...EVOLUCION_MARTA,
      paraHoy: { items: [] },
      desdeLaUltimaSesion: {
        medidasAtrasadas: [{ nombre: 'Fuerza de prensión', sesionesDesde: 1 }],
      },
    };
    expect(itemsParaHoy(evolucion, PERSONA)).toEqual([
      {
        texto: 'Fuerza de prensión medida hace 1 sesión',
        requiereAccion: true,
        ruta: ['/historia-clinica', 'personas', PERSONA, 'evolucion'],
        // No se la reconoce entre las mediciones: abre Evolución sin fila elegida.
      },
    ]);
    expect(itemsParaHoy(null, PERSONA)).toEqual([]);
  });

  it('reconoce la medida atrasada cuando el servidor le agrega el lado al nombre', () => {
    const evolucion = {
      ...EVOLUCION_MARTA,
      paraHoy: { items: [] },
      desdeLaUltimaSesion: {
        medidasAtrasadas: [{ nombre: 'Perímetro de rodilla derecha', sesionesDesde: 4 }],
      },
    };
    expect(itemsParaHoy(evolucion, PERSONA)[0].query).toEqual({
      medida: 'PERIMETRO_RODILLA-DERECHA',
    });
  });

  it('los antecedentes vigentes, con el tipo con mayúscula y el año entre paréntesis', () => {
    expect(
      antecedentesDelResumen([
        {
          tipo: AntecedenteResponseTipoEnum.QUIRURGICO,
          descripcion: 'apendicectomía',
          anio: 2012,
          vigente: true,
        },
        { tipo: AntecedenteResponseTipoEnum.FAMILIAR, descripcion: 'hermano con hernia de disco' },
        { tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'penicilina', vigente: false },
      ]),
    ).toEqual([
      {
        tipo: 'Quirúrgico',
        texto: 'apendicectomía (2012)',
        precaucion: false,
        esAlergia: false,
        declarado: false,
      },
      {
        tipo: 'Familiar',
        texto: 'hermano con hernia de disco',
        precaucion: false,
        esAlergia: false,
        declarado: false,
      },
    ]);
    expect(antecedentesDelResumen(undefined)).toEqual([]);
  });

  it('las alergias y las condiciones de la lista son precauciones; lo declarado se marca', () => {
    const r = antecedentesDelResumen([
      { tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'penicilina' },
      {
        tipo: AntecedenteResponseTipoEnum.MEDICO,
        codigo: AntecedenteResponseCodigoEnum.MARCAPASOS,
        descripcion: 'marcapasos',
      },
      {
        tipo: AntecedenteResponseTipoEnum.MEDICO,
        codigo: AntecedenteResponseCodigoEnum.DIABETES,
        descripcion: 'diabetes',
        origen: AntecedenteResponseOrigenEnum.DECLARADO,
      },
    ]);
    expect(r.map((a) => [a.precaucion, a.esAlergia, a.declarado])).toEqual([
      [true, true, false],
      [true, false, false],
      [false, false, true],
    ]);
  });
});
