import { DOCUMENT } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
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
import { Observable } from 'rxjs';

import { DocumentosDePrestacionService } from '../../../api/generated/api/documentos-de-prestacion.service';
import {
  DocumentoDePrestacion,
  DocumentoDePrestacionTipoEnum,
} from '../../../api/generated/model/documento-de-prestacion';
import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../core/services/avisos.store';
import { tamanoEnPalabras } from '../../utils/archivos';
import { guardarComoArchivo } from '../../utils/descarga';
import { Alerta } from '../alerta/alerta';
import { Ayuda } from '../ayuda/ayuda';
import { ConfirmacionConMotivo } from '../confirmacion-con-motivo/confirmacion-con-motivo';
import { Icono } from '../icono/icono';

/** Los cinco tipos del contrato, en el orden del selector. El primero es el que se propone. */
const TIPOS: readonly {
  readonly valor: DocumentoDePrestacionTipoEnum;
  readonly etiqueta: string;
}[] = [
  { valor: DocumentoDePrestacionTipoEnum.ORDEN, etiqueta: 'Orden médica' },
  { valor: DocumentoDePrestacionTipoEnum.AUTORIZACION, etiqueta: 'Autorización' },
  { valor: DocumentoDePrestacionTipoEnum.BONO, etiqueta: 'Bono' },
  { valor: DocumentoDePrestacionTipoEnum.PLANILLA, etiqueta: 'Planilla de asistencia' },
  { valor: DocumentoDePrestacionTipoEnum.OTRO, etiqueta: 'Otro' },
];

/** Lo único que se abre en una pestaña: el resto se guarda como archivo, sin interpretarlo. */
const SE_ABREN: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

/** Cuánto vive la dirección del archivo abierto en otra pestaña antes de liberarse. */
const VIDA_DE_LA_VISTA_MS = 60_000;

const MENSAJE_TIPO =
  'Ese archivo no se puede adjuntar: los programas ejecutables no se aceptan. Subí el ' +
  'documento o una foto.';
const MENSAJE_TAMANO =
  'Ese archivo pesa más de lo que se admite. Sacale una foto con menos resolución o escanealo ' +
  'más liviano.';

let siguienteId = 0;

/**
 * El documento que respalda una prestación ante la obra social (orden, autorización, bono,
 * planilla), contrato 0.202.0: lo lista, lo abre, lo adjunta en un paso y lo quita con motivo.
 *
 * <p>No decide nada: quién puede editar y si la prestación va con cobertura lo dice la pantalla
 * que lo usa. La falta del documento <b>avisa y nunca bloquea</b>.
 *
 * <p>Se lista por turno cuando hay turno y si no por sesión: lo que se adjunta lleva los dos
 * vínculos que la pantalla conozca, así lo cargado en la recepción se ve en la atención.
 */
@Component({
  selector: 'app-documentos-de-prestacion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, Ayuda, ConfirmacionConMotivo, Icono],
  templateUrl: './documentos-de-prestacion.html',
  styleUrl: './documentos-de-prestacion.css',
})
export class DocumentosDePrestacion {
  readonly personaId = input.required<number>();
  readonly turnoId = input<number | null | undefined>(undefined);
  readonly sesionId = input<number | null | undefined>(undefined);
  readonly ordenId = input<number | null | undefined>(undefined);
  readonly autorizacionId = input<number | null | undefined>(undefined);
  /** La prestación se atiende por obra social: sin documento, se avisa. */
  readonly conCobertura = input(false);
  readonly puedeEditar = input(false);

  private readonly api = inject(DocumentosDePrestacionService);
  private readonly avisos = inject(AvisosStore);
  private readonly documento = inject(DOCUMENT);

  protected readonly id = `documentos-de-prestacion-${siguienteId++}`;
  protected readonly tipos = TIPOS;
  protected readonly tamanoEnPalabras = tamanoEnPalabras;

  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly mensajeDeCarga = signal('');
  protected readonly documentos = signal<readonly DocumentoDePrestacion[]>([]);

  protected readonly tipo = signal<DocumentoDePrestacionTipoEnum>(TIPOS[0].valor);
  protected readonly titulo = signal('');
  protected readonly archivo = signal<File | null>(null);
  protected readonly enviando = signal(false);
  protected readonly errorDeSubida = signal<string | null>(null);

  /** El documento que se está por quitar (pide motivo), o `null`. */
  protected readonly porQuitar = signal<DocumentoDePrestacion | null>(null);
  protected readonly quitando = signal(false);
  protected readonly errorAlQuitar = signal<string | null>(null);

  protected readonly faltaElDocumento = computed(
    () => this.conCobertura() && this.estado() === 'listo' && this.documentos().length === 0,
  );

  private lectura = 0;

  constructor() {
    effect(() => {
      this.personaId();
      this.turnoId();
      this.sesionId();
      untracked(() => {
        this.documentos.set([]);
        this.porQuitar.set(null);
        this.limpiarFormulario();
        this.cargar();
      });
    });
  }

  protected cargar(): void {
    const esta = ++this.lectura;
    const turnoId = this.turnoId() ?? undefined;
    this.estado.set('cargando');
    this.api
      .listarDocumentosDePrestacion({
        personaId: this.personaId(),
        ...(turnoId === undefined ? { sesionId: this.sesionId() ?? undefined } : { turnoId }),
      })
      .subscribe({
        next: (documentos) => {
          if (esta !== this.lectura) {
            return;
          }
          this.documentos.set(documentos);
          this.estado.set('listo');
        },
        error: (error: unknown) => {
          if (esta !== this.lectura) {
            return;
          }
          this.mensajeDeCarga.set(mensajeDe(error));
          this.estado.set('error');
        },
      });
  }

