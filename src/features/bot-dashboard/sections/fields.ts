import { Image, MessageSquare } from 'lucide-react';
import type { ConfigField } from '../ConfigMapEditor';

export const channelFields: ConfigField[] = [
  ['log-comandos','Log de comandos'],['log-mensagens','Log de mensagens'],['log-entradas','Entradas'],['log-saidas','Saídas'],['log-moderacao','Moderação'],['log-tickets','Tickets'],['welcome:channel','Boas-vindas'],['level-notify','Avisos de nível'],
].map(([key,label]) => ({ key, label, kind: 'channel' }));

export const roleFields: ConfigField[] = [
  ['moderador','Moderador'],['staff','Staff'],['mutado','Mutado'],['nao-verificado','Não verificado'],['welcome:autorole','Cargo de entrada'],
].map(([key,label]) => ({ key, label, kind: 'role' }));

export const toggleFields: ConfigField[] = [
  ['mod:dm-on-action','Avisar ações por DM'],['sec:verify','Verificação'],['sec:antiraid','Antiraid'],['sec:antinuke','Antinuke'],['welcome:enabled','Boas-vindas'],['level:enabled','Níveis'],['eco:enabled','Economia'],['event:enabled','Eventos'],
].map(([key,label]) => ({ key, label, kind: 'boolean' }));

export const automodToggleFields: ConfigField[] = [
  { key: 'sec:automod', label: 'AutoMod', kind: 'boolean', description: 'Bloqueia spam, excesso de menções e palavrões. Desligado, nada abaixo funciona.' },
  { key: 'sec:automod-warn', label: 'Avisar quem violar', kind: 'boolean', description: 'Cada violação conta para um aviso (warn).' },
  { key: 'sec:automod-block-invites', label: 'Bloquear convites', kind: 'boolean', description: 'Links de convite para outros servidores.' },
];

export const automodSettingFields: ConfigField[] = [
  { key: 'sec:automod-mention-limit', label: 'Limite de menções por mensagem', kind: 'number', min: 1, max: 50, description: 'De 1 a 50. Vazio usa 5.' },
  { key: 'sec:automod-warn-per', label: 'Violações para gerar um aviso', kind: 'number', min: 1, max: 999, description: 'Vazio usa 1.' },
  { key: 'sec:automod-keywords', label: 'Palavras bloqueadas', kind: 'string[]', maxLength: 500, description: 'Uma por linha, até 30.' },
];

// Chaves dos botões = o que o bot salva para cada categoria da Moderation API, as mesmas do /setup.
export const contentFields: ConfigField[] = [
  ['harassment','Assédio',false],['harassment/threatening','Assédio com ameaça',false],['hate','Discurso de ódio',false],['hate/threatening','Ódio com ameaça',false],['illicit','Atividade ilícita',false],['illicit/violent','Atividade ilícita violenta',false],['self-harm','Autolesão',true],['self-harm/intent','Intenção de autolesão',true],['self-harm/instructions','Instruções de autolesão',true],['sexual','Conteúdo sexual',true],['sexual/minors','Conteúdo sexual com menores',false],['violence','Violência',true],['violence/graphic','Violência explícita',true],
].map(([id,label,images]) => ({ key: String(id), label: String(label), kind: 'boolean', switches: [
  { key: images ? `${id}:text` : String(id), label: 'texto', icon: MessageSquare },
  ...(images ? [{ key: `${id}:image`, label: 'imagens', icon: Image }] : []),
] }));

// Chaves = nomes dos módulos no bot. A Base não aparece: é ela que mantém o /setup, então não desliga.
export const moduleFields: ConfigField[] = [
  { key: 'Tickets', label: 'Tickets', kind: 'boolean', description: 'Painel e atendimento. Tickets abertos param de responder até religar.' },
  { key: 'Sales', label: 'Vendas', kind: 'boolean', description: 'Pix, tabela de produtos e orçamentos.' },
  { key: 'Facs', label: 'Facs', kind: 'boolean', description: 'Hierarquia, punições, farm, recrutamento, financeiro e ações.' },
];

export const settingFields: ConfigField[] = [
  { key: 'mod:warn-ttl-days', label: 'Validade de avisos (dias)', kind: 'number' },
  { key: 'welcome:message', label: 'Mensagem de boas-vindas', kind: 'string' },
  { key: 'level:notify', label: 'Destino dos avisos de nível', kind: 'string', options: [{value:'atual',label:'Canal atual'},{value:'canal',label:'Canal configurado'},{value:'dm',label:'Mensagem direta'},{value:'off',label:'Desativado'}] },
  { key: 'eco:currency-name', label: 'Nome da moeda', kind: 'string' },
  { key: 'eco:daily', label: 'Recompensa diária', kind: 'number' },
] as ConfigField[];
