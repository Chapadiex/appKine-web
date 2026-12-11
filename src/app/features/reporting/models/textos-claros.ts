/**
 * Los textos de los reportes en palabras de todos los dias (rediseño del 10/12/2026).
 *
 * <p>La api manda etiquetas, fuentes, criterios, titulos de seccion y columnas escritos para quien
 * conoce el sistema: "devengado", "imputado", "financiador", "lote", "naturaleza". La pantalla los
 * muestra con un texto claro **por clave** (nunca por etiqueta: la etiqueta puede cambiar y la
 * clave es contrato). Lo que no esta en un mapa pasa por {@link textoClaro}, que reemplaza la jerga
 * conocida; asi un indicador nuevo de la api no aparece con palabras tecnicas.
 *
 * <p>No toca la api ni el CSV: el CSV sigue saliendo con los textos del servidor.
 */

/** Etiqueta visible de cada indicador, por su `clave`. */
export const ETIQUETAS: Readonly<Record<string, string>> = {
  // Economia
  devengado: 'Producido',
  'devengado-anulado': 'Producido que se anuló',
  'deuda-vigente': 'Lo que te deben',
  cobrado: 'Cobrado',
  'caja-ingresos-efectivo': 'Efectivo que entró a la caja',
  'caja-egresos-efectivo': 'Efectivo que salió de la caja',
  'caja-diferencias-de-arqueo': 'Diferencias al contar la caja',
  'egresos-confirmados': 'Gastos',
  'egresos-saldo-pendiente': 'Gastos por pagar',
  'conciliacion-cobrado-efectivo': 'Cobrado en efectivo',
  'conciliacion-caja-de-cobros': 'Efectivo de cobros que entró a la caja',
  'conciliacion-diferencia': 'Diferencia entre cobros y caja',
  // Obras sociales y prepagas
  prestado: 'Atendido',
  presentado: 'Presentado para cobrar',
  facturado: 'Facturado',
  debitado: 'Descontado por la obra social',
  'cobrado-de-lotes-del-periodo': 'Cobrado de lo presentado',
  'cobrado-de-financiadores': 'Cobrado en el período',
  pendiente: 'Falta cobrar',
  // Turnos
  'turnos-totales': 'Turnos',
  'turnos-reservados': 'Reservados',
  'turnos-confirmados': 'Confirmados',
  'turnos-en-espera': 'En la sala de espera',
  'turnos-reprogramados': 'Cambiados de día u hora',
  'turnos-cancelados': 'Cancelados',
  'turnos-ausentes': 'Ausentes',
  'tasa-ausentismo': 'Ausentismo',
  // Sesiones y casos
  'sesiones-cerradas': 'Sesiones atendidas',
  'sesiones-en-borrador': 'Sesiones sin cerrar',
  'sesiones-con-caso': 'Con tratamiento abierto',
  'sesiones-sin-caso': 'Sin tratamiento abierto',
  'asistencia-presente': 'El paciente vino',
  'asistencia-ausente': 'El paciente faltó',
  'casos-activos-al-corte': 'Tratamientos en curso',
  'casos-abiertos-en-el-periodo': 'Tratamientos nuevos',
  'casos-cerrados-en-el-periodo': 'Tratamientos terminados',
  // Clases
  'clases-programadas': 'Programadas',
  'clases-dictadas': 'Dictadas',
  'clases-en-curso': 'En curso',
  'clases-por-dictar': 'Por dictar',
  'clases-canceladas': 'Canceladas',
  'clases-capacidad-ofrecida': 'Lugares que había',
  'clases-lugares-ocupados': 'Lugares ocupados',
  'clases-ocupacion': 'Ocupación',
  'participacion-inscripciones': 'Inscripciones',
  'participacion-inscriptos': 'Inscriptos con lugar',
  'participacion-confirmadas': 'Confirmadas',
  'participacion-canceladas': 'Inscripciones canceladas',
  'participacion-en-espera': 'En lista de espera',
  'participacion-promovidas': 'Pasaron de la espera a tener lugar',
  'participacion-asistencias': 'Asistencias tomadas',
  'participacion-presentes': 'Vinieron a horario',
  'participacion-presentes-tarde': 'Vinieron tarde',
  'participacion-ausentes': 'Faltaron',
  'participacion-asistencias-corregidas': 'Asistencias corregidas',
  'participacion-tasa-asistencia': 'Asistencia',
  // Pases y abonos
  'pases-packs-vendidos': 'Packs vendidos',
  'pases-packs-vigentes': 'Packs vigentes',
  'pases-packs-vencidos': 'Packs vencidos',
  'pases-packs-anulados': 'Packs anulados',
  'pases-abonos-vendidos': 'Abonos vendidos',
  'pases-abonos-vigentes': 'Abonos vigentes',
  'pases-abonos-vencidos': 'Abonos vencidos',
  'pases-abonos-anulados': 'Abonos anulados',
  'pases-abonos-renovados': 'Abonos renovados',
  'pases-creditos-vendidos': 'Vendidos',
  'pases-creditos-consumidos': 'Usados',
  'pases-creditos-vencidos': 'Vencidos sin usar',
  'pases-creditos-devueltos': 'Devueltos',
  'pases-creditos-ajustados': 'Ajustes a mano',
  'pases-creditos-disponibles': 'Créditos sin usar',
  // Continuidad
  'continuidad-altas': 'Altas',
  'continuidad-personas-con-alta': 'Personas con alta',
  'continuidad-a-clinico': 'Siguen en un servicio clínico',
  'continuidad-a-terapeutico': 'Pasan a un servicio terapéutico',
  'continuidad-a-preventivo': 'Pasan a un servicio preventivo',
  'continuidad-a-bienestar': 'Pasan a un servicio de bienestar',
  'continuidad-tasa-preventivo': 'Siguen con algo preventivo',
  // Ingresos por servicio
  'servicios-devengado-prestaciones': 'Atenciones individuales',
  'servicios-devengado-clases': 'Clases',
  'servicios-devengado-packs': 'Packs',
  'servicios-devengado-abonos': 'Abonos',
  'servicios-cobrado-prestaciones': 'Cobrado de atenciones individuales',
  'servicios-cobrado-clases': 'Cobrado de clases',
  'servicios-cobrado-packs': 'Cobrado de packs',
  'servicios-cobrado-abonos': 'Cobrado de abonos',
  'servicios-anticipos-sin-imputar': 'Pagos por adelantado sin usar',
  'servicios-caja-cobrado': 'Cobrado (todos los medios)',
  'servicios-caja-imputado': 'Cobrado y aplicado a un servicio',
  'servicios-caja-sin-imputar': 'Cobrado por adelantado',
  'servicios-creditos-vendidos': 'Créditos vendidos',
  'servicios-creditos-consumidos': 'Créditos usados',
  'servicios-creditos-devueltos': 'Créditos devueltos',
  'rentabilidad-ingresos': 'Producido',
  'rentabilidad-egresos-imputados': 'Gastos de cada servicio',
  'rentabilidad-egresos-sin-imputar': 'Gastos generales',
  'rentabilidad-margen-de-servicios': 'Ganancia de los servicios',
  'rentabilidad-resultado': 'Resultado',
};

