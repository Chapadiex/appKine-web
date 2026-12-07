import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';

import {
  ConsultorioResponse,
  InvitacionResponse,
  MembershipResponse,
  OrganizationResponse,
  PlataformaService,
} from '../../../../api/generated';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Icono } from '../../../../shared/components/icono/icono';
import { ZONAS } from '../../pages/alta-de-centro/alta-de-centro-page';

/**
 * Pestaña "Datos" del panel de Gestionar (06/12/2026): la plataforma corrige los datos del
 * centro, maneja sus administradores y corrige nombre y zona de sus sedes. Decisión del usuario
 * del 06/12/2026, que revierte para la plataforma lo que DP-43 (U-15) le negaba.
 */
@Component({
  selector: 'app-datos-de-centro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Alerta, Icono],
  templateUrl: './datos-de-centro.html',
  styleUrl: './datos-de-centro.css',
})
export class DatosDeCentro {
  readonly orgId = input.required<number | undefined>();
  /** Qué pestaña del panel muestra: datos, administradores o sedes. */
  readonly parte = input<'datos' | 'administradores' | 'sedes'>('datos');
  /** El nombre nuevo, para que el panel actualice su cabecera y el listado. */
  readonly renombrado = output<string>();

  private readonly plataforma = inject(PlataformaService);
  private readonly avisos = inject(AvisosStore);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly zonas = ZONAS;
  protected readonly cargando = signal(true);
  protected readonly errorDeLectura = signal<string | null>(null);
  protected readonly datos = signal<OrganizationResponse | null>(null);
  protected readonly sedes = signal<readonly ConsultorioResponse[]>([]);
  protected readonly administradores = signal<readonly MembershipResponse[]>([]);
  protected readonly invitaciones = signal<readonly InvitacionResponse[]>([]);

