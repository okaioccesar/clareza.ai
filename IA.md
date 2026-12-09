# Assistente com IA (Claude)

O assistente do Step Up usa o **Claude**, da Anthropic, pelo servidor (`api/chat.ts`, SDK oficial `@anthropic-ai/sdk`). A chave nunca vai para o navegador, e o login é verificado no Supabase antes de qualquer chamada ao modelo.

## Ativar

1. Criar uma conta em https://platform.claude.com, adicionar créditos em **Billing** e criar uma chave em **API Keys**. A assinatura do Claude (claude.ai) não inclui uso da API.
2. Em **Limits**, definir um limite mensal de gastos (por exemplo, US$ 20) para nunca haver surpresa.
3. Na Vercel, projeto → Settings → Environment Variables, criar `ANTHROPIC_API_KEY` como **Secret** no ambiente Production.
4. Fazer um Redeploy. No app, abrir o **Assistente** e mandar uma mensagem.

Variáveis opcionais:

| Variável | Padrão | Para quê |
|---|---|---|
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Trocar o modelo, por exemplo `claude-sonnet-5-5` ou `claude-haiku-5-5` (mais baratos). |
| `ANTHROPIC_EFFORT` | `low` | Profundidade do raciocínio: `low`, `medium`, `high`, `xhigh` ou `max`. Mais alto = respostas mais elaboradas, mais lentas e mais caras. |

## Comportamento

- Conversa em português, com as últimas 6 mensagens e até 100 tarefas abertas como contexto.
- Enviados à Anthropic: a mensagem, títulos, datas, prioridades, áreas e projetos das tarefas. Notas, páginas e finanças **não** são enviadas.
- A resposta segue um formato JSON fixo (structured outputs) e é validada de novo no navegador. Nada muda sem a pessoa aplicar a proposta.
- Se um filtro de segurança recusar o pedido, a API tenta de novo num modelo adequado na mesma chamada (`fallbacks: "default"`); se ainda assim recusar, o app mostra uma resposta neutra.
- Limite de 12 mensagens por minuto por conta (por instância do servidor). Não é um teto de gastos: use o limite mensal do console.

## Custo estimado

Preços por milhão de tokens (entrada / saída): Opus 5.5 US$ 4 / 20 · Sonnet 5.5 US$ 2 / 10 · Haiku 5.5 US$ 0,10 / 0,50.

Uma mensagem típica envia ~3.000 tokens (instruções, histórico e tarefas) e recebe ~700 (resposta + raciocínio em esforço `low`):

| Modelo | Por mensagem | 1 pessoa, 10 msgs/dia (300/mês) | 100 pessoas ativas | 1.000 pessoas ativas |
|---|---|---|---|---|
| Opus 5.5 (padrão) | ~US$ 0,026 | ~US$ 8 | ~US$ 800 | ~US$ 8.000 |
| Sonnet 5.5 | ~US$ 0,013 | ~US$ 4 | ~US$ 400 | ~US$ 4.000 |
| Haiku 5.5 | ~US$ 0,0007 | ~US$ 0,20 | ~US$ 20 | ~US$ 200 |

São estimativas: o consumo real aparece no console da Anthropic (Usage). Pessoas que usam pouco custam bem menos do que a coluna "10 msgs/dia".
