import { Component, effect, inject, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { Egreso } from '../../../../api/generated/model/egreso';
import { MembershipResponse } from '../../../../api/generated/model/membership-response';
import { OfertaResponse } from '../../../../api/generated/model/oferta-response';
import {
  RegistrarEgresoCategoriaEnum,
  RegistrarEgresoTipoBeneficiarioEnum,
} from '../../../../api/generated/model/registrar-egreso';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Icono } from '../../../../shared/components/icono/icono';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { centavosDeTexto, deCentavos, importeConDecimales } from '../../models/dinero';
import { ErrorEgreso, traducirErrorEgreso } from '../../models/egreso-errors';
import {
  CATEGORIAS_DE_EGRESO,
  TIPOS_DE_COMPROBANTE,
  categoriaEnPalabras,
} from '../../models/etiquetas-de-egreso';
import { EgresosApi } from '../../services/egresos-api';

type CampoDeAlta =
  | 'beneficiarioMembershipId'
  | 'beneficiarioNombre'
  | 'concepto'
  | 'importe'
  | 'moneda'
  | 'periodoHasta';

/**
 * Alta de un egreso en borrador (M22, RF-M22-001/003/004): beneficiario, gasto, comprobante y,
 * plegados, servicio y período. Vive dentro del panel "Registrar un movimiento" de la Caja
 * (Egreso → Factura o deuda a pagar) desde el 08/12/2026, cuando Caja diaria y Egresos por pagar
 * pasaron a ser una sola pantalla.
 *
 * <p>Un egreso <b>nace en borrador y no mueve plata</b>: lo que mueve la caja es cada pago, que se
 * registra en su detalle. Por eso, al crearlo, quien lo usa lleva al detalle.
 */
@Component({
  selector: 'app-alta-de-egreso',
  imports: [ReactiveFormsModule, Alerta, Icono],
  templateUrl: './alta-de-egreso.html',
  styleUrls: ['../../billing.css', '../../economia.css'],
})
export class AltaDeEgreso {
  /** El egreso quedó creado en borrador. */
  readonly creado = output<Egreso>();
  readonly cancelar = output<void>();

  private readonly api = inject(EgresosApi);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly categorias = CATEGORIAS_DE_EGRESO;
  protected readonly tiposDeComprobante = TIPOS_DE_COMPROBANTE;
  protected readonly categoriaEnPalabras = categoriaEnPalabras;
  protected readonly COLABORADOR = RegistrarEgresoTipoBeneficiarioEnum.COLABORADOR;
  protected readonly EXTERNO = RegistrarEgresoTipoBeneficiarioEnum.EXTERNO;

  protected readonly alta = this.fb.group({
    tipoBeneficiario: [RegistrarEgresoTipoBeneficiarioEnum.COLABORADOR as string],
    beneficiarioMembershipId: [''],
    beneficiarioNombre: [''],
    beneficiarioDocumento: [''],
    categoria: [RegistrarEgresoCategoriaEnum.HONORARIOS_PROFESIONALES as string],
    concepto: ['', Validators.required],
    importe: ['', Validators.required],
    moneda: ['ARS', [Validators.required, Validators.pattern(/^[A-Z]{3}$/)]],
    periodoDesde: [''],
    periodoHasta: [''],
    comprobanteTipo: [''],
    comprobanteNumero: [''],
    comprobanteFecha: [this.diaDeLaSede.hoy()],
    // DP-39: la oferta a la que se imputa el costo. Vacia = sin imputar (alquiler, impuestos).
    ofertaId: [''],
  });

