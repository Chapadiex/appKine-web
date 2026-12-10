import { expect, test } from '@playwright/test';

import { PERSONA_ID, instalarApiDeLaEvolucion } from './support/evolucion-simulada';

/**
 * E2E de la pestaña «Evolución» del paciente (maqueta aprobada del 10/12/2026), sin backend.
 *
 * <p>Se recorre la pantalla como en la maqueta: entrar desde la historia clínica por la pestaña,
 * cambiar de problema, desplegar «Todas las medidas» y abrir una fila, comparar con el episodio
 * anterior y mirar el historial completo.
 */
test.describe('Evolución del paciente', () => {
  test('se abre desde la pestaña de la ficha y recorre problema, medidas, comparación e historial', async ({
    page,
  }) => {
    const api = await instalarApiDeLaEvolucion(page);
    await page.goto(`/historia-clinica/personas/${PERSONA_ID}`);

    // La pestaña está al lado de «Historia clínica», en la banda de la ficha.
    const pestana = page
      .getByRole('navigation', { name: 'Secciones de la persona' })
      .getByRole('link', { name: 'Evolución', exact: true });
    await expect(pestana).toBeVisible();
    await pestana.click();
    await expect(page).toHaveURL(new RegExp(`/historia-clinica/personas/${PERSONA_ID}/evolucion$`));
    await expect(pestana).toHaveAttribute('aria-current', 'page');

    // Abre en el problema que se está tratando, con «Para hoy» arriba.
    const paraHoy = page.getByRole('region', { name: 'Para hoy' });
    await expect(paraHoy).toContainText('OSDE: quedan 2 autorizadas');
    const problemas = page.getByRole('group', { name: 'Problema' });
    await expect(problemas.getByRole('button', { name: /Rodilla derecha/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('heading', { name: 'Caso 4 · Gonalgia, recaída' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cómo viene' })).toBeVisible();
    // La función es el LEFS y la meta, la de la flexión de rodilla.
    await expect(
      page.getByRole('heading', { name: 'Función · LEFS (cuestionario de miembro inferior)' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Meta · Flexión de rodilla' })).toBeVisible();
    await expect(
      page.getByRole('progressbar', { name: 'Avance hacia la meta de Flexión de rodilla' }).first(),
    ).toHaveAttribute('aria-valuenow', '77');
    await expect(page.getByRole('heading', { name: 'Desde la última sesión' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sesión por sesión' })).toBeVisible();

    // Cambiar de problema.
    await problemas.getByRole('button', { name: /Columna lumbar/ }).click();
    await expect(page.getByRole('heading', { name: 'Caso 1 · Lumbalgia mecánica' })).toBeVisible();
    await expect(paraHoy).toContainText('Reevaluar hoy');
    await problemas.getByRole('button', { name: /Rodilla derecha/ }).click();
    await expect(page.getByRole('heading', { name: 'Caso 4 · Gonalgia, recaída' })).toBeVisible();
    // El caso ya leído no se vuelve a pedir.
    expect(api.casosLeidos.filter((id) => id === 40)).toHaveLength(1);

    // «Todas las medidas» y una fila abierta.
    await page.getByText('Todas las medidas', { exact: true }).click();
    // Agrupada como en la maqueta, con la aclaración de las actividades en «Función».
    const titulos = page.locator('.medidas__titulo-de-grupo');
    await expect(titulos).toHaveText([
      /Función\s*Las actividades las elige el paciente: 0 = no puede, 10 = como antes/,
      'Dolor',
      'Movilidad',
      'Fuerza',
      'Edema',
    ]);
    const fila = page.getByRole('button', { name: /Flexión de rodilla/ });
    await expect(fila).toHaveAttribute('aria-expanded', 'false');
    await fila.click();
    await expect(fila).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/Se tomó en 5 sesiones/)).toBeVisible();

    // Comparar con el episodio anterior del mismo problema.
    await page.getByText('Comparar con 2024').click();
    await expect(
      page.getByRole('heading', { name: 'Este episodio contra el de 2024' }),
    ).toBeVisible();
    expect(api.comparaciones).toEqual(['40-20']);
    await page.getByText('Caso actual', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Cómo viene' })).toBeVisible();

    // Historial completo: un clic en un caso abre su problema.
    await problemas.getByRole('button', { name: /Historial completo/ }).click();
    await expect(page.getByRole('heading', { name: 'Línea de tiempo' })).toBeVisible();
    await expect(page.getByText('4 casos entre 2023 y 2026')).toBeVisible();
    await page
      .getByRole('button', { name: /^Caso 3 · Tendinopatía.*Abrir este problema$/ })
      .click();
    await expect(problemas.getByRole('button', { name: /Hombro izquierdo/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('con la pestaña apagada en el centro lo dice, sin romper la historia', async ({ page }) => {
    const api = await instalarApiDeLaEvolucion(page);
    api.habilitada = false;
    await page.goto(`/historia-clinica/personas/${PERSONA_ID}/evolucion`);
    await expect(page.getByText('La evolución no está habilitada en este centro.')).toBeVisible();
    await page.getByRole('link', { name: 'Ir a la historia clínica' }).click();
    await expect(page).toHaveURL(new RegExp(`/historia-clinica/personas/${PERSONA_ID}$`));
  });
});
