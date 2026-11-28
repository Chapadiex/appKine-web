import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { TurnosService } from '../../../../api/generated/api/turnos.service';
import { PoliticaDeAgenda } from '../../../../api/generated/model/politica-de-agenda';
import { PERMISO_AGENDA_HORARIO } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { textoDeModoLectura } from '../../models/modo-lectura';
import { traducirErrorExcepcion } from '../../models/excepcion-errors';

/** Las tres decisiones posibles. El tope numerico solo cuenta con `HASTA`. */
type Modo = 'SIN_TOPE' | 'NINGUNO' | 'HASTA';

const TOPE_MAXIMO = 20;

/**
 * Cuantos sobreturnos admite la sede en un mismo horario (RQ-CAL-04).
 *
 * <p>Tres opciones y no un numero suelto: "sin tope" y "ninguno" son decisiones distintas, y un campo
 * vacio o un cero no las dicen. El servidor es quien aplica el tope al reservar; aca solo se elige.
 *
 * <p>Cambiarla pide `agenda:horario` sobre la sede entera: con ese permiso recortado a lo propio (un
 * profesional y su horario) se muestra en modo lectura, y el backend responde 403 igual.
 */
@Component({
  selector: 'app-politica-de-sobreturnos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta],
  templateUrl: './politica-de-sobreturnos.html',
  styleUrl: './politica-de-sobreturnos.css',
})
export class PoliticaDeSobreturnos implements OnInit {
  private readonly turnos = inject(TurnosService);
  private readonly tenant = inject(TenantContextStore);
  private readonly permisos = inject(PermissionsStore);
  private readonly avisos = inject(AvisosStore);

  protected readonly TOPE_MAXIMO = TOPE_MAXIMO;
  protected readonly textoModoLectura = textoDeModoLectura(PERMISO_AGENDA_HORARIO);

  protected readonly guardada = signal<PoliticaDeAgenda | null>(null);
  protected readonly modo = signal<Modo>('SIN_TOPE');
  protected readonly tope = signal(1);
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly error = signal('');
  protected readonly errorDeCarga = signal('');

  protected readonly puedeCambiar = computed(
    () =>
      this.permisos.cargados() &&
      this.permisos.tiene(PERMISO_AGENDA_HORARIO) &&
      !this.permisos.soloPropio(PERMISO_AGENDA_HORARIO),
  );
  protected readonly modoLectura = computed(() => this.permisos.cargados() && !this.puedeCambiar());

  /** Lo que se mandaria: ausente es sin tope, cero es ninguno. */
  private readonly elegido = computed<number | undefined>(() => {
    switch (this.modo()) {
      case 'SIN_TOPE':
        return undefined;
      case 'NINGUNO':
        return 0;
      case 'HASTA':
        return this.tope();
    }
  });

  protected readonly topeInvalido = computed(
    () =>
      this.modo() === 'HASTA' &&
      (!Number.isInteger(this.tope()) || this.tope() < 1 || this.tope() > TOPE_MAXIMO),
  );

  protected readonly hayCambios = computed(
    () => this.guardada() !== null && this.elegido() !== this.guardada()?.maxSobreturnosPorFranja,
  );

  /** Lo vigente, dicho en una frase: es el dato, y se ve tambien en modo lectura. */
  protected readonly resumen = computed(() => {
    const vigente = this.guardada()?.maxSobreturnosPorFranja;
    if (vigente === undefined || vigente === null) {
      return 'Hoy la sede no tiene tope: alcanza con el permiso y el motivo.';
    }
    if (vigente === 0) {
      return 'Hoy la sede no admite sobreturnos.';
    }
    return vigente === 1
      ? 'Hoy la sede admite 1 sobreturno por horario.'
      : `Hoy la sede admite hasta ${vigente} sobreturnos por horario.`;
  });

  ngOnInit(): void {
    this.cargar();
  }

  protected cargar(): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null) {
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    this.errorDeCarga.set('');
    this.turnos.verPoliticaDeAgenda({ consultorioId }).subscribe({
      next: (politica) => {
        this.cargando.set(false);
        this.mostrar(politica);
      },
      error: (error: unknown) => {
        this.cargando.set(false);
        this.errorDeCarga.set(traducirErrorExcepcion(error).mensaje);
      },
    });
  }

  protected cambiarTope(valor: string): void {
    this.tope.set(Number(valor));
  }

  protected guardar(evento: Event): void {
    evento.preventDefault();
    const consultorioId = this.tenant.consultorioId();
    const guardada = this.guardada();
    if (
      consultorioId === null ||
      guardada === null ||
      !this.puedeCambiar() ||
      this.guardando() ||
      this.topeInvalido() ||
      !this.hayCambios()
    ) {
      return;
    }
    this.guardando.set(true);
    this.error.set('');
    this.turnos
      .cambiarPoliticaDeAgenda({
        consultorioId,
        cambiarPoliticaDeAgenda: {
          maxSobreturnosPorFranja: this.elegido(),
          expectedVersion: guardada.version ?? 0,
        },
      })
      .subscribe({
        next: (politica) => {
          this.guardando.set(false);
          this.mostrar(politica);
          this.avisos.exito('Política de sobreturnos guardada', {
            descripcion: 'Vale para los sobreturnos nuevos; los que ya están dados no cambian.',
          });
        },
        error: (error: unknown) => {
          this.guardando.set(false);
          this.error.set(traducirErrorExcepcion(error).mensaje);
        },
      });
  }

  private mostrar(politica: PoliticaDeAgenda): void {
    this.guardada.set(politica);
    const tope = politica.maxSobreturnosPorFranja;
    if (tope === undefined || tope === null) {
      this.modo.set('SIN_TOPE');
    } else if (tope === 0) {
      this.modo.set('NINGUNO');
    } else {
      this.modo.set('HASTA');
      this.tope.set(tope);
    }
  }
}
