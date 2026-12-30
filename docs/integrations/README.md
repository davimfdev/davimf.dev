# API e webhooks de integração

Para ligar o bot de um servidor do Discord a outro sistema: servidor FiveM, site, n8n, aplicação própria.
A referência completa, com campos e respostas, está em [`openapi.json`](openapi.json) (OpenAPI 3.1). Com a API
aberta, o mesmo arquivo sai em `GET /api/v1/openapi.json`. Dá para importar no Postman, no Insomnia ou no n8n.

## Abrir a API (operação)

A API nasce fechada em dois lugares: `/api/v1` responde 404 até `INTEGRATIONS_API_ENABLED=true`, e o módulo
**Integrações** começa desligado em todo servidor, inclusive nos que já existem. A ordem importa:

1. Aplique as migrations `100` e `101` do bot no Postgres (`dev.davimf.basebot.tools.ApplyPostgresSchema`).
   Antes do deploy: sem a `100`, o módulo apareceria ligado para quem já é cliente. O SQLite migra sozinho.
2. Confira que `BOT_TOKENS_KEY` tem o mesmo valor no site e no bot. Ela cifra o segredo dos webhooks.
3. Publique o bot e depois o site.
4. Em `/dashboard/<servidor>/modules`, o suporte liga **Integrações** para o cliente.
5. Quando quiser aceitar pedidos de fora, ponha `INTEGRATIONS_API_ENABLED=true` no backend do site e reinicie.
   Os webhooks de saída não dependem desta variável.

## Primeiros passos (cliente)

1. No dashboard, abra **Integrações** e crie uma para cada sistema. Só o dono do servidor e o suporte conseguem.
2. Marque só as permissões necessárias. Para cargos e mensagens, escolha também quais cargos e canais.
3. Crie uma chave e guarde: ela aparece uma vez. Use só em código de servidor, nunca no navegador nem em
   `client.lua`.

```bash
curl https://davimf.dev/api/v1/guild -H "Authorization: Bearer $BASEBOT_KEY"

curl -X POST https://davimf.dev/api/v1/members/123456789012345678/balance \
  -H "Authorization: Bearer $BASEBOT_KEY" \
  -H "Idempotency-Key: premio-evento-88-ana" \
  -H "Content-Type: application/json" \
  -d '{"amount": 500}'
```

## Operações

| Método e caminho (`/api/v1`)                   | Escopo          | Módulo  |
| ---------------------------------------------- | --------------- | ------- |
| `GET /guild`                                   | `guild:read`    |         |
| `GET /members?query=ana&limit=25`              | `members:read`  |         |
| `GET /members/{user_id}`                       | `members:read`  |         |
| `GET /roles`                                   | `roles:read`    |         |
| `PUT` ou `DELETE /members/{user_id}/roles/{role_id}` | `roles:write` |     |
| `POST /messages`                               | `messages:write` |        |
| `GET /members/{user_id}/xp`                    | `xp:read`       |         |
| `POST /members/{user_id}/xp`                   | `xp:write`      |         |
| `GET /members/{user_id}/balance`               | `economy:read`  |         |
| `POST /members/{user_id}/balance`              | `economy:write` |         |
| `GET /charges/{charge_id}`                     | `charges:read`  | Sales   |
| `POST /charges`                                | `charges:write` | Sales   |
| `GET /tickets`, `/tickets/categories`, `/tickets/{ticket_id}` | `tickets:read` | Tickets |
| `POST /tickets`                                | `tickets:write` | Tickets |

- **IDs do Discord são texto.** Eles não cabem em um número do JavaScript nem do Lua.
- **Cargos** com permissão de moderação ou administração são recusados sempre, mesmo se liberados no dashboard.
- **Cobranças** usam a conta conectada de quem recebe o dinheiro da loja. A pessoa paga pelo botão da mensagem que o
  bot publica no canal. A API não escolhe o destino do dinheiro nem cancela uma cobrança.

### Repetir sem duplicar

Toda escrita exige `Idempotency-Key`: um valor único por operação, como o número do pedido. Repetir com o mesmo
valor em até 24h devolve a resposta guardada, com `Idempotency-Replayed: true`, e não executa de novo. Isso inclui as
recusas: depois de corrigir a causa de um erro 4xx, use um valor novo.

| Resposta                    | O que aconteceu                      | O que fazer                                       |
| --------------------------- | ------------------------------------ | ------------------------------------------------- |
| conexão caiu, 500 `internal_error` | não se sabe                   | repetir com a **mesma** Idempotency-Key           |
| 503 `bot_unavailable`       | nada                                 | repetir com a mesma, depois de `Retry-After`      |
| 409 `request_in_progress`   | o bot está executando                | repetir com a mesma, depois de `Retry-After`      |
| 500 `outcome_unknown`       | o bot parou no meio                  | conferir o resultado antes de usar um valor novo  |
| 429                         | nada                                 | esperar `Retry-After`                             |

Erros vêm como `{"error": {"code": "...", "message": "..."}}`. Decida pelo `code`; a mensagem pode mudar.

