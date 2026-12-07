import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin, Subscription } from 'rxjs';

import { EstadoDeCuentaDeFinanciador } from '../../../../api/generated/model/estado-de-cuenta-de-financiador';
import { FinanciadorResponse } from '../../../../api/generated/model/financiador-response';
import {
  MovimientoDeCaja,
  MovimientoDeCajaTipoEnum,
} from '../../../../api/generated/model/movimiento-de-caja';
import { MovimientoDelPeriodo } from '../../../../api/generated/model/movimiento-del-periodo';
import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import {
  RegistrarMovimientoDeCajaMedioEnum,
  RegistrarMovimientoDeCajaTipoEnum,
} from '../../../../api/generated/model/registrar-movimiento-de-caja';
import { ResumenDeMovimientos } from '../../../../api/generated/model/resumen-de-movimientos';
import { PERMISO_COBRO_REGISTER, PERMISO_PACIENTE_READ } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { RepartoDeIngreso } from '../../components/reparto-de-ingreso/reparto-de-ingreso';
import { traducirErrorCaja } from '../../models/caja-errors';
import { centavosDeTexto, deCentavos, importeConDecimales } from '../../models/dinero';
import {
  ORIGENES_DE_MOVIMIENTO,
  origenDeMovimientoEnPalabras,
  restaDelSaldo,
  tipoDeMovimientoEnPalabras,
} from '../../models/etiquetas-de-caja';
import { MEDIOS_DE_COBRO, medioEnPalabras } from '../../models/etiquetas-de-cobro';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import { fechaIsoEnPalabras } from '../../models/etiquetas-de-presentacion';
import {
  ETIQUETA_PESTANAS_DE_ECONOMIA,
  pestanasDeEconomia,
} from '../../models/pestanas-de-economia';
import { traducirErrorPresentacion } from '../../models/presentacion-errors';
import { BillingApi } from '../../services/billing-api';
import { CajaApi } from '../../services/caja-api';
import { PresentacionesApi } from '../../services/presentaciones-api';

type Carga = { tipo: 'cargando' } | { tipo: 'listo' } | { tipo: 'error'; mensaje: string };

type Sentido = 'INGRESO' | 'EGRESO';

/** Lo que se puede registrar desde Movimientos; cada clase arma su propio formulario. */
type ClaseDeRegistro = 'OBRA_SOCIAL' | 'PACIENTE' | 'OTRO_INGRESO' | 'FACTURA' | 'GASTO_EN_EL_ACTO';

interface OpcionDeClase {
  readonly clase: ClaseDeRegistro;
  readonly etiqueta: string;
  readonly descripcion: string;
}

/** El servidor devuelve hasta 200; con más, se pide acotar las fechas. */
const LIMITE_DEL_PERIODO = 200;

/** Lunes de la semana de `hoy` (AAAA-MM-DD), sin depender de la zona del navegador. */
function lunesDe(hoy: string): string {
  const fecha = new Date(`${hoy}T12:00:00Z`);
  const dia = fecha.getUTCDay();
  fecha.setUTCDate(fecha.getUTCDate() - (dia === 0 ? 6 : dia - 1));
  return fecha.toISOString().slice(0, 10);
}

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Movimientos de la sede: una sola lista de todo lo que movió plata —cobros, pagos de obras
 * sociales, pagos de egresos, registros manuales, reintegros y reversiones—, con o sin caja, y el
 * lugar único para registrar un ingreso o un egreso. Se elige Ingreso o Egreso y después qué es;
 * el formulario se adapta.
 *
 * <p>Obligación, Cobro y Caja siguen siendo tres cosas (regla maestra 5): esta pantalla sólo
 * registra lo manual; el cobro a un paciente se hace en su pantalla de cobro, el pago de una obra
 * social se reparte entre sus liquidaciones y una factura nace como egreso en borrador.
 */
@Component({
  selector: 'app-movimientos-page',
  imports: [
    CabeceraDePagina,
    Pestanas,
    Ayuda,
    Alerta,
    EstadoVacio,
    Filtros,
    Icono,
    PanelLateral,
    ColumnaOrdenable,
    PieDeTabla,
    RouterLink,
    NgTemplateOutlet,
    RepartoDeIngreso,
  ],
  templateUrl: './movimientos-page.html',
  styleUrls: ['../../billing.css', '../../economia.css', './movimientos-page.css'],
})
export class MovimientosPage {
  private readonly caja = inject(CajaApi);
  private readonly billing = inject(BillingApi);
  private readonly presentaciones = inject(PresentacionesApi);
  private readonly tenant = inject(TenantContextStore);
  private readonly dia = inject(DiaDeLaSede);
  private readonly avisos = inject(AvisosStore);
  private readonly permisos = inject(PermissionsStore);

