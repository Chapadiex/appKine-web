import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../../core/testing/axe';
import { lucas, marta } from '../datos-de-la-maqueta';
import { PuntoDeSerie } from '../modelos-de-graficos';
import { TendenciaMini } from './tendencia-mini';

/**
 * La tendencia chica: inicio hueco y final lleno con su número, el dolor en escala fija 0 a 10
 * con el piso marcado y la meta en rayas; el nombre accesible dice de dónde a dónde fue.
 */
describe('TendenciaMini', () => {
  function montar(entradas: Record<string, unknown>): ComponentFixture<TendenciaMini> {
    const fixture = TestBed.createComponent(TendenciaMini);
    for (const [clave, valor] of Object.entries(entradas)) {
      fixture.componentRef.setInput(clave, valor);
    }
    fixture.detectChanges();
    return fixture;
  }

  const dolorDeMarta = () => marta().medidas.find((m) => m.esDolor)!;

  it('dibuja el inicio hueco, el final lleno con el número y la línea entre los dos', () => {
    const m = dolorDeMarta();
    const html = montar({ puntos: m.puntos, nombre: 'Dolor', esDolor: true })
      .nativeElement as HTMLElement;
    expect(html.querySelector('.tendencia__inicio')).not.toBeNull();
    expect(html.querySelector('.tendencia__final')).not.toBeNull();
    expect(html.querySelector('.tendencia__linea')?.getAttribute('d')).toMatch(/^M/);
    expect(html.querySelector('.tendencia__numero')?.textContent?.trim()).toBe('3');
  });

  it('el dolor usa la escala 0 a 10 con el piso marcado y lo dice', () => {
    const m = dolorDeMarta();
    const html = montar({ puntos: m.puntos, nombre: 'Dolor', unidad: 'puntos', esDolor: true })
      .nativeElement as HTMLElement;
    const svg = html.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(
      'Tendencia de Dolor: de 7 puntos a 3 puntos en 13 tomas, escala 0 a 10',
    );
    const piso = html.querySelector('.tendencia__piso')!;
    // Piso en el valor 0: abajo del todo, menos el aire (38 - 6).
    expect(Number(piso.getAttribute('y1'))).toBe(32);
    // Un 7 de 10 queda al 70 % del alto útil.
    const inicio = html.querySelector('.tendencia__inicio')!;
    expect(Number(inicio.getAttribute('cy'))).toBeCloseTo(32 - 0.7 * 26, 5);
  });

  it('la meta es una línea de rayas y entra en el nombre accesible', () => {
    const flexion = marta().medidas.find((m) => m.clave === 'flexion')!;
    const html = montar({
      puntos: flexion.puntos,
      nombre: 'Flexión de rodilla',
      unidad: '°',
      meta: 125,
      mostrarNumero: false,
    }).nativeElement as HTMLElement;
    expect(html.querySelector('.tendencia__meta')).not.toBeNull();
    expect(html.querySelector('.tendencia__numero')).toBeNull();
    expect(html.querySelector('svg')?.getAttribute('aria-label')).toContain('meta 125°');
  });

  it('con una sola toma dibuja un punto sin línea', () => {
    const puntos: PuntoDeSerie[] = [{ x: '2026-12-01', y: 8 }];
    const html = montar({ puntos, nombre: 'Dorsiflexión', unidad: '°' })
      .nativeElement as HTMLElement;
    expect(html.querySelector('.tendencia__linea')).toBeNull();
    expect(html.querySelector('svg')?.getAttribute('aria-label')).toBe(
      'Tendencia de Dorsiflexión: una toma, 8°',
    );
  });

  it('sin tomas no dibuja nada', () => {
    const html = montar({ puntos: [], nombre: 'Nada' }).nativeElement as HTMLElement;
    expect(html.querySelector('svg')).toBeNull();
  });

  it(
    'pasa axe con los datos de Lucas',
    async () => {
      const dorsi = lucas().medidas.find((m) => m.clave === 'dorsiflexion')!;
      const html = montar({ puntos: dorsi.puntos, nombre: dorsi.nombre, meta: 20 })
        .nativeElement as HTMLElement;
      await esperarSinViolaciones(html);
    },
    TIMEOUT_AXE,
  );

  it('con mínimo y máximo (actividad de 0 a 10) usa ese rango completo (P4)', () => {
    const puntos: PuntoDeSerie[] = [
      { x: '2026-10-05', y: 0 },
      { x: '2026-12-07', y: 10 },
    ];
    const html = montar({ puntos, nombre: 'Correr', unidad: '/10', minimo: 0, maximo: 10 })
      .nativeElement as HTMLElement;
    // 0 abajo del todo y 10 arriba del todo, menos el aire (alto 38, aire 6).
    expect(Number(html.querySelector('.tendencia__inicio')!.getAttribute('cy'))).toBeCloseTo(32, 5);
    expect(Number(html.querySelector('.tendencia__final')!.getAttribute('cy'))).toBeCloseTo(6, 5);

    const medio = montar({
      puntos: [
        { x: '2026-10-05', y: 4 },
        { x: '2026-12-07', y: 6 },
      ],
      nombre: 'Correr',
      minimo: 0,
      maximo: 10,
    }).nativeElement as HTMLElement;
    // Un 4 de 10 queda al 40 % del alto útil, no estirado a todo el dibujo.
    expect(Number(medio.querySelector('.tendencia__inicio')!.getAttribute('cy'))).toBeCloseTo(
      32 - 0.4 * 26,
      5,
    );
  });

  it('con solo el mínimo, el aire no lo pasa: el 0 queda en el borde de abajo', () => {
    const html = montar({
      puntos: [
        { x: '2026-10-05', y: 0 },
        { x: '2026-12-07', y: 3 },
      ],
      nombre: 'Escala',
      minimo: 0,
    }).nativeElement as HTMLElement;
    expect(Number(html.querySelector('.tendencia__inicio')!.getAttribute('cy'))).toBeCloseTo(32, 5);
  });
});
