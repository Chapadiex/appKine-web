import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { COMPARACION_MARTA, PERSONA_MARTA } from '../../pruebas/datos-de-prueba';
import { CompararEpisodios } from './comparar-episodios';

describe('CompararEpisodios', () => {
  function montar(comparacion = COMPARACION_MARTA): HTMLElement {
    const fixture = TestBed.createComponent(CompararEpisodios);
    fixture.componentRef.setInput('comparacion', comparacion);
    fixture.componentRef.setInput('casoActual', PERSONA_MARTA.casos![0]);
    fixture.componentRef.setInput('casoAnterior', PERSONA_MARTA.casos![2]);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('Marta: el episodio actual contra el de 2024, alineados por sesión', () => {
    const html = montar();
    expect(html.querySelector('h2')?.textContent?.trim()).toBe('Este episodio contra el de 2024');
    expect(html.textContent).toContain(
      'En 2024 el dolor llegó a 3 en la sesión 9; en este episodio llegó a 3 en la sesión 13. El caso anterior terminó con 32 sesiones (Alta: objetivos cumplidos).',
    );
    // Dolor y la flexión, que está en los dos casos.
    expect(Array.from(html.querySelectorAll('h3')).map((h) => h.textContent?.trim())).toEqual([
      'Dolor',
      'Flexión de rodilla (°)',
    ]);
    const svg = html.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(html.querySelectorAll('.por-sesion__actual')).toHaveLength(2);
    expect(html.querySelectorAll('.por-sesion__anterior')).toHaveLength(2);
    // La tabla oculta trae las mismas sesiones para el lector de pantalla.
    expect(html.querySelectorAll('table')[0].querySelectorAll('tbody tr')).toHaveLength(15);
  });

  it('sin dolor en el episodio actual solo dice cómo terminó el anterior', () => {
    const html = montar({
      ...COMPARACION_MARTA,
      actual: { ...COMPARACION_MARTA.actual, dolor: [] },
    });
    expect(html.querySelector('.comparar__lectura')?.textContent?.trim()).toBe(
      'El caso anterior terminó con 32 sesiones (Alta: objetivos cumplidos).',
    );
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar());
    },
    TIMEOUT_AXE,
  );
});