  protected readonly pestanas = pestanasDeEconomia(this.permisos);
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_ECONOMIA;

  protected readonly fecha = fechaIsoEnPalabras;
  protected readonly tipoEnPalabras = tipoDeMovimientoEnPalabras;
  protected readonly origenEnPalabras = origenDeMovimientoEnPalabras;
  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly restaDelSaldo = restaDelSaldo;
  protected readonly importeConDecimales = importeConDecimales;
  protected readonly origenes = ORIGENES_DE_MOVIMIENTO;
  protected readonly medios = MEDIOS_DE_COBRO;
  protected readonly tipos = Object.values(MovimientoDeCajaTipoEnum);

  // ------------------------------------------------------------------ Listado

  protected readonly desde = signal(lunesDe(this.dia.hoy()));
  protected readonly hasta = signal(this.dia.hoy());
  protected readonly busqueda = signal('');
  protected readonly filtroTipo = signal('');
  protected readonly filtroOrigen = signal('');
  protected readonly filtroMedio = signal('');

  protected readonly carga = signal<Carga>({ tipo: 'cargando' });
  private readonly todos = signal<readonly MovimientoDelPeriodo[]>([]);
  protected readonly resumen = signal<ResumenDeMovimientos | null>(null);
  protected readonly recortado = computed(() => this.todos().length >= LIMITE_DEL_PERIODO);

  protected readonly filtrosActivos = computed(
    () =>
      [this.filtroTipo(), this.filtroOrigen(), this.filtroMedio()].filter((f) => f !== '').length,
  );

  protected readonly filas = computed(() => {
    const texto = sinTildes(this.busqueda().trim());
    const tipo = this.filtroTipo();
    const origen = this.filtroOrigen();
    const medio = this.filtroMedio();
    return this.todos().filter(({ movimiento, contraparte }) => {
      const m = movimiento ?? {};
      return (
        (tipo === '' || m.tipo === tipo) &&
        (origen === '' || m.tipoOrigen === origen) &&
        (medio === '' || m.medio === medio) &&
        (texto === '' ||
          sinTildes(`${m.concepto ?? ''} ${contraparte?.nombre ?? ''}`).includes(texto))
      );
    });
  });

  protected readonly tabla = tablaLocal(this.filas, {
    columnas: {
      fecha: (f) => `${f.movimiento?.fechaNegocio ?? ''} ${f.movimiento?.registradoEn ?? ''}`,
      tipo: (f) => tipoDeMovimientoEnPalabras(f.movimiento?.tipo),
      origen: (f) => origenDeMovimientoEnPalabras(f.movimiento?.tipoOrigen),
      quien: (f) => f.contraparte?.nombre ?? f.movimiento?.concepto,
      medio: (f) => medioEnPalabras(f.movimiento?.medio),
      importe: (f) => (restaDelSaldo(f.movimiento?.tipo) ? -1 : 1) * (f.movimiento?.importe ?? 0),
    },
  });

  // ------------------------------------------------------------------ Registrar

  protected readonly panelAbierto = signal(false);
  protected readonly sentido = signal<Sentido>('INGRESO');
  protected readonly clase = signal<ClaseDeRegistro | null>(null);

  protected readonly opcionesDeClase = computed<readonly OpcionDeClase[]>(() => {
    const cobra = this.permisos.tiene(PERMISO_COBRO_REGISTER);
    if (this.sentido() === 'INGRESO') {
      return [
        ...(cobra
          ? [
              {
                clase: 'OBRA_SOCIAL' as const,
                etiqueta: 'Pago de una obra social',
                descripcion: 'Una transferencia que paga una o más liquidaciones presentadas.',
              },
              {
                clase: 'PACIENTE' as const,
                etiqueta: 'Cobro a un paciente',
                descripcion: 'Lo que paga un paciente: sesiones, coseguro o un anticipo.',
              },
            ]
          : []),
        {
          clase: 'OTRO_INGRESO',
          etiqueta: 'Otro ingreso',
          descripcion: 'Plata que entra sin deuda detrás: cambio para el día, un aporte.',
        },
      ];
    }
    return [
      {
        clase: 'FACTURA',
        etiqueta: 'Factura o deuda a pagar',
        descripcion: 'Honorarios, alquiler, servicios: queda registrada y se paga después.',
      },
      {
        clase: 'GASTO_EN_EL_ACTO',
        etiqueta: 'Gasto pagado en el acto',
        descripcion: 'Un gasto menor que sale ahora: insumos, un envío, un retiro.',
      },
    ];
  });

