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
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, forkJoin, of } from 'rxjs';

import { PlataformaService } from '../../../../../api/generated';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { mensajeDeError } from '../../../../../core/models/mensaje-de-error';
import { BloqueDeResumen } from '../bloque-de-resumen';
import { AtajoDelBloque, LecturaDelBloque, SeccionDelPanel } from '../resumen-de-centro.model';
import { contenidoDeOrganizacion, hayInvitacionesPendientes } from './frases-de-organizacion';

/** Devuelve `null` si esa lectura falla: es secundaria y su frase simplemente no va. */
function opcional<T>(lectura: Observable<T>): Observable<T | null> {
  return lectura.pipe(catchError(() => of(null)));
}

/**
 * Bloque "Organización" del acordeón de un centro: razón social, CUIT, invitaciones sin aceptar,
 * administradores, sedes y ARCA. Solo lectura. Si falla la lectura de los datos, el bloque muestra
 * el error; si falla alguna de las demás, se omite esa frase.
 */
@Component({
  selector: 'app-resumen-organizacion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BloqueDeResumen],
  template: `
    <app-bloque-de-resumen
      titulo="Organización"
      [idDelBloque]="idDelBloque()"
      [lectura]="lectura()"
      [atajo]="atajo()"
      (irA)="irA.emit($event)"
      (reintentar)="leer()"
    />
  `,
})
export class ResumenOrganizacion {
  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();

  private readonly plataforma = inject(PlataformaService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly lectura = signal<LecturaDelBloque>({ tipo: 'cargando' });
  private readonly conInvitaciones = signal(false);
  protected readonly atajo = computed<AtajoDelBloque>(() =>
    this.conInvitaciones()
      ? { texto: 'Admins', seccion: 'administradores', etiqueta: 'Ver administradores' }
      : { texto: 'Datos', seccion: 'datos', etiqueta: 'Ver datos y sedes' },
  );

  /** Lectura en curso: una nueva (otro centro o Reintentar) cancela la anterior. */
  private lecturaEnCurso = 0;

  constructor() {
    effect(() => {
      const orgId = this.centro().id;
      if (orgId != null) this.leer(orgId);
    });
  }

  protected leer(orgId = this.centro().id): void {
    if (orgId == null) return;
    const numero = ++this.lecturaEnCurso;
    this.lectura.set({ tipo: 'cargando' });
    forkJoin({
      datos: this.plataforma.getDatosDeCentroEnPlataforma({ orgId }),
      administradores: opcional(this.plataforma.listAdministradoresDeCentroEnPlataforma({ orgId })),
      invitaciones: opcional(
        this.plataforma.listInvitacionesDeAdministradorEnPlataforma({ orgId }),
      ),
      sedes: opcional(this.plataforma.listSedesDeCentroEnPlataforma({ orgId })),
      arca: opcional(this.plataforma.getArcaEnPlataforma({ orgId })),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          if (numero !== this.lecturaEnCurso) return;
          this.conInvitaciones.set(hayInvitacionesPendientes(r.invitaciones));
          this.lectura.set({
            tipo: 'listo',
            contenido: contenidoDeOrganizacion({
              ...r,
              nombreDelCentro: this.centro().name,
            }),
          });
        },
        error: (error: unknown) => {
          if (numero !== this.lecturaEnCurso) return;
          this.lectura.set({ tipo: 'error', mensaje: mensajeDeError(error) });
        },
      });
  }
}
