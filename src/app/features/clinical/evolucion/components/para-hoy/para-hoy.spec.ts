import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { EVOLUCION_LUCAS, EVOLUCION_MARTA } from '../../pruebas/datos-de-prueba';
import { ParaHoy } from './para-hoy';

describe('ParaHoy', () => {
  function montar(items: unknown): HTMLElement {
    const fixture = TestBed.createComponent(ParaHoy);
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('Marta: una línea con cinco datos y solo lo que pide hacer algo en ámbar', () => {
    const html = montar(EVOLUCION_MARTA.paraHoy!.items);
    const items = Array.from(html.querySelectorAll('li'));
    expect(items.map((li) => li.textContent?.replace('Pide hacer algo:', '').trim())).toEqual([
      'Dolor ↓ en 3 sesiones (5 → 3)',
      'Sesión 13 de 16 del plan',
      'OSDE: quedan 2 autorizadas',
      'Reevaluar hoy',
      'Turno hoy 18:00 con vos',
    ]);
    const ambar = html.querySelectorAll('.para-hoy__item--accion');
    expect(Array.from(ambar).map((li) => li.textContent)).toEqual([
      expect.stringContaining('OSDE: quedan 2 autorizadas'),
      expect.stringContaining('Reevaluar hoy'),
    ]);
    // Color + texto + ícono: lo que pide acción también lo dice.
    expect(ambar[0].querySelector('app-icono')).not.toBeNull();
  });

  it('Lucas: sin financiador, la autorización cuenta sesiones y es lo único que pide acción', () => {
    const html = montar(EVOLUCION_LUCAS.paraHoy!.items);
    expect(html.querySelectorAll('li')).toHaveLength(3);
    const ambar = Array.from(html.querySelectorAll('.para-hoy__item--accion'));
    expect(ambar.map((li) => li.textContent?.replace('Pide hacer algo:', '').trim())).toEqual([
      'Quedan 2 sesiones autorizadas',
    ]);
  });

  it('sin datos no ocupa lugar', () => {
    expect(montar([]).querySelector('section')).toBeNull();
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(EVOLUCION_MARTA.paraHoy!.items));
    },
    TIMEOUT_AXE,
  );
});
