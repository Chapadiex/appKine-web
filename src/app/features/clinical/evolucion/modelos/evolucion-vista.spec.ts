import { PERSONA_LUCAS, PERSONA_MARTA } from '../pruebas/datos-de-prueba';
import {
  casoDelProblema,
  conUnidad,
  diaYFecha,
  fechaCorta,
  problemasDelPaciente,
  tituloDelCaso,
} from './evolucion-vista';

describe('evolucion-vista', () => {
  it('agrupa por problema sin distinguir mayúsculas: el abierto primero, después el último cierre', () => {
    const casos = PERSONA_MARTA.casos!.map((c) =>
      c.casoId === 20 ? { ...c, problema: 'rodilla derecha' } : c,
    );
    const problemas = problemasDelPaciente(casos, '2026-12-10');
    expect(problemas.map((p) => `${p.nombre} · ${p.detalle}`)).toEqual([
      'Rodilla derecha · en tratamiento',
      'Hombro izquierdo · 2025',
      'Columna lumbar · 2023',
    ]);
    expect(problemas[0].casos.map((c) => c.casoId)).toEqual([40, 20]);
    expect(casoDelProblema(problemas[0])?.casoId).toBe(40);
  });

  it('un caso sin problema conocido se nombra por su diagnóstico', () => {
    const [caso] = PERSONA_LUCAS.casos!;
    const problemas = problemasDelPaciente([{ ...caso, problema: undefined }], '2026-12-10');
    expect(problemas[0].nombre).toBe('Esguince de tobillo grado II');
  });

  it('escribe fechas, unidades y títulos como la maqueta', () => {
    expect(fechaCorta('2026-12-07')).toBe('07/12');
    expect(diaYFecha('2026-12-07')).toBe('Lunes 07/12');
    expect(conUnidad(118, '°')).toBe('118°');
    expect(conUnidad(38.6, 'cm')).toBe('38,6 cm');
    expect(conUnidad(4, '/5')).toBe('4/5');
    expect(tituloDelCaso({ numeroCaso: 4, diagnostico: 'Gonalgia, recaída' })).toBe(
      'Caso 4 · Gonalgia, recaída',
    );
  });
});
