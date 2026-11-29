import { DOCUMENT } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  finalize,
  takeUntil,
  takeWhile,
  timer,
} from 'rxjs';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import {
  AkineHttpError,
  SIN_AVISO_DE_SERVICIO,
} from '../../../../core/interceptors/error.interceptor';
import { Icono, type NombreDeIcono } from '../../../../shared/components/icono/icono';
import { PieDeLanding } from '../../components/pie-de-landing/pie-de-landing';
import {
  RUTA_COMPRAR,
  almacenDeLaCompra,
  olvidarSeleccion,
  seleccionRecordada,
} from '../../models/compra-directa';

const INTERVALO_MS = 3000;
const LIMITE_MS = 60_000;

/** Estados en los que la compra ya no cambia sola: se deja de consultar. */
const TERMINALES: ReadonlySet<string> = new Set([
  'LISTA',
  'RECHAZADO',
  'A_REVISAR',
  'VENCIDA',
  'DEVUELTA',
]);

type Situacion =
  | 'confirmando'
  | 'pendiente'
  | 'rechazada'
  | 'lista'
  | 'revisando'
  | 'vencida'
  | 'sigue-confirmando'
  | 'sin-pagar'
  | 'devuelta';

interface Mensaje {
  readonly titulo: string;
  readonly texto: string;
  readonly icono: NombreDeIcono;
  readonly tono: 'neutro' | 'exito' | 'aviso' | 'error';
}

/**
 * Resultado de la compra directa, en `/compra/resultado?ref=<referencia>` (tramo B,
 * `AKINE-compra-directa.md` §5): Mercado Pago vuelve acá y la pantalla consulta el estado real cada
 * 3 s, de a una consulta por vez, hasta un estado definitivo, un 404 o un minuto. **Nunca lee el
 * `status` de la dirección**: cualquiera puede editarlo. Todo lo que cambia se anuncia por una sola
 * región viva que existe desde el principio.
 */
@Component({
  selector: 'app-resultado-de-compra',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icono, PieDeLanding],
  templateUrl: './resultado-de-compra.html',
  styleUrls: ['../../landing-comun.css', '../prueba/prueba.css', './resultado-de-compra.css'],
})
export class ResultadoDeCompra {
  private readonly pagos = inject(PagosService);
  private readonly documento = inject(DOCUMENT);

  protected readonly rutaComprar = RUTA_COMPRAR;

  protected readonly situacion = signal<Situacion>('confirmando');
  protected readonly emailEnmascarado = signal<string | null>(null);

  /** Lo elegido antes de ir a Mercado Pago, para que "Reintentar" vuelva con lo mismo. */
  private readonly almacen = almacenDeLaCompra(this.documento.defaultView);
  protected readonly seleccionParaReintentar = seleccionRecordada(this.almacen);

  protected readonly mensaje = computed<Mensaje>(() => {
    switch (this.situacion()) {
      case 'confirmando':
        return {
          titulo: 'Confirmando tu pago…',
          texto: 'Esto tarda unos segundos. No cierres esta página.',
          icono: 'horarios',
          tono: 'neutro',
        };
      case 'pendiente':
        return {
          titulo: 'Pago pendiente de acreditación',
          texto: 'Si pagaste en efectivo, puede tardar. Te avisamos por correo cuando se acredite.',
          icono: 'horarios',
          tono: 'aviso',
        };
      case 'rechazada':
        return {
          titulo: 'El pago fue rechazado',
          texto: 'Mercado Pago no aprobó el pago. Podés intentarlo de nuevo con otro medio.',
          icono: 'error',
          tono: 'error',
        };
      case 'lista': {
        const email = this.emailEnmascarado();
        return {
          titulo: '¡Listo!',
          texto: email
            ? `Te mandamos un correo a ${email} para que fijes tu contraseña y entres.`
            : 'Te mandamos un correo para que fijes tu contraseña y entres.',
          icono: 'correo',
          tono: 'exito',
        };
      }
      case 'revisando':
        return {
          titulo: 'Recibimos tu pago',
          texto: 'AKINE lo está revisando y te escribe.',
          icono: 'info',
          tono: 'aviso',
        };
      case 'vencida':
        return {
          titulo: 'Este enlace venció',
          texto: 'Si querés comprar, empezá de nuevo desde la página principal.',
          icono: 'advertencia',
          tono: 'error',
        };
      case 'devuelta':
        return {
          titulo: 'Tu pago fue devuelto',
          texto: 'Tu pago fue devuelto en Mercado Pago; no se creó el centro.',
          icono: 'info',
          tono: 'aviso',
        };
      case 'sin-pagar':
        return {
          titulo: 'No vimos tu pago',
          texto:
            'Si no llegaste a pagar en Mercado Pago, podés volver a comprar con el mismo plan. Si pagaste, te avisamos por correo.',
          icono: 'info',
          tono: 'aviso',
        };
      case 'sigue-confirmando':
        return {
          titulo: 'Seguimos confirmando',
          texto: 'Te vamos a avisar por correo.',
          icono: 'correo',
          tono: 'neutro',
        };
    }
  });

  constructor() {
    const referencia = inject(ActivatedRoute).snapshot.queryParamMap.get('ref');
    if (referencia) {
      this.seguir(referencia);
    } else {
      this.situacion.set('vencida');
    }
  }

  private seguir(referencia: string): void {
    const parar = new Subject<void>();
    let terminal = false;
    let ultimoEstado = '';
    timer(0, INTERVALO_MS)
      .pipe(
        exhaustMap(() =>
          this.pagos
            .verCompraDeCentro({ referencia }, 'body', false, {
              context: new HttpContext().set(SIN_AVISO_DE_SERVICIO, true),
            })
            .pipe(
              catchError((e: unknown) => {
                // 404 o 400 (referencia mal formada): no hay compra que seguir.
                if (e instanceof AkineHttpError && (e.status === 404 || e.status === 400)) {
                  terminal = true;
                  this.situacion.set('vencida');
                  parar.next();
                }
                // Otro error (red, 5xx): se reintenta en la próxima vuelta.
                return EMPTY;
              }),
            ),
        ),
        takeWhile((compra) => {
          const estado = String(compra.estado ?? '');
          ultimoEstado = estado;
          if (compra.emailEnmascarado) this.emailEnmascarado.set(compra.emailEnmascarado);
          this.situacion.set(situacionDe(estado));
          terminal = TERMINALES.has(estado);
          if (estado === 'LISTA') olvidarSeleccion(this.almacen);
          return !terminal;
        }, true),
        takeUntil(timer(LIMITE_MS)),
        takeUntil(parar),
        takeUntilDestroyed(),
        finalize(() => {
          // Pasó el minuto sin desenlace: un pago pendiente ya dice que se avisa por correo.
          if (!terminal && this.situacion() !== 'pendiente') {
            // Seguía esperando el pago: lo más probable es que no se haya pagado.
            this.situacion.set(
              ultimoEstado === 'ESPERANDO_PAGO' ? 'sin-pagar' : 'sigue-confirmando',
            );
          }
        }),
      )
      .subscribe();
  }
}

function situacionDe(estado: string): Situacion {
  switch (estado) {
    case 'PAGO_PENDIENTE':
      return 'pendiente';
    case 'RECHAZADO':
      return 'rechazada';
    case 'LISTA':
      return 'lista';
    case 'A_REVISAR':
      return 'revisando';
    case 'VENCIDA':
      return 'vencida';
    case 'DEVUELTA':
      return 'devuelta';
    default:
      // ESPERANDO_PAGO y PROVISIONANDO: el pago se está confirmando o el centro se está creando.
      return 'confirmando';
  }
}
