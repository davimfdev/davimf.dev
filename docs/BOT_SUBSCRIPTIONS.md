# Assinaturas do bot

O cliente monta o plano, paga, cadastra o bot e escolhe o servidor. Os módulos ligam sozinhos e seguem o que está pago.

| Página | Quem usa |
| --- | --- |
| `/bots` | qualquer pessoa: escolhe módulos, período e cupom |
| `/my-bots` | cliente: vencimento, módulos, bot, servidor e histórico |
| `/dashboard/billing` | suporte (`BOT_SUPPORT_USER_IDS`): clientes, atraso, receita, preços, regras, cupons e liberações |

## Onde cada coisa fica

- **Banco do site** (`db/100_bot_subscriptions.sql`): catálogo, contratos (`bot_contracts`), módulos com o preço contratado, liberações do suporte, cobranças e histórico (`bot_contract_events`). Pedidos e pagamentos continuam em `orders` e `payments`.
- **Banco do bot** (`110_bot_subscriptions.sql`, no BaseBot): só o que o bot lê. `guild_config.disabled_modules` e `subscription_status`, `hosted_bots.billing_suspended` e `billing_managed`.
- **Código**: `netlify/functions/lib/bot-billing/`. Rotas em `/api/bot-plans/*`; o pagamento em si segue em `/api/payments/*`.

São dois bancos, sem transação única. Toda mudança marca `sync_pending` no contrato, e a rotina repete a gravação no banco do bot até dar certo.

## Ciclo

| Situação | Bot | Próximo passo |
| --- | --- | --- |
| `PENDING` | não liberado | pagamento confirmado: `ACTIVE` |
| `TRIAL` | funciona | fim do teste sem pagar: `SUSPENDED`, sem tolerância |
| `ACTIVE` | funciona | venceu: `PAST_DUE` |
| `PAST_DUE` | funciona | acabou a tolerância: `SUSPENDED` |
| `SUSPENDED` | parado, dados guardados | pagou: `ACTIVE`, período novo a partir do pagamento |
| `CANCELLED` | parado, dados guardados | pagou: `ACTIVE`, com os preços do dia |

- **Confirmação**: só vale o estado consultado no Mercado Pago, com valor e moeda conferidos. Webhook repetido não faz nada.
- **Renovar**: abre 15 dias antes e soma ao fim do período atual.
- **Contrato de R$ 0,00**: renova sozinho no vencimento, sem pedido, sem e-mail e sem suspender. Se já tinha vencido ou sido suspenso, volta a ficar em dia na próxima rotina.
- **Renovação automática**: assinatura do Mercado Pago com a primeira cobrança no vencimento. Ligar não cobra e não estende nada; só a cobrança aprovada estende. Se vier um valor menor que o esperado, o período não muda e o contrato aparece como "Conferir cobrança".
- **Adicionar módulo**: paga os dias que faltam até o vencimento; depois entra na renovação pelo preço cheio. Abaixo de R$ 1,00 entra sem cobrança. No teste grátis entra na hora.
- **Remover módulo**: sai no vencimento, sem reembolso, e leva junto quem depende dele. Dá para desfazer até a próxima renovação.
- **Cancelar**: vale até o fim do período pago. O suporte pode encerrar na hora, com motivo.
- **Reembolso integral** desfaz o que o pedido comprou. **Parcial** não muda o contrato. **Contestação** suspende.
- **Preço**: fica gravado no contrato. Mudar o catálogo só afeta assinaturas novas e quem volta depois de cancelar.

A rotina (`bot-billing/job.ts`) roda a cada 10 minutos dentro do `davimf-api`, só com `NODE_ENV=production`. Ela concilia pagamentos antes de vencer qualquer contrato, avisa por e-mail e repete o que falhou.

## Dependências e módulos novos

Vendas exige Tickets em três lugares: no catálogo (`bot-billing/pricing.ts`), no painel (`dashboard/modules.ts`, `MODULE_REQUIRES`) e no bot (`GuildConfig.MODULE_REQUIRES`). O bot aplica a regra mesmo se a lista do banco vier errada.

Integrações, Backup e Automações já estão no catálogo, fora de venda e com preço provisório: reveja o preço em `/dashboard/billing` e coloque à venda quando o bot em produção já os tiver. Para vender um módulo que ainda não existe:

1. No bot, o módulo entra com o seu nome. A migração dele precisa acrescentá-lo a `disabled_modules` dos servidores existentes **e** ao padrão da coluna; senão nasce ligado para todos.
2. No painel, acrescente o nome em `TOGGLEABLE_MODULES` e `moduleFields`, para o suporte poder ligar em servidores sem assinatura.
3. Em `/dashboard/billing`, cadastre o módulo com o mesmo nome, preço e dependências, fora de venda. Coloque à venda quando o bot em produção já o tiver.

O configurador, o checkout e a página do cliente leem o catálogo e não mudam. Dependência que o bot não pode quebrar também entra nos dois `MODULE_REQUIRES`.

## Clientes atuais

`subscription_status` vazio significa "sem contrato", e nada muda: módulos, `/setup` e hospedagem continuam no controle manual. A migração não cria contrato nem suspende ninguém.

Para migrar um servidor, em `/dashboard/billing` abra **Servidores sem assinatura** e use **Vincular**: cliente, e-mail, vencimento, preço combinado por módulo e motivo. O contrato nasce em dia, com os módulos que já estavam ligados, sem cobrança. A partir do vencimento ele segue o ciclo normal, inclusive a suspensão; combine a data com o cliente antes. Cada servidor tem o próprio contrato, e um cliente pode ter vários: escolha-o em **Cliente já cadastrado**. Uma assinatura sem servidor recebe um em **Detalhes**.

Um bot fora do host não pode ser parado daqui: sem pagamento, ele fica no ar, mas para de responder a comandos e botões naquele servidor. **Desvincular** devolve o servidor ao controle manual.

Bot que o cliente cadastrou ao assinar (`billing_managed`) só atende servidores com contrato. Bots anteriores não têm essa trava.

## Colocar no ar

A ordem importa: o jar novo lê colunas da migração 110, e o site novo lê tabelas da 100, inclusive no webhook das licenças do Cizet.

1. Faça backup dos dois bancos.
2. Banco do bot: aplique `110_bot_subscriptions.sql` (ou rode `ApplyPostgresSchema`).
3. Publique o jar novo no host e nos bots que rodam fora dele. Um jar antigo ignora a suspensão.
4. Banco do site: `psql "$NETLIFY_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/100_bot_subscriptions.sql`. Na VPS, use `server/scripts/migrar-assinaturas.sh`, que copia o banco antes e acerta as permissões.
5. No Mercado Pago, em Webhooks, marque também **Planos e assinaturas** (`subscription_preapproval` e `subscription_authorized_payment`).
6. Publique `davimf-api` e depois o frontend.
7. Em `/dashboard/billing`, confira preços e regras. O teste grátis nasce desligado.
8. Em sandbox, antes de divulgar: Pix, cartão, módulo adicional, reembolso e uma renovação automática.

Para voltar atrás, publique as versões anteriores. As migrações só acrescentam colunas e tabelas. Com o jar anterior, servidores suspensos voltam a atender; bots com `billing_suspended` também voltam.

Nenhuma variável de ambiente nova.

## Testes

`npx vitest run netlify/functions/lib/bot-billing` roda as migrações e as consultas reais em um Postgres dentro do processo (PGlite). Mercado Pago, e-mail e Discord são falsos.
