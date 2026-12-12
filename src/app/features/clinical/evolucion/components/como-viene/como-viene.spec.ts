import { EvolucionDelCasoMedicionResponseGrupoEnum } from '../../../../../api/generated/model/evolucion-del-caso-medicion-response';
import { EvolucionDelCasoCambioDelDolorEstadoEnum } from '../../../../../api/generated/model/evolucion-del-caso-cambio-del-dolor';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { medidasDeLaTabla } from '../../modelos/adaptadores-de-graficos';
import { EvolucionDelCasoResponse } from '../../../../../api/generated/model/evolucion-del-caso-response';
import { EVOLUCION_LUCAS, EVOLUCION_MARTA } from '../../pruebas/datos-de-prueba';
import { ComoViene } from './como-viene';

describe('ComoViene', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  function montar(
    evolucion: EvolucionDelCasoResponse,
    cargarEn: string | null = null,
  ): HTMLElement {
    const fixture = TestBed.createComponent(ComoViene);
    fixture.componentRef.setInput('evolucion', evolucion);
    fixture.componentRef.setInput('medidas', medidasDeLaTabla(evolucion));
    fixture.componentRef.setInput('cargarEn', cargarEn);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const indicadores = (html: HTMLElement) =>
    Array.from(html.querySelectorAll('article')).map((a) =>
      (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );

  /** Marta con solo algunas de sus medidas. */
  const martaCon = (...codigos: string[]): EvolucionDelCasoResponse => ({
    ...EVOLUCION_MARTA,
    indicadores: {
      ...EVOLUCION_MARTA.indicadores,
      mediciones: EVOLUCION_MARTA.indicadores!.mediciones!.filter((m) =>
        codigos.includes(m.codigo!),
      ),
    },
  });

  it('Marta: cuatro indicadores; la función es el LEFS y la meta, la flexión', () => {
    const html = montar(EVOLUCION_MARTA);
    const [dolor, funcion, meta, refiere] = indicadores(html);
    expect(dolor).toContain('3/10');
    expect(dolor).toContain('Empezó en 7 · 05/10');
    expect(dolor).toContain('Mejora importante');
    expect(funcion).toContain('Función · LEFS (cuestionario de miembro inferior)');
    expect(funcion).toContain('52 puntos');
    expect(funcion).toContain('Empezó en 38 puntos · 05/10');
    expect(funcion).toContain('Mejora importante (38 → 52 puntos)');
    expect(meta).toContain('Meta · Flexión de rodilla');
    expect(meta).toContain('118° de 125°');
    expect(meta).toContain('meta al 30/12/2026');
    expect(meta).toContain('Faltan 7°');
    // (118 − 95) / (125 − 95) = 77 %.
    expect(html.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('77');
    expect(refiere).toContain('Mejor');
    expect(refiere).toContain('El 07/12, comparado con la sesión anterior');
    // La palabra grande y cuatro fechas debajo; tendencias del dolor y de la función.
    expect(html.querySelectorAll('.como-viene__referidos li')).toHaveLength(4);
    expect(html.querySelectorAll('app-tendencia-mini')).toHaveLength(2);
  });

  it('sin LEFS, la función es la primera actividad que eligió el paciente', () => {
    const [, funcion] = indicadores(
      montar(martaCon('GONIO_RODILLA_FLEXION', 'ACTIVIDAD_11', 'ACTIVIDAD_12')),
    );
    expect(funcion).toContain('Función · Subir escaleras');
    expect(funcion).toContain('6/10');
    expect(funcion).toContain('Empezó en 3/10');
  });

  it('una medida del grupo función que no es el LEFS no ocupa la tarjeta', () => {
    const [flexion] = EVOLUCION_MARTA.indicadores!.mediciones!.filter(
      (m) => m.codigo === 'GONIO_RODILLA_FLEXION',
    );
    const [, funcion] = indicadores(
      montar({
        ...EVOLUCION_MARTA,
        indicadores: {
          mediciones: [{ ...flexion, grupo: EvolucionDelCasoMedicionResponseGrupoEnum.FUNCION }],
        },
      }),
    );
    expect(funcion).toContain('Sin datos de función cargados');
  });

  it('sin función ni metas lo dice, y ofrece cargarlas solo si se puede escribir', () => {
    const sinDatos = martaCon('PERIMETRO_RODILLA');
    const html = montar(sinDatos);
    const [, funcion, meta] = indicadores(html);
    expect(funcion).toContain('Sin datos de función cargados');
    expect(meta).toContain('Sin metas cargadas');
    expect(html.querySelectorAll('.como-viene__cargar')).toHaveLength(0);

    const conPermiso = montar(sinDatos, '/historia-clinica/personas/412/casos/40');
    const enlaces = Array.from(
      conPermiso.querySelectorAll<HTMLAnchorElement>('.como-viene__cargar'),
    );
    expect(enlaces.map((a) => a.textContent?.trim())).toEqual([
      'Cargarlos en el caso',
      'Cargarlas en el caso',
    ]);
    expect(enlaces.map((a) => a.getAttribute('href'))).toEqual([
      '/historia-clinica/personas/412/casos/40',
      '/historia-clinica/personas/412/casos/40',
    ]);
  });

  it('con actividades cargadas sin valores en sesiones cerradas lo dice, sin el enlace', () => {
    const fixture = TestBed.createComponent(ComoViene);
    const sinFuncion = martaCon('PERIMETRO_RODILLA');
    fixture.componentRef.setInput('evolucion', sinFuncion);
    fixture.componentRef.setInput('medidas', medidasDeLaTabla(sinFuncion));
    fixture.componentRef.setInput('cargarEn', '/historia-clinica/personas/412/casos/40');
    fixture.componentRef.setInput('actividadesSinValores', true);
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    const [, funcion, meta] = indicadores(html);
    expect(funcion).toBe('Función Actividades cargadas; todavía sin valores en sesiones cerradas');
    // La meta sigue ofreciendo su carga: solo cambia la función.
    expect(meta).toContain('Cargarlas en el caso');
    expect(
      Array.from(html.querySelectorAll('.como-viene__cargar')).map((a) => a.textContent?.trim()),
    ).toEqual(['Cargarlas en el caso']);
  });

  it('en una medida que baja, lo que falta se cuenta hacia abajo; llegada, dice alcanzada', () => {
    const [perimetro] = martaCon('PERIMETRO_RODILLA').indicadores!.mediciones!;
    const conMeta = (valor: number): EvolucionDelCasoResponse => ({
      ...EVOLUCION_MARTA,
      indicadores: { mediciones: [{ ...perimetro, meta: { valor } }] },
    });
    const [, , falta] = indicadores(montar(conMeta(38)));
    expect(falta).toContain('38,6 cm de 38 cm');
    expect(falta).toContain('Faltan 0,6 cm');
    expect(falta).not.toContain('meta al');
    const [, , alcanzada] = indicadores(montar(conMeta(39)));
    expect(alcanzada).toContain('Meta alcanzada');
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

  it('lo que refiere lleva un punto de color por valor, además de la palabra', () => {
    const html = montar(EVOLUCION_MARTA);
    const puntos = [...html.querySelectorAll('.como-viene__punto')];
    expect(puntos.length).toBeGreaterThan(1);
    expect(
      puntos.every((p) => ['MEJOR', 'IGUAL', 'PEOR'].includes(p.getAttribute('data-refiere')!)),
    ).toBe(true);
    expect(puntos.every((p) => p.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(puntos[0].classList).toContain('como-viene__punto--grande');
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