/**
 * De donde sale un numero, en palabras claras, para las claves cuya fuente o criterio de la api
 * usan jerga que el reemplazo generico no deja bien.
 */
export const ORIGENES: Readonly<Record<string, { fuente?: string; criterio?: string }>> = {
  presentado: {
    fuente: 'Presentaciones a obras sociales y prepagas',
    criterio: 'Las presentaciones cuyo período toca el del reporte, ya enviadas o facturadas.',
  },
  facturado: {
    fuente: 'Presentaciones a obras sociales y prepagas',
    criterio: 'Las presentaciones cuyo período toca el del reporte, ya facturadas.',
  },
  debitado: {
    fuente: 'Presentaciones a obras sociales y prepagas',
    criterio: 'Lo que la obra social no reconoció de las presentaciones del período.',
  },
  'cobrado-de-lotes-del-periodo': {
    fuente: 'Presentaciones a obras sociales y prepagas',
    criterio: 'Lo cobrado de las presentaciones cuyo período toca el del reporte.',
  },
  'cobrado-de-financiadores': {
    fuente: 'Pagos de obras sociales y prepagas',
    criterio: 'Por el día en que pagó la obra social, no el día en que se cargó el pago.',
  },
  pendiente: {
    fuente: 'Presentaciones a obras sociales y prepagas',
    criterio:
      'De las presentaciones del período, lo que todavía falta cobrar de cada una. Cambia si ' +
      'cambia el período.',
  },
  'servicios-anticipos-sin-imputar': {
    fuente: 'Cobros registrados',
    criterio:
      'De los cobros del período, lo que todavía no se aplicó a ninguna deuda. Cambia si ' +
      'cambia el período. No cuenta cobros anulados.',
  },
  'conciliacion-diferencia': {
    fuente: 'Cobrado en efectivo menos el efectivo de cobros que entró a la caja',
    criterio:
      'Si no da cero, hay plata cobrada en efectivo que no entró a ninguna caja, o al revés.',
  },
};

