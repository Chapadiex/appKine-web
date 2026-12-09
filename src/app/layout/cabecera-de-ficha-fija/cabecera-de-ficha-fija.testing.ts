import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CabeceraDeFichaFija } from './cabecera-de-ficha-fija';

/**
 * Monta una pantalla de la ficha con la banda fija adentro, como primer hijo. En la app la banda la
 * dibuja el layout raiz, no la pantalla: sin esto un spec que monta la pantalla sola no ve su
 * ayuda ni sus acciones, que la pantalla le presta a la banda.
 *
 * <p>La banda se crea ANTES que la pantalla: `TestBed.createComponent` saca del documento las
 * raices de los fixtures anteriores, y una pantalla fuera del documento no envia formularios.
 */
export function crearConCabeceraDeFichaFija<T>(pantalla: Type<T>): ComponentFixture<T> {
  const banda = TestBed.createComponent(CabeceraDeFichaFija);
  const fixture = TestBed.createComponent(pantalla);
  (fixture.nativeElement as HTMLElement).prepend(banda.nativeElement as HTMLElement);
  return fixture;
}
