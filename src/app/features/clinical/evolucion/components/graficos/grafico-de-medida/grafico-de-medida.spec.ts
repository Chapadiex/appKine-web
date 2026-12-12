import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../../core/testing/axe';
import { lucas, marta } from '../datos-de-la-maqueta';
import { Hueco, MedidaDeLaTabla } from '../modelos-de-graficos';
import { GraficoDeMedida } from './grafico-de-medida';

/** El gráfico grande de una medida, con los datos de la maqueta. */
describe('GraficoDeMedida', () => {
  function montar(
    medida: MedidaDeLaTabla,
    huecos: readonly Hueco[] = [],
    desde?: string,
    hasta?: string,
  ) {
    const fixture = TestBed.createComponent(GraficoDeMedida);
    fixture.componentRef.setInput('medida', medida);
    fixture.componentRef.setInput('huecos', huecos);
    if (desde) {
      fixture.componentRef.setInput('desde', desde);
      fixture.componentRef.setInput('hasta', hasta);
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('flexión de Marta: eje de fechas, hueco rayado, línea cortada, al empezar y meta', () => {
    const caso = marta();
    const flexion = caso.medidas.find((m) => m.clave === 'flexion')!;
    const html = montar(flexion, caso.huecos, '2026-10-03', '2026-12-11');
    expect(html.querySelectorAll('.medida__punto')).toHaveLength(5);
    // 3 tomas antes del hueco y 2 después.
    expect(html.querySelectorAll('.medida__linea')).toHaveLength(2);
    expect(html.querySelector('.medida__hueco-texto')?.textContent?.trim()).toBe(
      'Sin sesiones: 3 semanas',
    );
    expect(html.querySelector('.medida__al-empezar')).not.toBeNull();
    expect(html.querySelector('.medida__referencia')).toBeNull();
    expect(html.querySelector('.medida__meta-texto')?.textContent?.trim()).toBe('Meta 125°');
    const fechas = [...html.querySelectorAll('.medida__marca')].map((n) => n.textContent?.trim());
    expect(fechas).toContain('05/10');
    expect(fechas).toContain('07/12');
    expect(html.querySelector('svg')?.getAttribute('aria-label')).toBe(
      'Gráfico de Flexión de rodilla, de 95° el 05/10 a 118° el 07/12, meta 125°',
    );
  });

  it('el dolor va de 0 a 10 con la referencia 2 puntos por debajo del inicio', () => {
    const caso = marta();
    const dolor = caso.medidas.find((m) => m.esDolor)!;
    const html = montar(dolor, caso.huecos);
    const marcas = [...html.querySelectorAll('.medida__marca')].map((n) => n.textContent?.trim());
    expect(marcas.slice(0, 6)).toEqual(['0', '2', '4', '6', '8', '10']);
    const inicio = Number(html.querySelector('.medida__al-empezar')?.getAttribute('y1'));
    const referencia = Number(html.querySelector('.medida__referencia')?.getAttribute('y1'));
    // Referencia en 5, debajo (en valor) del 7 inicial: más abajo en el dibujo.
    expect(referencia).toBeGreaterThan(inicio);
  });

  it('LEFS dibuja la referencia de 9 puntos por encima del inicio', () => {
    const lefs = marta().medidas.find((m) => m.clave === 'lefs')!;
    const html = montar(lefs);
    const inicio = Number(html.querySelector('.medida__al-empezar')?.getAttribute('y1'));
    const referencia = Number(html.querySelector('.medida__referencia')?.getAttribute('y1'));
    expect(referencia).toBeLessThan(inicio);
  });

  it('trae una tabla oculta con los valores', () => {
    const perimetro = lucas().medidas.find((m) => m.clave === 'perimetro')!;
    const html = montar(perimetro);
    const filas = [...html.querySelectorAll('.visualmente-oculto table tbody tr')].map((f) =>
      [...f.children].map((c) => c.textContent?.trim()),
    );
    expect(filas).toEqual([
      ['01/12', '54 cm'],
      ['09/12', '52,5 cm'],
    ]);
  });

  it(
    'pasa axe',
    async () => {
      const caso = lucas();
      await esperarSinViolaciones(montar(caso.medidas[2]));
    },
    TIMEOUT_AXE,
  );
});
