import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../core/testing/axe';
import { BarraDeUso } from './barra-de-uso';

describe('BarraDeUso', () => {
  let fixture: ComponentFixture<BarraDeUso>;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const con = async (porcentaje: number, extra: Record<string, unknown> = {}): Promise<void> => {
    fixture = TestBed.createComponent(BarraDeUso);
    fixture.componentRef.setInput('porcentaje', porcentaje);
    fixture.componentRef.setInput('etiqueta', 'Cupo usado');
    Object.entries(extra).forEach(([k, v]) => fixture.componentRef.setInput(k, v));
    await fixture.whenStable();
  };

  it.each([
    [40, 'barra', 40],
    [80, 'barra--aviso', 80],
    [99, 'barra--aviso', 99],
    [100, 'barra--tope', 100],
    [130, 'barra--tope', 100],
  ])('%s %% queda en el tramo %s con relleno %s', async (p, clase, relleno) => {
    await con(p);
    const meter = html().querySelector('[role="meter"]')!;
    expect(meter.classList).toContain(clase);
    expect(meter.getAttribute('aria-valuenow')).toBe(String(relleno));
    expect(html().querySelector('.barra__marca')).not.toBeNull();
  });

  it('compacta no dibuja la marca; sin umbral nunca avisa', async () => {
    await con(95, { compacta: true, umbral: null });
    expect(html().querySelector('.barra__marca')).toBeNull();
    expect(html().querySelector('.barra--aviso')).toBeNull();
  });

  it('un porcentaje negativo no se dibuja', async () => {
    await con(-5);
    expect(html().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('0');
  });

  it(
    'sin violaciones de accesibilidad',
    async () => {
      await con(85);
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );
});
