import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { ARCADelCentroService } from '../../../api/generated/api/arca-del-centro.service';
import { OrganizacionesService } from '../../../api/generated/api/organizaciones.service';
import { PlataformaService } from '../../../api/generated/api/plataforma.service';
import {
  ConfiguracionArca,
  ConfiguracionArcaAmbienteEnum,
  ConfiguracionArcaCondicionIvaEnum,
  ConfiguracionArcaEstadoEnum,
} from '../../../api/generated/model/configuracion-arca';
import { OrganizationResponse } from '../../../api/generated/model/organization-response';
import { PruebaArca } from '../../../api/generated/model/prueba-arca';
import { SolicitudCertificadoArca } from '../../../api/generated/model/solicitud-certificado-arca';
import { UpdateArcaRequest } from '../../../api/generated/model/update-arca-request';
import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../core/services/avisos.store';
import { Alerta } from '../alerta/alerta';
import { OpcionEnTarjeta, OpcionesEnTarjetas } from '../opciones-en-tarjetas/opciones-en-tarjetas';

/** Quién mira: el administrador del centro o la plataforma desde Gestionar. Cambia sólo la ruta. */
export type AlcanceArca = 'centro' | 'plataforma';

const AMBIENTES: readonly OpcionEnTarjeta[] = [
  {
    valor: ConfiguracionArcaAmbienteEnum.SIMULADO,
    etiqueta: 'Simulado',
    descripcion: 'AKINE responde como ARCA, sin conectarse. Las facturas no tienen validez fiscal.',
  },
  {
    valor: ConfiguracionArcaAmbienteEnum.HOMOLOGACION,
    etiqueta: 'Homologación',
    descripcion: 'ARCA de prueba. Necesita un certificado de homologación.',
  },
  {
    valor: ConfiguracionArcaAmbienteEnum.PRODUCCION,
    etiqueta: 'Producción',
    descripcion: 'Facturas reales. Necesita el certificado de producción.',
  },
];

const CONDICIONES: readonly { readonly valor: string; readonly etiqueta: string }[] = [
  { valor: ConfiguracionArcaCondicionIvaEnum.MONOTRIBUTO, etiqueta: 'Monotributo (factura C)' },
  { valor: ConfiguracionArcaCondicionIvaEnum.EXENTO, etiqueta: 'Exento (factura C)' },
  {
    valor: ConfiguracionArcaCondicionIvaEnum.RESPONSABLE_INSCRIPTO,
    etiqueta: 'Responsable inscripto (factura B)',
  },
];

const ESTADOS: Record<string, { readonly texto: string; readonly clase: string }> = {
  [ConfiguracionArcaEstadoEnum.SIN_CONFIGURAR]: {
    texto: 'Sin configurar',
    clase: 'marca-estado--neutra',
  },
  [ConfiguracionArcaEstadoEnum.ESPERANDO_CERTIFICADO]: {
    texto: 'Esperando certificado',
    clase: 'marca-estado--suspendida',
  },
  [ConfiguracionArcaEstadoEnum.LISTA]: { texto: 'Lista', clase: 'marca-estado--activa' },
  [ConfiguracionArcaEstadoEnum.CERTIFICADO_VENCIDO]: {
    texto: 'Certificado vencido',
    clase: 'marca-estado--revocada',
  },
};

/** Lo que la factura imprime como emisor: sale de los datos del centro, no se carga en ARCA. */
interface Emisor {
  readonly razonSocial: string;
  readonly cuit: string | null;
  readonly domicilio: string | null;
}

function emisorDe(org: OrganizationResponse): Emisor {
  return {
    razonSocial: org.legalName?.trim() || org.name || '',
    cuit: org.taxId?.trim() || null,
    domicilio: org.fiscalAddressLine?.trim() || null,
  };
}

function soloDigitos(texto: string | null | undefined): string {
  return (texto ?? '').replace(/D/g, '');
}

const ETAPAS: Record<string, string> = {
  DATOS: 'Datos',
  CERTIFICADO: 'Certificado',
  ACCESO: 'Acceso (WSAA)',
  SERVICIO: 'Servicio de facturación',
  CONSULTA: 'Consulta del punto de venta',
};

