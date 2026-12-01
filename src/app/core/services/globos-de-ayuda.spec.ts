import { TestBed } from '@angular/core/testing';

import { GlobosDeAyuda } from './globos-de-ayuda';

const DEMORA = 350;

/**
 * Los globos de ayuda reemplazan al `title` nativo en toda la app (27/11/2026). Lo que no se puede
 * romper: el texto sigue llegando a quien usa lector de pantalla aunque el `title` se quite, y el
 * globo no queda trabado en pantalla.
 */
describe('GlobosDeAyuda', () => {
  let boton: HTMLButtonElement;

  beforeEach(() => {
    vi.useFakeTimers();
    boton = document.createElement('button');
    document.body.appendChild(boton);
    TestBed.inject(GlobosDeAyuda).iniciar();
  });

  afterEach(() => {
    vi.useRealTimers();
    boton.remove();
  });

  it('el title pasa a un globo con el mismo texto, y un control sin nombre lo gana como aria-label', () => {
    boton.title = 'Quitar';

    entrar(boton);
    expect(globo()).toBeNull();
    vi.advanceTimersByTime(DEMORA);

    expect(globo()?.textContent).toBe('Quitar');
    expect(visible()).toBe(true);
    // El globo es sólo visual: el nombre accesible lo lleva el control.
    expect(globo()?.getAttribute('aria-hidden')).toBe('true');
    expect(boton.hasAttribute('title')).toBe(false);
    expect(boton.getAttribute('data-globo')).toBe('Quitar');
    expect(boton.getAttribute('aria-label')).toBe('Quitar');
  });

  it('un control que ya tiene nombre no recibe aria-label', () => {
    boton.title = 'Guarda la evaluación y las notas';
    boton.textContent = 'Guardar';
    const conEtiqueta = control({ title: 'Ver', 'aria-label': 'Versiones' });
    const conRotulo = control({ title: 'Ver', 'aria-labelledby': 'otro' });

    for (const elemento of [boton, conEtiqueta, conRotulo]) {
      entrar(elemento);
      vi.advanceTimersByTime(DEMORA);
    }

    expect(boton.hasAttribute('aria-label')).toBe(false);
    expect(conEtiqueta.getAttribute('aria-label')).toBe('Versiones');
    expect(conRotulo.hasAttribute('aria-label')).toBe(false);
    conEtiqueta.remove();
    conRotulo.remove();
  });

  it('la segunda vez el texto sale de data-globo, y un title vacío no lo pisa', () => {
    boton.title = 'Quitar';
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    salir(boton, document.body);
    expect(visible()).toBe(false);

    // Angular puede volver a escribir un title vacío: el texto guardado sigue valiendo.
    boton.setAttribute('title', '  ');
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);

    expect(visible()).toBe(true);
    expect(globo()?.textContent).toBe('Quitar');
  });

  it('sin texto no hay globo', () => {
    const sinNada = control({});
    const titleVacio = control({ title: '' });

    entrar(sinNada);
    vi.advanceTimersByTime(DEMORA);
    entrar(titleVacio);
    vi.advanceTimersByTime(DEMORA);
    // Un evento cuyo destino no es un elemento (el documento) tampoco rompe nada.
    document.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(DEMORA);

    expect(globo()).toBeNull();
    sinNada.remove();
    titleVacio.remove();
  });

  it('moverse dentro del mismo control no reinicia la demora', () => {
    boton.title = 'Quitar';

    entrar(boton);
    vi.advanceTimersByTime(DEMORA - 100);
    entrar(boton);
    vi.advanceTimersByTime(100);

    expect(visible()).toBe(true);
  });

  it('salir antes de la demora lo cancela; salir hacia un hijo no lo oculta', () => {
    boton.title = 'Quitar';
    const hijo = document.createElement('span');
    boton.appendChild(hijo);

    entrar(boton);
    salir(boton, document.body);
    vi.advanceTimersByTime(DEMORA);
    expect(globo()).toBeNull();

    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    salir(boton, hijo);
    expect(visible()).toBe(true);

    salir(boton, null);
    expect(visible()).toBe(false);
  });

  it('Escape y el scroll lo ocultan; otra tecla no', () => {
    boton.title = 'Quitar';
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(visible()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(visible()).toBe(false);

    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    document.dispatchEvent(new Event('scroll'));
    expect(visible()).toBe(false);
  });

  it('mover el mouse afuera lo oculta, salvo que el control tenga el foco', () => {
    boton.title = 'Quitar';
    const otro = control({});

    // Sin globo a la vista, mover el mouse no hace nada.
    mover(otro);
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    mover(boton);
    expect(visible()).toBe(true);
    mover(otro);
    expect(visible()).toBe(false);

    // Con el foco puesto (teclado), el mouse que pasa por otro lado no lo saca.
    boton.focus();
    boton.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(DEMORA);
    mover(otro);
    expect(visible()).toBe(true);
    otro.remove();
  });

  it('se ubica arriba del control, y debajo cuando arriba no entra', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 1024,
      configurable: true,
    });
    boton.title = 'Quitar';
    const caja = vi.spyOn(boton, 'getBoundingClientRect');

    caja.mockReturnValue(rect({ top: 200, bottom: 230, left: 100, width: 40 }));
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    expect(globo()?.style.top).toBe('192px');
    expect(globo()?.style.left).toBe('120px');
    expect(globo()?.classList.contains('globo-de-ayuda--abajo')).toBe(false);

    salir(boton, null);
    caja.mockReturnValue(rect({ top: 2, bottom: 32, left: 0, width: 10 }));
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    expect(globo()?.style.top).toBe('40px');
    // Pegado al borde izquierdo no se sale de la pantalla.
    expect(globo()?.style.left).toBe('8px');
    expect(globo()?.classList.contains('globo-de-ayuda--abajo')).toBe(true);

    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  it('si el control desaparece antes de la demora, no se muestra', () => {
    boton.title = 'Quitar';

    entrar(boton);
    boton.remove();
    vi.advanceTimersByTime(DEMORA);

    expect(globo()).toBeNull();
  });

  it('iniciar dos veces no duplica nada, y al cerrarse la app saca el globo y deja de escuchar', () => {
    TestBed.inject(GlobosDeAyuda).iniciar();
    boton.title = 'Quitar';
    entrar(boton);
    vi.advanceTimersByTime(DEMORA);
    expect(document.querySelectorAll('.globo-de-ayuda')).toHaveLength(1);

    TestBed.resetTestingModule();

    expect(globo()).toBeNull();
    const despues = control({ title: 'Otro' });
    entrar(despues);
    vi.advanceTimersByTime(DEMORA);
    expect(globo()).toBeNull();
    expect(despues.getAttribute('title')).toBe('Otro');
    despues.remove();
  });
});

function globo(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.globo-de-ayuda');
}

function visible(): boolean {
  return globo()?.classList.contains('globo-de-ayuda--visible') ?? false;
}

function control(atributos: Record<string, string>): HTMLButtonElement {
  const elemento = document.createElement('button');
  for (const [nombre, valor] of Object.entries(atributos)) {
    elemento.setAttribute(nombre, valor);
  }
  document.body.appendChild(elemento);
  return elemento;
}

function entrar(elemento: Element): void {
  elemento.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
}

function salir(elemento: Element, hacia: EventTarget | null): void {
  elemento.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: hacia }));
}

function mover(elemento: Element): void {
  elemento.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
}

function rect(parte: Partial<DOMRect>): DOMRect {
  return {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    ...parte,
  } as DOMRect;
}
