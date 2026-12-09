import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  TemplateRef,
  ViewEncapsulation,
  computed,
  input,
} from '@angular/core';

import { Pestana, Pestanas } from '../pestanas/pestanas';

/** Una marca de estado al lado del titulo. El tono elige el color, no el texto. */
export interface MarcaDeFicha {
  readonly texto: string;

  readonly tono: 'activa' | 'revocada' | 'neutra';
}

/** Todo lo que la banda dibuja. Lo arma quien sabe de dominio; la banda no decide nada. */
export interface ModeloDeCabeceraDeFicha {
  readonly titulo: string;

  /** Con ruta, el titulo es un enlace a la ficha; sin ella, texto (o el `h1`, ver abajo). */
  readonly rutaTitulo: string | null;

  /** Datos cortos al lado del titulo: el documento, por ejemplo. */
  readonly datos: readonly string[];

  readonly marcas: readonly MarcaDeFicha[];

  readonly pestanas: readonly Pestana[];

  /** Pantallas de la pestaña actual cuando agrupa varias (05/12/2026). */
  readonly subpestanas?: readonly Pestana[];

  readonly etiquetaPestanas: string;
}

/**
 * Cabecera de una ficha en dos filas (08/11/2026). Arriba la identificacion: el nombre, con el
 * perfil ("Paciente") y el "?", y debajo el documento y el estado. Abajo la navegacion: las
 * pestanas de las pantallas hermanas a la izquierda y las acciones a la derecha. Es identica en la
 * ficha y en cada pestana, asi que nada cambia de lugar al navegar.
 *
 * <p>Antes vivia como `app-cabecera-de-persona` en cuatro copias (person, billing, activity y
 * clinical) porque las features no pueden importarse entre si (ADR-0004). La parte de dominio
 * -que pestanas ve quien, como se escribe el documento- subio a `core/models/cabecera-de-persona`;
 * aca queda solo el dibujo, que no sabe que es una persona.
 *
 * <p><b>La ficha y sus hermanas.</b> A la vista arriba va siempre la persona. En la ficha el `h1`
 * es su nombre; en una hermana (`titulo`: "Coberturas") el `h1` es el de la seccion, oculto a
 * la vista: lo lee el lector de pantalla y la seccion se ve en la pestana marcada. La ruta de navegacion ("Padrón / Perez, Ana / Coberturas")
 * vive en la barra superior (UX-13) y la publica `cabeceraDePersona`.
 *
 * <p><b>Dos ranuras.</b> `ayuda` va pegada al titulo (el "?"); `acciones`, a la derecha. Llegan
 * como plantillas porque la banda no vive en la pantalla: la dibuja el layout raiz, fija entre
 * pestanas (09/12/2026), y cada pantalla le presta lo suyo con `app-cabecera-de-ficha`.
 *
 * <p>`ViewEncapsulation.None` para que los estilos alcancen a lo proyectado; las clases llevan el
 * prefijo `cabecera-ficha` y no chocan con nada.
 */
@Component({
  selector: 'app-cabecera-de-ficha-vista',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, Pestanas],
  templateUrl: './cabecera-de-ficha-vista.html',
  styleUrl: './cabecera-de-ficha-vista.css',
  encapsulation: ViewEncapsulation.None,
  host: { class: 'cabecera-ficha' },
})
export class CabeceraDeFichaVista {
  readonly modelo = input.required<ModeloDeCabeceraDeFicha>();

  /** El titulo de la seccion en una pantalla hermana. Sin el, el titulo es el de la ficha. */
  readonly titulo = input<string | null>(null);

  /** El "?" de la pantalla, al lado del nombre. */
  readonly ayuda = input<TemplateRef<unknown> | null>(null);

  /** Las acciones de la pantalla, a la derecha. */
  readonly acciones = input<TemplateRef<unknown> | null>(null);

  /** El tipo de persona ("Paciente"), al lado del nombre. */
  protected readonly perfiles = computed(() =>
    this.modelo().marcas.filter((marca) => marca.tono === 'neutra'),
  );

  /** El estado ("Activa", "De baja"), en la linea del documento. */
  protected readonly estados = computed(() =>
    this.modelo().marcas.filter((marca) => marca.tono !== 'neutra'),
  );
}
