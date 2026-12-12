# Step Up

Tarefas, rotinas e progresso em um só lugar: repetições flexíveis, painel com gráficos, lembretes, revisão semanal e um assistente que propõe mudanças antes de aplicá-las.

> Antes chamado clarity.ai. As chaves de armazenamento (`clareza.*`) foram mantidas para não perder dados de quem já usa o app.

Produção: [clareza-lake.vercel.app](https://clareza-lake.vercel.app/) (branch `main`, publicada pela Vercel).

> O nome do produto está definido em um único lugar: [`src/brand.ts`](src/brand.ts). O build substitui `%BRAND%` no HTML, e o servidor usa o mesmo valor no prompt do assistente.

## O que o app faz

- **Hoje** — cartão de destaque com progresso do dia, sequência de dias seguidos e minigráfico da semana; resumo, captura rápida, filtros (todas, fixadas, atrasadas, concluídas), progresso, intenção do dia e rascunho.
- **Painel** — concluídas por dia (7, 14, 30 ou 90 dias), comparação com a semana anterior, sequência atual e recorde, pontualidade, mapa de constância (16 semanas), distribuição por área, melhor período do dia e melhor dia da semana.
- **Finanças** — contas (dinheiro, corrente, poupança), cartões de crédito (limite, uso, fatura com fechamento e vencimento, compras parceladas) e financiamentos (parcelas pagas, saldo devedor, próxima parcela). Gastos, receitas e transferências com categorias, resumo do mês, patrimônio, gastos por categoria e por dia, próximos vencimentos e lembrete mensal opcional nas tarefas. Tudo lançado à mão, sem conexão com banco; valores guardados em centavos (`src/core/finance.ts`).
- **Repetição** — todo dia, dias úteis, toda semana, todo mês, todo ano ou personalizada (a cada N dias/semanas/meses/anos, escolhendo os dias da semana). Tarefas também podem ser **duplicadas**.
- **Tarefas** — lista ou quadro (kanban), filtros por status e projeto, busca.
- **Semana** — colunas por dia com arrastar e soltar; no celular vira uma agenda vertical.
- **Revisão semanal** — o que foi concluído, reagendamento em lote das atrasadas (com desfazer), reflexão e três prioridades que aparecem em Hoje. É sugerida de sexta a segunda até ser salva.
- **Lembretes** — tarefas podem ter horário. Com as notificações ativadas em **Preferências**, o app avisa no horário (ou minutos antes) e envia um resumo do dia. Funcionam enquanto o app estiver aberto em uma aba; avisos com o app fechado virão com o aplicativo nativo.
- **Meu espaço** — áreas da vida, projetos (com progresso) e páginas com blocos (texto, título, checklist, citação, divisor).
- **Assistente** — com a IA online configurada, conversa e propõe mudanças; sem ela, entende comandos simples localmente ("Crie revisar proposta amanhã", "Organize meu dia"). Nada muda sem **Aplicar proposta**, e tudo pode ser desfeito.
- **Busca** (`Ctrl K` ou `/`), atalho para nova tarefa (`Ctrl Enter`), temas claro/escuro/sistema e layout para celular.
- **Primeiros passos** — contas novas escolhem nome, áreas da vida e rotinas sugeridas (já com repetição), ativam lembretes e instalam o app.
- **App instalável** — manifesto e service worker: abre pelo ícone, em tela cheia, e funciona sem internet.
- **Lembretes com o app fechado** — Web Push agendado pelo Supabase (pg_cron) e entregue por `/api/push`. Configuração em [docs/CONFIGURAR.md](docs/CONFIGURAR.md).
- **Privacidade** — [política de privacidade](src/privacidade.html) (LGPD), exportação dos dados e exclusão da conta dentro do app.
- **Conta** — login por e-mail ou Google (Supabase), foto de perfil privada, cópia offline por conta, sincronização com detecção de conflitos e importação explícita dos dados locais.

## Desenvolvimento

Use Node.js 24.

```sh
npm ci
npm run dev        # build contínuo (observa alterações)
npm run preview    # http://127.0.0.1:4187 — serve dist/ e as APIs
```

Sem Supabase configurado, a página de entrada mostra **Continuar sem conta (modo local)**, apenas em `localhost`, para desenvolver sem login. Para usar contas, copie os nomes de `.env.example` para `.env.local` com os valores de um projeto de desenvolvimento.

```sh
npm test           # build + todos os testes
npm run typecheck  # TypeScript estrito
npm run format     # Prettier
```

## Estrutura

```
src/
  brand.ts              nome do produto
  index.html            estrutura da página (o build preenche %BRAND%)
  theme.ts              tema aplicado antes da primeira pintura
  core/                 regras puras, sem DOM (reutilizáveis no app nativo)
    model.ts            tipos do espaço (tarefas, áreas, projetos, páginas, revisões)
    workspace.ts        validação, importação e recorrência
    dates.ts, day.ts    datas e o que entra em "Hoje"
    sync.ts             reconciliação da cópia offline com a conta
    assistant.ts        comandos locais e validação das propostas da IA
    review.ts           revisão semanal
    reminders.ts        quais lembretes disparar e quando
    recurrence.ts       regras de repetição
    stats.ts            números do painel
  app/                  interface
    main.ts             ponto de entrada
    store.ts            espaço em uso e como é salvo
    ui.ts, render.ts    rota, estado da tela, renderização e foco
    components/         lista de tarefas, quadro, cartões
    views/              Hoje, Semana, Revisão, Meu espaço, página…
    features/           formulário, busca, conta, assistente, notificações…
  styles/               tokens, base, layout, componentes, telas, entrada
public/                 logo, favicon, ícones do app, manifesto, imagem social e service worker
api/                    funções da Vercel: config, workspace, chat, account (exclusão), push
server/                 código compartilhado pelas funções
supabase/               migrações, políticas de acesso e teste de isolamento
test/                   testes do núcleo, da interface (jsdom) e das APIs
scripts/                build, servidor local e gerador das imagens da marca
```

`dist/` é gerado pelo build e não é versionado.

## Dados e privacidade

- O espaço é um único documento JSON (formato 3). Campos novos (horário das tarefas, revisões) são opcionais e compatíveis com cópias antigas.
- Sem login, os dados ficam no navegador (`clareza.workspace.v3`). Com login, cada conta tem sua cópia offline e sincroniza com o Supabase; o banco compara revisões e recusa gravações antigas. Veja [supabase/README.md](supabase/README.md).
- O assistente usa o Claude, da Anthropic, e é opcional ([IA.md](IA.md)). Ela recebe a mensagem e os títulos, prazos e prioridades das tarefas abertas; notas e páginas não são enviadas.
- Preferências de tela, tema e notificações ficam só neste dispositivo.

## Verificação

Os testes cobrem regras de dados e recorrência, revisão semanal, lembretes, assistente, sincronização (offline, conflitos, troca de conta, OAuth), interações da interface, tema e as APIs. Eles rodam contra o app compilado em um DOM simulado; não substituem uma revisão em navegador e em celular reais.

Próximos passos em [ROADMAP.md](ROADMAP.md). Decisões de arquitetura e dicas para evoluir o projeto em [docs/GUIA.md](docs/GUIA.md).
