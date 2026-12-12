import { Location } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../core/testing/axe';
import { conOrigen } from '../../navegacion/origen';
import { VolverAlOrigen } from './volver-al-origen';

const ORIGEN = conOrigen('Volver al Resumen', '/pacientes/12');

describe('VolverAlOrigen', () => {
  let ubicacion: Location;
  let router: Router;

  function crear(estado: unknown): ComponentFixture<VolverAlOrigen> {
    history.replaceState(estado, '');
    const fixture = TestBed.createComponent(VolverAlOrigen);
    fixture.detectChanges();
    return fixture;
  }
  const boton = (f: ComponentFixture<VolverAlOrigen>) =>
    f.nativeElement.querySelector('button') as HTMLButtonElement | null;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    ubicacion = TestBed.inject(Location);
    router = TestBed.inject(Router);
  });
  afterEach(() => history.replaceState(null, ''));

  it('sin origen no pinta nada', () => {
    const f = crear(null);
    expect(boton(f)).toBeNull();
    expect((f.nativeElement as HTMLElement).textContent?.trim()).toBe('');
  });

  it('con origen pinta «← Volver al Resumen»', () => {
    const f = crear({ ...ORIGEN, navigationId: 3 });
    expect(boton(f)?.textContent?.replace(/\s+/g, ' ').trim()).toBe('← Volver al Resumen');
  });

  it('vuelve con el historial si se llegó desde otra pantalla de la app', () => {
    history.pushState(null, '');
    const atras = vi.spyOn(ubicacion, 'back').mockImplementation(() => undefined);
    const navegar = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const f = crear({ ...ORIGEN, navigationId: 2 });
    boton(f)?.click();
    expect(atras).toHaveBeenCalledOnce();
    expect(navegar).not.toHaveBeenCalled();
  });

  it('sin entrada anterior en la sesión navega a la URL del origen', () => {
    const atras = vi.spyOn(ubicacion, 'back').mockImplementation(() => undefined);
    const navegar = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const f = crear({ ...ORIGEN });
    boton(f)?.click();
    expect(atras).not.toHaveBeenCalled();
    expect(navegar).toHaveBeenCalledWith('/pacientes/12');
  });

  it('se activa con Enter y Espacio por ser un botón nativo y es alcanzable con Tab', () => {
    const f = crear({ ...ORIGEN, navigationId: 2 });
    const b = boton(f)!;
    expect(b.tagName).toBe('BUTTON');
    expect(b.type).toBe('button');
    expect(b.tabIndex).toBe(0);
  });

  it('en la primera navegación de la sesión (recarga) no aparece y limpia el estado', () => {
    history.replaceState({ ...ORIGEN, navigationId: 1, otro: 'x' }, '');
    vi.spyOn(router, 'currentNavigation').mockReturnValue({ id: 1 } as never);
    const f = TestBed.createComponent(VolverAlOrigen);
    f.detectChanges();
    expect(boton(f)).toBeNull();
    expect(history.state).toEqual({ navigationId: 1, otro: 'x' });
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const f = crear({ ...ORIGEN, navigationId: 2 });
      await esperarSinViolaciones(f.nativeElement);
    },
    TIMEOUT_AXE,
  );
});
