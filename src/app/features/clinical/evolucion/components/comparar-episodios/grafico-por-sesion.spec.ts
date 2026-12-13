import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { GraficoPorSesion } from './grafico-por-sesion';

/**
 * El gráfico de «Comparar»: la tabla equivalente para el lector de pantalla va dentro de un `div`
 * oculto, nunca como `table.visualmente-oculto` (P1: una tabla no respeta `width: 1px` y estiraba la
 * página de 360 a 1556 px a 375).
 */
describe('GraficoPorSesion', () => {
  function montar(): HTMLElement {
    const fixture = TestBed.createComponent(GraficoPorSesion);
    fixture.componentRef.setInput('nombre', 'Dolor');
    fixture.componentRef.setInput('unidad', 'puntos');
    fixture.componentRef.setInput('escalaFija', [0, 10]);
    fixture.componentRef.setInput('actual', [
      { numero: 1, valor: 8 },
      { numero: 2, valor: 6 },
      { numero: 3, valor: 4 },
    ]);
    fixture.componentRef.setInput('anterior', [
      { numero: 1, valor: 7 },
      { numero: 2, valor: 7 },
    ]);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('la tabla oculta va dentro de un div oculto, no es ella la oculta (P1)', () => {
    const html = montar();
    expect(html.querySelector('table.visualmente-oculto')).toBeNull();
    const oculto = html.querySelector('.visualmente-oculto');
    expect(oculto?.tagName).toBe('DIV');
    expect(oculto?.querySelector('table')).not.toBeNull();
    const filas = [...html.querySelectorAll('.visualmente-oculto tbody tr')].map((f) =>
      [...f.children].map((c) => (c.textContent ?? '').trim()).join(' '),
    );
    expect(filas).toEqual(['1 8 puntos 7 puntos', '2 6 puntos 7 puntos', '3 4 puntos Sin dato']);
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar());
    },
    TIMEOUT_AXE,
  );
});
