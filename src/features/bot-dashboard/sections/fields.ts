import { Image, MessageSquare, type LucideIcon } from 'lucide-react';

export type Column = 'channels' | 'roles' | 'toggles' | 'settings';
export type FieldKind =
  | 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'color'
  | 'lines' | 'csv' // um item por linha na tela; o bot guarda separado por linha ou por vírgula
  | 'channel' | 'voice' | 'category' | 'role'
  | 'channels' | 'voices' | 'categories' | 'roles'
  | 'multi' | 'datetime' // várias das `options`; data e hora sem fuso, 2027-01-31T20:00
  | 'principals' | 'whitelist' | 'duration' | 'escalation' | 'content';

export type ConfigField = {
  key: string;
  label: string;
  kind: FieldKind;
  description?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  /** O que o bot usa quando ninguém mexeu. */
  fallback?: string | boolean;
  required?: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  /** Só em `duration`: em quantos segundos o valor é contado. */
  unitSeconds?: number;
  /** Vazio é uma escolha (ninguém), e não "voltar ao padrão". */
  keepEmpty?: boolean;
  /** Só aparece com este módulo ligado. */
  module?: 'Tickets' | 'Sales' | 'Facs' | 'Backup';
  showIf?: (get: (key: string) => unknown) => boolean;
};
export type MapField = ConfigField & { column: Column };

const channel = (key: string, label: string, extra: Partial<MapField> = {}): MapField => ({ key, label, kind: 'channel', column: 'channels', ...extra });
const role = (key: string, label: string, extra: Partial<MapField> = {}): MapField => ({ key, label, kind: 'role', column: 'roles', ...extra });
const toggle = (key: string, label: string, description?: string, extra: Partial<MapField> = {}): MapField => ({ key, label, kind: 'boolean', column: 'toggles', description, ...extra });
const setting = (key: string, label: string, kind: FieldKind, extra: Partial<MapField> = {}): MapField => ({ key, label, kind, column: 'settings', ...extra });

const messageActions = { warn: 'Apagar e contar para um aviso', delete: 'Apagar a mensagem', quarantine: 'Apagar e pôr em quarentena', review: 'Só chamar a equipe' };
/** O que fazer com cada tipo de violação; a primeira opção é o padrão do bot. */
const action = (type: string, label: string, options: Record<string, string>, extra: Partial<MapField> = {}) => setting(`sec:action-${type}`, label, 'select', {
  fallback: Object.keys(options)[0], options: Object.entries(options).map(([value, text]) => ({ value, label: text })), ...extra,
});
const sensitivity = (type: string, label: string, [low, medium, high]: string[], extra: Partial<MapField> = {}) => setting(`sec:sensitivity-${type}`, label, 'select', {
  fallback: 'medium', options: [{ value: 'low', label: `Baixa: ${low}` }, { value: 'medium', label: `Média: ${medium}` }, { value: 'high', label: `Alta: ${high}` }], ...extra,
});
const contentLevels = ['só o que a IA tem quase certeza', 'o que a IA acusa', 'também chama a equipe quando há dúvida'];
const linkLevels = ['só golpe claro', 'golpe claro, e suspeitas para a equipe', 'qualquer sinal estranho vai para a equipe'];
const permissionLevels = ['só Administrador', 'as que permitem tomar ou destruir o servidor', 'também expulsar, castigar e marcar todos'];
const { warn, delete: remove, ...milder } = messageActions;
const linkActions = { delete: remove, warn, ...milder };

const SEPARATOR_HINT = 'Uma linha só com --- vira um separador.';

/** Cor que o bot usa quando ninguém escolheu (EmbedColor). */
const DATA_PALETTE_DEFAULT = '#5865F2';

/** Níveis da gerência que podem receber permissões, nas mesmas chaves do bot. */
export const managerLevels = [
  ['lider', 'Líder'], ['sub-lider', 'Sub-Líder'], ['gerente-geral', 'Gerente Geral'], ['gerente-vendas', 'Gerente de Vendas'],
  ['gerente-elite', 'Gerente de Elite'], ['gerente-elite-feminina', 'Gerente de Elite Feminina'],
  ['gerente-recrutamento', 'Gerente de Recrutamento'], ['gerente-farm', 'Gerente de Farm'],
].map(([value, label]) => ({ value, label }));

