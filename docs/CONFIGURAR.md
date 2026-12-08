# Configurar exclusão de conta, foto de perfil e lembretes push

Passo a passo para ativar, em produção, as funções que dependem do Supabase e da Vercel. Dá para fazer pelo celular.

> Os valores secretos (chaves VAPID e `PUSH_SECRET`) **nunca** vão para o Git. Gere-os com
> `npx web-push generate-vapid-keys` e `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

## 1. Banco (Supabase)

1. Abra o projeto no Supabase → **SQL Editor** → **New query**.
2. Cole e rode, nesta ordem, as migrações que ainda não foram aplicadas:
   - `supabase/migrations/20261031181527_private_profile_photos.sql` (foto de perfil)
   - `supabase/migrations/20261208120000_delete_own_account.sql` (excluir conta)
   - `supabase/migrations/20261208130000_push_reminders.sql` (lembretes push e agendamento a cada minuto)
3. Rode, com o seu segredo:

   ```sql
   insert into private.app_settings(key, value) values
     ('push_secret', 'SEU_PUSH_SECRET'),
     ('push_url', 'https://clareza-lake.vercel.app/api/push')
   on conflict (key) do update set value = excluded.value;
   ```

Se aparecer erro sobre `pg_cron` ou `pg_net`, ative as duas em **Database → Extensions** e rode a migração de push de novo.

Para conferir: `select jobname, schedule from cron.job;` deve mostrar `step-up-push` com `* * * * *`.

## 2. Servidor (Vercel)

Projeto → **Settings → Environment Variables**, ambiente **Production**:

| Nome | Valor |
| --- | --- |
| `VAPID_PUBLIC_KEY` | chave pública VAPID |
| `VAPID_PRIVATE_KEY` | chave privada VAPID (marque como sensível) |
| `VAPID_SUBJECT` | `https://clareza-lake.vercel.app` |
| `PUSH_SECRET` | o mesmo valor de `push_secret` do banco |

Depois, em **Deployments**, abra o último deploy → **⋯ → Redeploy**, para as variáveis valerem.

Para conferir: abrir `https://clareza-lake.vercel.app/api/push` deve mostrar `"configured": true`.

## 3. Testar no celular

- **Android (Chrome):** abra o site, instale (Preferências → Aplicativo → Instalar), ative os lembretes em Preferências → Notificações, crie uma tarefa para daqui a 3 minutos com horário e antecedência "No horário". Feche o app e aguarde.
- **iPhone (iOS 16.4 ou mais novo):** no Safari, toque em Compartilhar → **Adicionar à Tela de Início**. Abra o Step Up **pelo ícone** e ative os lembretes por lá. No iPhone, o push só funciona com o app instalado.

O texto em Preferências → Notificações diz se os lembretes estão "Ativas, inclusive com o app fechado".

## Como funciona

1. Ao ativar os lembretes, o navegador gera uma inscrição de push, salva pela função `save_push_subscription`.
2. O app envia a agenda dos próximos 7 dias (`replace_push_reminders`) sempre que as tarefas mudam.
3. A cada minuto o `pg_cron` chama `POST /api/push` com o segredo. A função pega os lembretes vencidos (`claim_due_push`, cada um só uma vez) e entrega com Web Push.
4. Inscrições expiradas (respostas 404/410 do serviço de push) são removidas.

Nenhuma etapa usa a chave `service_role`. O teste `supabase/tests/push_and_delete.sql` verifica isolamento entre contas, envio único, o segredo e a exclusão de conta.
