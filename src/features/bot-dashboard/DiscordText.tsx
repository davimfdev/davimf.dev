import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { useDashboardContext } from './dashboardContext';

/** Nome de cada membro citado na resposta do bot. */
export const NamesContext = createContext<Record<string, string>>({});

const INLINE = /\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`]+)`|\*([^*\s][^*]*)\*|\b_([^_]+)_\b|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|<(@!?|@&|#)(\d{5,20})>|<(a?):(\w+):(\d{5,20})>|<t:(-?\d+)(?::(\w))?>|<(\/[^:>]+):\d+>|(https?:\/\/[^\s<>)]+)/;

export function emojiUrl(id: string, animated = false) {
  return `https://cdn.discordapp.com/emojis/${encodeURIComponent(id)}.${animated ? 'gif' : 'png'}?size=48`;
}

function timestamp(seconds: number, style?: string): string {
  const date = new Date(seconds * 1000);
  if (style !== 'R') return date.toLocaleString('pt-BR', style === 'd' || style === 'D' ? { dateStyle: 'medium' } : style === 't' || style === 'T' ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' });
  const diff = seconds - Date.now() / 1000;
  const [unit, size] = ([['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]] as const)
    .find(([, length]) => Math.abs(diff) >= length) ?? ['second', 1] as const;
  return new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' }).format(Math.round(diff / size), unit);
}

function Inline({ text }: { text: string }): ReactNode {
  const names = useContext(NamesContext);
  const { roles, channels } = useDashboardContext();
  const match = INLINE.exec(text);
  if (!match) return text;
  const [all, bold, underline, strike, code, italic, italic2, label, href, mention, mentionId, animated, emoji, emojiId, time, timeStyle, command, url] = match;
  const node = bold ? <strong><Inline text={bold} /></strong>
    : underline ? <u><Inline text={underline} /></u>
    : strike ? <s><Inline text={strike} /></s>
    : code ? <code>{code}</code>
    : italic || italic2 ? <em><Inline text={italic || italic2} /></em>
    : href ? <a href={href} target="_blank" rel="noreferrer"><Inline text={label} /></a>
    : mention ? <span className="bd-mention">{mention === '#' ? `#${channels.find(({ id }) => id === mentionId)?.name ?? 'canal'}`
      : `@${mention === '@&' ? roles.find(({ id }) => id === mentionId)?.name ?? 'cargo' : names[mentionId] ?? 'membro'}`}</span>
    : emojiId ? <img className="bd-emoji" src={emojiUrl(emojiId, animated === 'a')} alt={`:${emoji}:`} />
    : time ? <time dateTime={new Date(Number(time) * 1000).toISOString()}>{timestamp(Number(time), timeStyle)}</time>
    : command ? <span className="bd-mention">{command}</span>
    : <a href={url} target="_blank" rel="noreferrer">{url}</a>;
  return <>{text.slice(0, match.index)}{node}<Inline text={text.slice(match.index + all.length)} /></>;
}

/** O texto do bot com a formatação do Discord. */
export function DiscordText({ text }: { text: string }) {
  return <div className="bd-discord-text">{text.split(/```(?:\w*\n)?([\s\S]*?)```/).map((part, index) => {
    if (index % 2) return <pre key={index}>{part}</pre>;
    return <Fragment key={index}>{part.replace(/^\n|\n$/g, '').split('\n').map((line, row) => {
      const heading = /^(#{1,3}) (.+)/.exec(line);
      if (heading) return <p key={row} className={`bd-discord-h${heading[1].length}`}><Inline text={heading[2]} /></p>;
      if (/^-{3,}$/.test(line)) return <hr key={row} />;
      if (line.startsWith('-# ')) return <p key={row} className="bd-discord-small"><Inline text={line.slice(3)} /></p>;
      if (/^>{1,3} /.test(line)) return <blockquote key={row}><Inline text={line.replace(/^>{1,3} /, '')} /></blockquote>;
      const item = /^\s*[-*] (.+)/.exec(line);
      if (item) return <p key={row} className="bd-discord-item"><Inline text={item[1]} /></p>;
      return <p key={row}>{line ? <Inline text={line} /> : ' '}</p>;
    })}</Fragment>;
  })}</div>;
}
