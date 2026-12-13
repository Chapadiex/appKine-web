import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FuentesDeBibliografia } from './fuentes-de-bibliografia';

const FUENTES = [
  { libroId: 7, titulo: 'Rehabilitación', paginaDesde: 41, paginaHasta: 43, extracto: 'Uno' },
  { libroId: 8, titulo: 'Columna', paginaDesde: 47, paginaHasta: 47, extracto: 'Dos' },
];

describe('FuentesDeBibliografia', () => {
  function montar(puedeAbrirLibros: boolean, abiertas = false): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(FuentesDeBibliografia);
    fixture.componentRef.setInput('fuentes', FUENTES);
    fixture.componentRef.setInput('puedeAbrirLibros', puedeAbrirLibros);
    fixture.componentRef.setInput('abiertas', abiertas);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('muestraCantidadPaginasYExtracto', () => {
    const el = montar(false);

    expect(el.querySelector('summary')?.textContent).toContain('Fuentes (2)');
    expect(el.textContent).toContain('págs. 41–43');
    expect(el.textContent).toContain('pág. 47');
    expect(el.textContent).toContain('Dos');
    expect(el.querySelector('details')?.open).toBe(false);
  });

  it('sinPermisoDeAdministrarElTituloNoEsEnlace', () => {
    const el = montar(false);

    expect(el.querySelector('a')).toBeNull();
    expect(el.querySelector('strong')?.textContent).toBe('Rehabilitación');
  });

  it('conPermisoDeAdministrarElTituloAbreElLibro', () => {
    const el = montar(true, true);

    expect(el.querySelector('a')?.getAttribute('href')).toBe('/biblioteca?libro=7');
    expect(el.querySelector('details')?.open).toBe(true);
  });
});