### Limites

60 pedidos por minuto e 5.000 por dia em cada integração, ajustáveis no dashboard até 120 e 20.000. A cota volta à
meia-noite UTC. Veja `X-RateLimit-Remaining` e `X-RateLimit-Reset` (em segundos).

O bot busca os pedidos em uma fila: conte com 1 segundo em uso seguido e até 5 quando ele estava parado. Use no
cliente um tempo limite de pelo menos 15 segundos.

## Webhooks

O bot envia `POST` com JSON para um endereço `https://` público, na porta 443. Redirecionamentos não são seguidos.

```json
{ "id": "evt_...", "type": "payment.confirmed", "guild_id": "123...", "created_at": "2026-12-30T12:00:00Z",
  "data": { "charge_id": "...", "external_reference": "pedido-1042", "buyer_id": "123...", "amount_cents": 4990 } }
```

| Evento                                    | Quando                                                     |
| ----------------------------------------- | ---------------------------------------------------------- |
| `member.joined`, `member.left`            | alguém entrou ou saiu                                      |
| `member.level_up`                         | alguém subiu de nível                                      |
| `ticket.opened`, `ticket.closed`          | um ticket abriu ou fechou                                  |
| `payment.confirmed`                       | uma venda foi paga, pela API ou não                        |
| `vip.granted`, `vip.expired`, `vip.revoked` | o VIP começou, venceu ou foi retirado                    |
| `ping`                                    | alguém apertou **Testar** no dashboard                     |

- Responda 2xx em até 10 segundos e trabalhe depois. Qualquer outra resposta conta como falha.
- As novas tentativas são depois de 1 min, 5 min, 30 min, 2h, 6h e 12h. Depois disso, dá para reenviar pelo dashboard.
- O mesmo evento pode chegar mais de uma vez, e fora de ordem. Guarde o `id` e ignore os repetidos.

### Conferir a assinatura (Node)

`X-BaseBot-Signature` é `t=<segundos>,v1=<hex>`: o HMAC-SHA256 de `<t>.<corpo>` com o segredo `whsec_...` inteiro.
Use o corpo exatamente como chegou, antes de virar objeto.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';

function isFromBot(rawBody, header, secret) {
  const [, t, signature] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? '') ?? [];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

const app = express();
app.post('/webhooks/bot', express.raw({ type: 'application/json' }), (req, res) => {
  if (!isFromBot(req.body, req.get('X-BaseBot-Signature'), process.env.BASEBOT_WEBHOOK_SECRET)) return res.sendStatus(401);
  const event = JSON.parse(req.body);
  res.sendStatus(204);
  // Aqui: ignore se event.id já foi visto; senão, trate event.type.
});
```

## FiveM (`server.lua`)

```lua
-- server.cfg: set basebot_key "bbk_..."   (use set, e não setr: setr mostra a chave aos jogadores)
local API = 'https://davimf.dev/api/v1'

local function basebot(method, path, body, idempotencyKey, done)
  PerformHttpRequest(API .. path, function(status, text, _, errorText)
    local ok, data = pcall(json.decode, text or errorText or '')
    done(status, ok and data or nil)
  end, method, body and json.encode(body) or '', {
    ['Authorization'] = 'Bearer ' .. GetConvar('basebot_key', ''),
    ['Content-Type'] = 'application/json',
    ['Idempotency-Key'] = idempotencyKey,
  })
end

local function discordId(source)
  local id = GetPlayerIdentifierByType(source, 'discord')
  return id and id:gsub('discord:', '') or nil
end

-- Dá o cargo de quem entrou para a polícia na cidade.
RegisterNetEvent('policia:contratado', function(target)
  if not IsPlayerAceAllowed(source, 'policia.contratar') then return end
  local user = discordId(target)
  if not user then return end
  basebot('PUT', ('/members/%s/roles/%s'):format(user, '123456789012345678'), nil,
    ('policia-%s-%s'):format(user, os.time()), function(status) print('cargo da polícia', status) end)
end)
```

Um servidor FiveM não costuma ter HTTPS na porta 443, então ele não recebe webhooks direto. Ponha um proxy com
certificado na frente, ou consulte `GET /charges/{id}` até `status` virar `paid`.

## n8n

- **Chamar a API:** nó *HTTP Request*, autenticação *Header Auth* com nome `Authorization` e valor `Bearer bbk_...`.
  Nas escritas, mande o cabeçalho `Idempotency-Key` com algo do próprio item, como `pedido-{{ $json.id }}`. Um valor
  aleatório duplicaria a operação quando o nó tentasse de novo.
- **Receber eventos:** nó *Webhook* em `POST`, com a URL de produção cadastrada no dashboard, e um *Switch* por `body.type`.
- Sem conferir a assinatura, qualquer um que descubra a URL envia eventos falsos. Antes de entregar algo pago,
  confirme com `GET /charges/{charge_id}`. Essa consulta só enxerga cobranças criadas pela própria integração.