const permission = (key: string, label: string, ...domain: string[]) => setting(`perm:${key}`, label, 'principals', {
  fallback: [...domain, 'lider', 'sub-lider', 'gerente-geral'].join(','), keepEmpty: true,
});

/** Tudo do /setup que é um valor só, por cartão da tela. As chaves são as que o bot lê. */
export const configFields = {
  look: [setting('embed-color', 'Cor das mensagens', 'color', { fallback: DATA_PALETTE_DEFAULT, description: 'A barra colorida ao lado das mensagens do bot.' })],
  logsServer: [
    channel('log-entradas', 'Entradas'), channel('log-saidas', 'Saídas'),
    channel('log-membros', 'Membros', { description: 'Apelido, cargos, castigos e impulsos.' }),
    channel('log-perfil', 'Perfil', { description: 'Avatar, nome, banner, tag e decoração. Sem canal, vai para Membros.' }),
    channel('log-mensagens', 'Mensagens', { description: 'Apagadas, editadas e fixadas.' }),
    channel('log-reacoes', 'Reações', { description: 'Reações e votos em enquetes.' }),
    channel('log-voz', 'Voz'), channel('log-microfone', 'Microfone e fone', { description: 'Cada vez que alguém se muta ou desmuta em call.' }),
    channel('log-canais', 'Canais'), channel('log-cargos', 'Cargos'), channel('log-servidor', 'Servidor'),
    channel('log-bots', 'Bots e integrações', { description: 'Bots, webhooks e permissões de comandos. Sem canal, vai para Servidor.' }),
  ],
  logsStaff: [
    channel('log-moderacao', 'Moderação', { description: 'Avisos, silenciamentos e demais casos.' }),
    channel('log-bans', 'Banimentos'), channel('log-kicks', 'Expulsões'), channel('log-comandos', 'Comandos'),
    channel('log-formularios', 'Formulários', { description: 'Respostas do /formulario.' }),
    channel('log-vip', 'VIP'), channel('log-loja', 'Loja', { description: 'Compras. Itens personalizados são entregues pela equipe a partir daqui.' }),
    channel('log-tickets', 'Tickets', { module: 'Tickets', description: 'Também é onde a equipe aprova os feedbacks por escrito.' }),
    channel('ticket:feedback-channel', 'Feedbacks dos tickets', { module: 'Tickets', description: 'Canal público com as notas e os textos aprovados. Sem canal, ficam em Tickets.' }),
    channel('log-orcamentos', 'Orçamentos', { module: 'Sales' }), channel('log-vendas', 'Vendas', { module: 'Sales' }),
  ],
  logsFaction: ([
    ['log-farm', 'Farm'], ['log-punicoes', 'Punições'], ['log-hierarquia', 'Hierarquia'], ['log-financeiro', 'Financeiro'],
    ['log-acoes', 'Ações'], ['log-pds', 'PDs'], ['log-sets', 'Solicitações de set'],
  ]).map(([key, label]) => channel(key, label, { module: 'Facs' })),
  rolesStaff: [
    role('moderador', 'Moderador'), role('staff', 'Staff'),
    role('mutado', 'Mutado', { description: 'O /mute coloca este cargo.' }),
    role('membro', 'Membro', { description: 'Quem passou pela verificação ou faz parte da facção.' }),
    role('nao-verificado', 'Não verificado', { description: 'Quem entrou e ainda não passou pela verificação.', showIf: (get) => get('sec:verify') === true }),
    role('vendedor', 'Vendedor', { module: 'Sales', description: 'Pode usar o Pix e os orçamentos.' }),
  ],
  rolesFaction: ([
    ...managerLevels.map(({ value, label }) => [value, label]),
    ['recrutador', 'Recrutador'], ['elite', 'Elite'], ['elite-feminina', 'Elite Feminina'], ['sem-set', 'Sem Set'],
  ]).map(([key, label]) => role(key, label, { module: 'Facs' })),
  moderation: [
    toggle('mod:dm-on-action', 'Avisar o membro por mensagem privada', 'Quem recebe uma punição é avisado com o motivo.', { fallback: true }),
    toggle('mod:require-reason', 'Exigir motivo', 'Nenhuma punição sai sem um motivo escrito.'),
    setting('mod:warn-ttl-days', 'Validade dos avisos (dias)', 'number', { min: 0, max: 9999, placeholder: '0', description: 'Depois disso o aviso deixa de contar. 0 = nunca expira.' }),
    setting('mod:escalation', 'Punição automática por avisos', 'escalation', { maxLength: 200, description: 'Ao chegar a esta quantidade de avisos, o bot aplica a punição sozinho.' }),
  ],
  automod: [
    toggle('sec:automod', 'AutoMod', 'Bloqueia spam, excesso de menções e palavrões. Desligado, este cartão e a verificação por IA param.'),
    toggle('sec:automod-warn', 'Avisar quem violar', 'Cada violação conta para um aviso (warn).', { fallback: true }),
    toggle('sec:automod-block-invites', 'Bloquear convites', 'Links de convite para outros servidores.', { fallback: true }),
    setting('sec:automod-mention-limit', 'Limite de menções por mensagem', 'number', { min: 1, max: 50, placeholder: '5', description: 'De 1 a 50. Vazio usa 5.' }),
    setting('sec:automod-warn-per', 'Violações para gerar um aviso', 'number', { min: 1, max: 999, placeholder: '1', description: 'Vazio usa 1.' }),
    setting('sec:automod-keywords', 'Palavras bloqueadas', 'csv', { maxLength: 500, description: 'Uma por linha, até 30.' }),
  ],
  content: [
    setting('sec:automod-content', 'O que apagar', 'content'),
    toggle('sec:automod-content-admins', 'Verificar admins', 'Verifica também quem tem Gerenciar Servidor. Eles passam a ter mensagens apagadas e a levar avisos como qualquer membro. Vale também para links e QR Codes.'),
    action('text', 'Quando for um texto', messageActions),
    sensitivity('text', 'Sensibilidade nos textos', contentLevels),
    action('image', 'Quando for uma imagem', messageActions),
    sensitivity('image', 'Sensibilidade nas imagens', contentLevels),
  ],
  links: [
    toggle('sec:links', 'Links suspeitos', 'Imitações do Discord, Steam, bancos e outros sites, links disfarçados e iscas de prêmio.'),
    action('link', 'Quando for golpe claro', linkActions, { showIf: (get) => get('sec:links') === true }),
    sensitivity('link', 'Sensibilidade nos links', linkLevels, { showIf: (get) => get('sec:links') === true }),
    toggle('sec:qr', 'QR Codes suspeitos', 'Lê os QR Codes das imagens. Um código de login do Discord, muito usado para roubar contas, é sempre golpe claro. Pix é ignorado.'),
    action('qr', 'Quando o QR Code for golpe claro', linkActions, { showIf: (get) => get('sec:qr') === true }),
    sensitivity('qr', 'Sensibilidade nos QR Codes', linkLevels, { showIf: (get) => get('sec:qr') === true }),
    setting('sec:links-blocked', 'Sites bloqueados', 'csv', { maxLength: 1000, placeholder: 'site-ruim.com', description: 'Um por linha. Vale também para os subdomínios.' }),
    setting('sec:links-allowed', 'Sites liberados', 'csv', { maxLength: 1000, placeholder: 'minhaloja.com.br', description: 'Um por linha. Nunca são acusados.' }),
  ],
  privileges: [
    toggle('sec:roles', 'Vigiar permissões de cargos', 'Avisa quando alguém dá a um cargo uma permissão perigosa. O dono e a lista de confiança do anti-nuke ficam de fora.'),
    action('roles', 'Quando acontecer', { review: 'Só chamar a equipe', revert: 'Tirar as permissões na hora' }, { showIf: (get) => get('sec:roles') === true }),
    sensitivity('roles', 'Permissões vigiadas nos cargos', permissionLevels, { showIf: (get) => get('sec:roles') === true }),
    toggle('sec:bots', 'Vigiar bots novos', 'Confere as permissões de cada bot que entra.'),
    action('bots', 'Bot não verificado com permissões demais', { review: 'Só chamar a equipe', quarantine: 'Zerar as permissões até alguém revisar' }, { showIf: (get) => get('sec:bots') === true }),
    sensitivity('bots', 'Permissões vigiadas nos bots', permissionLevels, { showIf: (get) => get('sec:bots') === true }),
  ],
  quarantine: [
    setting('sec:quarantine-minutes', 'Quanto tempo dura', 'number', { min: 10, max: 40_320, placeholder: '1440', description: 'Em minutos, de 10 a 40320 (28 dias). Vazio usa 1440, um dia. Quem tinha permissões perigosas só sai quando alguém liberar.' }),
    role('quarentena', 'Cargo de quarentena', { description: 'Opcional. Útil para dar acesso a um canal de atendimento.' }),
  ],
  antiraid: [
    toggle('sec:antiraid', 'Anti-raid', 'Quando muita gente entra de uma vez, o servidor sobe o nível de verificação sozinho.'),
    setting('sec:antiraid-joins', 'Entradas para disparar', 'number', { min: 2, max: 999, placeholder: '8' }),
    setting('sec:antiraid-window-s', 'Em quantos segundos', 'number', { min: 1, max: 9999, placeholder: '10' }),
    setting('sec:antiraid-min-age-days', 'Idade mínima da conta (dias)', 'number', { min: 0, max: 9999, placeholder: '7', description: 'Contas mais novas que isso fazem a proteção disparar mais cedo.' }),
    setting('sec:antiraid-lock-level', 'Nível de verificação durante o ataque', 'select', { fallback: 'HIGH', options: [
      { value: 'NONE', label: 'Nenhum' }, { value: 'LOW', label: 'Baixo: e-mail verificado' }, { value: 'MEDIUM', label: 'Médio: conta com mais de 5 minutos' },
      { value: 'HIGH', label: 'Alto: 10 minutos no servidor' }, { value: 'VERY_HIGH', label: 'Muito alto: telefone verificado' },
    ] }),
  ],
  antinuke: [
    toggle('sec:antinuke', 'Anti-nuke', 'Tira os cargos de quem apagar canais, cargos ou banir gente demais em pouco tempo.'),
    setting('sec:antinuke-max', 'Ações destrutivas para disparar', 'number', { min: 2, max: 999, placeholder: '5' }),
    setting('sec:antinuke-window-s', 'Em quantos segundos', 'number', { min: 5, max: 9999, placeholder: '60' }),
    setting('sec:antinuke-whitelist', 'Quem fica de fora', 'whitelist', { maxLength: 500, description: 'Cargos e pessoas de confiança que o anti-nuke ignora.' }),
    action('nuke', 'Quando disparar', { strip: 'Tirar os cargos', quarantine: 'Pôr em quarentena, com os cargos guardados' }),
  ],
  antispam: [
    toggle('sec:antispam', 'Canal-armadilha', 'Quem escrever no canal abaixo é punido e tem as mensagens recentes apagadas. Pega contas invadidas que mandam golpe em todos os canais.'),
    channel('anti-spam', 'Canal da armadilha'),
    action('spam', 'Quem escrever ali', { kick: 'É expulso', quarantine: 'Entra em quarentena' }),
  ],
  verification: [
    toggle('sec:verify', 'Verificação', 'Quem entra só vê o servidor depois de clicar em Verificar. Ligar esconde os canais de quem não tem o cargo Membro; desligar reabre.'),
    toggle('sec:verify-userselect', 'Perguntar quem convidou', 'O formulário ganha um campo para escolher o membro que convidou.'),
    channel('verificacao', 'Canal de aprovação', { description: 'As respostas chegam aqui para a equipe aprovar.' }),
    role('membro', 'Cargo de quem foi verificado'),
    role('nao-verificado', 'Cargo de quem ainda não foi'),
  ],
  welcome: [
    toggle('welcome:enabled', 'Mensagem de boas-vindas'),
    toggle('welcome:dm', 'Enviar também no privado'),
    channel('welcome:channel', 'Canal das boas-vindas'),
    role('welcome:autorole', 'Cargo de entrada', { description: 'Todo mundo que entra recebe este cargo.' }),
    setting('welcome:message', 'Mensagem', 'textarea', { maxLength: 1000, placeholder: 'Bem-vindo(a) ao **{server}**, {mention}! Você é o membro **{count}**.', description: `Use {mention} para marcar a pessoa, {user} para o nome, {server} para o servidor e {count} para o total de membros. ${SEPARATOR_HINT}` }),
  ],
  farewell: [
    toggle('welcome:farewell-enabled', 'Mensagem de despedida'),
    channel('welcome:farewell-channel', 'Canal da despedida'),
    setting('welcome:farewell-message', 'Mensagem', 'textarea', { maxLength: 1000, placeholder: '**{user}** saiu do servidor. Agora somos **{count}**.', description: `Os mesmos atalhos das boas-vindas. ${SEPARATOR_HINT}` }),
  ],
  levels: [
    toggle('level:enabled', 'Níveis e XP', 'Conversar e ficar em call dão XP.'),
    setting('level:notify', 'Onde avisar que alguém subiu', 'select', { fallback: 'current', options: [
      { value: 'current', label: 'No canal da conversa' }, { value: 'channel', label: 'Em um canal fixo' }, { value: 'dm', label: 'No privado' }, { value: 'off', label: 'Não avisar' },
    ] }),
    channel('level-notify', 'Canal dos avisos', { showIf: (get) => get('level:notify') === 'channel' }),
    setting('level:ignored-channels', 'Canais que não dão XP', 'channels'),
  ],
  voiceTime: [
    setting('voicetime:include-channels', 'Canais que sempre contam', 'voices'),
    setting('voicetime:exclude-channels', 'Canais que nunca contam', 'voices'),
    setting('voicetime:include-categories', 'Categorias que sempre contam', 'categories'),
    setting('voicetime:exclude-categories', 'Categorias que nunca contam', 'categories'),
  ],
  economy: [
    toggle('eco:enabled', 'Economia', 'Moedas, trabalhos, banco e loja do servidor.'),
    setting('eco:currency-name', 'Nome da moeda', 'text', { maxLength: 20, placeholder: 'moedas' }),
    setting('eco:currency-emoji', 'Emoji da moeda', 'text', { maxLength: 60, placeholder: '🪙' }),
    setting('eco:daily', 'Recompensa diária', 'number', { min: 0, max: 999_999_999, placeholder: '500' }),
    setting('eco:work-min', 'Trabalhar: ganho mínimo', 'number', { min: 0, max: 999_999_999, placeholder: '50' }),
    setting('eco:work-max', 'Trabalhar: ganho máximo', 'number', { min: 0, max: 999_999_999, placeholder: '250' }),
    setting('eco:work-cooldown', 'Espera entre trabalhos', 'duration', { unitSeconds: 1, description: 'Vazio usa 1 hora.' }),
  ],
  events: [
    toggle('event:enabled', 'Eventos no chat', 'De tempos em tempos o bot solta um desafio e premia quem responder primeiro.'),
    channel('event-channel', 'Canal dos eventos'),
    setting('event:min-interval', 'Intervalo mínimo (minutos)', 'number', { min: 1, max: 999_999, placeholder: '30' }),
    setting('event:max-interval', 'Intervalo máximo (minutos)', 'number', { min: 1, max: 999_999, placeholder: '120' }),
  ],
  report: [toggle('report:weekly', 'Relatório semanal no privado', 'Toda segunda às 9h, o bot manda ao dono do servidor um resumo dos últimos 7 dias comparado com os 7 anteriores. O dono precisa aceitar mensagens privadas.')],
  tempCall: [channel('tempcall:lobby', 'Call de entrada', { kind: 'voice', description: 'Quem entra nesta call ganha uma cópia só sua, apagada quando esvazia.' })],
  suggestions: [channel('suggest:channel', 'Canal das sugestões', { description: 'As ideias enviadas com /sugerir vão para votação aqui.' })],
  birthdays: [channel('birthday:channel', 'Canal dos parabéns', { description: 'O bot dá parabéns às 9h de Brasília a quem usou /aniversario definir.' })],
  starboard: [
    channel('starboard:channel', 'Canal do starboard', { description: 'Recebe uma cópia das mensagens com mais ⭐. Mensagens de canais que nem todos veem ficam de fora.' }),
    setting('starboard:min', 'Estrelas para entrar', 'number', { min: 1, max: 99, placeholder: '3' }),
  ],
  ticketPanel: [setting('ticket:panel-message', 'Mensagem', 'textarea', {
    maxLength: 2000, placeholder: '## 🎫 Central de Atendimento\n---\n> Selecione abaixo a categoria que melhor descreve o seu atendimento.',
    description: `Aceita markdown do Discord. ${SEPARATOR_HINT} Vazio usa a mensagem padrão.`,
  })],
  tickets: [setting('ticket:inactive-hours', 'Fechar depois de quantas horas sem mensagens', 'number', { min: 0, max: 720, placeholder: 'Desligado', description: 'O bot avisa na metade do tempo. Só vale para tickets que alguém da equipe já assumiu; 0 desliga.' })],
  ticketAlerts: [channel('ticket:alert-channel', 'Avisos de prazo', { description: 'Onde o bot chama a equipe quando um ticket passa do prazo. Sem canal, vai para o log de Tickets.' })],
  ticketExtras: [
    toggle('ticket:sales', 'Mostrar as compras do cliente', 'Orçamentos, pedidos e compras aparecem para quem atende o ticket.', { module: 'Sales' }),
    toggle('ticket:ai', 'Resumo e sugestões por IA', 'A conversa vai para a OpenAI, sem os nomes, só quando alguém da equipe clica. Nada é enviado ao cliente sozinho. Depende de quem hospeda o bot ter ligado a IA.'),
    setting('ticket:ai-limit', 'Limite de pedidos de IA por mês', 'number', { min: 0, max: 100_000, placeholder: 'O de quem hospeda', showIf: (get) => get('ticket:ai') === true }),
  ],
  actions: [channel('acoes-escalacoes', 'Escalações'), channel('acoes-alinhamentos', 'Alinhamentos')],
  farm: [setting('farm-items', 'Materiais', 'lines', { description: 'Um por linha, até 25. Aparecem no /farm e no /produzir.' })],
  permissions: [
    permission('acoes', 'Ações e escalações', 'gerente-elite', 'gerente-elite-feminina'), permission('financeiro', 'Financeiro', 'gerente-vendas'),
    permission('farm', 'Farm e produção', 'gerente-farm'), permission('recrutamento', 'Recrutamento e sets', 'gerente-recrutamento'),
    permission('punicoes', 'Punições'),
  ],
  finance: [
    toggle('fin-lavagem', 'Lavagem'), toggle('fin-desmanche', 'Desmanche'),
    setting('fin-lavagem-pct', 'Taxa da lavagem (%)', 'number', { min: 0, max: 100, placeholder: '0' }),
    setting('fin-desmanche-pct', 'Taxa do desmanche (%)', 'number', { min: 0, max: 100, placeholder: '0' }),
  ],
} satisfies Record<string, MapField[]>;

