import { ChangeDetectionStrategy, Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { PortalDelPacienteConfiguracionService } from '../../../../api/generated/api/portal-del-paciente-configuracion.service';
import { ConfiguracionDelPortalResponse } from '../../../../api/generated/model/configuracion-del-portal-response';
import { InvitacionEnBloqueResponse } from '../../../../api/generated/model/invitacion-en-bloque-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import {
  ETIQUETA_PESTANAS_DE_ORGANIZACION,
  pestanasDeOrganizacion,
} from '../../../../core/models/pestanas-de-organizacion';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';

interface Formulario {
  habilitado: boolean;
  invitarAlActivar: boolean;
  anticipacionMinimaHoras: number;
  cancelacionHastaHoras: number;
  maxTurnosFuturos: number;
  diasHaciaAdelante: number;
  ofertasReservables: Set<number>;
}

/**
 * Organización → Portal del paciente: prenderlo, sus reglas, qué servicios se reservan y la
 * invitación en bloque de los pacientes que ya existen (diseño §6.4).
 */
@Component({
  selector: 'app-portal-page',
  imports: [CabeceraDePagina, Pestanas, Ayuda, Alerta, FormsModule],
  templateUrl: './portal-page.html',
  styleUrls: ['../../organization.css', './portal-page.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortalPage implements OnDestroy {
  private readonly api = inject(PortalDelPacienteConfiguracionService);
  private readonly tenant = inject(TenantContextStore);
  private readonly avisos = inject(AvisosStore);

  protected readonly pestanasDeOrganizacion = pestanasDeOrganizacion(inject(PermissionsStore));
  protected readonly etiquetaDePestanasDeOrganizacion = ETIQUETA_PESTANAS_DE_ORGANIZACION;

  protected readonly config = signal<ConfiguracionDelPortalResponse | null>(null);
  protected readonly form = signal<Formulario | null>(null);
  protected readonly enBloque = signal<InvitacionEnBloqueResponse | null>(null);
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly invitando = signal(false);
  protected readonly error = signal<string | null>(null);

  private sondeo: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.cargar();
  }

  ngOnDestroy(): void {
    this.dejarDeSondear();
  }

  private get orgId(): number | null {
    return this.tenant.organizationId() ?? null;
  }

  protected async cargar(): Promise<void> {
    const orgId = this.orgId;
    if (orgId === null) return;
    this.cargando.set(true);
    this.error.set(null);
    try {
      const config = await firstValueFrom(this.api.getConfiguracionDelPortal({ orgId }));
      this.aplicar(config);
      await this.leerEnBloque();
    } catch (error) {
      this.error.set(
        error instanceof AkineHttpError ? error.mensaje : 'No pudimos leer la configuración.',
      );
    } finally {
      this.cargando.set(false);
    }
  }

  protected cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]): void {
    const actual = this.form();
    if (actual) this.form.set({ ...actual, [campo]: valor });
  }

  protected alternarOferta(ofertaId: number, marcada: boolean): void {
    const actual = this.form();
    if (!actual) return;
    const ofertas = new Set(actual.ofertasReservables);
    if (marcada) ofertas.add(ofertaId);
    else ofertas.delete(ofertaId);
    this.form.set({ ...actual, ofertasReservables: ofertas });
  }

  protected async guardar(): Promise<void> {
    const orgId = this.orgId;
    const f = this.form();
    const config = this.config();
    if (orgId === null || !f || !config || this.guardando()) return;
    this.guardando.set(true);
    try {
      const guardada = await firstValueFrom(
        this.api.updateConfiguracionDelPortal({
          orgId,
          updateConfiguracionDelPortalRequest: {
            habilitado: f.habilitado,
            invitarAlActivar: f.invitarAlActivar,
            anticipacionMinimaHoras: f.anticipacionMinimaHoras,
            cancelacionHastaHoras: f.cancelacionHastaHoras,
            maxTurnosFuturos: f.maxTurnosFuturos,
            diasHaciaAdelante: f.diasHaciaAdelante,
            ofertasReservables: [...f.ofertasReservables],
            version: config.version ?? 0,
          },
        }),
      );
      this.aplicar(guardada);
      this.avisos.exito('Portal del paciente guardado');
    } catch (error) {
      this.avisos.error('No pudimos guardar el portal', {
        descripcion: error instanceof AkineHttpError ? error.mensaje : undefined,
      });
    } finally {
      this.guardando.set(false);
    }
  }

  protected async invitarActuales(): Promise<void> {
    const orgId = this.orgId;
    if (orgId === null || this.invitando()) return;
    this.invitando.set(true);
    try {
      this.enBloque.set(await firstValueFrom(this.api.iniciarInvitacionEnBloque({ orgId })));
      this.sondear();
    } catch (error) {
      this.avisos.error('No pudimos invitar a los pacientes', {
        descripcion: error instanceof AkineHttpError ? error.mensaje : undefined,
      });
    } finally {
      this.invitando.set(false);
    }
  }

  private aplicar(config: ConfiguracionDelPortalResponse): void {
    this.config.set(config);
    this.form.set({
      habilitado: config.habilitado ?? false,
      invitarAlActivar: config.invitarAlActivar ?? true,
      anticipacionMinimaHoras: config.anticipacionMinimaHoras ?? 2,
      cancelacionHastaHoras: config.cancelacionHastaHoras ?? 24,
      maxTurnosFuturos: config.maxTurnosFuturos ?? 3,
      diasHaciaAdelante: config.diasHaciaAdelante ?? 30,
      ofertasReservables: new Set(config.ofertasReservables ?? []),
    });
  }

  private async leerEnBloque(): Promise<void> {
    const orgId = this.orgId;
    if (orgId === null) return;
    const pedido = await firstValueFrom(this.api.getInvitacionEnBloque({ orgId }));
    this.enBloque.set(pedido ?? null);
    if (pedido?.estado === 'EN_CURSO') this.sondear();
    else this.dejarDeSondear();
  }

  /** Mientras la invitación en bloque avanza, se relee cada 5 s. */
  private sondear(): void {
    if (this.sondeo !== null) return;
    this.sondeo = setInterval(() => {
      this.leerEnBloque().catch(() => this.dejarDeSondear());
    }, 5000);
  }

  private dejarDeSondear(): void {
    if (this.sondeo !== null) {
      clearInterval(this.sondeo);
      this.sondeo = null;
    }
  }
}
