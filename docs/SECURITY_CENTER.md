# Central de segurança

Página `/dashboard/:guildId/security-center`. O site não guarda incidentes: pergunta ao bot pela fila
`dashboard_actions`, e o histórico fica no SQLite dele. Por isso não há migration no banco do site, e com o
bot fora do ar a página avisa em vez de mostrar dados.

## Pedidos ao bot

| Pedido | Campos | Resposta |
| --- | --- | --- |
| `security` | `type`, `status` (`queue` = esperando decisão), `days`, `userId`, `page` | JSON com proteções, números de 30 dias, quarentenas, bots com muito poder e uma página de incidentes |
| `security-review` | `id`, `decision` (`confirm`, `dismiss`, `quarantine`, `contest`), `note` | Frase para mostrar |
| `security-release` | `userId` | Frase para mostrar |

`security` só lê e não entra na auditoria. Os outros dois entram, sem a observação (`note`), que pode ter dado
pessoal. Nenhum é aberto a membro comum (`MEMBER_ACTIONS`). O bot ainda confere: ninguém decide o próprio caso,
menos o dono, e devolver uma permissão perigosa exige tê-la.

## Configuração

Tudo em `guild_config`, nas colunas que já existem. A lista aceita está em `configCatalog.ts` e as telas em
`sections/fields.ts`; `fields.test.ts` garante que as duas batem.

| Chave | Coluna | Valor |
| --- | --- | --- |
| `sec:links`, `sec:qr`, `sec:roles`, `sec:bots` | toggles | desligadas por padrão |
| `sec:action-<tipo>` | settings | text, image, link, qr, spam, nuke, roles, bots; o primeiro valor é o padrão |
| `sec:sensitivity-<tipo>` | settings | `low`, `medium` (padrão), `high`; text, image, link, qr, roles, bots |
| `sec:links-blocked`, `sec:links-allowed` | settings | domínios separados por vírgula |
| `sec:quarantine-minutes` | settings | 10 a 40320; padrão 1440 |
| `quarentena` | roles | cargo opcional de quem está em quarentena |

## Ordem de publicação

Bot primeiro. Com o site novo e o bot antigo, a página mostra "Atualize o bot" e as opções novas são salvas sem
efeito.
