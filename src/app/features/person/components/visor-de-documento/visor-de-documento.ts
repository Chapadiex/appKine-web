import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { AdjuntosApi } from '../../services/adjuntos-api';

type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'error' }
  | { readonly tipo: 'listo'; readonly url: string; readonly mime: string };

/**
 * Muestra un documento de la persona en el panel lateral, sin salir de la pantalla (08/12/2026).
 *
 * <p>Lo baja con la descarga autorizada —que el backend audita— y lo muestra desde el navegador:
 * una foto como imagen y un PDF en un marco. Otros tipos sólo se descargan. El `objectURL` se
 * revoca al cambiar de documento y al cerrar, para no retener el archivo en memoria.
 *
 * <p>Las acciones propias de cada pantalla ("Cambiar documento") entran como contenido.
 */
@Component({
  selector: 'app-visor-de-documento',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, Icono, PanelLateral],
  styleUrl: './visor-de-documento.css',
  template: `
    <app-panel-lateral [titulo]="titulo()" ancho="amplio" (cerrar)="cerrar.emit()">
      <div class="visor__acciones">
        @if (url(); as enlace) {
          <a class="boton boton--secundario" [href]="enlace" [download]="nombre() || 'documento'">
            <app-icono nombre="descargar" />Descargar
          </a>
        }
        <ng-content />
        <button type="button" class="boton" (click)="cerrar.emit()">Cerrar</button>
      </div>
      @switch (estado().tipo) {
        @case ('cargando') {
          <p class="estado estado--cargando">Abriendo el documento…</p>
        }
        @case ('error') {
          <app-alerta tipo="error" titulo="No pudimos abrir el documento">
            <p>Probá de nuevo en un momento.</p>
          </app-alerta>
        }
        @default {
          @if (esImagen()) {
            <img class="visor__contenido" [src]="url()" [alt]="titulo()" />
          } @else if (pdf(); as recurso) {
            <iframe class="visor__contenido visor__pdf" [src]="recurso" [title]="titulo()"></iframe>
          } @else {
            <p>Este tipo de archivo no se puede mostrar acá. Descargalo para abrirlo.</p>
          }
        }
      }
    </app-panel-lateral>
  `,
})
export class VisorDeDocumento {
  private readonly api = inject(AdjuntosApi);
  private readonly sanitizer = inject(DomSanitizer);

  readonly personaId = input.required<number>();
  readonly adjuntoId = input.required<number>();
  readonly titulo = input.required<string>();
  /** Nombre con el que se guarda al descargar. */
  readonly nombre = input<string | undefined>(undefined);
  readonly cerrar = output<void>();

  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  protected readonly url = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' ? estado.url : null;
  });
  protected readonly esImagen = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' && estado.mime.startsWith('image/');
  });
  /** La URL la crea este componente con createObjectURL: no viene de afuera. */
  protected readonly pdf = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' && estado.mime === 'application/pdf'
      ? this.sanitizer.bypassSecurityTrustResourceUrl(estado.url)
      : null;
  });

  private pedido: Subscription | null = null;

  constructor() {
    effect(() => {
      const personaId = this.personaId();
      const adjuntoId = this.adjuntoId();
      untracked(() => this.abrir(personaId, adjuntoId));
    });
    inject(DestroyRef).onDestroy(() => {
      this.pedido?.unsubscribe();
      this.soltar();
    });
  }

  private abrir(personaId: number, adjuntoId: number): void {
    this.pedido?.unsubscribe();
    this.soltar();
    this.estado.set({ tipo: 'cargando' });
    this.pedido = this.api.descargar(personaId, adjuntoId).subscribe({
      next: (respuesta) => {
        const contenido = respuesta.body;
        this.estado.set(
          contenido === null
            ? { tipo: 'error' }
            : { tipo: 'listo', url: URL.createObjectURL(contenido), mime: contenido.type },
        );
      },
      error: () => this.estado.set({ tipo: 'error' }),
    });
  }

  private soltar(): void {
    const url = this.url();
    if (url !== null) {
      URL.revokeObjectURL(url);
    }
  }
}