  protected readonly colaboradores = signal<readonly MembershipResponse[]>([]);
  /** Ofertas activas de la sede, para imputar el costo (DP-39). Sin ellas, el egreso va sin imputar. */
  protected readonly ofertas = signal<readonly OfertaResponse[]>([]);
  /** `true` si no se pudo leer el padron de colaboradores: solo queda el beneficiario externo. */
  protected readonly sinColaboradores = signal(false);
  protected readonly creando = signal(false);
  /** Segundo paso: resumen del egreso y recién «Confirmar» lo carga (09/12/2026). */
  protected readonly confirmando = signal(false);
  protected readonly errorAlta = signal<ErrorEgreso | null>(null);
  protected readonly altaIntentada = signal(false);
  protected readonly tipoBeneficiario = signal<string>(
    RegistrarEgresoTipoBeneficiarioEnum.COLABORADOR,
  );

  /**
   * Clave del intento de alta. Se conserva entre reintentos del mismo contenido —un error de red
   * no sabe si el egreso entro— y se renueva cuando el formulario cambia.
   */
  private claveDeAlta = nuevaClaveDeIntento();

  constructor() {
    const fechaComprobante = this.alta.controls.comprobanteFecha;
    this.diaDeLaSede.alinear(
      () => fechaComprobante.value,
      (hoy) => fechaComprobante.setValue(hoy),
    );

    this.alta.valueChanges.pipe(takeUntilDestroyed()).subscribe((valor) => {
      this.claveDeAlta = nuevaClaveDeIntento();
      this.tipoBeneficiario.set(valor.tipoBeneficiario ?? this.COLABORADOR);
    });

    effect(() => {
      this.tenantContext.claveDeContexto();
      untracked(() => {
        // Cambiar de organizacion no puede dejar colaboradores ni servicios de la anterior.
        this.colaboradores.set([]);
        this.ofertas.set([]);
        this.errorAlta.set(null);
        this.cargarColaboradores();
        this.cargarOfertas();
      });
    });
  }

  /** Al salir del importe se completan los decimales: `15000` queda `15000,00`. */
  protected completarDecimales(): void {
    const control = this.alta.controls.importe;
    control.setValue(importeConDecimales(control.value));
  }

  /** `true` mientras se crea: quien lo contiene no deja cerrar el panel. */
  ocupado(): boolean {
    return this.creando();
  }

  protected crear(): void {
    this.altaIntentada.set(true);
    const consultorioId = this.tenantContext.consultorioId();
    const centavos = centavosDeTexto(this.alta.controls.importe.value);
    if (
      consultorioId === null ||
      this.alta.invalid ||
      centavos === null ||
      centavos <= 0 ||
      this.invalidoDeBeneficiario() !== null ||
      this.periodoInvalido() ||
      this.creando()
    ) {
      return;
    }
    if (!this.confirmando()) {
      this.confirmando.set(true);
      return;
    }

    const v = this.alta.getRawValue();
    const colaborador = v.tipoBeneficiario === this.COLABORADOR;
    this.creando.set(true);
    this.errorAlta.set(null);
    this.api
      .registrar(consultorioId, {
        tipoBeneficiario: v.tipoBeneficiario as RegistrarEgresoTipoBeneficiarioEnum,
        beneficiarioMembershipId: colaborador ? Number(v.beneficiarioMembershipId) : undefined,
        beneficiarioNombre: colaborador ? undefined : v.beneficiarioNombre.trim(),
        beneficiarioDocumento: colaborador
          ? undefined
          : v.beneficiarioDocumento.trim() || undefined,
        categoria: v.categoria as RegistrarEgresoCategoriaEnum,
        concepto: v.concepto.trim(),
        importeTotal: deCentavos(centavos),
        moneda: v.moneda,
        periodoDesde: v.periodoDesde || undefined,
        periodoHasta: v.periodoHasta || undefined,
        comprobanteTipo: v.comprobanteTipo.trim() || undefined,
        comprobanteNumero: v.comprobanteNumero.trim() || undefined,
        comprobanteFecha: v.comprobanteFecha || undefined,
        ofertaId: v.ofertaId === '' ? undefined : Number(v.ofertaId),
        idempotencyKey: this.claveDeAlta,
      })
      .subscribe({
        next: (creado) => {
          this.creando.set(false);
          this.creado.emit(creado);
        },
        error: (error: unknown) => {
          this.creando.set(false);
          this.confirmando.set(false);
          const traducido = traducirErrorEgreso(error);
          if (traducido.renovarClave === true) {
            this.claveDeAlta = nuevaClaveDeIntento();
          }
          this.errorAlta.set(traducido);
        },
      });
  }

