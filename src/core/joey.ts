/**
 * The Joey assistant, without any external service (Pedido 030):
 * `parseIntent` turns a sentence into a task, a money entry or a habit (local rules).
 * The app's assistant-bridge calls `parseIntent` today; the AI can replace it later with the same shape.
 */
import type { CaptureInput } from './day.ts';
import type { TransactionKind } from './finance.ts';
import { addDays } from './dates.ts';
import { extractDate } from './assistant.ts';
import { voiceToTask } from './voice.ts';

// ——— What the person asked for ———

export interface MoneyIntent {
  kind: Extract<TransactionKind, 'expense' | 'income'>;
  /** Positive amount in cents. */
  amount: number;
  description: string;
  /** Finance category id. */
  category: string;
  date: string;
}

export type Intent =
  | { kind: 'task'; task: CaptureInput }
  | { kind: 'money'; money: MoneyIntent }
  | { kind: 'habit'; habit: { title: string } }
  | { kind: 'none' };

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const capital = (value: string) => (value ? value[0]!.toLocaleUpperCase('pt-BR') + value.slice(1) : value);

/** Words that point to a category (checked against the folded description). */
const CATEGORY_WORDS: [RegExp, string][] = [
  [/mercado|padaria|feira|acougue|ifood|restaurante|lanche|almoco|janta|cafe|pizza|comida/, 'food'],
  [/gasolina|combustivel|posto|etanol|diesel/, 'fuel'],
  [/uber|99|onibus|metro|taxi|passagem|estacionamento|pedagio/, 'transport'],
  [/farmacia|remedio|medico|consulta|dentista|exame/, 'health'],
  [/aluguel|condominio|iptu/, 'home'],
  [/luz|agua|internet|telefone|celular|gas|energia/, 'bills'],
  [/netflix|spotify|assinatura|streaming/, 'subscriptions'],
  [/cinema|show|bar|viagem|passeio/, 'leisure'],
  [/curso|livro|escola|faculdade/, 'education'],
  [/roupa|loja|presente|shopping/, 'shopping'],
];

export function guessCategory(description: string, kind: MoneyIntent['kind']): string {
  if (kind === 'income') return /salario/.test(fold(description)) ? 'salary' : 'extra';
  const folded = fold(description);
  return CATEGORY_WORDS.find(([words]) => words.test(folded))?.[1] ?? 'other';
}

const SPEND =
  /^(?:(?:joey|por favor)[,\s]+)*(gastei|paguei|comprei|lan[cç]a(?:r)?|lance|anota(?:r)?(?:\s+um)?\s+gasto(?:\s+de)?|gasto\s+de|recebi|ganhei|entrou)\s+(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*(?:reais|real|conto|pila))?(?:\s+(.*))?$/i;

function parseMoneyIntent(text: string, today: string): MoneyIntent | null {
  const match = text.match(SPEND);
  if (!match) return null;
  const kind = /^(recebi|ganhei|entrou)/i.test(match[1]!) ? 'income' : 'expense';
  const number = match[2]!.includes(',') ? match[2]!.replace(/\./g, '').replace(',', '.') : match[2]!;
  const amount = Math.round(Number(number) * 100);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  let rest = match[3] ?? '';
  let date = today;
  const yesterday = rest.match(/\bontem\b/i);
  if (yesterday) {
    date = addDays(today, -1);
    rest = rest.replace(yesterday[0], ' ');
  } else {
    const found = extractDate(rest, today);
    if (found.matched && !found.invalid && found.date) {
      date = found.date;
      rest = rest.replace(found.matched, ' ');
    }
  }
  const description = capital(
    rest
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:no|na|nos|nas|em|de|do|da|com|pra|para|pro)\s+/i, '')
      .replace(/\s+(?:no|na|em|de|hoje)$/i, '')
      .replace(/[\s,.;:!?-]+$/, ''),
  ).slice(0, 120);
  return {
    kind,
    amount,
    description: description || (kind === 'income' ? 'Receita' : 'Gasto'),
    category: guessCategory(description, kind),
    date,
  };
}

const HABIT =
  /^(?:(?:joey|por favor)[,\s]+)*(?:(?:criar|crie|cria|adicionar|adicione|adiciona|novo|nova|quero(?:\s+criar)?)\s+)?(?:(?:um|o)\s+)?(?:novo\s+)?h[aá]bito(?:\s*(?::|de|-))?\s+(.+)$/i;

/** Local interpretation of what was said or typed to the Joey. */
export function parseIntent(spoken: string, today: string): Intent {
  const text = String(spoken || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { kind: 'none' };
  const money = parseMoneyIntent(text, today);
  if (money) return { kind: 'money', money };
  const habit = text.match(HABIT);
  if (habit) {
    const title = capital(habit[1]!.replace(/[\s,.;:!?-]+$/, '').trim()).slice(0, 120);
    if (title) return { kind: 'habit', habit: { title } };
  }
  const task = voiceToTask(text, today);
  return task.title ? { kind: 'task', task } : { kind: 'none' };
}
