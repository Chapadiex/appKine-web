import { TestBed } from '@angular/core/testing';

import { ConsumoDeIaDeCentro } from './consumo-de-ia-de-centro';

describe('ConsumoDeIaDeCentro (datos de ejemplo)', () => {
  it('muestra una fila de ejemplo marcada como tal, con el uso del cupo', () => {
    TestBed.configureTestingModule({ imports: [ConsumoDeIaDeCentro] });
    const fixture = TestBed.createComponent(ConsumoDeIaDeCentro);
    fixture.componentRef.setInput('orgId', 7);
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.textContent).toContain('Datos de ejemplo');
    expect(raiz.textContent).toContain('US$');
    const medidor = raiz.querySelector('[role="meter"]')!;
    const uso = Number(medidor.getAttribute('aria-valuenow'));
    expect(uso).toBeGreaterThanOrEqual(0);
    expect(uso).toBeLessThanOrEqual(100);
  });
});
