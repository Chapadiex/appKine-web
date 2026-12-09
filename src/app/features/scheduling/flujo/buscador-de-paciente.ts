import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';

import { PersonaResponse } from '../../../api/generated/model/persona-response';
import { PERMISO_PACIENTE_MANAGE } from '../../../core/models/permisos';
import {
  AltaDePaciente,
  PrecargaDeAlta,
} from '../../../shared/components/alta-de-paciente/alta-de-paciente';
import { PermisoDirective } from '../../../shared/directives/permiso.directive';
import { traducirErrorAgenda } from '../models/agenda-errors';
import { SchedulingApi } from '../services/scheduling-api';

const ESPERA_DE_BUSQUEDA_MS = 300;

/**
 * Buscar a quien se le da el turno, y darlo de alta sin salir del flujo (TURNO - Tecnico §7 y §8).
 *
 * <p>La busqueda es del servidor y por teclazo, y <b>`switchMap` cancela la anterior</b>: con el
 * `setTimeout` de las pantallas viejas, una respuesta lenta de "Per" podia pisar a la de "Perez".
 *
 * <p>El alta es la misma que la del padrón (`app-alta-de-paciente`, 08/12/2026): mismos campos, obra
 * social y rechazos. Antes había acá un formulario corto propio y la persona quedaba cargada distinto
 * según desde dónde se la diera de alta.
 */
@Component({
  selector: 'app-buscador-de-paciente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AltaDePaciente, PermisoDirective],
  styleUrl: './flujo.css',
  template: `
    @if (!creando()) {
      <div class="flujo">
        <div class="campo combo">
          <label for="flujo-paciente">Paciente <span aria-hidden="true">*</span></label>
          <input
            id="flujo-paciente"
            type="search"
            role="combobox"
            autocomplete="off"
            aria-autocomplete="list"
            aria-controls="flujo-paciente-opciones"
            [attr.aria-expanded]="desplegado()"
            [attr.aria-activedescendant]="idActivo()"
            placeholder="Nombre, apellido, DNI, teléfono o correo"
            (input)="buscar($any($event.target).value)"
            (focus)="abierto.set(true)"
            (blur)="abierto.set(false)"
            (keydown)="alTeclear($event)"
          />

          <!-- mousedown sin foco: el clic en una opcion no le saca el foco al campo ni cierra la lista. -->
          @if (desplegado()) {
            <div class="combo__panel" (mousedown)="$event.preventDefault()">
              @if (candidatos().length > 0) {
                <ul
                  id="flujo-paciente-opciones"
                  class="candidatos"
                  role="listbox"
                  aria-label="Pacientes encontrados"
                >
                  @for (candidata of candidatos(); track candidata.id; let i = $index) {
                    <li
                      [id]="'flujo-paciente-opcion-' + i"
                      class="candidato"
                      role="option"
                      [class.candidato--activo]="i === activo()"
                      [attr.aria-selected]="i === activo()"
                      tabindex="-1"
                      (click)="elegir(candidata)"
                      (keydown.enter)="elegir(candidata)"
                    >
                      <span class="candidato__nombre"
                        >{{ candidata.apellido }}, {{ candidata.nombre }}</span
                      >
                      <span class="candidato__datos">{{ datosDe(candidata) }}</span>
                    </li>
                  }
                </ul>
                @if (total() > candidatos().length) {
                  <p class="combo__nota">
                    Se muestran {{ candidatos().length }} de {{ total() }}. Seguí escribiendo para
                    acotar.
                  </p>
                }
              } @else {
                <p class="estado estado--vacio combo__nota">No encontramos pacientes.</p>
              }

              <p class="combo__pie" *akinePermiso="PERMISO_PACIENTE_MANAGE">
                <button type="button" class="boton boton--secundario" (click)="abrirAlta()">
                  Crear paciente
                </button>
              </p>
            </div>
          }
        </div>

        @if (errorDeBusqueda(); as error) {
          <p class="estado estado--error" role="alert">{{ error }}</p>
        }
      </div>
    } @else {
      <app-alta-de-paciente
        [precarga]="precarga()"
        motivo="Alta desde la reserva de un turno"
        [elegirExistente]="true"
        (creada)="elegir($event)"
        (existente)="usarExistente($event)"
        (cancelar)="creando.set(false)"
      />
    }
  `,
})
export class BuscadorDePaciente {
  private readonly api = inject(SchedulingApi);

  readonly elegida = output<PersonaResponse>();

  protected readonly PERMISO_PACIENTE_MANAGE = PERMISO_PACIENTE_MANAGE;

