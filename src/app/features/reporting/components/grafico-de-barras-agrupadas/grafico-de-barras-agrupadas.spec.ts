import { ComponentFixture, TestBed } from '@angular/core/testing';

import { esperarSinViolaciones } from '../../../../core/testing/axe';
import { GrupoDeBarras, SerieDelGrafico } from '../../models/evolucion';
import { GraficoDeBarrasAgrupadas } from './grafico-de-barras-agrupadas';

const SERIES: readonly SerieDelGrafico[] = [
  { clave: 'devengado', etiqueta: 'Producido', total: '$ 3.000,00' },
  { clave: 'cobrado', etiqueta: 'Cobrado', total: '$ 1.500,00' },
];
const GRUPOS: readonly GrupoDeBarras[] = [
  {
    etiqueta: '01/12',
    detalle: '01/12/2026',
    valores: [2000, 1000],
    textos: ['$ 2.000,00', '$ 1.000,00'],
  },
  {
    etiqueta: '02/12',
    detalle: '02/12/2026',
    valores: [1000, 500],
    textos: ['$ 1.000,00', '$ 500,00'],
  },
];

describe('GraficoDeBarrasAgrupadas', () => {
  function montar(grupos = GRUPOS): ComponentFixture<GraficoDeBarrasAgrupadas> {
    const fixture = TestBed.createComponent(GraficoDeBarrasAgrupadas);
    fixture.componentRef.setInput('series', SERIES);
    fixture.componentRef.setInput('grupos', grupos);
    fixture.componentRef.setInput('descripcion', 'Barras de prueba');
    fixture.componentRef.setInput('encabezadoPeriodo', 'Día');
    fixture.detectChanges();
    return fixture;
  }

  it('dos barras por grupo con la misma escala: la más alta llena el eje', () => {
    const html = montar().nativeElement as HTMLElement;
    const columnas = [...html.querySelectorAll('.grafico__columna')];
    expect(columnas).toHaveLength(2);
    const altos = columnas.map((c) =>
      [...c.querySelectorAll<HTMLElement>('.grafico__barra')].map((b) => b.style.height),
    );
    expect(altos).toEqual([
      ['100%', '50%'],
      ['50%', '25%'],
    ]);
    const leyenda = [...html.querySelectorAll('.grafico__serie')].map((l) =>
      l.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(leyenda).toEqual([
      'Producido $ 3.000,00 en el período',
      'Cobrado $ 1.500,00 en el período',
    ]);
  });

  it('el teclado recorre los grupos y la región viva lee las dos series', () => {
    const fixture = montar();
    const html = fixture.nativeElement as HTMLElement;
    const lienzo = html.querySelector<HTMLElement>('[role="group"]')!;
    expect(lienzo.getAttribute('aria-label')).toBe('Barras de prueba');

    lienzo.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(lectura(html)).toBe('02/12/2026: Producido $ 1.000,00; Cobrado $ 500,00');
    lienzo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    fixture.detectChanges();
    expect(lectura(html)).toBe('01/12/2026: Producido $ 2.000,00; Cobrado $ 1.000,00');
  });

  it('la tabla de los datos tiene una columna por serie y es accesible', async () => {
    const html = montar().nativeElement as HTMLElement;
    const filas = [...html.querySelectorAll('.grafico__datos tr')].map((tr) =>
      [...tr.querySelectorAll('th, td')].map((c) => c.textContent?.trim()),
    );
    expect(filas).toEqual([
      ['Día', 'Producido', 'Cobrado'],
      ['01/12/2026', '$ 2.000,00', '$ 1.000,00'],
      ['02/12/2026', '$ 1.000,00', '$ 500,00'],
    ]);
    await esperarSinViolaciones(html);
  });

  it('sin valores lo dice en vez de dibujar barras vacías', () => {
    const html = montar([{ ...GRUPOS[0], valores: [0, 0] }]).nativeElement as HTMLElement;
    expect(html.textContent).toContain('Sin movimiento en el período.');
    expect(html.querySelector('[role="group"]')).toBeNull();
  });

  function lectura(html: HTMLElement): string {
    return (html.querySelector('[aria-live]')?.textContent ?? '').trim();
  }
});
