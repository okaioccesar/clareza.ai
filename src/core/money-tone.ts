/**
 * Money with meaning (Pedido 046): the only places where Branco Puro shows color.
 * Entrada = green (--money-in), saída = red (--money-out), late = red plus icon/bold/underline
 * (never color alone), due soon (today/tomorrow) = amber (--due-soon). Everything else stays grey.
 * The sign always goes with the color, so it still reads in black and white.
 */
export type MoneyTone = 'money-in' | 'money-out' | '';

/** Tone of a transaction kind, or of a signed amount (positive = in, negative = out, 0 = none). */
export function moneyTone(value: 'income' | 'expense' | 'transfer' | number): MoneyTone {
  if (value === 'income') return 'money-in';
  if (value === 'expense') return 'money-out';
  if (typeof value === 'number') return value > 0 ? 'money-in' : value < 0 ? 'money-out' : '';
  return '';
}

/** "+", "−" (true minus) or "" for the same inputs. */
export function moneySign(value: 'income' | 'expense' | 'transfer' | number): '+' | '−' | '' {
  const tone = moneyTone(value);
  return tone === 'money-in' ? '+' : tone === 'money-out' ? '−' : '';
}

/** Class for a due date state: late = red (with icon in the view), today/tomorrow = amber. */
export function dueTone(state: string): 'money-late' | 'due-soon' | '' {
  if (state === 'overdue') return 'money-late';
  if (state === 'today' || state === 'tomorrow') return 'due-soon';
  return '';
}
