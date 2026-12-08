import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';

/** Lo que tarda en aparecer el globo: lo bastante para no parpadear al cruzar la pantalla. */
const DEMORA_MS = 350;
/** Separación entre el globo y el elemento que lo pide. */
const SEPARACION_PX = 8;

/**
 * Globos de ayuda con estilo para toda la aplicación (27/11/2026), en lugar del `title` nativo del
 * navegador, que se ve plano y distinto en cada sistema.
 *
 * <p>No hace falta marcar nada: cualquier elemento con `title` (los botones de sólo ícono, las
 * pistas de rango, los dictados) muestra su globo al pasar el mouse o al recibir el foco del
 * teclado. La primera vez que se lo toca, el texto pasa de `title` a `data-globo`, así el navegador
 * no muestra además el suyo. Si el `title` era el único nombre del elemento (un botón de ícono sin
 * `aria-label` ni texto), ese texto pasa a `aria-label` para que el lector de pantalla no lo pierda.
 *
 * <p>Un solo globo y tres listeners en el documento, sin nada por elemento.
 */
@Injectable({ providedIn: 'root' })
export class GlobosDeAyuda {
  private readonly documento = inject(DOCUMENT);
  private globo: HTMLElement | null = null;
  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private actual: Element | null = null;
  private iniciado = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.detener());
  }

  iniciar(): void {
    if (this.iniciado) {
      return;
    }
    this.iniciado = true;
    this.documento.addEventListener('mouseover', this.alEntrar, true);
    this.documento.addEventListener('focusin', this.alEntrar, true);
    this.documento.addEventListener('mouseout', this.alSalir, true);
    this.documento.addEventListener('focusout', this.alSalir, true);
    this.documento.addEventListener('keydown', this.alTeclear, true);
    this.documento.addEventListener('scroll', this.ocultar, true);
    this.documento.addEventListener('mousemove', this.alMover, { capture: true, passive: true });
  }

  private detener(): void {
    this.documento.removeEventListener('mouseover', this.alEntrar, true);
    this.documento.removeEventListener('focusin', this.alEntrar, true);
    this.documento.removeEventListener('mouseout', this.alSalir, true);
    this.documento.removeEventListener('focusout', this.alSalir, true);
    this.documento.removeEventListener('keydown', this.alTeclear, true);
    this.documento.removeEventListener('scroll', this.ocultar, true);
    this.documento.removeEventListener('mousemove', this.alMover, true);
    this.ocultar();
    this.globo?.remove();
  }

  private readonly alEntrar = (evento: Event): void => {
    const objetivo = evento.target instanceof Element ? evento.target : null;
    const elemento = objetivo?.closest('[title], [data-globo]') ?? null;
    if (elemento === this.actual) {
      return;
    }
    this.ocultar();
    if (elemento === null) {
      return;
    }
    const texto = this.textoDe(elemento);
    if (!texto) {
      return;
    }
    this.actual = elemento;
    this.temporizador = setTimeout(() => this.mostrar(elemento, texto), DEMORA_MS);
  };

  private readonly alSalir = (evento: Event): void => {
    const hacia = (evento as MouseEvent | FocusEvent).relatedTarget;
    if (this.actual && hacia instanceof Node && this.actual.contains(hacia)) {
      return;
    }
    this.ocultar();
  };

  /**
   * Un botón que se deshabilita con el mouse encima no dispara mouseout: si el mouse ya está sobre
   * otra cosa y el elemento no tiene el foco, el globo se cierra igual.
   */
  private readonly alMover = (evento: MouseEvent): void => {
    const actual = this.actual;
    if (actual === null || this.documento.activeElement === actual) {
      return;
    }
    if (!(evento.target instanceof Node) || !actual.contains(evento.target)) {
      this.ocultar();
    }
  };

  private readonly alTeclear = (evento: KeyboardEvent): void => {
    if (evento.key === 'Escape') {
      this.ocultar();
    }
  };

  private readonly ocultar = (): void => {
    if (this.temporizador !== null) {
      clearTimeout(this.temporizador);
      this.temporizador = null;
    }
    this.actual = null;
    this.globo?.classList.remove('globo-de-ayuda--visible');
  };

  /** Pasa el `title` a `data-globo` (y a `aria-label` si era el único nombre) y devuelve el texto. */
  private textoDe(elemento: Element): string {
    const title = elemento.getAttribute('title');
    if (title !== null) {
      elemento.removeAttribute('title');
      if (title.trim() === '') {
        return elemento.getAttribute('data-globo') ?? '';
      }
      elemento.setAttribute('data-globo', title);
      const sinNombre =
        !elemento.hasAttribute('aria-label') &&
        !elemento.hasAttribute('aria-labelledby') &&
        (elemento.textContent ?? '').trim() === '';
      if (sinNombre) {
        elemento.setAttribute('aria-label', title);
      }
      return title;
    }
    return elemento.getAttribute('data-globo') ?? '';
  }

  private mostrar(elemento: Element, texto: string): void {
    this.temporizador = null;
    if (!elemento.isConnected) {
      return;
    }
    const globo = this.elGlobo();
    // Dentro de un dialog modal (panel lateral) el globo va adentro: en body queda debajo de la
    // capa superior y no se ve. Ahí se posiciona contra el dialog, no contra el documento.
    const contenedor = elemento.closest('dialog[open]') ?? this.documento.body;
    if (globo.parentElement !== contenedor) {
      contenedor.appendChild(globo);
    }
    globo.textContent = texto;
    globo.classList.remove('globo-de-ayuda--abajo', 'globo-de-ayuda--derecha');
    globo.style.left = '0px';
    globo.style.top = '0px';
    globo.classList.add('globo-de-ayuda--visible');

    const caja = elemento.getBoundingClientRect();
    const propio = globo.getBoundingClientRect();
    // `data-globo-lado="derecha"`: al costado y centrado en alto (barra lateral contraída).
    if (
      contenedor === this.documento.body &&
      elemento.getAttribute('data-globo-lado') === 'derecha'
    ) {
      const medio = caja.top + caja.height / 2;
      const arriba = Math.max(SEPARACION_PX, medio - propio.height / 2);
      globo.classList.add('globo-de-ayuda--derecha');
      globo.style.left = `${Math.round(caja.right + SEPARACION_PX + window.scrollX)}px`;
      globo.style.top = `${Math.round(arriba + window.scrollY)}px`;
      globo.style.setProperty('--globo-flecha', `${Math.round(medio - arriba)}px`);
      return;
    }
    // Límites: la ventana, o el dialog si el globo vive adentro (fuera de él se recorta).
    const enDialogo = contenedor !== this.documento.body;
    const marco = enDialogo
      ? contenedor.getBoundingClientRect()
      : { left: 0, top: 0, right: this.documento.documentElement.clientWidth };
    let arriba = caja.top - propio.height - SEPARACION_PX;
    if (arriba < marco.top + SEPARACION_PX) {
      arriba = caja.bottom + SEPARACION_PX;
      globo.classList.add('globo-de-ayuda--abajo');
    }
    const centro = caja.left + caja.width / 2;
    const izquierda = Math.min(
      Math.max(marco.left + SEPARACION_PX, centro - propio.width / 2),
      marco.right - propio.width - SEPARACION_PX,
    );
    let desplazamientoX = window.scrollX;
    let desplazamientoY = window.scrollY;
    if (enDialogo) {
      desplazamientoX = contenedor.scrollLeft - marco.left - contenedor.clientLeft;
      desplazamientoY = contenedor.scrollTop - marco.top - contenedor.clientTop;
    }
    globo.style.left = `${Math.round(izquierda + desplazamientoX)}px`;
    globo.style.top = `${Math.round(arriba + desplazamientoY)}px`;
    globo.style.setProperty('--globo-flecha', `${Math.round(centro - izquierda)}px`);
  }

  private elGlobo(): HTMLElement {
    if (this.globo === null) {
      const globo = this.documento.createElement('div');
      globo.className = 'globo-de-ayuda';
      // El texto ya es el nombre accesible del elemento: el globo es sólo visual.
      globo.setAttribute('aria-hidden', 'true');
      this.documento.body.appendChild(globo);
      this.globo = globo;
    }
    return this.globo;
  }
}