  // Obra social
  protected readonly financiadores = signal<readonly FinanciadorResponse[]>([]);
  protected readonly financiadorId = signal<number | null>(null);
  protected readonly cuentaDeFinanciador = signal<EstadoDeCuentaDeFinanciador | null>(null);
  protected readonly cargaDeFinanciador = signal<Carga | null>(null);

  // Paciente
  protected readonly puedeBuscarPacientes = computed(() =>
    this.permisos.tiene(PERMISO_PACIENTE_READ),
  );
  protected readonly textoPaciente = signal('');
  protected readonly pacientes = signal<readonly PersonaResponse[] | null>(null);
  protected readonly buscandoPaciente = signal(false);
  protected readonly errorPaciente = signal('');

  // Manual (otro ingreso o gasto en el acto)
  protected readonly cajaAbierta = signal<boolean | null>(null);
  // Un pedido nuevo (o un cambio de sede) cancela el anterior: la respuesta que llega tarde no pisa la vigente.
  private pedidoDeLista?: Subscription;
  private pedidoDeCuenta?: Subscription;
  private pedidoDePacientes?: Subscription;
  private pedidoDeCaja?: Subscription;
  private pedidoDeFinanciadores?: Subscription;
  /** Día de negocio de la caja abierta: si no es hoy, lo que se registre queda en ese día. */
  protected readonly fechaDeLaCajaAbierta = signal<string | null>(null);
  protected readonly cajaDeOtroDia = computed(() => {
    const fecha = this.fechaDeLaCajaAbierta();
    return fecha !== null && fecha !== this.dia.hoy() ? fecha : null;
  });
  protected readonly importeManual = signal('');
  protected readonly medioManual = signal<string>(RegistrarMovimientoDeCajaMedioEnum.EFECTIVO);
  protected readonly conceptoManual = signal('');
  protected readonly enviandoManual = signal(false);
  protected readonly errorManual = signal('');
  private claveManual = nuevaClaveDeIntento();

  protected readonly importeManualInvalido = computed(
    () => this.importeManual().trim() !== '' && (centavosDeTexto(this.importeManual()) ?? 0) <= 0,
  );
  protected readonly manualValido = computed(() => {
    const centavos = centavosDeTexto(this.importeManual());
    return centavos !== null && centavos > 0 && this.conceptoManual().trim() !== '';
  });

  constructor() {
    this.dia.alinear(
      () => this.hasta(),
      (hoy) => {
        this.hasta.set(hoy);
        this.desde.set(lunesDe(hoy));
        this.cargar();
      },
    );
    effect(() => {
      // Cambiar de sede u organización no puede dejar movimientos de la anterior.
      this.tenant.contextEpoch();
      untracked(() => {
        this.cancelarPedidosDelPanel();
        this.pedidoDeFinanciadores?.unsubscribe();
        this.enviandoManual.set(false);
        this.cerrarPanel();
        this.financiadores.set([]);
        this.cargar();
      });
    });
  }

  protected cargar(): void {
    const consultorioId = this.tenant.consultorioId();
    const desde = this.desde();
    const hasta = this.hasta();
    if (consultorioId === null) {
      this.pedidoDeLista?.unsubscribe();
      this.carga.set({ tipo: 'error', mensaje: 'Elegí una sede para ver sus movimientos.' });
      return;
    }
    if (desde === '' || hasta === '' || desde > hasta) {
      this.pedidoDeLista?.unsubscribe();
      this.carga.set({ tipo: 'error', mensaje: 'La fecha desde no puede ser posterior a hasta.' });
      return;
    }
    this.carga.set({ tipo: 'cargando' });
    this.pedidoDeLista?.unsubscribe();
    this.pedidoDeLista = forkJoin({
      lista: this.caja.movimientosDelPeriodo({
        consultorioId,
        desde,
        hasta,
        limite: LIMITE_DEL_PERIODO,
        desplazamiento: 0,
      }),
      resumen: this.caja.resumenDeMovimientos(consultorioId, desde, hasta),
    }).subscribe({
      next: ({ lista, resumen }) => {
        this.todos.set(lista);
        this.resumen.set(resumen);
        this.carga.set({ tipo: 'listo' });
      },
      error: (error: unknown) => {
        this.todos.set([]);
        this.resumen.set(null);
        this.carga.set({ tipo: 'error', mensaje: traducirErrorCaja(error).mensaje });
      },
    });
  }