/** Titulo visible de una seccion, por su nombre estable. */
export const TITULOS_DE_SECCION: Readonly<Record<string, string>> = {
  turnos: 'Turnos',
  sesiones: 'Sesiones',
  casos: 'Tratamientos',
  economia: 'Plata del período',
  financiadores: 'Obras sociales y prepagas',
  clases: 'Clases',
  participacion: 'Inscripciones y asistencia',
  pases: 'Pases y abonos',
  continuidad: 'Continuidad',
  'ingresos-por-servicio': 'Producido por servicio',
  'caja-por-servicio': 'Cobrado por servicio',
  'creditos-por-servicio': 'Créditos por servicio',
  'rentabilidad-por-servicio': 'Ganancia por servicio',
};

/** Encabezado visible de una columna de detalle, por el titulo que manda la api. */
export const COLUMNAS: Readonly<Record<string, string>> = {
  Financiador: 'Obra social o prepaga',
  Prestado: 'Atendido',
  Debitado: 'Descontado',
  Naturaleza: 'Tipo de servicio',
  Oferta: 'Práctica o clase',
  Concepto: 'Qué se vendió',
  Devengado: 'Producido',
  'Cobrado imputado': 'Cobrado',
  'Ingresos (devengado)': 'Producido',
  'Egresos imputados': 'Gastos del servicio',
  'Código del caso': 'Tratamiento',
  'Capacidad efectiva': 'Lugares',
  'Lugares ocupados': 'Ocupados',
  // Las celdas ya llevan el "%" ("75 %"): el encabezado no lo repite.
  'Ocupacion %': 'Ocupación',
  Movimientos: 'Cantidad',
  'Tarjeta de debito': 'Tarjeta de débito',
  'Tarjeta de credito': 'Tarjeta de crédito',
};

/**
 * Codigos que la api manda en una columna cuyo nombre no dice que sea vocabulario. "Producto" en
 * Creditos por servicio es el tipo del pase (`TipoProducto`: PACK, ABONO); en Pases y abonos es el
 * nombre que cargo el centro, que no esta en este mapa y se deja como viene.
 */
export const CODIGOS_POR_COLUMNA: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Producto: { PACK: 'Pack', ABONO: 'Abono' },
};

/**
 * Columnas de plata por el titulo que manda la api. Hace falta el titulo y no solo la celda: la api
 * manda `BigDecimal.ZERO.toPlainString()`, que es "0" y no "0.00", y una columna toda en cero no
 * tiene ninguna celda que la delate.
 */
export const COLUMNAS_DE_PLATA: ReadonlySet<string> = new Set([
  // Obras sociales y prepagas
  'Prestado',
  'Presentado',
  'Facturado',
  'Debitado',
  'Cobrado',
  'Pendiente',
  // Producido, cobrado y ganancia por servicio
  'Devengado',
  'Cobrado imputado',
  'Ingresos (devengado)',
  'Egresos imputados',
  'Resultado',
  'Total',
  'Efectivo',
  'Transferencia',
  'Tarjeta de debito',
  'Tarjeta de credito',
  'Otro medio',
]);

/** Celdas que la api escribe entre parentesis para filas que no son de un servicio. */
export const CELDAS: Readonly<Record<string, string>> = {
  '(sin imputar)': '(sin servicio)',
  '(egresos sin oferta)': '(gastos generales)',
  '(anticipos y saldo a favor)': '(pagos por adelantado)',
};

