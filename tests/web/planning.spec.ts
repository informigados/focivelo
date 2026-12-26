import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ timezoneId: 'America/Sao_Paulo' });

async function open(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-25T17:00:00Z'));
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
}

async function checkNarrowView(page: Page) {
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
}

async function restoreHistory(page: Page, sessions: object[]) {
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar JSON' }).click();
  const file = await downloading;
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  const backup = JSON.parse(Buffer.concat(chunks).toString());
  backup.data.serial = sessions.length;
  backup.data.sessions = sessions;
  await page.getByLabel('Restaurar backup JSON', { exact: true }).setInputFiles({
    name: 'ritmo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Backup restaurado.')).toBeVisible();
}

function focus(id: number, ended: string, uncertain = false) {
  const time = Date.parse(ended);
  return {
    id, context: 'work', phase: 'focus', method: 'adaptive', task_id: null, planned: 1_500_000,
    active: 1_500_000, started_utc: time - 1_500_000, ended_utc: time, result: 'completed',
    uncertain, after_focus: null, feedback: { focus: 4, fatigue: 3 },
  };
}

test('plans tasks for Today, filters details, and keeps the plan after reopening', async ({ page }, info) => {
  await open(page);
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(page.getByText('Nenhuma tarefa prevista para hoje.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).fill('Revisar vetores');
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Revisar vetores' })).toBeVisible();

  await page.getByRole('button', { name: 'Editar Revisar vetores', exact: true }).click();
  await expect(page.getByLabel('Data planejada')).toHaveValue('2026-12-25');
  await page.getByLabel('Data planejada').fill('2026-12-24');
  await page.getByLabel('Projeto', { exact: true }).fill('Física');
  await page.getByLabel('Tags', { exact: true }).fill('revisão, vetores, Revisão');
  await page.getByLabel('Estimativa (min)', { exact: true }).fill('35');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('.task-meta')).toContainText('35 min');
  await expect(page.getByRole('combobox', { name: 'Filtrar por tag' }).locator('option')).toHaveCount(3);
  await page.getByRole('button', { name: 'Caixa de entrada', exact: true }).click();
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).fill('Organizar livros');
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Organizar livros' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Filtrar por projeto' }).selectOption({ label: 'Física' });
  await page.getByRole('combobox', { name: 'Filtrar por tag' }).selectOption({ label: 'vetores' });
  await expect(page.getByRole('checkbox', { name: 'Organizar livros' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Revisar vetores' })).toBeVisible();
  await checkNarrowView(page);
  await page.screenshot({ path: info.outputPath('tarefas-320.png') });
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByRole('checkbox', { name: 'Organizar livros' })).toBeVisible();
  await page.getByRole('button', { name: 'Arquivar Organizar livros' }).click();
  await page.getByRole('button', { name: 'Arquivadas', exact: true }).click();
  const remove = page.getByRole('button', { name: 'Excluir tarefa Organizar livros' });
  await remove.click();
  await expect(page.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  await remove.click();
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole('searchbox', { name: 'Buscar tarefas' })).toBeFocused();

  await page.reload();
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Revisar vetores' })).toBeVisible();
  await expect(page.locator('.task-meta')).toContainText('Física');
  await page.getByRole('checkbox', { name: 'Revisar vetores' }).click();
  await expect(page.getByRole('checkbox', { name: 'Revisar vetores' })).toHaveCount(0);
});

test('tracks weekly goals by context and identifies a steady rhythm from feedback', async ({ page }, info) => {
  await open(page);
  const pause = {
    ...focus(8, '2026-12-23T17:10:00Z'), phase: 'short', planned: 300_000, active: 300_000,
    started_utc: Date.parse('2026-12-23T17:05:00Z'), after_focus: 5, feedback: null,
  };
  await restoreHistory(page, [
    focus(1, '2026-12-21T15:00:00Z'), focus(2, '2026-12-21T16:00:00Z'),
    focus(3, '2026-12-22T15:00:00Z'), focus(4, '2026-12-23T15:00:00Z'),
    focus(5, '2026-12-23T16:00:00Z'), focus(6, '2026-12-24T15:00:00Z', true),
    focus(7, '2026-12-20T15:00:00Z'), pause, focus(9, '2026-12-26T15:00:00Z'),
  ]);
  await page.getByRole('button', { name: 'Meu ritmo', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Ativar sugestões de ritmo' }).click();
  await expect(page.getByText('Os dados atuais sugerem manter seu ritmo.')).toBeVisible();

  await page.getByRole('spinbutton', { name: 'Dias com foco' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Pausas concluídas' }).fill('2');
  await page.getByRole('button', { name: 'Salvar metas' }).click();
  const focusDays = page.getByRole('progressbar', { name: 'Dias com foco' });
  const breaks = page.getByRole('progressbar', { name: 'Pausas concluídas' });
  await expect(focusDays).toHaveAttribute('value', '3');
  await expect(focusDays).toHaveAttribute('max', '4');
  await expect(breaks).toHaveAttribute('value', '1');
  await page.screenshot({ path: info.outputPath('metas.png'), fullPage: true });

  const context = page.getByRole('combobox', { name: 'Contexto' });
  await context.selectOption('study');
  await expect(page.getByText('Ainda aprendendo seu ritmo')).toBeVisible();
  await expect(focusDays).toHaveCount(0);
  await page.getByRole('spinbutton', { name: 'Dias com foco' }).fill('2');
  await page.getByRole('button', { name: 'Salvar metas' }).click();
  await expect(focusDays).toHaveAttribute('value', '0');
  await expect(focusDays).toHaveAttribute('max', '2');
  await context.selectOption('work');
  await expect(focusDays).toHaveAttribute('max', '4');

  await page.reload();
  await page.getByRole('button', { name: 'Meu ritmo', exact: true }).click();
  await expect(focusDays).toHaveAttribute('max', '4');
  await page.getByRole('spinbutton', { name: 'Pausas concluídas' }).fill('');
  await page.getByRole('button', { name: 'Salvar metas' }).click();
  await expect(breaks).toHaveCount(0);
  await expect(focusDays).toHaveAttribute('value', '3');
  await page.getByRole('button', { name: 'Redefinir aprendizado' }).click();
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Ainda aprendendo seu ritmo')).toBeVisible();
  await expect(focusDays).toHaveAttribute('max', '4');
  await checkNarrowView(page);
});
