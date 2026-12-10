import { Injectable, inject } from '@angular/core';
import { HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';

import { CuentaCorrienteDeFinanciador } from '../../../api/generated/model/cuenta-corriente-de-financiador';
import { FinanciadorResponse } from '../../../api/generated/model/financiador-response';
import { FinanciadoresYPlanesService } from '../../../api/generated/api/financiadores-y-planes.service';
import { Obligacion } from '../../../api/generated/model/obligacion';
import { PagoDeFinanciador } from '../../../api/generated/model/pago-de-financiador';
import { Presentacion } from '../../../api/generated/model/presentacion';
import { PresentacionItem } from '../../../api/generated/model/presentacion-item';
import { PresentacionesService } from '../../../api/generated/api/presentaciones.service';
import { CrearPresentacion } from '../../../api/generated/model/crear-presentacion';
import { RegistrarPagoDeFinanciador } from '../../../api/generated/model/registrar-pago-de-financiador';
import { ValidacionDePresentacion } from '../../../api/generated/model/validacion-de-presentacion';
import { AjusteDePresentacion } from '../../../api/generated/model/ajuste-de-presentacion';
import { EstadoDeCuentaDeFinanciador } from '../../../api/generated/model/estado-de-cuenta-de-financiador';
import { IngresoDeFinanciador } from '../../../api/generated/model/ingreso-de-financiador';
import { LiquidacionesService } from '../../../api/generated/api/liquidaciones.service';
import { RegistrarAjusteDePresentacion } from '../../../api/generated/model/registrar-ajuste-de-presentacion';
import { ResumenDeFinanciador } from '../../../api/generated/model/resumen-de-financiador';
import { RegistrarIngresoDeFinanciador } from '../../../api/generated/model/registrar-ingreso-de-financiador';
import { SaldoDadoDeBaja } from '../../../api/generated/model/saldo-dado-de-baja';

/** Filtros de la bandeja. Todos opcionales: sin ninguno, el backend trae todo lo de la sede. */
export interface FiltroDePresentaciones {
  /** Numero de factura ("contiene") o numero de lote (DP-45). */
  readonly q?: string;
  readonly estado?: string;
  readonly financiadorId?: number;
  readonly desde?: string;
  readonly hasta?: string;
}

/**
 * Fachada de la feature sobre el cliente generado para M21 (AKINE-07.04).
 *
 * <p>Existe por lo mismo que `BillingApi`: las paginas hablan con metodos de nombre propio y los
 * specs interceptan HTTP, no un mock de esta clase. No agrega ni transforma datos —el contrato es
 * la autoridad—, solo arma los `RequestParams`.
 *
 * <p>La lista de financiadores sale de `contracting` por el cliente generado y no importando la
 * feature `contracting` (AGENT.md 4.4: un feature no importa de otro).
 */
@Injectable({ providedIn: 'root' })
export class PresentacionesApi {
  private readonly api = inject(PresentacionesService);
  private readonly financiadores = inject(FinanciadoresYPlanesService);
  private readonly liquidaciones = inject(LiquidacionesService);

  financiadoresActivos(): Observable<readonly FinanciadorResponse[]> {
    return this.financiadores.listFinanciadores({});
  }

  buscar(
    consultorioId: number,
    filtro: FiltroDePresentaciones,
  ): Observable<readonly Presentacion[]> {
    return this.api.buscarPresentacion({ consultorioId, ...filtro });
  }

  crear(consultorioId: number, crearPresentacion: CrearPresentacion): Observable<Presentacion> {
    return this.api.crear({ consultorioId, crearPresentacion });
  }

  detalle(consultorioId: number, presentacionId: number): Observable<Presentacion> {
    return this.api.detalle({ consultorioId, presentacionId });
  }

  /**
   * El lote como CSV, con la respuesta entera: el nombre del archivo viaja en
   * `Content-Disposition`.
   *
   * <p><b>El `Accept` va fijo en `text/csv`.</b> Sin el, el cliente generado negocia
   * `application/problem+json`, trata el archivo como JSON a parsear y la descarga falla con un
   * error de parseo que no dice nada.
   */
  exportar(consultorioId: number, presentacionId: number): Observable<HttpResponse<string>> {
    return this.api.exportarPresentacion({ consultorioId, presentacionId }, 'response', false, {
      httpHeaderAccept: 'text/csv',
    }) as Observable<HttpResponse<string>>;
  }

  elegibles(
    consultorioId: number,
    financiadorId: number,
    desde?: string,
    hasta?: string,
    limite?: number,
  ): Observable<readonly Obligacion[]> {
    return this.api.elegibles({ consultorioId, financiadorId, desde, hasta, limite });
  }

  agregarItem(
    consultorioId: number,
    presentacionId: number,
    obligacionId: number,
  ): Observable<PresentacionItem> {
    return this.api.agregarItem({
      consultorioId,
      presentacionId,
      agregarItemAPresentacion: { obligacionId },
    });
  }

  quitarItem(consultorioId: number, presentacionId: number, itemId: number): Observable<unknown> {
    return this.api.quitarItem({ consultorioId, presentacionId, itemId });
  }

  validar(consultorioId: number, presentacionId: number): Observable<ValidacionDePresentacion> {
    return this.api.validar({ consultorioId, presentacionId });
  }

  confirmar(consultorioId: number, presentacionId: number): Observable<Presentacion> {
    return this.api.confirmarPresentacion({ consultorioId, presentacionId });
  }

  anular(consultorioId: number, presentacionId: number, motivo: string): Observable<Presentacion> {
    return this.api.anularPresentacion({
      consultorioId,
      presentacionId,
      anularPresentacion: { motivo },
    });
  }

  registrarFactura(
    consultorioId: number,
    presentacionId: number,
    numero: string,
    fecha: string,
  ): Observable<Presentacion> {
    return this.api.registrarFactura({
      consultorioId,
      presentacionId,
      registrarFacturaDePresentacion: { numero, fecha },
    });
  }

  debitar(
    consultorioId: number,
    presentacionId: number,
    itemId: number,
    importe: number,
    motivo: string,
  ): Observable<PresentacionItem> {
    return this.api.debitar({
      consultorioId,
      presentacionId,
      itemId,
      registrarDebito: { importe, motivo },
    });
  }

  registrarPago(
    consultorioId: number,
    presentacionId: number,
    pago: RegistrarPagoDeFinanciador,
  ): Observable<PagoDeFinanciador> {
    return this.api.registrarPago({
      consultorioId,
      presentacionId,
      registrarPagoDeFinanciador: pago,
    });
  }

  pagosDelLote(
    consultorioId: number,
    presentacionId: number,
  ): Observable<readonly PagoDeFinanciador[]> {
    return this.api.pagosDelLote({ consultorioId, presentacionId });
  }

  conciliar(consultorioId: number, presentacionId: number): Observable<Presentacion> {
    return this.api.conciliar({ consultorioId, presentacionId });
  }

  cuentaCorriente(
    consultorioId: number,
    financiadorId: number,
  ): Observable<CuentaCorrienteDeFinanciador> {
    return this.api.cuentaCorriente({ consultorioId, financiadorId });
  }

  /** Que obra social esta al dia y cual debe, una fila por obra social (0.235.0). */
  estadosDeCuenta(consultorioId: number): Observable<ResumenDeFinanciador[]> {
    return this.liquidaciones.listarEstadosDeCuentaDeFinanciadores({ consultorioId });
  }

  /** Cuanto debe la obra social y desde cuando, de toda la organizacion (0.203.0). */
  estadoDeCuenta(
    consultorioId: number,
    financiadorId: number,
  ): Observable<EstadoDeCuentaDeFinanciador> {
    return this.liquidaciones.verEstadoDeCuentaDeFinanciador({ consultorioId, financiadorId });
  }

  /** Un ingreso repartido entre una o varias liquidaciones de la sede. Todo o nada. */
  registrarIngreso(
    consultorioId: number,
    financiadorId: number,
    ingreso: RegistrarIngresoDeFinanciador,
  ): Observable<IngresoDeFinanciador> {
    return this.liquidaciones.registrarIngresoDeFinanciador({
      consultorioId,
      financiadorId,
      registrarIngresoDeFinanciador: ingreso,
    });
  }

  /** Retencion o descuento sobre la liquidacion: baja el saldo y no vuelve a presentarse. */
  registrarAjuste(
    consultorioId: number,
    presentacionId: number,
    ajuste: RegistrarAjusteDePresentacion,
  ): Observable<AjusteDePresentacion> {
    return this.liquidaciones.registrarAjusteDePresentacion({
      consultorioId,
      presentacionId,
      registrarAjusteDePresentacion: ajuste,
    });
  }

  ajustesDelLote(
    consultorioId: number,
    presentacionId: number,
  ): Observable<readonly AjusteDePresentacion[]> {
    return this.liquidaciones.ajustesDePresentacion({ consultorioId, presentacionId });
  }

  /** Resigna, con motivo, el resto de una deuda del financiador cobrada en parte. */
  darDeBajaElSaldo(
    consultorioId: number,
    obligacionId: number,
    motivo: string,
    expectedVersion: number,
  ): Observable<SaldoDadoDeBaja> {
    return this.liquidaciones.darDeBajaSaldoDeObligacion({
      consultorioId,
      obligacionId,
      darDeBajaSaldoDeObligacion: { motivo, expectedVersion },
    });
  }
}
