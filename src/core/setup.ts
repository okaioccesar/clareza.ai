/**
 * "Cadastro de 1 minuto" (Pedido 030, item 10): what the three answers create in an empty space.
 * Everything uses the existing data shapes (tasks, habits, accounts), so the saved format does not change.
 * Pure function: the caller saves and offers "Desfazer" with the returned ids.
 */
import type { Account } from './finance.ts';
import type { Habit } from './habits.ts';
import type { Task, Workspace } from './model.ts';
import { dateKey } from './dates.ts';
import { blankTask, newId } from './workspace.ts';

export type SetupFocus = 'tarefas' | 'dinheiro' | 'habitos';
export const SETUP_FOCUS: SetupFocus[] = ['tarefas', 'dinheiro', 'habitos'];

export interface SetupChoice {
  focus: SetupFocus[];
  /** Cents; null when not answered. */
  balance: number | null;
  income: number | null;
}

export interface SetupResult {
  tasks: Task[];
  habits: Habit[];
  accounts: Account[];
}

export function firstSetup(
  workspace: Workspace,
  choice: SetupChoice,
  money: (cents: number) => string,
  today = dateKey(),
  now = new Date(),
): SetupResult {
  const result: SetupResult = { tasks: [], habits: [], accounts: [] };
  const wants = (f: SetupFocus) => choice.focus.includes(f);
  const hasMoney = choice.balance !== null || (choice.income ?? 0) > 0;

  if (wants('tarefas'))
    result.tasks.push(
      blankTask(
        {
          title: 'Planejar o dia com o Joey',
          date: today,
          time: '08:00',
          repeat: 'daily',
          repeatDay: Number(today.slice(-2)),
        },
        now,
      ),
    );

  if (wants('habitos'))
    result.habits.push({
      id: newId(),
      title: 'Beber água',
      areaId: '',
      color: 'green',
      days: [],
      log: [],
      archived: false,
      createdAt: now.toISOString(),
    });

  if ((wants('dinheiro') || hasMoney) && !workspace.finance.accounts.some((a) => !a.archived)) {
    result.accounts.push({
      id: newId(),
      name: 'Conta principal',
      kind: 'checking',
      color: 'blue',
      openingBalance: choice.balance ?? 0,
      limit: 0,
      closingDay: 1,
      dueDay: 10,
      installmentAmount: 0,
      installments: 1,
      paidBefore: 0,
      firstDueDate: '',
      archived: false,
      primary: true,
    });
  }
  if ((choice.income ?? 0) > 0)
    result.tasks.push(
      blankTask(
        {
          title: `Lançar a renda do mês (${money(choice.income!)})`,
          date: today,
          repeat: 'monthly',
          repeatDay: Number(today.slice(-2)),
        },
        now,
      ),
    );

  workspace.tasks.push(...result.tasks);
  workspace.habits.push(...result.habits);
  workspace.finance.accounts.push(...result.accounts);
  return result;
}

/** Removes what `firstSetup` created (the "Desfazer" of the toast). */
export function undoSetup(workspace: Workspace, result: SetupResult) {
  const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id));
  const tasks = ids(result.tasks);
  const habits = ids(result.habits);
  const accounts = ids(result.accounts);
  workspace.tasks = workspace.tasks.filter((t) => !tasks.has(t.id));
  workspace.habits = workspace.habits.filter((h) => !habits.has(h.id));
  workspace.finance.accounts = workspace.finance.accounts.filter((a) => !accounts.has(a.id));
}