/**
 * Datos del centro para facturar con ARCA (contrato 0.223.0, docs/diseno/AKINE-arca.md del
 * backend): CUIT, condición frente al IVA, punto de venta, ambiente, certificado y prueba.
 *
 * <p>El emisor —razón social, CUIT y domicilio fiscal— sale de los datos del centro (08/12/2026):
 * se muestra sin editar y el CUIT de ARCA se toma de ahí cuando el centro lo tiene cargado, para
 * no escribirlo dos veces.
 *
 * <p>Lo usan Organización → ARCA y la plataforma desde Gestionar: misma pantalla, otra ruta. Cada
 * escritura va con la versión leída; un 409 vuelve a leer y lo avisa. La clave privada nunca
 * llega acá: el certificado se pega o se sube como texto y el pedido (CSR) se descarga.
 */
@Component({
  selector: 'app-configuracion-arca',
  imports: [ReactiveFormsModule, RouterLink, Alerta, OpcionesEnTarjetas],
  templateUrl: './configuracion-arca.html',
  styleUrl: './configuracion-arca.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfiguracionArcaComponent {
  readonly orgId = input.required<number>();
  readonly alcance = input<AlcanceArca>('centro');

  private readonly centro = inject(ARCADelCentroService);
  private readonly plataforma = inject(PlataformaService);
  private readonly organizaciones = inject(OrganizacionesService);
  private readonly avisos = inject(AvisosStore);

  protected readonly ambientes = AMBIENTES;
  protected readonly condiciones = CONDICIONES;

  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly mensajeDeCarga = signal('');
  protected readonly ocupado = signal<'guardar' | 'pedido' | 'certificado' | 'prueba' | null>(null);
  protected readonly problema = signal<{
    readonly cambio: boolean;
    readonly mensaje: string;
  } | null>(null);
  protected readonly errorDeCampo = signal<Record<string, string>>({});
  protected readonly config = signal<ConfiguracionArca | null>(null);
  protected readonly prueba = signal<PruebaArca | null>(null);
  protected readonly csr = signal<string | null>(null);
  protected readonly conClavePropia = signal(false);
  /** Datos del centro que la factura usa como emisor; `null` mientras se leen o si fallan. */
  protected readonly emisor = signal<Emisor | null>(null);
  /** El CUIT sale de los datos del centro: el campo no se edita. */
  protected readonly cuitDelCentro = computed(() => this.config()?.cuitSugerido?.trim() || null);
  /** El CUIT guardado en ARCA no coincide con el del centro: al guardar se reemplaza. */
  protected readonly cuitDistinto = computed(() => {
    const guardado = this.config()?.cuit;
    const delCentro = this.cuitDelCentro();
    return !!guardado && !!delCentro && soloDigitos(guardado) !== soloDigitos(delCentro);
  });

  protected readonly formulario = new FormGroup({
    cuit: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    condicionIva: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    puntoVenta: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(1),
      Validators.max(99998),
    ]),
    ambiente: new FormControl<string>(ConfiguracionArcaAmbienteEnum.SIMULADO, {
      nonNullable: true,
    }),
    facturarCobrosAutomaticamente: new FormControl(false, { nonNullable: true }),
  });
  protected readonly certificado = new FormControl('', { nonNullable: true });
  protected readonly clavePrivada = new FormControl('', { nonNullable: true });

  protected readonly marca = computed(() => {
    const c = this.config();
    return c ? ESTADOS[c.estado] : null;
  });
  /** El bloque del certificado sólo tiene sentido con ARCA de verdad. */
  protected readonly real = computed(
    () => (this.config()?.ambiente ?? 'SIMULADO') !== ConfiguracionArcaAmbienteEnum.SIMULADO,
  );

  constructor() {
    effect(() => {
      const orgId = this.orgId();
      this.alcance();
      untracked(() => this.cargar(orgId));
    });
  }

  protected etapa(codigo: string | null | undefined): string {
    return codigo ? (ETAPAS[codigo] ?? codigo) : '';
  }

  protected cargar(orgId = this.orgId()): void {
    this.estado.set('cargando');
    this.problema.set(null);
    this.prueba.set(null);
    this.csr.set(null);
    this.emisor.set(null);
    this.deEsteCentro(this.leerOrganizacion(orgId)).subscribe({
      next: (org) => this.emisor.set(emisorDe(org)),
      // Sin los datos del centro se configura igual: la factura los vuelve a leer al emitir.
      error: () => this.emisor.set(null),
    });
    this.deEsteCentro(this.leer(orgId)).subscribe({
      next: (config) => {
        this.adoptar(config);
        this.estado.set('listo');
      },
      error: (error: unknown) => {
        this.mensajeDeCarga.set(mensajeDe(error));
        this.estado.set('error');
      },
    });
  }

  protected guardar(): void {
    const actual = this.config();
    if (actual === null || this.ocupado() || this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      return;
    }
    const valor = this.formulario.getRawValue();
    const pedido: UpdateArcaRequest = {
      cuit: valor.cuit.trim(),
      condicionIva: valor.condicionIva as UpdateArcaRequest['condicionIva'],
      puntoVenta: Number(valor.puntoVenta),
      ambiente: valor.ambiente as UpdateArcaRequest['ambiente'],
      facturarCobrosAutomaticamente: valor.facturarCobrosAutomaticamente,
      version: actual.version,
    };
    this.escribir('guardar', this.actualizar(pedido), (config) => {
      this.adoptar(config);
      this.prueba.set(null);
      this.avisos.exito('Guardamos los datos de ARCA');
    });
  }

  protected generarPedido(): void {
    const actual = this.config();
    if (actual === null || this.ocupado()) {
      return;
    }
    this.escribir(
      'pedido',
      this.solicitar(actual.version),
      (respuesta: SolicitudCertificadoArca) => {
        this.adoptar(respuesta.arca);
        this.csr.set(respuesta.csrPem);
        this.descargar(respuesta.csrPem, `pedido-arca-${respuesta.arca.cuit ?? 'centro'}.csr`);
        this.avisos.exito('Generamos el pedido de certificado');
      },
    );
  }

  protected cargarCertificado(): void {
    const actual = this.config();
    const texto = this.certificado.value.trim();
    if (actual === null || this.ocupado()) {
      return;
    }
    if (!texto) {
      this.errorDeCampo.set({ certificadoPem: 'Pegá o subí el certificado que te dio ARCA.' });
      return;
    }
    const clave = this.conClavePropia() ? this.clavePrivada.value.trim() : '';
    this.escribir(
      'certificado',
      this.subirCertificado(texto, clave || null, actual.version),
      (config) => {
        this.adoptar(config);
        this.certificado.setValue('');
        this.clavePrivada.setValue('');
        this.csr.set(null);
        this.avisos.exito('Cargamos el certificado');
      },
    );
  }

  protected probar(): void {
    if (this.config() === null || this.ocupado()) {
      return;
    }
    this.ocupado.set('prueba');
    this.problema.set(null);
    const orgId = this.orgId();
    this.deEsteCentro(this.probarConexion(orgId)).subscribe({
      next: (resultado) => {
        this.ocupado.set(null);
        this.prueba.set(resultado);
        // La prueba mueve la versión: se relee para que la próxima escritura no choque.
        this.deEsteCentro(this.leer(orgId)).subscribe({
          next: (config) => this.adoptar(config),
          error: () => undefined,
        });
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.problema.set({ cambio: false, mensaje: mensajeDe(error) });
      },
    });
  }

  /** Lee un archivo .crt/.pem/.key elegido y lo pone en el campo, como texto. */
  protected leerArchivo(evento: Event, destino: 'certificado' | 'clave'): void {
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    if (!archivo) {
      return;
    }
    archivo.text().then((texto) => {
      (destino === 'certificado' ? this.certificado : this.clavePrivada).setValue(texto);
    });
  }

  protected descargarPedido(): void {
    const pedido = this.csr();
    if (pedido) {
      this.descargar(pedido, `pedido-arca-${this.config()?.cuit ?? 'centro'}.csr`);
    }
  }

  private escribir<T>(
    accion: 'guardar' | 'pedido' | 'certificado',
    pedido: Observable<T>,
    alTerminar: (r: T) => void,
  ): void {
    this.ocupado.set(accion);
    this.problema.set(null);
    this.errorDeCampo.set({});
    this.deEsteCentro(pedido).subscribe({
      next: (respuesta) => {
        this.ocupado.set(null);
        alTerminar(respuesta);
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        if (error instanceof AkineHttpError && error.problemType === 'validation-error') {
          this.errorDeCampo.set({ ...error.erroresPorCampo });
          if (Object.keys(error.erroresPorCampo).length > 0) {
            return; // El error ya se ve junto al campo.
          }
        }
        const cambio =
          error instanceof AkineHttpError && error.problemType === 'concurrent-modification';
        this.problema.set({
          cambio,
          mensaje: cambio
            ? 'Otra persona cambió estos datos mientras los mirabas. Te mostramos lo que quedó guardado: revisalo y volvé a intentar.'
            : mensajeDe(error),
        });
        if (cambio) {
          this.deEsteCentro(this.leer(this.orgId())).subscribe({
            next: (config) => this.adoptar(config),
            error: () => undefined,
          });
        }
      },
    });
  }

  private adoptar(config: ConfiguracionArca): void {
    this.config.set(config);
    const cuitDelCentro = config.cuitSugerido?.trim() || null;
    this.formulario.setValue({
      cuit: cuitDelCentro ?? config.cuit ?? '',
      condicionIva: config.condicionIva ?? '',
      puntoVenta: config.puntoVenta ?? null,
      ambiente: config.ambiente,
      facturarCobrosAutomaticamente: config.facturarCobrosAutomaticamente,
    });
    this.formulario.markAsPristine();
    if (cuitDelCentro !== null) {
      this.formulario.controls.cuit.disable();
      // Si ARCA tenía otro CUIT, guardar ya lo corrige: el botón queda habilitado.
      if (config.cuit && soloDigitos(config.cuit) !== soloDigitos(cuitDelCentro)) {
        this.formulario.markAsDirty();
      }
    } else {
      this.formulario.controls.cuit.enable();
    }
  }

  private descargar(texto: string, nombre: string): void {
    const url = URL.createObjectURL(new Blob([texto], { type: 'application/pkcs10' }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    enlace.click();
    URL.revokeObjectURL(url);
  }

  // --- La misma operación por la ruta del centro o la de la plataforma -------------------------

  private leerOrganizacion(orgId: number): Observable<OrganizationResponse> {
    return this.alcance() === 'plataforma'
      ? this.plataforma.getDatosDeCentroEnPlataforma({ orgId })
      : this.organizaciones.getOrganization({ orgId });
  }

  private leer(orgId: number): Observable<ConfiguracionArca> {
    return this.alcance() === 'plataforma'
      ? this.plataforma.getArcaEnPlataforma({ orgId })
      : this.centro.getArca({ orgId });
  }

  private actualizar(updateArcaRequest: UpdateArcaRequest): Observable<ConfiguracionArca> {
    const orgId = this.orgId();
    return this.alcance() === 'plataforma'
      ? this.plataforma.updateArcaEnPlataforma({ orgId, updateArcaRequest })
      : this.centro.updateArca({ orgId, updateArcaRequest });
  }

  private solicitar(version: number): Observable<SolicitudCertificadoArca> {
    const orgId = this.orgId();
    const solicitarCertificadoArcaRequest = { version };
    return this.alcance() === 'plataforma'
      ? this.plataforma.solicitarCertificadoArcaEnPlataforma({
          orgId,
          solicitarCertificadoArcaRequest,
        })
      : this.centro.solicitarCertificadoArca({ orgId, solicitarCertificadoArcaRequest });
  }

  private subirCertificado(
    certificadoPem: string,
    clavePrivadaPem: string | null,
    version: number,
  ): Observable<ConfiguracionArca> {
    const orgId = this.orgId();
    const cargarCertificadoArcaRequest = { certificadoPem, clavePrivadaPem, version };
    return this.alcance() === 'plataforma'
      ? this.plataforma.cargarCertificadoArcaEnPlataforma({ orgId, cargarCertificadoArcaRequest })
      : this.centro.cargarCertificadoArca({ orgId, cargarCertificadoArcaRequest });
  }

  private probarConexion(orgId: number): Observable<PruebaArca> {
    return this.alcance() === 'plataforma'
      ? this.plataforma.probarArcaEnPlataforma({ orgId })
      : this.centro.probarArca({ orgId });
  }

  /** Descarta la respuesta de un pedido que salió con otro centro en pantalla. */
  private deEsteCentro<T>(pedido: Observable<T>): Observable<T> {
    const orgId = this.orgId();
    return new Observable<T>((destino) =>
      pedido.subscribe({
        next: (valor) => this.orgId() === orgId && destino.next(valor),
        error: (error: unknown) => this.orgId() === orgId && destino.error(error),
        complete: () => destino.complete(),
      }),
    );
  }
}

function mensajeDe(error: unknown): string {
  return error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.';
}