  protected cambiarDesde(valor: string): void {
    this.desde.set(valor);
    this.cargar();
  }

  protected cambiarHasta(valor: string): void {
    this.hasta.set(valor);
    this.cargar();
  }

  protected limpiarFiltros(): void {
    this.filtroTipo.set('');
    this.filtroOrigen.set('');
    this.filtroMedio.set('');
    this.busqueda.set('');
  }

  protected importe(valor: number | undefined): string {
    return importeEnPalabras(valor, 'ARS');
  }

  protected importeConSigno(movimiento: MovimientoDeCaja | undefined): string {
    const texto = importeEnPalabras(movimiento?.importe, movimiento?.moneda);
    return restaDelSaldo(movimiento?.tipo) ? `− ${texto}` : `+ ${texto}`;
  }

  /** Adónde lleva el nombre de quien pagó o cobró: su cuenta, su estado de cuenta o el egreso. */
  protected enlaceDe(fila: MovimientoDelPeriodo): readonly (string | number)[] | null {
    const c = fila.contraparte;
    if (c?.id === undefined) {
      return null;
    }
    switch (c.tipo) {
      case 'PACIENTE':
        return ['/pacientes', c.id, 'cuenta-corriente'];
      case 'FINANCIADOR':
        return ['/presentaciones/obras-sociales', c.id];
      case 'EGRESO':
        return ['/egresos', c.id];
      default:
        return null;
    }
  }

  // ------------------------------------------------------------------ Panel

  protected abrirPanel(): void {
    this.sentido.set('INGRESO');
    this.clase.set(null);
    this.panelAbierto.set(true);
  }

  protected cerrarPanel(): void {
    if (this.enviandoManual()) {
      return;
    }
    this.cancelarPedidosDelPanel();
    this.panelAbierto.set(false);
    this.clase.set(null);
    this.financiadorId.set(null);
    this.cuentaDeFinanciador.set(null);
    this.cargaDeFinanciador.set(null);
    this.textoPaciente.set('');
    this.pacientes.set(null);
    this.errorPaciente.set('');
    this.importeManual.set('');
    this.conceptoManual.set('');
    this.errorManual.set('');
  }

  private cancelarPedidosDelPanel(): void {
    this.pedidoDeCuenta?.unsubscribe();
    this.pedidoDePacientes?.unsubscribe();
    this.pedidoDeCaja?.unsubscribe();
    this.buscandoPaciente.set(false);
  }

  protected elegirSentido(sentido: Sentido): void {
    if (this.sentido() !== sentido) {
      this.sentido.set(sentido);
      this.clase.set(null);
    }
  }

  protected elegirClase(clase: ClaseDeRegistro): void {
    this.clase.set(clase);
    this.errorManual.set('');
    if (clase === 'OBRA_SOCIAL' && this.financiadores().length === 0) {
      this.pedidoDeFinanciadores?.unsubscribe();
      this.pedidoDeFinanciadores = this.presentaciones.financiadoresActivos().subscribe({
        next: (lista) => this.financiadores.set(lista),
        error: () => this.financiadores.set([]),
      });
    }
    if (clase === 'OTRO_INGRESO' || clase === 'GASTO_EN_EL_ACTO') {
      this.claveManual = nuevaClaveDeIntento();
      this.leerCaja();
    }
  }

  // Obra social

  protected elegirFinanciador(valor: string): void {
    const id = valor === '' ? null : Number(valor);
    this.financiadorId.set(id);
    this.cuentaDeFinanciador.set(null);
    this.cargarCuentaDeFinanciador();
  }

  protected cargarCuentaDeFinanciador(): void {
    const consultorioId = this.tenant.consultorioId();
    const financiadorId = this.financiadorId();
    this.pedidoDeCuenta?.unsubscribe();
    if (consultorioId === null || financiadorId === null) {
      this.cargaDeFinanciador.set(null);
      return;
    }
    this.cargaDeFinanciador.set({ tipo: 'cargando' });
    this.pedidoDeCuenta = this.presentaciones
      .estadoDeCuenta(consultorioId, financiadorId)
      .subscribe({
        next: (cuenta) => {
          this.cuentaDeFinanciador.set(cuenta);
          this.cargaDeFinanciador.set({ tipo: 'listo' });
        },
        error: (error: unknown) =>
          this.cargaDeFinanciador.set({
            tipo: 'error',
            mensaje: traducirErrorPresentacion(error).mensaje,
          }),
      });
  }

