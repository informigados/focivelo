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

test('plans recurring work, records manual focus, and reviews offline MCP changes', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.clock.setFixedTime(new Date('2028-02-28T14:15:00Z'));
  await page.goto('/');
  await expect(page.getByRole('timer')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  const add = page.getByRole('textbox', { name: 'Adicionar tarefa' });
  await add.fill('Revisar o capítulo');
  await add.press('Enter');
  await page.getByRole('button', { name: 'Editar Revisar o capítulo' }).click();
  await page.getByLabel('Projeto', { exact: true }).fill('Estudos');
  await page.getByLabel('Prazo', { exact: true }).fill('2028-02-28');
  await page.getByLabel('Estimativa (min)', { exact: true }).fill('25');
  await page.getByRole('combobox', { name: 'Prioridade', exact: true }).last().selectOption('high');
  await page.getByRole('combobox', { name: 'Repetição', exact: true }).selectOption('daily');
  await page.getByLabel('Notas', { exact: true }).fill('Consultar o material da biblioteca');
  await page.getByRole('button', { name: 'Adicionar subtarefa' }).click();
  await page.getByRole('textbox', { name: 'Subtarefas 1' }).fill('Ler o resumo');
  await page.getByRole('checkbox', { name: 'Subtarefa concluída 1' }).check();
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(page.getByText('Vence hoje')).toBeVisible();
  await page.getByRole('searchbox').fill('biblioteca');
  await expect(page.getByRole('checkbox', { name: 'Revisar o capítulo' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Revisar o capítulo' }).click();
  await expect(page.getByRole('checkbox', { name: 'Revisar o capítulo' })).toBeChecked();
  await page.getByRole('button', { name: 'Caixa de entrada' }).click();
  await expect(page.getByText('Subtarefas 0/1')).toBeVisible();
  await expect(page.locator('time[datetime="2028-02-29"]')).toBeVisible();

  await page.getByRole('button', { name: 'Mais', exact: true }).click();
  const snapshotFile = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar dados para MCP' }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await snapshotFile).createReadStream()) chunks.push(chunk);
  const state = JSON.parse(Buffer.concat(chunks).toString());
  expect(state.tasks).toHaveLength(2);
  expect(state.tasks[0].notes).toBeUndefined();
  const longTitle = 'Tarefa revisada com um título longo para testar o tamanho da lista de tarefas disponível em telas pequenas';
  const file = { name: 'proposal.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
    format: 'focivelo-mcp-proposal', version: 1, revision: state.revision, change: { operation: 'create', title: longTitle },
  })) };
  const input = page.locator('.mcp-panel input[type="file"]');
  await input.setInputFiles(file);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await input.setInputFiles(file);
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Alteração aplicada.')).toBeVisible();
  await input.setInputFiles(file);
  await expect(page.getByText('Os dados mudaram.', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Estatísticas', exact: true }).first().click();
  await page.locator('summary').getByText('Registrar foco manual', { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByLabel('Minutos de foco', { exact: true }).fill('15');
  await page.getByRole('combobox', { name: 'Nome da tarefa', exact: true }).selectOption(String(state.tasks[0].id));
  await page.getByRole('button', { name: 'Registrar foco manual', exact: true }).click();
  await expect(page.getByText('Tempo de foco registrado.')).toBeVisible();
  await page.getByText('Foco por projeto', { exact: true }).click();
  await expect(page.locator('.project-focus-list').getByText('Estudos')).toBeVisible();
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar CSV do período', exact: true }).click();
  const csvChunks: Buffer[] = [];
  for await (const chunk of await (await csv).createReadStream()) csvChunks.push(chunk);
  expect(Buffer.concat(csvChunks).toString()).toContain('manual,"Revisar o capítulo","Estudos"');

  await page.getByRole('button', { name: 'Meu ritmo', exact: true }).click();
  await page.getByRole('combobox', { name: 'Tipo de meta', exact: true }).selectOption('minutes');
  await page.getByLabel('Valor da meta', { exact: true }).fill('30');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Meta diária' })).toHaveAttribute('value', '15');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const entry = page.locator('.history > li').filter({ hasText: '15 min · Foco manual' });
  await entry.locator('summary').click();
  await entry.getByRole('spinbutton', { name: 'Minutos de foco' }).fill('20');
  await entry.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Meta diária' })).toHaveAttribute('value', '20');
  const updated = page.locator('.history > li').filter({ hasText: '20 min · Foco manual' });
  await updated.getByRole('button', { name: 'Excluir registro manual' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('progressbar', { name: 'Meta diária' })).toHaveAttribute('value', '0');
  await page.getByRole('button', { name: 'Foco', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Meta diária' })).toHaveAttribute('max', '30');
  await page.getByRole('button', { name: 'Meta diária', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Meu ritmo', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  const quickAdd = page.getByRole('textbox', { name: 'Adicionar tarefa' });
  await quickAdd.fill('A primeira tarefa');
  await quickAdd.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'A primeira tarefa' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Ordenar tarefas' }).selectOption('title');
  await expect(page.locator('.task-list > li').first().getByRole('checkbox', { name: 'A primeira tarefa' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Ordenar tarefas' })).toHaveValue('title');
});

test('reorders tasks by drag and buttons across pages and searches the whole list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await open(page);
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  const add = page.getByRole('textbox', { name: 'Adicionar tarefa' });
  for (let index = 1; index <= 13; index++) {
    await add.fill('Item ' + index);
    await add.press('Enter');
    await expect(add).toHaveValue('');
  }
  await page.getByRole('combobox', { name: 'Ordenar tarefas' }).selectOption('manual');
  await page.getByRole('combobox', { name: 'Itens por página' }).selectOption('10');
  const rows = page.locator('.task-list > li');
  await expect(rows).toHaveCount(10);
  await page.evaluate(() => window.scrollTo(0, 0));
  await rows.nth(1).locator('.task-grip').dragTo(rows.first(), { targetPosition: { x: 160, y: 5 } });
  await expect(rows.first().getByRole('checkbox', { name: 'Item 2', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Próxima página', exact: true }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: 'Mover para cima · Item 11', exact: true }).click();
  await expect(page.getByText('Página 1 de 2', { exact: true })).toBeVisible();
  await expect(rows.last().getByRole('checkbox', { name: 'Item 11', exact: true })).toBeVisible();
  await page.getByRole('searchbox').fill('Item 13');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole('checkbox', { name: 'Item 13' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await expect(rows.first().getByRole('checkbox', { name: 'Item 2', exact: true })).toBeVisible();
});

test('paginates the session history without changing the totals', async ({ page }) => {
  await open(page);
  const sessions = Array.from({ length: 21 }, (_, index) => focus(index + 1, '2026-12-25T15:00:00Z'));
  await restoreHistory(page, sessions);
  await page.getByRole('button', { name: 'Meu ritmo', exact: true }).click();
  const rows = page.locator('.history > li');
  await expect(rows).toHaveCount(20);
  await page.getByRole('button', { name: 'Próxima página', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Página anterior', exact: true }).click();
  await expect(rows).toHaveCount(20);
});

test('schedules chosen weekdays and archives and restores a reviewed selection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await open(page);
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  const add = page.getByRole('textbox', { name: 'Adicionar tarefa' });
  await add.fill('Revisão de sexta');
  await add.press('Enter');
  await page.getByRole('button', { name: 'Editar Revisão de sexta' }).click();
  await page.getByLabel('Data planejada').fill('2026-12-25');
  await page.getByRole('combobox', { name: 'Repetição' }).selectOption('weekdays');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Escolha pelo menos um dia');
  await page.getByRole('checkbox', { name: 'segunda-feira' }).check();
  await page.getByRole('checkbox', { name: 'sexta-feira' }).check();
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Revisão de sexta' }).click();
  await expect(page.locator('time[datetime="2026-12-28"]')).toBeVisible();
  await page.getByRole('button', { name: 'Selecionar tarefas' }).click();
  await page.getByRole('checkbox', { name: 'Selecionar nesta página' }).check();
  await page.getByRole('button', { name: 'Arquivar seleção' }).click();
  await expect(page.getByRole('dialog')).toContainText('2 tarefas');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.locator('.task-list > li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Arquivadas' }).click();
  await page.getByRole('button', { name: 'Selecionar tarefas' }).click();
  await page.getByRole('checkbox', { name: 'Selecionar nesta página' }).check();
  await page.getByRole('button', { name: 'Restaurar seleção' }).click();
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.locator('.task-list > li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Caixa de entrada' }).click();
  await expect(page.locator('.task-list > li')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