  protected readonly candidatos = signal<readonly PersonaResponse[]>([]);
  protected readonly total = signal(0);
  protected readonly busco = signal(false);
  /** El foco esta en el campo. La lista se despliega solo si ademas hay algo que mostrar. */
  protected readonly abierto = signal(false);
  /** La opcion marcada con las flechas, -1 ninguna. */
  protected readonly activo = signal(-1);
  protected readonly desplegado = computed(
    () => this.abierto() && (this.busco() || this.candidatos().length > 0),
  );
  protected readonly idActivo = computed(() =>
    this.desplegado() && this.activo() >= 0 ? `flujo-paciente-opcion-${this.activo()}` : null,
  );
  protected readonly errorDeBusqueda = signal<string | null>(null);

  protected readonly creando = signal(false);
  protected readonly precarga = signal<PrecargaDeAlta | null>(null);

  private readonly textos = new Subject<string>();
  /** Lo ultimo escrito: precarga el alta, para no volver a pedir lo que ya se tipeo. */
  private ultimoTexto = '';

  constructor() {
    this.textos
      .pipe(
        debounceTime(ESPERA_DE_BUSQUEDA_MS),
        distinctUntilChanged(),
        switchMap((texto) => {
          if (texto === '') {
            this.candidatos.set([]);
            this.total.set(0);
            this.busco.set(false);
            return of(null);
          }
          this.errorDeBusqueda.set(null);
          return this.api.buscarPersonas(texto).pipe(
            catchError((error: unknown) => {
              this.errorDeBusqueda.set(traducirErrorAgenda(error).mensaje);
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((pagina) => {
        if (pagina !== null) {
          const contenido = pagina.content ?? [];
          this.candidatos.set(contenido);
          this.total.set(pagina.totalElements ?? contenido.length);
          this.activo.set(-1);
          this.busco.set(true);
        }
      });
  }

  protected buscar(texto: string): void {
    this.ultimoTexto = texto.trim();
    this.abierto.set(true);
    this.textos.next(this.ultimoTexto);
  }

  /** Flechas, Enter y Escape, como cualquier combo (patron combobox de ARIA). */
  protected alTeclear(evento: KeyboardEvent): void {
    const cantidad = this.candidatos().length;
    switch (evento.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        evento.preventDefault();
        this.abierto.set(true);
        if (cantidad === 0) return;
        const paso = evento.key === 'ArrowDown' ? 1 : -1;
        this.activo.update((i) => (i + paso + cantidad) % cantidad);
        return;
      }
      case 'Enter': {
        const candidata = this.candidatos()[this.activo()];
        if (this.desplegado() && candidata) {
          evento.preventDefault();
          this.elegir(candidata);
        }
        return;
      }
      case 'Escape':
        // Cierra la lista y no el panel: el dialog modal escucha el mismo Escape.
        if (this.desplegado()) {
          evento.preventDefault();
          evento.stopPropagation();
          this.abierto.set(false);
        }
        return;
    }
  }

  protected elegir(persona: PersonaResponse): void {
    this.abierto.set(false);
    this.elegida.emit(persona);
  }

  protected datosDe(persona: PersonaResponse): string {
    const documento = persona.numeroDocumento
      ? `${persona.tipoDocumento ?? 'DNI'} ${persona.numeroDocumento}`
      : 'Sin documento';
    return [documento, persona.telefono, persona.email].filter(Boolean).join(' · ');
  }

  /** Lo tipeado en el buscador precarga el alta: un número es el documento; si no, apellido y nombre. */
  protected abrirAlta(): void {
    const texto = this.ultimoTexto;
    if (/^\d+$/.test(texto)) {
      this.precarga.set({ numeroDocumento: texto });
    } else if (texto !== '') {
      const [apellido, ...nombre] = texto.split(/\s+/);
      this.precarga.set({ apellido, nombre: nombre.join(' ') });
    } else {
      this.precarga.set(null);
    }
    this.creando.set(true);
  }

  /** Una persona ya registrada: si todavía no es paciente, se le activa el perfil para el turno. */
  protected usarExistente(persona: PersonaResponse): void {
    if (persona.esPaciente) {
      this.elegida.emit(persona);
      return;
    }
    this.api.activarPerfilDePaciente(persona.id ?? 0).subscribe({
      next: (activada) => this.elegida.emit(activada),
      error: (error: unknown) => {
        this.creando.set(false);
        this.errorDeBusqueda.set(traducirErrorAgenda(error).mensaje);
      },
    });
  }
}
