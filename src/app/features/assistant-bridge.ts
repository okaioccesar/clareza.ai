/**
 * PONTO DE INTEGRAÇÃO DA IA (Pedido 030). Tudo que o Joey "entende" passa por aqui.
 * Hoje: regras locais (parseIntent, que usa o voiceToTask), sem rede, sem custo e sem chave.
 * Amanhã: troque o corpo das funções por um fetch a uma rota do servidor (ex.: POST /api/joey) que
 * devolva o MESMO formato (Intent / TriageSuggestion[]); a chave da IA fica só no servidor (variável de ambiente).
 * Nada aqui salva dados: quem chama mostra a confirmação, salva, registra no histórico e oferece Desfazer.
 */
import { dateKey } from '../../core/dates.ts';
import { parseIntent, type Intent } from '../../core/joey.ts';

export type { Intent };

/** O que a pessoa quer (tarefa, lançamento de dinheiro ou hábito), a partir do que ela falou ou escreveu. */
export async function interpretar(texto: string, hoje = dateKey()): Promise<Intent> {
  return parseIntent(texto, hoje);
}
