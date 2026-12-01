import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable, firstValueFrom } from 'rxjs';

import { PortalDelPacienteAccesoService } from '../../../../api/generated/api/portal-del-paciente-acceso.service';
import { AccesoAlPortalResponse } from '../../../../api/generated/model/acceso-al-portal-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Icono } from '../../../../shared/components/icono/icono';

const MOTIVOS: Record<string, string> = {
  PORTAL_APAGADO: 'El portal del centro está apagado (Organización → Portal del paciente).',
  SIN_PERFIL: 'Todavía no es paciente del centro.',
  SIN_EMAIL: 'Sin correo: cargalo para poder invitarla.',
  SIN_DOCUMENTO: 'Sin documento: cargalo, se lo pedimos al aceptar.',
  YA_ES_COLABORADOR: 'Ese correo ya tiene acceso a este centro.',
  INVITACION_PENDIENTE: 'Ya hay una invitación pendiente para ese correo.',
};

/** El bloque "Portal" de la ficha: si la persona tiene acceso, y para invitarla o quitárselo. */
@Component({
  selector: 'app-acceso-al-portal',
  imports: [Icono, FormsModule],
  templateUrl: './acceso-al-portal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccesoAlPortal implements OnInit {
  private readonly api = inject(PortalDelPacienteAccesoService);
  private readonly avisos = inject(AvisosStore);

  readonly personaId = input.required<number>();

  protected readonly acceso = signal<AccesoAlPortalResponse | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly revocando = signal(false);
  protected motivo = '';

  protected readonly motivoSinInvitar = computed(() => {
    const m = this.acceso()?.motivoSinInvitar;
    return m ? (MOTIVOS[m] ?? null) : null;
  });
  protected readonly fecha = (instante: string | undefined) =>
    instante ? new Date(instante).toLocaleDateString('es-AR') : '';

  ngOnInit(): void {
    this.ejecutar(() => this.api.getAccesoAlPortal({ personaId: this.personaId() }), null);
  }

  protected invitar(): void {
    this.ejecutar(
      () => this.api.invitarAlPortal({ personaId: this.personaId() }),
      'Invitación enviada',
    );
  }

  protected reenviar(): void {
    this.ejecutar(
      () => this.api.reenviarInvitacionAlPortal({ personaId: this.personaId() }),
      'Invitación reenviada',
    );
  }

  protected revocar(): void {
    const motivo = this.motivo.trim();
    if (motivo === '') return;
    this.ejecutar(
      () =>
        this.api.revocarAccesoAlPortal({
          personaId: this.personaId(),
          revocarAccesoAlPortalRequest: { motivo },
        }),
      'Acceso quitado',
    ).then(() => {
      this.revocando.set(false);
      this.motivo = '';
    });
  }

  private async ejecutar(
    llamada: () => Observable<AccesoAlPortalResponse>,
    exito: string | null,
  ): Promise<void> {
    this.ocupado.set(true);
    try {
      this.acceso.set(await firstValueFrom(llamada()));
      if (exito) this.avisos.exito(exito);
    } catch (error) {
      this.avisos.error('Portal del paciente', {
        descripcion:
          error instanceof AkineHttpError ? error.mensaje : 'No pudimos completar la acción.',
      });
    } finally {
      this.ocupado.set(false);
    }
  }
}