  protected ingresoDeFinanciadorRegistrado(): void {
    this.cerrarPanel();
    this.cargar();
  }

  // Paciente

  protected buscarPaciente(evento: Event): void {
    evento.preventDefault();
    const texto = this.textoPaciente().trim();
    if (texto.length < 2 || this.buscandoPaciente()) {
      return;
    }
    this.buscandoPaciente.set(true);
    this.errorPaciente.set('');
    this.pedidoDePacientes = this.billing.buscarPacientes(texto).subscribe({
      next: (lista) => {
        this.buscandoPaciente.set(false);
        this.pacientes.set(lista);
      },
      error: () => {
        this.buscandoPaciente.set(false);
        this.pacientes.set(null);
        this.errorPaciente.set('No pudimos buscar pacientes. Volvé a intentar.');
      },
    });
  }

  protected nombreDe(persona: PersonaResponse): string {
    return [persona.apellido, persona.nombre].filter(Boolean).join(', ');
  }

  // Manual

  private leerCaja(): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null) {
      return;
    }
    this.cajaAbierta.set(null);
    this.fechaDeLaCajaAbierta.set(null);
    this.pedidoDeCaja?.unsubscribe();
    this.pedidoDeCaja = this.caja.jornadaAbierta(consultorioId).subscribe({
      next: (jornadas) => {
        this.cajaAbierta.set(jornadas.length > 0);
        this.fechaDeLaCajaAbierta.set(jornadas[0]?.fechaNegocio ?? null);
      },
      // Si no se pudo leer, se deja intentar: el servidor dirá si la caja está cerrada.
      error: () => this.cajaAbierta.set(true),
    });
  }

  protected cambiarImporteManual(valor: string): void {
    // El blur reescribe el importe con decimales: si no cambió, la clave se conserva para que un reintento no duplique.
    const mismoMonto = centavosDeTexto(valor) === centavosDeTexto(this.importeManual());
    this.importeManual.set(valor);
    if (!mismoMonto) {
      this.claveManual = nuevaClaveDeIntento();
    }
  }

  protected cambiarMedioManual(valor: string): void {
    this.medioManual.set(valor);
    this.claveManual = nuevaClaveDeIntento();
  }

  protected cambiarConceptoManual(valor: string): void {
    this.conceptoManual.set(valor);
    this.claveManual = nuevaClaveDeIntento();
  }

  protected registrarManual(evento: Event): void {
    evento.preventDefault();
    const consultorioId = this.tenant.consultorioId();
    const centavos = centavosDeTexto(this.importeManual());
    if (
      consultorioId === null ||
      centavos === null ||
      !this.manualValido() ||
      this.cajaAbierta() === false ||
      this.enviandoManual()
    ) {
      return;
    }
    const concepto = this.conceptoManual().trim();
    const tipo =
      this.clase() === 'GASTO_EN_EL_ACTO'
        ? RegistrarMovimientoDeCajaTipoEnum.EGRESO
        : RegistrarMovimientoDeCajaTipoEnum.INGRESO;
    this.enviandoManual.set(true);
    this.errorManual.set('');
    this.caja
      .registrarMovimiento(consultorioId, {
        tipo,
        medio: this.medioManual() as RegistrarMovimientoDeCajaMedioEnum,
        importe: deCentavos(centavos),
        concepto,
        idempotencyKey: this.claveManual,
      })
      .subscribe({
        next: () => {
          this.enviandoManual.set(false);
          this.avisos.exito(
            tipo === RegistrarMovimientoDeCajaTipoEnum.EGRESO
              ? 'Gasto registrado'
              : 'Ingreso registrado',
            { descripcion: `${concepto} · ${this.importe(deCentavos(centavos))}` },
          );
          this.cerrarPanel();
          this.cargar();
        },
        error: (error: unknown) => {
          this.enviandoManual.set(false);
          const traducido = traducirErrorCaja(error);
          if (traducido.renovarClave === true) {
            this.claveManual = nuevaClaveDeIntento();
          }
          this.errorManual.set(traducido.mensaje);
        },
      });
  }
}
