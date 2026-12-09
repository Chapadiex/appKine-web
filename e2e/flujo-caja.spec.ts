import { Page, Locator } from '@playwright/test';

import { expect, ingresar, navegar, problemaDe, respuestaDe, test } from './support/agenda-real';
import {
  ApiAkine,
  abrirLaCaja,
  DIAS,
  cajaAbierta,
  cerrarSesionDelTurno,
  comoProfesional,
  crearOferta,
  crearPersona,
  dejarLaCajaCerrada,
  diaDeTrabajo,
  fijarPrecio,
  moverLaCaja,
  obligacionesDe,
  reservar,
  uriDeProblema,
} from './support/sembrado';
import { cerrarAvisos } from './support/avisos';

/**
 * E2E de la caja diaria (F-6, M20) y del cobro en efectivo que entra en ella (M19), contra el
 * backend REAL.
 *
 * <h2>Uno detras de otro, y siempre arrancando con la caja cerrada</h2>
 *
 * <p>La caja es UNA por sede (`uk_jornada_caja_abierta`) y el centro de la corrida es uno solo.
 * Dos tests que la abren a la vez se pisan: uno recibe `caja-ya-abierta` y el otro arquea
 * movimientos ajenos. Por eso los dos tests que la usan viven en este archivo y corren en orden
 * en el mismo worker (`mode: 'default'`), y cada uno empieza cerrando lo que haya quedado abierto
 * —por la API, arqueando el teorico— por si el anterior fallo a mitad de camino. Cerrar y volver
 * a abrir el mismo dia es valido: V54 no tiene unique sobre `fecha_negocio` (mañana y tarde).
 *
 * <p>Ningun otro spec usa efectivo: el prepago y el pago del financiador van por transferencia.
 */
test.describe.configure({ mode: 'default' });

/** El valor de una fila `<dt>`/`<dd>` de la tarjeta de la jornada. */
function dato(page: Page, termino: string): Locator {
  return page.locator('dt', { hasText: termino }).locator('xpath=following-sibling::dd[1]');
}

/** Fila de la tabla de movimientos por su concepto (unico por test). */
function movimiento(page: Page, concepto: string | RegExp): Locator {
  return page
    .getByRole('region', { name: 'Listado de movimientos' })
    .getByRole('row')
    .filter({ hasText: concepto });
}

