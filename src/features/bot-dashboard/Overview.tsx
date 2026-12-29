import { Activity, AlertTriangle, CheckCircle2, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { GuildConfigResponse } from './api';
import { GuildIcon } from './GuildIcon';
import { moduleFields } from './sections/fields';
import type { AccessLevel } from './types';

const accessLabel: Record<AccessLevel, string> = { support: 'Suporte global', owner: 'Proprietário', delegate: 'Delegado' };
const date = (value: string | null) => (value ? new Date(value).toLocaleDateString('pt-BR') : null);
const dateTime = (value: string | null) => (value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null);

function Fact({ label, children, detail }: { label: string; children: ReactNode; detail?: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children ?? 'Não informado'}{detail && <small>{detail}</small>}</dd></div>;
}

export function Overview({ data }: { data: GuildConfigResponse }) {
  const { guild, info, health, config } = data;
  const disabled = Array.isArray(config.disabled_modules) ? config.disabled_modules : [];
  const modules = moduleFields.filter(({ key }) => !disabled.includes(key)).map(({ label }) => label);
  const StatusIcon = info.online ? CheckCircle2 : AlertTriangle;
  return (
    <section id="overview" className="bd-overview" aria-labelledby="bd-overview-title">
      <header className="bd-page-header">
        <div><p>Central de configuração</p><h1 id="bd-overview-title">Visão geral</h1><span>Saúde, acesso e próximos passos do seu servidor.</span></div>
        <span className={`bd-health-pill ${info.online ? 'is-good' : 'is-warning'}`}><StatusIcon />{info.online ? 'Bot online' : 'Bot sem sinal'}</span>
      </header>
      <div className="bd-guild-card">
        <div className="bd-guild-card-head">
          <div className="bd-guild-avatar" aria-hidden="true"><GuildIcon id={guild.id} name={guild.name} icon={info.icon} /></div>
          <div><h2>{guild.name}</h2><small>ID {guild.id}</small></div>
        </div>
        <dl>
          <Fact label="Dono" detail={info.ownerName && info.ownerId}>
            {info.ownerId && <>{info.ownerAvatar && <img src={`${info.ownerAvatar}?size=64`} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}{info.ownerName ?? info.ownerId}</>}</Fact>
          <Fact label="Membros">{info.members?.toLocaleString('pt-BR')}</Fact>
          <Fact label="Recursos sincronizados">{health.channelCount ?? 0} canais · {health.roleCount ?? 0} cargos</Fact>
          <Fact label="Bot" detail={info.build?.clientName && `Cliente: ${info.build.clientName}`}>{info.botName ?? info.botUserId}</Fact>
          <Fact label="Bot entrou em">{date(info.joinedAt)}</Fact>
          <Fact label="Permissão do bot">{info.admin === null ? null : info.admin ? 'Administrador' : 'Limitada (não é administrador)'}</Fact>
          {info.build && <Fact label="Versão do bot" detail={<span className={`bd-status ${info.build.outdated ? '' : 'is-good'}`}><span aria-hidden="true" />{info.build.outdated ? 'Desatualizado' : 'Atualizado'}</span>}>
            {dateTime(info.build.version) ?? 'Antiga, sem data'}</Fact>}
          <Fact label="Ligado desde">{info.online ? dateTime(info.startedAt) : 'Sem sinal'}</Fact>
          <Fact label="Último sinal">{dateTime(info.lastSeenAt)}</Fact>
          <Fact label="Módulos ligados">{modules.join(', ') || 'Só a Base'}</Fact>
          <Fact label="Seu acesso">{accessLabel[guild.accessLevel]}</Fact>
          {info.access && <Fact label="Quem pode configurar" detail={info.access.roles.length > 0 && `Cargos: ${info.access.roles.join(', ')}`}>
            {['Dono', ...info.access.users].join(', ')}</Fact>}
        </dl>
      </div>
      {!info.online && <div className="bd-guidance"><AlertTriangle /><div><strong>Bot sem sinal</strong><p>{info.build && !info.build.version
        ? 'O jar deste bot é antigo e ainda não envia sinal nem a ficha completa. Ele pode estar funcionando: atualize o jar para ver tudo aqui.'
        : 'O bot não dá sinal há mais de 3 minutos. O que você salvar aqui só vale quando ele voltar.'}</p></div></div>}
      <div className="bd-next-grid">
        <article><span><Activity /> Base operacional</span><h2>Revise canais e logs</h2><p>Direcione eventos importantes para canais onde o bot consegue visualizar e enviar mensagens.</p><Link to="../channels">Abrir canais</Link></article>
        <article><span><Users /> Governança</span><h2>Organize cargos e acessos</h2><p>Defina cargos operacionais e delegue a configuração sem compartilhar credenciais.</p><Link to="../roles">Abrir acessos</Link></article>
      </div>
    </section>
  );
}