  protected campoInvalido(nombre: CampoDeAlta): boolean {
    if (!this.altaIntentada()) {
      return false;
    }
    switch (nombre) {
      case 'importe': {
        const centavos = centavosDeTexto(this.alta.controls.importe.value);
        return centavos === null || centavos <= 0;
      }
      case 'beneficiarioMembershipId':
      case 'beneficiarioNombre':
        return this.invalidoDeBeneficiario() === nombre;
      case 'periodoHasta':
        return this.periodoInvalido();
      default:
        return this.alta.controls[nombre].invalid;
    }
  }

  /** Lo que se muestra en el resumen de confirmación. */
  protected resumen(): { importe: string; beneficiario: string; detalle: string } {
    const v = this.alta.getRawValue();
    const centavos = centavosDeTexto(v.importe) ?? 0;
    const vinculo = this.colaboradores().find(
      (c) => String(c.id) === String(v.beneficiarioMembershipId),
    );
    const beneficiario =
      v.tipoBeneficiario === this.COLABORADOR
        ? vinculo
          ? this.nombreDe(vinculo)
          : ''
        : v.beneficiarioNombre.trim();
    const comprobante = [v.comprobanteTipo.trim(), v.comprobanteNumero.trim()]
      .filter((p) => p !== '')
      .join(' ');
    const detalle = [v.concepto.trim(), categoriaEnPalabras(v.categoria), comprobante]
      .filter((p) => p !== '')
      .join(' · ');
    return {
      importe: new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: v.moneda || 'ARS',
      }).format(deCentavos(centavos)),
      beneficiario,
      detalle,
    };
  }

  protected nombreDe(membership: MembershipResponse): string {
    return membership.accountName || membership.accountEmail || `Vinculo ${membership.id}`;
  }

  /** Que campo del beneficiario falta, segun el tipo elegido. */
  private invalidoDeBeneficiario(): CampoDeAlta | null {
    const v = this.alta.getRawValue();
    if (v.tipoBeneficiario === this.COLABORADOR) {
      return v.beneficiarioMembershipId === '' ? 'beneficiarioMembershipId' : null;
    }
    return v.beneficiarioNombre.trim() === '' ? 'beneficiarioNombre' : null;
  }

  /** El periodo liquidado va completo o vacio, y no al reves. */
  private periodoInvalido(): boolean {
    const { periodoDesde, periodoHasta } = this.alta.getRawValue();
    if (periodoDesde === '' && periodoHasta === '') {
      return false;
    }
    return periodoDesde === '' || periodoHasta === '' || periodoHasta < periodoDesde;
  }

  private cargarOfertas(): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      return;
    }
    // Sin el listado (un error de red, por ejemplo) se carga igual: el egreso va sin imputar.
    this.api.ofertasDeLaSede(consultorioId).subscribe({
      next: (lista) => this.ofertas.set(lista.filter((o) => o.estado === 'ACTIVO')),
      error: () => this.ofertas.set([]),
    });
  }

  private cargarColaboradores(): void {
    const organizationId = this.tenantContext.organizationId();
    if (organizationId === null) {
      return;
    }
    this.sinColaboradores.set(false);
    this.api.colaboradoresVigentes(organizationId).subscribe({
      next: (lista) => this.colaboradores.set(lista),
      // Sin el padron (falta `colaborador:read`, por ejemplo) se puede cargar igual a un externo.
      error: () => {
        this.colaboradores.set([]);
        this.sinColaboradores.set(true);
      },
    });
  }
}