test.describe('Caja diaria contra el backend real', () => {
  test.beforeEach(async ({ page, api, centro }) => {
    await dejarLaCajaCerrada(api, centro);
    await ingresar(page, centro);
  });

  test('abrir, movimiento manual, revertir, el 409 caja-saldo-cambio y cerrar con arqueo', async ({
    page,
    api,
    centro,
  }) => {
    const sufijo = Date.now().toString(36);
    const concepto = `Cambio para el mostrador ${sufijo}`;

    await navegar(page, '/caja');
    await expect(page.getByRole('heading', { name: 'La caja está cerrada' })).toBeVisible();
    await page.getByLabel('Saldo inicial contado').fill('1000');
    await page.getByRole('button', { name: 'Abrir la caja' }).click();
    // El resultado va al aviso global (UX-12), no al cuerpo de la pantalla.
    const avisos = page.getByRole('region', { name: 'Notificaciones', exact: true });
    await expect(avisos.getByText('Caja abierta', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Caja abierta' })).toBeVisible();
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('1.000,00');

    // Ingreso manual en efectivo: se registra desde la misma caja y suma al teorico.
    const panel = page.getByRole('dialog');
    await cerrarAvisos(page);
    await page
      .locator('app-cabecera-de-pagina')
      .getByRole('button', { name: 'Registrar', exact: true })
      .click();
    await panel.getByRole('button', { name: 'Ingreso' }).click();
    await panel.getByLabel('Otro ingreso').check();
    await panel.getByLabel('Medio').selectOption({ label: 'Efectivo' });
    await panel.getByLabel('Importe').fill('250');
    await panel.getByLabel('Concepto').fill(concepto);
    await panel.getByRole('button', { name: 'Registrar', exact: true }).click();
    await expect(avisos.getByText('Ingreso registrado', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: concepto })).toContainText('+ $');

    // Un gasto que deja el cajon en negativo lo rechaza el servidor, con su tipo.
    await cerrarAvisos(page);
    await page
      .locator('app-cabecera-de-pagina')
      .getByRole('button', { name: 'Registrar', exact: true })
      .click();
    await panel.getByRole('button', { name: 'Egreso' }).click();
    await panel.getByLabel('Gasto pagado en el acto').check();
    await panel.getByLabel('Importe').fill('5000');
    await panel.getByLabel('Concepto').fill(`Retiro imposible ${sufijo}`);
    const rechazoEgreso = respuestaDe(page, 'POST', /\/caja\/movimientos$/);
    await panel.getByRole('button', { name: 'Registrar', exact: true }).click();
    const egreso = await rechazoEgreso;
    expect(egreso.status()).toBe(409);
    expect((await problemaDe(egreso)).type).toBe(uriDeProblema('caja-saldo-insuficiente'));
    await expect(panel.getByText(/deja el cajon en negativo/)).toBeVisible();
    await panel.getByRole('button', { name: 'Cancelar' }).click();

    await page.goto('/caja');
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('1.250,00');

    // Revertir no borra: asienta el opuesto. Se hace desde el detalle del movimiento.
    await movimiento(page, concepto).first().click();
    await panel.getByRole('button', { name: 'Revertir el movimiento' }).click();
    await panel.getByLabel('Motivo de la reversión').fill('Se cargo dos veces');
    await panel.getByRole('button', { name: 'Confirmar la reversión' }).click();
    await expect(avisos.getByText('Movimiento revertido', { exact: true })).toBeVisible();
    await expect(movimiento(page, 'Reversión de ingreso')).toHaveCount(1);
    await movimiento(page, concepto).filter({ hasText: '+ $' }).click();
    await expect(panel.getByText('Revertido', { exact: true })).toBeVisible();
    await panel
      .getByRole('button', { name: /Cerrar/ })
      .first()
      .click();
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('1.000,00');

    // Mientras se cuenta, otra computadora mete efectivo: el cierre se rechaza, no se registra
    // una diferencia que no existe.
    await cerrarAvisos(page);
    await page.getByRole('button', { name: 'Arquear y cerrar' }).click();
    await page.getByLabel('Efectivo contado').fill('1000');
    await expect(page.getByText('El contado coincide con lo que debería haber.')).toBeVisible();
    await moverLaCaja(api, centro, {
      tipo: 'INGRESO',
      importe: 100,
      concepto: `Ingreso desde otro puesto ${sufijo}`,
    });
    const rechazoCierre = respuestaDe(page, 'POST', /\/caja\/jornadas\/\d+\/cierre$/);
    await page.getByRole('button', { name: 'Cerrar la caja' }).click();
    const cierre = await rechazoCierre;
    expect(cierre.status()).toBe(409);
    const problema = await problemaDe(cierre);
    expect(problema.type).toBe(uriDeProblema('caja-saldo-cambio'));
    expect(problema['saldoTeoricoActual']).toBe(1100);
    await expect(page.getByText(/el saldo teorico cambio/)).toBeVisible();

    await page.getByRole('button', { name: 'Recargar la caja' }).click();
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('1.100,00');
    await panel.getByRole('button', { name: 'Seguir con la caja abierta' }).click();
    await expect(movimiento(page, `Ingreso desde otro puesto ${sufijo}`)).toHaveCount(1);

    // Arqueo con faltante: la diferencia se registra tal cual, pero exige motivo.
    await page.getByRole('button', { name: 'Arquear y cerrar' }).click();
    await page.getByLabel('Efectivo contado').fill('1090');
    await expect(page.getByText(/Faltante de/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cerrar la caja' })).toBeDisabled();
    await page.getByLabel('Motivo de la diferencia').fill('Faltan 10 de cambio');
    await page.getByRole('button', { name: 'Cerrar la caja' }).click();

    await expect(page.getByRole('heading', { name: 'Arqueo registrado' })).toBeVisible();
    await expect(dato(page, 'Diferencia')).toContainText('Faltante de');
    await expect(dato(page, 'Diferencia')).toContainText('10,00');
    await expect(dato(page, 'Motivo')).toHaveText('Faltan 10 de cambio');
    await expect(page.getByRole('heading', { name: 'La caja está cerrada' })).toBeVisible();
    expect(await cajaAbierta(api, centro)).toBeNull();
  });
});

test.describe('Cobro en efectivo de una sesion cerrada contra el backend real', () => {
  let profesional: ApiAkine;

  test.beforeAll(async ({ centro }) => {
    profesional = await comoProfesional(centro);
  });

  test.afterAll(async () => {
    await profesional.cerrar();
  });

  test.beforeEach(async ({ api, centro }) => {
    await dejarLaCajaCerrada(api, centro);
  });

  test('cierre de sesion → deuda → cobro en efectivo → movimiento en la caja', async ({
    page,
    api,
    centro,
  }) => {
    // Sesion cerrada por la API, como la profesional que atiende: es la que devenga la deuda.
    const oferta = await crearOferta(api, centro);
    await fijarPrecio(api, centro, oferta, 8500);
    const persona = await crearPersona(api);
    const { slots } = await diaDeTrabajo(api, centro, oferta.id, DIAS.cobro);
    const turno = await reservar(api, centro, oferta.id, persona.id, slots[0].desde);
    await cerrarSesionDelTurno(profesional, centro, turno.id);

    const [deuda] = await obligacionesDe(api, centro, persona.id);
    expect(deuda, 'el cierre de la sesion devengo la deuda del paciente').toBeDefined();
    expect(deuda.responsable).toBe('PACIENTE');
    expect(deuda.importeOriginal).toBe(8500);
    expect(deuda.estado).toBe('PENDIENTE');

    await ingresar(page, centro);
    await navegar(page, `/pacientes/${persona.id}/cuenta-corriente`);
    await expect(page.getByRole('heading', { name: 'Pagos y saldos', level: 1 })).toBeVisible();
    // La deuda se nombra por la sesion que la devengo ("Sesion 1"), no por la oferta.
    const filaDeuda = page
      .getByRole('region', { name: 'Cargos de la persona' })
      .getByRole('row')
      .filter({ hasText: 'Pendiente' });
    await expect(filaDeuda).toContainText('8.500,00');
    await expect(filaDeuda).toContainText('Pendiente');

    await page.getByRole('link', { name: 'Registrar un cobro' }).click();
    await expect(page.getByRole('heading', { name: 'Registrar un cobro', level: 1 })).toBeVisible();
    await page.getByRole('checkbox', { name: /saldo/ }).check();
    await page.getByLabel('Medio de pago').selectOption({ label: 'Efectivo' });
    await page.getByRole('button', { name: 'Completar con el total imputado' }).click();

    // Sin caja abierta, el efectivo no tiene cajon donde entrar: lo rechaza el servidor.
    const rechazo = respuestaDe(page, 'POST', /\/cobros$/);
    await page.getByRole('button', { name: 'Registrar el cobro' }).click();
    const sinCaja = await rechazo;
    expect(sinCaja.status()).toBe(409);
    expect((await problemaDe(sinCaja)).type).toBe(uriDeProblema('caja-no-abierta'));
    await expect(
      page.getByRole('alert').filter({ hasText: 'No pudimos registrar el cobro' }),
    ).toBeVisible();
    await expect(page.getByText(/La caja de esta sede no esta abierta/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Recargar los saldos y volver a armar el cobro' }),
    ).toHaveCount(0);

    // La salida que ofrece la pantalla: ir a la caja, abrirla y volver a cobrar.
    await page.getByRole('link', { name: 'Ir a la caja' }).click();
    await expect(page.getByRole('heading', { name: 'La caja está cerrada' })).toBeVisible();
    await page.getByLabel('Saldo inicial contado').fill('0');
    await page.getByRole('button', { name: 'Abrir la caja' }).click();
    await expect(page.getByRole('heading', { name: 'Caja abierta' })).toBeVisible();

    await navegar(page, `/pacientes/${persona.id}/cuenta-corriente/cobrar`);
    await page.getByRole('checkbox', { name: /saldo/ }).check();
    await page.getByLabel('Medio de pago').selectOption({ label: 'Efectivo' });
    await page.getByRole('button', { name: 'Completar con el total imputado' }).click();
    const alta = respuestaDe(page, 'POST', /\/cobros$/);
    await page.getByRole('button', { name: 'Registrar el cobro' }).click();
    const respuesta = await alta;
    expect(respuesta.status()).toBe(201);
    const cobro = (await respuesta.json()) as { id: number; comprobanteNumero: number };
    await expect(page.getByRole('heading', { name: 'Cobro registrado' })).toBeVisible();

    const [pagada] = await obligacionesDe(api, centro, persona.id);
    expect(pagada.estado).toBe('PAGADA');
    expect(pagada.saldo).toBe(0);

    // La caja lo muestra como ingreso de origen COBRO: no se revierte desde aca.
    await navegar(page, '/caja');
    await expect(page.getByRole('heading', { name: 'Caja abierta' })).toBeVisible();
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('8.500,00');
    const filaCobro = movimiento(page, `Cobro ${cobro.id}`);
    await expect(filaCobro).toContainText('Ingreso');
    await expect(filaCobro).toContainText('Efectivo');
    await expect(filaCobro).toContainText('+ $');
    await expect(filaCobro.getByRole('button', { name: 'Revertir el movimiento' })).toHaveCount(0);

    await dejarLaCajaCerrada(api, centro);
  });
});

test.describe('Egreso pagado en efectivo contra el backend real', () => {
  test.beforeEach(async ({ page, api, centro }) => {
    await dejarLaCajaCerrada(api, centro);
    await abrirLaCaja(api, centro, 5000);
    await ingresar(page, centro);
  });

  test.afterEach(async ({ api, centro }) => {
    await dejarLaCajaCerrada(api, centro);
  });

  test('alta → confirmacion → pago en efectivo → movimiento en la caja → anulacion del pago', async ({
    page,
  }) => {
    const sufijo = Date.now().toString(36);
    const concepto = `Honorarios E2E ${sufijo}`;

    // Alta de un borrador a nombre de un colaborador, con su comprobante.
    await navegar(page, '/egresos');
    // Egresos por pagar es una pestaña de la Caja desde el 08/12/2026: /egresos redirige ahí, y el
    // alta va en el panel Registrar (Egreso → Factura o deuda a pagar).
    await expect(page.getByRole('heading', { name: 'Caja y movimientos', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Egresos por pagar' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('button', { name: 'Registrar', exact: true }).click();
    await page.getByRole('button', { name: 'Egreso', exact: true }).click();
    await page.getByLabel('Factura o deuda a pagar').check();
    const colaborador = page.getByLabel('Colaborador', { exact: true });
    await colaborador.locator('option').nth(1).waitFor({ state: 'attached' });
    await colaborador.selectOption({ index: 1 });
    await page.getByLabel('Concepto', { exact: true }).fill(concepto);
    await page.getByLabel('Importe total').fill('3000');
    await page.getByLabel('Tipo').selectOption('Factura C');
    await page.getByLabel('Número', { exact: true }).fill(`E2E-${sufijo}`);
    const alta = respuestaDe(page, 'POST', /\/egresos$/);
    await page.getByRole('button', { name: 'Cargar el borrador' }).click();
    const creado = await alta;
    expect(creado.status()).toBe(201);
    const egresoId = ((await creado.json()) as { id: number }).id;
    // El borrador se abre en el panel lateral de la Caja, sin salir de ella (08/12/2026).
    await expect(page).toHaveURL(/\/caja/);
    await expect(page.getByRole('heading', { name: 'Detalle del egreso' })).toBeVisible();
    await expect(dato(page, 'Estado')).toContainText('Borrador');

    // Confirmar no mueve plata: habilita los pagos.
    await page.getByRole('button', { name: 'Confirmar el egreso' }).click();
    await expect(
      page
        .getByRole('region', { name: 'Notificaciones', exact: true })
        .getByText('Egreso confirmado', { exact: true }),
    ).toBeVisible();
    await expect(dato(page, 'Estado')).toContainText('Confirmado, a pagar');

    // Pago parcial en efectivo: la pantalla avisa lo que hay en el cajon.
    await expect(page.getByText(/Caja abierta: debería haber/)).toContainText('5.000,00');
    await page.getByLabel('Importe del pago').fill('1200');
    await page.getByLabel('Medio').selectOption({ label: 'Efectivo' });
    const pago = respuestaDe(page, 'POST', /\/egresos\/\d+\/pagos$/);
    await page.getByRole('button', { name: 'Registrar el pago' }).click();
    expect((await pago).status()).toBe(201);
    await expect(
      page
        .getByRole('region', { name: 'Notificaciones', exact: true })
        .getByText('Pago registrado', { exact: true }),
    ).toBeVisible();
    await expect(dato(page, 'Saldo pendiente')).toContainText('1.800,00');
    await expect(dato(page, 'Ya pagado')).toContainText('1.200,00');

    // La caja lo muestra como egreso en efectivo, y no se revierte desde ahi.
    await navegar(page, '/caja');
    await expect(page.getByRole('heading', { name: 'Caja abierta' })).toBeVisible();
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('3.800,00');
    const salida = movimiento(page, `Pago de egreso ${egresoId}`);
    await expect(salida).toContainText('Egreso');
    await expect(salida).toContainText('Efectivo');
    await expect(salida).toContainText('− $');
    await expect(salida.getByRole('button', { name: 'Revertir el movimiento' })).toHaveCount(0);

    // Anular el pago devuelve la plata al cajon y el saldo al egreso.
    await navegar(page, `/egresos/${egresoId}`);
    await page.getByRole('button', { name: /^Anular el pago/ }).click();
    await page.getByLabel('Motivo de la anulación').fill('Se pago al profesional equivocado');
    const anulacion = respuestaDe(page, 'POST', /\/pagos\/\d+\/anulacion$/);
    await page.getByRole('button', { name: 'Anular el pago', exact: true }).click();
    expect((await anulacion).status()).toBe(200);
    await expect(
      page
        .getByRole('region', { name: 'Notificaciones', exact: true })
        .getByText('Pago anulado', { exact: true }),
    ).toBeVisible();
    await expect(dato(page, 'Saldo pendiente')).toContainText('3.000,00');
    await expect(
      page.getByRole('region', { name: 'Pagos' }).getByRole('row').filter({ hasText: 'Anulado' }),
    ).toHaveCount(1);

    await navegar(page, '/caja');
    await expect(dato(page, 'Debería haber en el cajón')).toContainText('5.000,00');
    await expect(movimiento(page, 'Reversión de egreso')).toHaveCount(1);
  });
});