/** Advertencias de la api, por su `codigo`. La de pases trae una cantidad que se conserva. */
export function advertenciaClara(codigo: string | undefined, detalle: string | undefined): string {
  switch (codigo) {
    case 'sin-devengado-de-financiador':
      return (
        'En el período no hubo atenciones a cargo de una obra social ni presentaciones. Una ' +
        'sesión queda a cargo de la obra social cuando la práctica la acepta, el paciente tiene ' +
        'la cobertura vigente y la sede tiene convenio con precio para esa práctica; si falta ' +
        'algo de eso, se cobra como particular.'
      );
    case 'rentabilidad-sin-costos':
      return (
        'Ningún gasto del período está asignado a un servicio, así que la ganancia de cada ' +
        'servicio es igual a lo que produjo. Para verla, al cargar un gasto elegí el servicio.'
      );
    case 'saldo-de-pase-no-reconcilia': {
      const cantidad = /^\d+/.exec(detalle ?? '')?.[0];
      const cuantos =
        cantidad === undefined
          ? 'Algunos pases'
          : cantidad === '1'
            ? '1 pase'
            : `${cantidad} pases`;
      return (
        `${cuantos} de la sede tienen un saldo de créditos que no coincide con sus movimientos. ` +
        'El total de créditos sin usar no es confiable hasta revisarlos.'
      );
    }
    default:
      return textoClaro(detalle || codigo || '');
  }
}

/**
 * Reemplazos de jerga para los textos que no tienen un mapa propio. Van de lo mas largo a lo mas
 * corto, asi "egresos sin imputar" no queda como "gastos sin imputar".
 */
const JERGA: readonly (readonly [RegExp, string])[] = [
  [/egresos imputados a servicios/gi, 'gastos asignados a un servicio'],
  [/egresos sin imputar/gi, 'gastos generales'],
  [/sin imputar/gi, 'sin aplicar a un servicio'],
  [/imputad([oa]s?)/gi, 'aplicad$1'],
  [/egresos/gi, 'gastos'],
  [/egreso/gi, 'gasto'],
  [/devengad([oa]s?)/gi, 'producid$1'],
  [/\bal financiador\b/gi, 'a la obra social'],
  [/\bdel financiador\b/gi, 'de la obra social'],
  [/\bel financiador\b/gi, 'la obra social'],
  [/\bun financiador\b/gi, 'una obra social'],
  [/\bdel lote\b/gi, 'de la presentación'],
  [/\bal lote\b/gi, 'a la presentación'],
  [/\bel lote\b/gi, 'la presentación'],
  [/\bun lote\b/gi, 'una presentación'],
  [/\blos lotes\b/gi, 'las presentaciones'],
  [/financiadores/gi, 'obras sociales y prepagas'],
  [/financiador/gi, 'obra social o prepaga'],
  [/\blotes\b/gi, 'presentaciones'],
  [/\blote\b/gi, 'presentación'],
  [/naturaleza/gi, 'tipo de servicio'],
];

/** Un texto de la api con la jerga conocida en palabras de todos los dias. */
export function textoClaro(texto: string): string {
  let claro = texto;
  for (const [patron, reemplazo] of JERGA) {
    claro = claro.replace(patron, (encontrado, ...grupos) => {
      const nuevo = reemplazo.replace(/\$1/g, String(grupos[0] ?? ''));
      return /^[A-ZÁÉÍÓÚ]/.test(encontrado) ? mayuscula(nuevo) : nuevo;
    });
  }
  return claro;
}

function mayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** La etiqueta clara de un indicador o de una serie. */
export function etiquetaClara(clave: string | undefined, etiqueta: string | undefined): string {
  return (clave && ETIQUETAS[clave]) || textoClaro(etiqueta || clave || '');
}

/** El titulo claro de una seccion. */
export function tituloClaro(seccion: string | undefined, titulo?: string): string {
  return (seccion && TITULOS_DE_SECCION[seccion]) || textoClaro(titulo || seccion || '');
}

/** El encabezado claro de una columna de detalle. */
export function columnaClara(columna: string): string {
  return COLUMNAS[columna] ?? textoClaro(columna);
}

/** De donde sale un numero, en claro. */
export function origenClaro(
  clave: string | undefined,
  fuente: string | undefined,
  criterio: string | undefined,
): { fuente: string; criterio: string } {
  const propio = clave ? ORIGENES[clave] : undefined;
  return {
    fuente: propio?.fuente ?? textoClaro(fuente ?? ''),
    criterio: propio?.criterio ?? textoClaro(criterio ?? ''),
  };
}