  protected nombreDeTipo(tipo: string | undefined): string {
    return TIPOS.find((t) => t.valor === tipo)?.etiqueta ?? 'Documento';
  }

  protected nombreDe(documento: DocumentoDePrestacion): string {
    return documento.titulo || documento.nombreArchivo || 'Sin nombre';
  }

  protected elegirTipo(valor: string): void {
    this.tipo.set(valor as DocumentoDePrestacionTipoEnum);
  }

  /** Un `<input type="file">` no se ata a un control: se lee al cambiar y se vacía para repetir. */
  protected elegirArchivo(entrada: EventTarget | null): void {
    const campo = entrada as HTMLInputElement | null;
    const elegido = campo?.files?.[0] ?? null;
    if (elegido !== null) {
      this.archivo.set(elegido);
      this.errorDeSubida.set(null);
    }
    if (campo !== null) {
      campo.value = '';
    }
  }

  protected adjuntar(): void {
    const archivo = this.archivo();
    if (archivo === null || this.enviando()) {
      return;
    }
    const titulo = this.titulo().trim();
    this.enviando.set(true);
    this.errorDeSubida.set(null);
    this.api
      .adjuntarDocumentoDePrestacion({
        personaId: this.personaId(),
        tipo: this.tipo(),
        archivo,
        ...(titulo === '' ? {} : { titulo }),
        ...vinculo('turnoId', this.turnoId()),
        ...vinculo('sesionId', this.sesionId()),
        ...vinculo('ordenId', this.ordenId()),
        ...vinculo('autorizacionId', this.autorizacionId()),
      })
      .subscribe({
        next: (creado) => {
          this.enviando.set(false);
          this.limpiarFormulario();
          this.avisos.exito('Documento adjuntado', {
            descripcion: `${this.nombreDeTipo(creado.tipo)}: ${this.nombreDe(creado)}.`,
          });
          this.cargar();
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          this.errorDeSubida.set(mensajeDeSubida(error));
        },
      });
  }

  /**
   * Abre el documento en otra pestaña. Solo PDF e imágenes que el navegador muestra: lo demás
   * (Word, Excel, fotos HEIC) se guarda como archivo.
   */
  protected abrir(documento: DocumentoDePrestacion): void {
    const documentoId = documento.id;
    if (documentoId === undefined) {
      return;
    }
    (
      this.api.descargarDocumentoDePrestacion(
        { personaId: this.personaId(), documentoId },
        'response',
        false,
        { httpHeaderAccept: 'application/octet-stream' },
      ) as unknown as Observable<HttpResponse<Blob>>
    ).subscribe({
      next: (respuesta) => {
        const contenido = respuesta.body;
        if (contenido === null) {
          return;
        }
        const tipo = (documento.contentType ?? contenido.type).split(';')[0].trim().toLowerCase();
        const ventana = this.documento.defaultView;
        if (SE_ABREN.has(tipo) && ventana) {
          const url = URL.createObjectURL(contenido.slice(0, contenido.size, tipo));
          ventana.open(url, '_blank', 'noopener');
          setTimeout(() => URL.revokeObjectURL(url), VIDA_DE_LA_VISTA_MS);
          return;
        }
        guardarComoArchivo(contenido, documento.nombreArchivo ?? 'documento');
      },
      error: (error: unknown) =>
        this.avisos.error('No pudimos abrir el documento', { descripcion: mensajeDe(error) }),
    });
  }

  protected pedirQuitar(documento: DocumentoDePrestacion): void {
    this.errorAlQuitar.set(null);
    this.porQuitar.set(documento);
  }

  protected cancelarQuitar(): void {
    this.porQuitar.set(null);
    this.errorAlQuitar.set(null);
  }

  protected quitar(motivo: string): void {
    const documento = this.porQuitar();
    if (documento?.id === undefined || this.quitando()) {
      return;
    }
    this.quitando.set(true);
    this.errorAlQuitar.set(null);
    this.api
      .quitarDocumentoDePrestacion({
        personaId: this.personaId(),
        documentoId: documento.id,
        quitarDocumentoDePrestacionRequest: { motivo, expectedVersion: documento.version ?? 0 },
      })
      .subscribe({
        next: () => {
          this.quitando.set(false);
          this.porQuitar.set(null);
          this.avisos.exito('Documento quitado');
          this.cargar();
        },
        error: (error: unknown) => {
          this.quitando.set(false);
          if (error instanceof AkineHttpError && error.problemType === 'concurrent-modification') {
            this.porQuitar.set(null);
            this.avisos.advertencia('El documento cambió recién', {
              descripcion: 'Actualizamos la lista: fijate si sigue ahí antes de quitarlo.',
            });
            this.cargar();
            return;
          }
          this.errorAlQuitar.set(mensajeDe(error));
        },
      });
  }

  private limpiarFormulario(): void {
    this.tipo.set(TIPOS[0].valor);
    this.titulo.set('');
    this.archivo.set(null);
    this.errorDeSubida.set(null);
  }
}

function vinculo<K extends string>(
  clave: K,
  valor: number | null | undefined,
): Partial<Record<K, number>> {
  return valor === null || valor === undefined ? {} : ({ [clave]: valor } as Record<K, number>);
}

function mensajeDe(error: unknown): string {
  return error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.';
}

function mensajeDeSubida(error: unknown): string {
  if (error instanceof AkineHttpError && error.problemType === 'archivo-no-aceptado') {
    return error.extension('motivo') === 'DEMASIADO_GRANDE' ? MENSAJE_TAMANO : MENSAJE_TIPO;
  }
  return mensajeDe(error);
}
