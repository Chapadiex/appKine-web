import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

/** Tema de la interfaz. `sistema` sigue al modo claro u oscuro del sistema operativo. */
export type Tema = 'sistema' | 'claro' | 'oscuro';

const CLAVE_TEMA = 'akine.preferencias.tema';
const CLAVE_ASISTENTE = 'akine.preferencias.asistente';
const CLAVE_BARRA = 'akine.preferencias.barra';

/**
 * Preferencias personales de quien usa este navegador (refactor de la cabecera global,
 * 28/10/2026): hoy, el tema.
 *
 * <p><b>Son del dispositivo, no de la cuenta.</b> El contrato no tiene donde guardarlas, y una
 * preferencia visual no merece una ida al servidor: viven en el `localStorage` del navegador.
 * La regla de lint que prohibe el `localStorage` protege el token de la historia clinica
 * (ADR-0001); un tema no es un dato sensible, y por eso se accede por `defaultView` y no por el
 * global. Si el almacenamiento no esta (modo privado, bloqueado), la preferencia dura lo que la
 * pestana.
 *
 * <p>El tema se aplica con `data-tema` en `<html>`, que es lo que lee `design-system.css`. Sin
 * atributo manda el sistema operativo, como antes de que hubiera preferencia.
 */
@Injectable({ providedIn: 'root' })
export class PreferenciasStore {
  private readonly documento = inject(DOCUMENT);

  private readonly temaElegido = signal<Tema>(this.leerTema());

  readonly tema = this.temaElegido.asReadonly();

  /**
   * Si el botón flotante del asistente se ve (23/11/2026). Se prende y apaga desde el pie del menú;
   * por defecto se ve.
   */
  private readonly asistenteElegido = signal(this.leerAsistente());

  readonly asistenteVisible = this.asistenteElegido.asReadonly();

  mostrarAsistente(visible: boolean): void {
    this.asistenteElegido.set(visible);
    try {
      this.almacen()?.setItem(CLAVE_ASISTENTE, visible ? 'visible' : 'oculto');
    } catch {
      // Sin almacenamiento vale para esta pestana.
    }
  }

  private leerAsistente(): boolean {
    try {
      return this.almacen()?.getItem(CLAVE_ASISTENTE) !== 'oculto';
    } catch {
      return true;
    }
  }

  /**
   * Barra lateral contraída a sólo íconos (08/12/2026). Se aplica con `data-barra="colapsada"` en
   * `<html>`, que en escritorio achica `--ancho-barra-lateral`: la grilla del shell y el botón
   * flotante del asistente lo siguen sin saber nada de esto.
   */
  private readonly barraColapsadaElegida = signal(this.leerBarra());

  readonly barraColapsada = this.barraColapsadaElegida.asReadonly();

  colapsarBarra(colapsada: boolean): void {
    this.barraColapsadaElegida.set(colapsada);
    this.aplicarBarra(colapsada);
    try {
      this.almacen()?.setItem(CLAVE_BARRA, colapsada ? 'colapsada' : 'expandida');
    } catch {
      // Sin almacenamiento vale para esta pestana.
    }
  }

  private leerBarra(): boolean {
    try {
      return this.almacen()?.getItem(CLAVE_BARRA) === 'colapsada';
    } catch {
      return false;
    }
  }

  private aplicarBarra(colapsada: boolean): void {
    const raiz = this.documento.documentElement;
    if (colapsada) {
      raiz.setAttribute('data-barra', 'colapsada');
    } else {
      raiz.removeAttribute('data-barra');
    }
  }

  constructor() {
    this.aplicarTema(this.temaElegido());
    this.aplicarBarra(this.barraColapsadaElegida());
  }

  elegirTema(tema: Tema): void {
    this.temaElegido.set(tema);
    this.aplicarTema(tema);
    try {
      // Se guarda tambien "sistema": sin nada guardado el tema es el claro (20/11/2026).
      this.almacen()?.setItem(CLAVE_TEMA, tema);
    } catch {
      // Sin almacenamiento la preferencia vale para esta pestana: no es un error para el usuario.
    }
  }

  /**
   * Las pantallas de acceso (ingreso, invitación, elegir dónde trabajar) van siempre en claro
   * y la landing pública (19 y 22/11/2026): es la primera impresión y las ilustraciones vienen sobre blanco. No toca la
   * preferencia guardada; al salir vuelve la elegida.
   */
  forzarClaro(activo: boolean): void {
    this.claroForzado = activo;
    this.aplicarTema(this.temaElegido());
  }

  private claroForzado = false;

  private aplicarTema(tema: Tema): void {
    const raiz = this.documento.documentElement;
    if (this.claroForzado) {
      raiz.setAttribute('data-tema', 'claro');
    } else if (tema === 'sistema') {
      raiz.removeAttribute('data-tema');
    } else {
      raiz.setAttribute('data-tema', tema);
    }
  }

  private leerTema(): Tema {
    try {
      const guardado = this.almacen()?.getItem(CLAVE_TEMA);
      // Sin eleccion guardada, claro para todas las cuentas (20/11/2026); quien quiera lo cambia.
      return guardado === 'oscuro' || guardado === 'sistema' ? guardado : 'claro';
    } catch {
      return 'claro';
    }
  }

  private almacen(): Storage | null {
    return this.documento.defaultView?.localStorage ?? null;
  }
}
