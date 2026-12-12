import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { AvisoEnVivo } from './aviso-en-vivo';

describe('AvisoEnVivo', () => {
  let fixture: ComponentFixture<AvisoEnVivo>;
  let cierres: number;

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(AvisoEnVivo);
    cierres = 0;
    fixture.componentInstance.cerrar.subscribe(() => cierres++);
    fixture.detectChanges();
  });

  afterEach(() => vi.useRealTimers());

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function mostrar(titulo: string, ejecutar?: () => void): void {
    fixture.componentRef.setInput('aviso', {
      titulo,
      detalle: 'Hoy a las 13:02',
      accion: ejecutar ? { etiqueta: 'Ir al día', ejecutar } : undefined,
    });
    fixture.detectChanges();
  }

  it('es una región viva que existe antes del primer aviso', () => {
    expect(raiz().getAttribute('role')).toBe('status');
    expect(raiz().getAttribute('aria-live')).toBe('polite');
    expect(raiz().textContent?.trim()).toBe('');
  });

  it('se va a los 8 segundos; uno nuevo reemplaza y vuelve a contar', () => {
    mostrar('Turno nuevo');
    vi.advanceTimersByTime(7999);
    expect(cierres).toBe(0);

    mostrar('Cobro nuevo');
    expect(raiz().textContent).toContain('Cobro nuevo');
    expect(raiz().textContent).not.toContain('Turno nuevo');
    vi.advanceTimersByTime(7999);
    expect(cierres).toBe(0);
    vi.advanceTimersByTime(1);
    expect(cierres).toBe(1);
  });

  it('con el puntero encima no se cierra', () => {
    mostrar('Turno nuevo');
    raiz().dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(20000);
    expect(cierres).toBe(0);

    raiz().dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(8000);
    expect(cierres).toBe(1);
  });

  it('«Cerrar» cierra, y la acción cierra y se ejecuta', () => {
    const ejecutar = vi.fn();
    mostrar('Turno nuevo', ejecutar);
    const [cerrar, accion] = Array.from(raiz().querySelectorAll('button'));
    cerrar.click();
    expect(cierres).toBe(1);
    accion.click();
    expect(cierres).toBe(2);
    expect(ejecutar).toHaveBeenCalledOnce();
  });
});
