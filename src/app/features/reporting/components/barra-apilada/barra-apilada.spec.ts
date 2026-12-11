import { TestBed } from '@angular/core/testing';

import { BarraApilada } from './barra-apilada';

/** La barra apilada: el ancho de cada tramo es su parte del total y la leyenda dice los números. */
describe('BarraApilada', () => {
  async function montar(partes: { etiqueta: string; valor: number; texto: string }[]) {
    await TestBed.configureTestingModule({ imports: [BarraApilada] }).compileComponents();
    const fixture = TestBed.createComponent(BarraApilada);
    fixture.componentRef.setInput('titulo', 'Turnos por estado');
    fixture.componentRef.setInput(
      'partes',
      partes.map((p) => ({ ...p, tono: 'exito' as const })),
    );
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('reparte el ancho por partes y nombra cada tramo con su número', async () => {
    const html = await montar([
      { etiqueta: 'Reservados', valor: 3, texto: '3' },
      { etiqueta: 'Ausentes', valor: 1, texto: '1' },
      { etiqueta: 'Confirmados', valor: 0, texto: '0' },
    ]);
    const anchos = [...html.querySelectorAll<HTMLElement>('.apilada > span')].map(
      (t) => t.style.width,
    );
    // Un tramo en cero no se dibuja, pero sigue en la leyenda.
    expect(anchos).toEqual(['75%', '25%']);
    // La barra no se lee: lo dice la leyenda, una sola vez.
    expect(html.querySelector('.apilada')?.getAttribute('aria-hidden')).toBe('true');
    expect(
      [...html.querySelectorAll('.apilada__leyenda li')].map((li) =>
        (li.textContent ?? '').replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual(['Reservados: 3', 'Ausentes: 1', 'Confirmados: 0']);
  });

  it('todo en cero no dibuja la barra ni la leyenda: dice el texto genérico', async () => {
    const html = await montar([{ etiqueta: 'Reservados', valor: 0, texto: '0' }]);
    expect(html.querySelector('.apilada')).toBeNull();
    expect(html.querySelector('.apilada__leyenda')).toBeNull();
    expect(html.textContent).toContain('En este período no hubo movimientos para mostrar acá.');
  });
});
