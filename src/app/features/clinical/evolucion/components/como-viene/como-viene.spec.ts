import { EvolucionDelCasoCambioDelDolorEstadoEnum } from '../../../../../api/generated/model/evolucion-del-caso-cambio-del-dolor';
import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { medidasDeLaTabla } from '../../modelos/adaptadores-de-graficos';
import { EvolucionDelCasoResponse } from '../../../../../api/generated/model/evolucion-del-caso-response';
import { EVOLUCION_LUCAS, EVOLUCION_MARTA } from '../../pruebas/datos-de-prueba';
import { ComoViene } from './como-viene';

describe('ComoViene', () => {
  function montar(evolucion: EvolucionDelCasoResponse): HTMLElement {
    const fixture = TestBed.createComponent(ComoViene);
    fixture.componentRef.setInput('evolucion', evolucion);
    fixture.componentRef.setInput('medidas', medidasDeLaTabla(evolucion));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const indicadores = (html: HTMLElement) =>
    Array.from(html.querySelectorAll('article')).map((a) =>
      (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );

  it('Marta: cuatro indicadores; función y meta dicen que faltan datos', () => {
    const [dolor, funcion, meta, refiere] = indicadores(montar(EVOLUCION_MARTA));
    expect(dolor).toContain('3/10');
    expect(dolor).toContain('Empezó en 7 · 05/10');
    expect(dolor).toContain('Mejora importante');
    expect(funcion).toContain('Sin datos de función cargados');
    expect(meta).toContain('Sin metas cargadas');
    expect(refiere).toContain('Mejor');
    expect(refiere).toContain('El 07/12, comparado con la sesión anterior');
    // La palabra grande y cuatro fechas debajo.
    const html = montar(EVOLUCION_MARTA);
    expect(html.querySelectorAll('.como-viene__referidos li')).toHaveLength(4);
    expect(html.querySelectorAll('app-tendencia-mini')).toHaveLength(1);
  });

  it('con función y meta cargadas (PR2) las muestra con su tendencia y barra', () => {
    const [flexion, perimetro] = EVOLUCION_MARTA.indicadores!.mediciones!;
    const conDatos: EvolucionDelCasoResponse = {
      ...EVOLUCION_MARTA,
      indicadores: {
        ...EVOLUCION_MARTA.indicadores,
        mediciones: [
          { ...flexion, meta: { valor: 125, fechaObjetivo: '2026-12-30' } },
          { ...perimetro, grupo: 'FUNCION', nombre: 'LEFS', unidad: 'puntos' },
        ],
      },
    };
    const html = montar(conDatos);
    const [, funcion, meta] = indicadores(html);
    expect(funcion).toContain('Función · LEFS');
    expect(meta).toContain('Meta · Flexión de rodilla');
    expect(meta).toContain('118° de 125°');
    expect(meta).toContain('Faltan 7°');
    expect(html.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('77');
  });

  it('Lucas: pocos datos todavía y se compara contra la evaluación inicial', () => {
    const html = montar(EVOLUCION_LUCAS);
    expect(html.textContent).toContain(
      'Primeras sesiones: todavía se compara contra la evaluación inicial.',
    );
    const [dolor, , , refiere] = indicadores(html);
    expect(dolor).toContain('5/10');
    expect(dolor).toContain('Pocos datos todavía (3 sesiones)');
    expect(refiere).toContain('Igual');
  });

  it('un empeoramiento se marca con su palabra, no solo con color', () => {
    const html = montar({
      ...EVOLUCION_MARTA,
      cambioDelDolor: {
        ...EVOLUCION_MARTA.cambioDelDolor,
        estado: EvolucionDelCasoCambioDelDolorEstadoEnum.EMPEORA,
        texto: 'Empeora',
      },
    });
    expect(html.querySelector('.como-viene__pie--peor')?.textContent?.trim()).toBe('Empeora');
  });

  it('sin sesiones todavía no inventa valores', () => {
    const html = montar({ ...EVOLUCION_LUCAS, sesiones: [], indicadores: {} });
    expect(html.textContent).toContain('Sin dolor registrado en las sesiones');
    expect(html.textContent).toContain('Todavía no refirió cómo sigue');
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(EVOLUCION_MARTA));
    },
    TIMEOUT_AXE,
  );
});
