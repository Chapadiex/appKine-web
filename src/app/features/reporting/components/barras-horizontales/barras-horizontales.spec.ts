import { TestBed } from '@angular/core/testing';

import { BarrasHorizontales } from './barras-horizontales';

/** Barras horizontales: el largo es relativo a la mayor y el número va escrito. */
describe('BarrasHorizontales', () => {
  async function montar(barras: { etiqueta: string; valor: number; texto: string }[]) {
    await TestBed.configureTestingModule({ imports: [BarrasHorizontales] }).compileComponents();
    const fixture = TestBed.createComponent(BarrasHorizontales);
    fixture.componentRef.setInput('titulo', 'Falta cobrar');
    fixture.componentRef.setInput('barras', barras);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('dibuja cada fila con su número y el largo relativo a la mayor', async () => {
    const html = await montar([
      { etiqueta: 'Obra Social Demo', valor: 200, texto: '$ 200,00' },
      { etiqueta: 'Prepaga Demo', valor: 50, texto: '$ 50,00' },
      { etiqueta: 'Sin deuda', valor: 0, texto: '$ 0,00' },
    ]);
    const largos = [...html.querySelectorAll<HTMLElement>('.barras-h__barra')].map(
      (b) => b.style.width,
    );
    expect(largos).toEqual(['100%', '25%', '0%']);
    const primera = html.querySelector('.barras-h__fila')!;
    expect(primera.querySelector('.barras-h__nombre')?.textContent).toBe('Obra Social Demo');
    expect(primera.querySelector('.barras-h__valor')?.textContent).toBe('$ 200,00');
  });

  it('sin filas lo dice', async () => {
    const html = await montar([]);
    expect(html.textContent).toContain('Sin datos en el período.');
  });
});
