import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type * as Leaflet from 'leaflet';

import { cargarLeaflet } from '../../../../shared/components/mapa-de-ubicacion/cargar-leaflet';
import { Punto } from '../../models/distancia';

/** Una sede con coordenadas, tal como la dibuja el mapa. */
export interface SedeEnMapa extends Punto {
  readonly id: number;
  readonly nombre: string;
}

const URL_TESELAS = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATRIBUCION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** El mismo pin que `app-mapa-de-ubicacion`: SVG en línea porque la CSP bloquea `style`. */
const PIN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 32" aria-hidden="true" focusable="false">' +
  '<path class="mapa-de-ubicacion__pin-cuerpo" d="M12 1C6.5 1 2 5.4 2 10.9 2 18.2 12 31 12 31s10-12.8 10-20.1C22 5.4 17.5 1 12 1z"/>' +
  '<circle class="mapa-de-ubicacion__pin-centro" cx="12" cy="11" r="4"/>' +
  '</svg>';

/**
 * Las sedes del centro en un mapa, para que el paciente vea cuál le queda cerca (portal, Reservar).
 *
 * <p>Un pin por sede; tocarlo (o enfocarlo y Enter) emite {@link elegir}. La sede elegida lleva el
 * pin resaltado. Si el paciente compartió su ubicación, aparece como un punto y el encuadre lo
 * incluye. La ubicación del paciente nunca sale del navegador: este componente sólo la dibuja.
 *
 * <p>Como `app-mapa-de-ubicacion`, Leaflet se baja recién al mostrarse y la hoja viaja con el
 * componente (importa la de ese mapa, así comparten pin, controles y modo oscuro).
 */
@Component({
  selector: 'app-mapa-de-sedes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  templateUrl: './mapa-de-sedes.html',
  styleUrl: './mapa-de-sedes.css',
  host: { class: 'mapa-de-ubicacion mapa-de-sedes' },
})
export class MapaDeSedes {
  private readonly destroyRef = inject(DestroyRef);
  private readonly lienzo = viewChild.required<ElementRef<HTMLDivElement>>('lienzo');

  readonly sedes = input.required<readonly SedeEnMapa[]>();
  readonly elegida = input<number | null>(null);
  readonly paciente = input<Punto | null>(null);

  readonly elegir = output<number>();

  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');

  private L: typeof Leaflet | null = null;
  private mapa: Leaflet.Map | null = null;
  private capa: Leaflet.LayerGroup | null = null;
  private destruido = false;
  /** Qué se encuadró por última vez (sedes y si estaba el paciente). */
  private encuadrado = '';

  constructor() {
    afterNextRender(() => {
      this.iniciar().catch(() => undefined);
    });

    effect(() => {
      const sedes = this.sedes();
      const elegida = this.elegida();
      const paciente = this.paciente();
      untracked(() => this.dibujar(sedes, elegida, paciente));
    });

    this.destroyRef.onDestroy(() => {
      this.destruido = true;
      this.mapa?.remove();
      this.mapa = null;
    });
  }

  private async iniciar(): Promise<void> {
    try {
      const L = await cargarLeaflet();
      if (this.destruido) return;
      const mapa = L.map(this.lienzo().nativeElement, {
        zoomControl: true,
        attributionControl: true,
      });
      L.tileLayer(URL_TESELAS, { maxZoom: 19, attribution: ATRIBUCION }).addTo(mapa);
      this.capa = L.layerGroup().addTo(mapa);
      this.L = L;
      this.mapa = mapa;
    } catch {
      // Sin esto, un fallo después de la descarga deja "Cargando el mapa…" para siempre.
      this.estado.set('error');
      return;
    }
    this.estado.set('listo');
    this.dibujar(this.sedes(), this.elegida(), this.paciente(), true);
    this.mapa?.invalidateSize();
  }

  /**
   * Redibuja los pines. Reencuadra al cargar y cuando cambian las sedes o aparece la ubicación del
   * paciente; elegir una sede no mueve el mapa, para no desorientar a quien lo está mirando.
   */
  private dibujar(
    sedes: readonly SedeEnMapa[],
    elegida: number | null,
    paciente: Punto | null,
    forzar = false,
  ): void {
    const L = this.L;
    const mapa = this.mapa;
    const capa = this.capa;
    if (!L || !mapa || !capa) return;
    capa.clearLayers();
    for (const sede of sedes) {
      const esElegida = sede.id === elegida;
      const marcador = L.marker([sede.latitud, sede.longitud], {
        icon: L.divIcon({
          className: 'mapa-de-ubicacion__pin' + (esElegida ? ' mapa-de-sedes__pin--elegida' : ''),
          html: PIN_SVG,
          iconSize: esElegida ? [34, 44] : [28, 36],
          iconAnchor: esElegida ? [17, 44] : [14, 36],
          tooltipAnchor: [0, -32],
        }),
        keyboard: true,
        title: sede.nombre,
        alt: sede.nombre,
        zIndexOffset: esElegida ? 1000 : 0,
      });
      marcador.bindTooltip(sede.nombre, { direction: 'top' });
      marcador.on('click', () => this.elegir.emit(sede.id));
      marcador.addTo(capa);
    }
    if (paciente) {
      L.circleMarker([paciente.latitud, paciente.longitud], {
        radius: 7,
        className: 'mapa-de-sedes__paciente',
      })
        .bindTooltip('Estás acá', { direction: 'top' })
        .addTo(capa);
    }

    const clave = `${sedes.map((s) => s.id).join(',')}|${paciente ? 'p' : ''}`;
    if (!forzar && clave === this.encuadrado) return;
    this.encuadrado = clave;
    const puntos: [number, number][] = sedes.map((s) => [s.latitud, s.longitud]);
    if (paciente) puntos.push([paciente.latitud, paciente.longitud]);
    if (puntos.length === 1) {
      mapa.setView(puntos[0], 15);
    } else if (puntos.length > 1) {
      mapa.fitBounds(L.latLngBounds(puntos), { padding: [32, 32], maxZoom: 15 });
    }
  }
}