// Chaves = o que o bot salva para cada categoria da Moderation API, as mesmas do /setup.
export const contentCategories: Array<{ id: string; label: string; switches: Array<{ key: string; label: string; icon: LucideIcon }> }> = ([
  ['harassment', 'Assédio', false], ['harassment/threatening', 'Assédio com ameaça', false], ['hate', 'Discurso de ódio', false], ['hate/threatening', 'Ódio com ameaça', false],
  ['illicit', 'Atividade ilícita', false], ['illicit/violent', 'Atividade ilícita violenta', false], ['self-harm', 'Autolesão', true], ['self-harm/intent', 'Intenção de autolesão', true],
  ['self-harm/instructions', 'Instruções de autolesão', true], ['sexual', 'Conteúdo sexual', true], ['sexual/minors', 'Conteúdo sexual com menores', false],
  ['violence', 'Violência', true], ['violence/graphic', 'Violência explícita', true],
] as Array<[string, string, boolean]>).map(([id, label, images]) => ({ id, label, switches: [
  { key: images ? `${id}:text` : id, label: 'texto', icon: MessageSquare },
  ...(images ? [{ key: `${id}:image`, label: 'imagens', icon: Image }] : []),
] }));

const isRoleItem = (get: (key: string) => unknown) => get('type') !== 'CUSTOM';

