import { TestBed } from '@angular/core/testing';

import { ResumenDeCierre } from './resumen-de-cierre';

describe('ResumenDeCierre', () => {
  function montar(entradas: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(ResumenDeCierre);
    for (const [clave, valor] of Object.entries(entradas)) {
      fixture.componentRef.setInput(clave, valor);
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('Se cobra muestra la práctica, lo que paga la obra social y el coseguro', () => {
    const raiz = montar({
      tecnicas: ['Masoterapia', 'TENS'],
      cuenta: {
        practica: 'Sesión de kinesiología',
        arancel: 12000,
        cobertura: 9000,
        paciente: 3000,
        moneda: 'ARS',
      },
    });
    const texto = (raiz.textContent ?? '').replace(/\s+/g, ' ');

    expect(texto).toContain('Se hizo');
    expect(texto).toContain('Masoterapia');
    expect(texto).toContain('Sesión de kinesiología');
    expect(texto).toContain('Obra social o prepaga');
    expect(texto).toMatch(/Coseguro\s*\$\s*3\.000/);
  });

  it('sin cotización (atención sin turno) muestra sólo la práctica', () => {
    const raiz = montar({ cuenta: { practica: 'Evaluación kinésica' } });
    const texto = raiz.textContent ?? '';

    expect(texto).toContain('Evaluación kinésica');
    expect(texto).not.toContain('Coseguro');
    expect(texto).not.toContain('Particular');
    expect(texto).toContain('No registraste técnicas');
  });
});
