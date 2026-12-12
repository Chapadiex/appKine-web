import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { HISTORIAL, problemasDelPaciente } from '../../modelos/evolucion-vista';
import { HOY, PERSONA_LUCAS, PERSONA_MARTA } from '../../pruebas/datos-de-prueba';
import { ProblemasDelPaciente } from './problemas-del-paciente';

describe('ProblemasDelPaciente', () => {
  function montar(persona: typeof PERSONA_MARTA, elegido: string | null = null) {
    const fixture = TestBed.createComponent(ProblemasDelPaciente);
    fixture.componentRef.setInput('problemas', problemasDelPaciente(persona.casos!, HOY));
    fixture.componentRef.setInput('cantidadDeCasos', persona.casos!.length);
    fixture.componentRef.setInput('elegido', elegido);
    fixture.detectChanges();
    return fixture;
  }

  const botones = (html: HTMLElement) =>
    Array.from(html.querySelectorAll('button')).map((b) => b.textContent?.trim());

  it('Marta: el problema en tratamiento primero y el historial al final', () => {
    const fixture = montar(PERSONA_MARTA, 'p:rodilla derecha');
    expect(botones(fixture.nativeElement as HTMLElement)).toEqual([
      'Rodilla derecha · en tratamiento',
      'Hombro izquierdo · 2025',
      'Columna lumbar · 2023',
      'Historial completo · 4 casos',
    ]);
  });

  it('tocar un chip lo elige y el elegido no se puede soltar', () => {
    const fixture = montar(PERSONA_MARTA, 'p:rodilla derecha');
    const html = fixture.nativeElement as HTMLElement;
    const elegidos: (string | null)[] = [];
    fixture.componentInstance.elegido.subscribe((v) => elegidos.push(v));
    html.querySelectorAll('button')[3].click();
    fixture.detectChanges();
    expect(elegidos.at(-1)).toBe(HISTORIAL);
    html.querySelectorAll('button')[3].click();
    expect(elegidos.at(-1)).toBe(HISTORIAL);
  });

  it('Lucas: un problema y su único caso', () => {
    expect(botones(montar(PERSONA_LUCAS).nativeElement as HTMLElement)).toEqual([
      'Tobillo izquierdo · en tratamiento',
      'Historial completo · 1 caso',
    ]);
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(PERSONA_MARTA, 'p:rodilla derecha').nativeElement);
    },
    TIMEOUT_AXE,
  );
});