/** Formulários das listas; as chaves são as colunas no banco. */
export const collectionFields = {
  'ticket-categories': [
    { key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 80, placeholder: 'Ex.: Suporte' },
    { key: 'emoji', label: 'Emoji', kind: 'text', maxLength: 8, placeholder: '🛠️', description: 'Só emoji comum: ele vai no nome do canal.' },
    { key: 'discord_category_id', label: 'Categoria do Discord', kind: 'category', required: true, description: 'Onde os canais de atendimento são criados.' },
    { key: 'staff_role_ids', label: 'Cargos que atendem', kind: 'roles', required: true, max: 20 },
    { key: 'description', label: 'Descrição', kind: 'textarea', maxLength: 200, placeholder: 'Aparece no menu para quem vai abrir o ticket.' },
    { key: 'first_response_minutes', label: 'Prazo da primeira resposta', kind: 'duration', unitSeconds: 60, description: 'Vazio não tem prazo.' },
    { key: 'resolution_minutes', label: 'Prazo para resolver', kind: 'duration', unitSeconds: 60, description: 'Conta desde a abertura, ou desde que o ticket chegou nesta equipe.' },
    { key: 'form_questions', label: 'Perguntas ao abrir', kind: 'textarea', maxLength: 190, placeholder: 'Número do pedido*\nQual foi o erro?', description: 'Além do motivo. Uma por linha, até 4, com até 45 letras. Um * no fim torna obrigatória.' },
    { key: 'auto_assign', label: 'Distribuir automaticamente', kind: 'boolean', description: 'Cada ticket vai para quem está disponível na equipe e com menos tickets abertos.' },
  ],
  'ticket-states': [
    { key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 40, placeholder: 'Ex.: Aguardando cliente' },
    { key: 'position', label: 'Ordem', kind: 'number', required: true, min: 0, max: 99, placeholder: '1', description: 'O ticket abre no primeiro e passa para o segundo quando alguém assume.' },
  ],
  'ticket-tags': [{ key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 40, placeholder: 'Ex.: Reembolso' }],
  'ticket-replies': [
    { key: 'title', label: 'Título', kind: 'text', required: true, maxLength: 80, placeholder: 'Ex.: Pedir comprovante' },
    { key: 'body', label: 'Resposta', kind: 'textarea', required: true, maxLength: 1800 },
  ],
  'self-roles': [
    { key: 'title', label: 'Título', kind: 'text', required: true, maxLength: 80, placeholder: 'Ex.: Escolha suas cores' },
    { key: 'style', label: 'Aparência', kind: 'select', fallback: 'buttons', options: [{ value: 'buttons', label: 'Botões' }, { value: 'menu', label: 'Menu' }] },
    { key: 'description', label: 'Descrição', kind: 'textarea', maxLength: 400, description: SEPARATOR_HINT },
    { key: 'role_ids', label: 'Cargos oferecidos', kind: 'roles', max: 25 },
    { key: 'unique_choice', label: 'Só um por pessoa', kind: 'boolean', description: 'Escolher outro cargo troca o anterior.' },
  ],
  'level-rewards': [
    { key: 'level', label: 'Nível', kind: 'number', required: true, min: 1, max: 99_999, placeholder: '10' },
    { key: 'role_id', label: 'Cargo', kind: 'role', required: true },
  ],
  quiz: [
    { key: 'question', label: 'Pergunta', kind: 'textarea', required: true, maxLength: 200 },
    { key: 'correct', label: 'Resposta certa', kind: 'text', required: true, maxLength: 80 },
    { key: 'wrong1', label: 'Errada 1', kind: 'text', required: true, maxLength: 80 },
    { key: 'wrong2', label: 'Errada 2', kind: 'text', required: true, maxLength: 80 },
    { key: 'wrong3', label: 'Errada 3', kind: 'text', required: true, maxLength: 80 },
  ],
  'shop-items': [
    { key: 'type', label: 'Tipo', kind: 'select', fallback: 'ROLE_PERM', options: [
      { value: 'ROLE_PERM', label: 'Cargo para sempre' }, { value: 'ROLE_TEMP', label: 'Cargo por um tempo' }, { value: 'CUSTOM', label: 'Outro (a equipe entrega)' },
    ] },
    { key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 80 },
    { key: 'role_id', label: 'Cargo à venda', kind: 'role', required: true, showIf: isRoleItem },
    { key: 'duration_s', label: 'Por quanto tempo', kind: 'duration', unitSeconds: 1, required: true, description: 'Até 28 dias.', showIf: (get) => get('type') === 'ROLE_TEMP' },
    { key: 'price', label: 'Preço', kind: 'number', required: true, min: 1, max: 999_999_999 },
    { key: 'stock', label: 'Estoque', kind: 'number', min: 1, max: 999_999_999, placeholder: 'Ilimitado' },
    { key: 'per_user', label: 'Limite por pessoa', kind: 'number', min: 1, max: 999_999_999, placeholder: 'Ilimitado' },
    { key: 'description', label: 'Descrição', kind: 'textarea', maxLength: 300 },
  ],
  'action-types': [
    { key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 80, placeholder: 'Ex.: Assalto ao banco' },
    { key: 'category', label: 'Porte', kind: 'select', fallback: 'PEQUENA', options: [{ value: 'PEQUENA', label: 'Pequena' }, { value: 'GRANDE', label: 'Grande' }] },
    { key: 'min_contingent', label: 'Mínimo de pessoas', kind: 'number', required: true, min: 0, max: 9999 },
    { key: 'max_contingent', label: 'Máximo de pessoas', kind: 'number', required: true, min: 0, max: 9999, description: '0 = sem limite.' },
    { key: 'dirty_money', label: 'Dinheiro sujo', kind: 'number', required: true, min: 0, max: 999_999_999 },
  ],
  'vip-plans': [
    { key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 80, placeholder: 'Ex.: VIP Ouro' },
    { key: 'default_duration_minutes', label: 'Duração', kind: 'duration', unitSeconds: 60, description: 'Vazio = permanente.' },
    { key: 'xp_bonus_pct', label: 'Bônus de XP (%)', kind: 'number', fallback: '0', required: true, min: 0, max: 9999 },
    { key: 'eco_bonus_pct', label: 'Bônus de moedas (%)', kind: 'number', fallback: '0', required: true, min: 0, max: 9999 },
    { key: 'vip_role_id', label: 'Cargo do VIP', kind: 'role' },
    { key: 'discord_category_id', label: 'Categoria das calls', kind: 'category' },
    { key: 'has_call', label: 'Call própria', kind: 'boolean', fallback: true, description: 'O membro ganha um canal de voz só dele.' },
    { key: 'use_control_role', label: 'Cargo de controle', kind: 'boolean', fallback: true, description: 'O membro ganha um cargo próprio e o entrega a quem pode entrar na call.' },
  ],
  'verification-questions': [{ key: 'prompt', label: 'Pergunta', kind: 'text', required: true, maxLength: 45, placeholder: 'Ex.: Quem te convidou para o servidor?' }],
} satisfies Record<string, ConfigField[]>;

export type CollectionName = keyof typeof collectionFields;

// Chaves = nomes dos módulos no bot. A Base não aparece: é ela que mantém o /setup, então não desliga.
export const moduleFields: ConfigField[] = [
  { key: 'Tickets', label: 'Tickets', kind: 'boolean', description: 'Painel e atendimento. Tickets abertos param de responder até religar.' },
  { key: 'Sales', label: 'Vendas', kind: 'boolean', description: 'Pix, tabela de produtos e orçamentos. Sempre junto com Tickets.' },
  { key: 'Facs', label: 'Facs', kind: 'boolean', description: 'Hierarquia, punições, farm, recrutamento, financeiro e ações.' },
  { key: 'Integrations', label: 'Integrações', kind: 'boolean', description: 'API e webhooks para ligar servidores FiveM, sites, n8n e outros sistemas.' },
  { key: 'Backup', label: 'Backup', kind: 'boolean', description: 'Cópias da estrutura do servidor, comparação e restauração.' },
  { key: 'Automation', label: 'Automações', kind: 'boolean', description: 'Regras que agem sozinhas: quando algo acontece, o bot confere as condições e faz as ações.' },
];