  protected readonly guardandoDatos = signal(false);
  protected readonly errorDeDatos = signal<string | null>(null);
  protected readonly formDatos = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(160)],
    }),
    legalName: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
    taxId: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(32)] }),
    fiscalAddressLine: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(200)],
    }),
    timezone: new FormControl('', { nonNullable: true }),
  });

  // Administradores
  protected readonly invitando = signal(false);
  protected readonly errorDeAdministradores = signal<string | null>(null);
  protected readonly correoNuevo = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.email],
  });
  /** Invitación cuyo correo se está corrigiendo, o cancelando (con su motivo). */
  protected readonly corrigiendo = signal<number | null>(null);
  protected readonly correoCorregido = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.email],
  });
  protected readonly cancelando = signal<number | null>(null);
  protected readonly motivoDeCancelacion = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(280)],
  });

  // Sedes
  protected readonly editandoSede = signal<number | null>(null);
  protected readonly errorDeSede = signal<string | null>(null);
  protected readonly formSede = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(160)],
    }),
    timezone: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      const orgId = this.orgId();
      if (orgId != null) this.leer(orgId);
    });
  }

  protected leer(orgId = this.orgId()): void {
    if (orgId == null) return;
    this.cargando.set(true);
    this.errorDeLectura.set(null);
    forkJoin({
      datos: this.plataforma.getDatosDeCentroEnPlataforma({ orgId }),
      sedes: this.plataforma.listSedesDeCentroEnPlataforma({ orgId }),
      administradores: this.plataforma.listAdministradoresDeCentroEnPlataforma({ orgId }),
      invitaciones: this.plataforma.listInvitacionesDeAdministradorEnPlataforma({ orgId }),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.ponerDatos(r.datos);
          this.sedes.set(r.sedes);
          this.administradores.set(r.administradores);
          this.invitaciones.set(r.invitaciones);
          this.cargando.set(false);
        },
        error: (error: unknown) => {
          this.errorDeLectura.set(mensajeDe(error));
          this.cargando.set(false);
        },
      });
  }

  private ponerDatos(datos: OrganizationResponse): void {
    this.datos.set(datos);
    this.formDatos.reset({
      name: datos.name ?? '',
      legalName: datos.legalName ?? '',
      taxId: datos.taxId ?? '',
      fiscalAddressLine: datos.fiscalAddressLine ?? '',
      timezone: datos.timezone ?? '',
    });
  }

  protected guardarDatos(): void {
    const orgId = this.orgId();
    const actual = this.datos();
    if (orgId == null || !actual || this.formDatos.invalid || this.guardandoDatos()) {
      this.formDatos.markAllAsTouched();
      return;
    }
    const v = this.formDatos.getRawValue();
    this.guardandoDatos.set(true);
    this.errorDeDatos.set(null);
    this.plataforma
      .editarDatosDeCentroEnPlataforma({
        orgId,
        updateOrganizationRequest: {
          name: v.name.trim(),
          legalName: v.legalName.trim(),
          taxId: v.taxId.trim(),
          fiscalAddressLine: v.fiscalAddressLine.trim(),
          timezone: v.timezone,
          version: actual.version ?? 0,
        },
      })
      .subscribe({
        next: (datos) => {
          this.guardandoDatos.set(false);
          const cambioDeNombre = datos.name !== actual.name;
          this.ponerDatos(datos);
          this.avisos.exito('Datos de la organización guardados.');
          if (cambioDeNombre && datos.name) this.renombrado.emit(datos.name);
        },
        error: (error: unknown) => {
          this.guardandoDatos.set(false);
          this.errorDeDatos.set(mensajeDe(error));
          if (esVersionVieja(error)) this.leer();
        },
      });
  }

  // ---------------------------------------------------------------------------------------------
  // Administradores

  protected invitar(): void {
    const orgId = this.orgId();
    if (orgId == null || this.correoNuevo.invalid || this.invitando()) {
      this.correoNuevo.markAsTouched();
      return;
    }
    this.invitando.set(true);
    this.errorDeAdministradores.set(null);
    this.plataforma
      .invitarAdministradorEnPlataforma({
        orgId,
        correoDeInvitacionRequest: { email: this.correoNuevo.value.trim() },
      })
      .subscribe({
        next: (invitacion) => {
          this.invitando.set(false);
          this.correoNuevo.reset('');
          this.invitaciones.update((lista) => [invitacion, ...lista]);
          this.avisos.exito(`Invitación enviada a ${invitacion.email}.`);
        },
        error: (error: unknown) => {
          this.invitando.set(false);
          this.errorDeAdministradores.set(mensajeDe(error));
        },
      });
  }

  protected reenviar(invitacion: InvitacionResponse): void {
    const orgId = this.orgId();
    if (orgId == null || invitacion.id == null) return;
    this.errorDeAdministradores.set(null);
    this.plataforma
      .reenviarInvitacionDeAdministradorEnPlataforma({ orgId, invitacionId: invitacion.id })
      .subscribe({
        next: (nueva) => {
          this.reemplazarInvitacion(invitacion.id!, nueva);
          this.avisos.exito(`Invitación reenviada a ${nueva.email}.`);
        },
        error: (error: unknown) => this.errorDeAdministradores.set(mensajeDe(error)),
      });
  }

  protected empezarCorreccion(invitacion: InvitacionResponse): void {
    this.cancelando.set(null);
    this.corrigiendo.set(invitacion.id ?? null);
    this.correoCorregido.reset(invitacion.email ?? '');
  }

  protected corregirCorreo(invitacion: InvitacionResponse): void {
    const orgId = this.orgId();
    if (orgId == null || invitacion.id == null || this.correoCorregido.invalid) {
      this.correoCorregido.markAsTouched();
      return;
    }
    this.errorDeAdministradores.set(null);
    this.plataforma
      .cambiarCorreoDeInvitacionDeAdministradorEnPlataforma({
        orgId,
        invitacionId: invitacion.id,
        correoDeInvitacionRequest: { email: this.correoCorregido.value.trim() },
      })
      .subscribe({
        next: (nueva) => {
          this.corrigiendo.set(null);
          this.reemplazarInvitacion(invitacion.id!, nueva);
          this.avisos.exito(`Invitación enviada a ${nueva.email}. La anterior ya no sirve.`);
        },
        error: (error: unknown) => this.errorDeAdministradores.set(mensajeDe(error)),
      });
  }

  protected empezarCancelacion(invitacion: InvitacionResponse): void {
    this.corrigiendo.set(null);
    this.cancelando.set(invitacion.id ?? null);
    this.motivoDeCancelacion.reset('');
  }

  protected cancelar(invitacion: InvitacionResponse): void {
    const orgId = this.orgId();
    if (orgId == null || invitacion.id == null || this.motivoDeCancelacion.invalid) {
      this.motivoDeCancelacion.markAsTouched();
      return;
    }
    this.errorDeAdministradores.set(null);
    this.plataforma
      .cancelarInvitacionDeAdministradorEnPlataforma({
        orgId,
        invitacionId: invitacion.id,
        cancelInvitacionRequest: { reason: this.motivoDeCancelacion.value.trim() },
      })
      .subscribe({
        next: () => {
          this.cancelando.set(null);
          this.invitaciones.update((lista) => lista.filter((i) => i.id !== invitacion.id));
          this.avisos.exito('Invitación cancelada.');
        },
        error: (error: unknown) => this.errorDeAdministradores.set(mensajeDe(error)),
      });
  }

  private reemplazarInvitacion(idViejo: number, nueva: InvitacionResponse): void {
    this.invitaciones.update((lista) => lista.map((i) => (i.id === idViejo ? nueva : i)));
  }

  protected vence(invitacion: InvitacionResponse): string {
    if (invitacion.vencida) return 'Enlace vencido';
    if (!invitacion.expiraEn) return '';
    return `Vence el ${new Date(invitacion.expiraEn).toLocaleDateString('es-AR')}`;
  }

  // ---------------------------------------------------------------------------------------------
  // Sedes

  protected editarSede(sede: ConsultorioResponse): void {
    this.errorDeSede.set(null);
    this.editandoSede.set(sede.id ?? null);
    this.formSede.reset({ name: sede.name ?? '', timezone: sede.timezone ?? '' });
  }

  protected guardarSede(sede: ConsultorioResponse): void {
    const orgId = this.orgId();
    if (orgId == null || sede.id == null || this.formSede.invalid) {
      this.formSede.markAllAsTouched();
      return;
    }
    const v = this.formSede.getRawValue();
    this.plataforma
      .editarSedeDeCentroEnPlataforma({
        orgId,
        consultorioId: sede.id,
        edicionDeSedeDesdePlataformaRequest: {
          name: v.name.trim(),
          timezone: v.timezone,
          version: sede.version ?? 0,
        },
      })
      .subscribe({
        next: (guardada) => {
          this.editandoSede.set(null);
          this.sedes.update((lista) => lista.map((s) => (s.id === guardada.id ? guardada : s)));
          this.avisos.exito('Sede guardada.');
        },
        error: (error: unknown) => {
          this.errorDeSede.set(mensajeDe(error));
          if (esVersionVieja(error)) this.leer();
        },
      });
  }

  protected etiquetaDeZona(valor: string | undefined): string {
    return this.zonas.find((z) => z.valor === valor)?.etiqueta ?? valor ?? '—';
  }
}

function esVersionVieja(error: unknown): boolean {
  return error instanceof AkineHttpError && error.problemType === 'concurrent-modification';
}

function mensajeDe(error: unknown): string {
  if (!(error instanceof AkineHttpError)) return 'No pudimos completar la operación.';
  if (error.esDeRed) return 'No se pudo contactar al servidor. Revisá tu conexión.';
  if (esVersionVieja(error)) {
    return 'Otro cambio llegó mientras editabas. No se guardó nada: volvimos a leer los datos.';
  }
  return error.detalle ?? error.mensaje;
}
