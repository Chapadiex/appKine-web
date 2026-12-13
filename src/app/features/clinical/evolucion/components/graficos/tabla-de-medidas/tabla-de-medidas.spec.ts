import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../../core/testing/axe';
import { CasoDeLaMaqueta, lucas, marta } from '../datos-de-la-maqueta';
import { ACLARACION_DE_ACTIVIDADES, TablaDeMedidas } from './tabla-de-medidas';

/** «Todas las medidas» con los datos de la maqueta. */
describe('TablaDeMedidas', () => {
  function montar(caso: CasoDeLaMaqueta) {
    const fixture = TestBed.createComponent(TablaDeMedidas);
    fixture.componentRef.setInput('medidas', caso.medidas);
    fixture.componentRef.setInput('huecos', caso.huecos);
    fixture.componentRef.setInput('primeraSesion', caso.primeraSesion);
    fixture.componentRef.setInput('ultimaSesion', caso.ultimaSesion);
    fixture.detectChanges();
    return { fixture, html: fixture.nativeElement as HTMLElement };
  }

  const texto = (n: Element | null | undefined) => n?.textContent?.replace(/\s+/g, ' ').trim();
  /** Los textos de los hijos, uno por bloque. */
  const partes = (n: Element | null | undefined) => [...(n?.children ?? [])].map(texto);

  it('agrupa por grupo y aclara las actividades en «Función»', () => {
    const { html } = montar(marta());
    const grupos = [...html.querySelectorAll('.medidas__grupo td')].map(texto);
    expect(grupos).toEqual([
      `Función ${ACLARACION_DE_ACTIVIDADES}`,
      'Dolor',
      'Movilidad',
      'Edema',
      'Fuerza',
    ]);
    expect(html.querySelectorAll('.medidas__fila')).toHaveLength(7);
  });

  it('cada fila trae nombre y detalle, al empezar, última en negrita, cambio, tendencia y lectura, sin fechas', () => {
    const { html } = montar(marta());
    const flexion = [...html.querySelectorAll('.medidas__fila')][4];
    const celdas = [...flexion.children].map(texto);
    expect(texto(flexion.querySelector('.medidas__nombre'))).toBe('Flexión de rodilla');
    expect(texto(flexion.querySelector('.medidas__detalle'))).toBe('° · mejora cuando sube');
    expect(celdas.slice(1, 4)).toEqual(['95°', '118°', '+23°']);
    expect(flexion.querySelector('strong.medidas__ultima')?.textContent).toBe('118°');
    expect(flexion.querySelector('app-tendencia-mini svg[role="img"]')).not.toBeNull();
    expect(partes(flexion.querySelector('.medidas__lectura')).slice(0, 2)).toEqual([
      'Mejora',
      'Meta 125° al 30/12 · faltan 7°',
    ]);
    const barra = flexion.querySelector('[role="progressbar"]')!;
    // De 95 a 118, con la meta en 125: 23 de 30.
    expect(barra.getAttribute('aria-valuenow')).toBe('77');
    // Sin fechas en la fila: solo la de la meta.
    expect(flexion.textContent?.match(/\d{2}\/\d{2}/g)).toEqual(['30/12']);

    const perimetro = [...html.querySelectorAll('.medidas__fila')][5];
    expect([...perimetro.children].map(texto).slice(1, 4)).toEqual([
      '41,5 cm',
      '38,6 cm',
      '-2,9 cm',
    ]);

    const lefs = [...html.querySelectorAll('.medidas__fila')][0];
    expect(partes(lefs.querySelector('.medidas__lectura'))).toEqual([
      'Mejora importante',
      'Referencia: 9 puntos',
    ]);
  });

  it('la fila se abre con el teclado y muestra las fechas y el gráfico grande', () => {
    const { fixture, html } = montar(marta());
    const boton = html.querySelectorAll<HTMLButtonElement>('.medidas__boton')[4];
    expect(boton.tagName).toBe('BUTTON');
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    expect(boton.hasAttribute('aria-controls')).toBe(false);

    boton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    fixture.detectChanges();
    expect(boton.getAttribute('aria-expanded')).toBe('true');
    const detalle = html.querySelector(`#${boton.getAttribute('aria-controls')}`)!;
    expect(partes(detalle.querySelector('.medidas__fechas'))).toEqual([
      'Al empezar: 95° el 05/10',
      'Última: 118° el 07/12 · en la última sesión',
      'Se tomó en 5 sesiones',
    ]);
    expect(detalle.querySelector('app-grafico-de-medida svg[role="img"]')).not.toBeNull();

    boton.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    fixture.detectChanges();
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    expect(html.querySelector('.medidas__abierta')).toBeNull();
  });

  it('con el clic también, y dice hace cuántas sesiones se tomó', () => {
    const { fixture, html } = montar(marta());
    const lefs = html.querySelectorAll<HTMLButtonElement>('.medidas__boton')[0];
    lefs.click();
    fixture.detectChanges();
    expect(partes(html.querySelector('.medidas__fechas'))).toEqual([
      'Al empezar: 38 puntos el 05/10',
      'Última: 52 puntos el 30/11 · hace 2 sesiones',
      'Se tomó en 3 sesiones',
    ]);
  });

  it('Lucas: pocos datos en el dolor y la meta de la dorsiflexión', () => {
    const { html } = montar(lucas());
    const filas = [...html.querySelectorAll('.medidas__fila')];
    expect(filas).toHaveLength(4);
    expect(partes(filas[1].querySelector('.medidas__lectura'))).toEqual([
      'Pocos datos todavía (3 sesiones)',
      'Referencia: 2 puntos y 30 %, con promedios',
    ]);
    expect(partes(filas[2].querySelector('.medidas__lectura')).slice(0, 2)).toEqual([
      'Mejora',
      'Meta 20° al 29/12 · faltan 6°',
    ]);
    expect(texto(html.querySelector('.medidas__leyenda'))).toContain(
      'Tocá una fila para ver las fechas y el gráfico.',
    );
  });

  it('resalta lo que empeora', () => {
    const base = lucas();
    const medidas = base.medidas.map((m) =>
      m.clave === 'perimetro'
        ? { ...m, lectura: { estado: 'EMPEORA' as const, texto: 'Empeora' } }
        : m,
    );
    const { html } = montar({ ...base, medidas });
    expect(texto(html.querySelector('.medidas__empeora'))).toBe('Empeora');
  });

  it('se apila en el teléfono: cada celda lleva su rótulo', () => {
    const { html } = montar(lucas());
    expect(html.querySelector('table')?.classList).toContain('tabla--apilable');
    const rotulos = [
      ...html.querySelectorAll('.medidas__fila')[0].querySelectorAll('td[data-rotulo]'),
    ].map((c) => c.getAttribute('data-rotulo'));
    expect(rotulos).toEqual(['Al empezar', 'Última', 'Cambio', 'Tendencia', 'Lectura']);
  });

  it(
    'pasa axe con Marta y una fila abierta',
    async () => {
      const { fixture, html } = montar(marta());
      html.querySelectorAll<HTMLButtonElement>('.medidas__boton')[4].click();
      fixture.detectChanges();
      await esperarSinViolaciones(html);
    },
    TIMEOUT_AXE,
  );
});
