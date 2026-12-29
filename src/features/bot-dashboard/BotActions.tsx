import { useId, useState, type ReactNode } from 'react';
import { Send } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { SelectField } from './SelectField';

/** Pedido ao bot com a resposta dele na tela. `reload` busca a configuração de novo quando o bot mexe nela. */
export function useBotAction(reloadAfter = false) {
  const { runAction, reload } = useDashboardContext();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const run = async (kind: string, payload: Record<string, string> = {}) => {
    setBusy(true); setMessage('Aguardando o bot…');
    try {
      const result = await runAction(kind, payload);
      setMessage(result);
      if (reloadAfter) await reload();
      return true;
    } catch (error) { setMessage(describeError(error)); return false; }
    finally { setBusy(false); }
  };
  return { busy, message, run };
}

export function ActionButton({ kind, icon, children, confirm, reload = false }: { kind: string; icon: ReactNode; children: ReactNode; confirm?: string; reload?: boolean }) {
  const { busy, message, run } = useBotAction(reload);
  return <div className="bd-card-actions">
    <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => { if (!confirm || window.confirm(confirm)) void run(kind); }}>{icon} {children}</button>
    <span role="status">{message}</span>
  </div>;
}

/** Escolhe um canal e pede ao bot para publicar o painel nele. */
export function PublishPanel({ kind, label, description, defaultChannel = '', payload, note = false }: {
  kind: string; label: string; description?: string; defaultChannel?: string; payload?: Record<string, string>;
  /** Mostra um campo para o texto do painel. */
  note?: boolean;
}) {
  const { channels } = useDashboardContext();
  const { busy, message, run } = useBotAction();
  const id = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState('');
  const channelId = picked ?? defaultChannel;
  return <div className="bd-publish" role="group" aria-label={label}>
    <div className="bd-field"><span>{label}</span>{description && <small>{description}</small>}
      {note && <textarea aria-label="Texto do painel" maxLength={1000} placeholder="Texto do painel (opcional)" value={text} disabled={busy} onChange={(event) => setText(event.target.value)} />}
      <div className="bd-inline">
        <SelectField id={id} label={`Canal: ${label}`} value={channelId} placeholder="Escolha o canal" disabled={busy} onChange={setPicked}
          options={channels.filter((item) => item.type === 'TEXT' && item.canSend).map((item) => ({ value: item.id, label: `#${item.name}` }))} />
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || !channelId} onClick={() => void run(kind, { ...payload, ...(note && { description: text }), channelId })}><Send /> Publicar</button>
      </div>
      <small role="status">{message}</small>
    </div>
  </div>;
}
