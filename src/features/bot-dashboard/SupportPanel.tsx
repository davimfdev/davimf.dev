import { KeyRound, Link2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { dashboardApi } from './api';

const errors: Record<string, string> = {
  NO_INVITE_PERMISSION: 'O bot não tem permissão para criar convites neste servidor.',
  NO_ROLE_PERMISSION: 'O bot não tem permissão para gerenciar cargos neste servidor.',
  NOT_MEMBER: 'Você ainda não está neste servidor. Gere um convite e entre primeiro.',
  DISCORD_ERROR: 'O Discord recusou o pedido. O motivo está no log do bot.',
};

/** Cria o pedido e espera o bot responder (ele confere a fila a cada 5s). */
async function ask(guildId: string, kind: 'invite' | 'access') {
  const { id } = await dashboardApi.createSupportRequest(guildId, kind);
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const request = await dashboardApi.supportRequest(guildId, id);
    if (request.status === 'done') return request;
    if (request.status === 'failed') throw new Error(errors[request.result ?? ''] ?? errors.DISCORD_ERROR);
  }
  throw new Error('O bot não respondeu. Confira se ele está online e atualizado.');
}

export function SupportPanel({ guildId }: { guildId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ReactNode>('');

  const run = async (kind: 'invite' | 'access') => {
    setBusy(true); setMessage('Aguardando o bot…');
    try {
      const { result, expiresAt } = await ask(guildId, kind);
      setMessage(kind === 'invite'
        ? <>Convite de uso único, válido por 1 hora: <a href={result ?? ''} target="_blank" rel="noreferrer">{result}</a></>
        : `Acesso liberado. O cargo será apagado até ${new Date(expiresAt ?? '').toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível concluir o pedido.'); }
    finally { setBusy(false); }
  };

  return <section className="bd-editor bd-support" aria-labelledby="support-title">
    <header><div><p>Só para o suporte</p><h2 id="support-title">Entrar e dar suporte</h2>
      <small>O acesso cria um cargo com as mesmas permissões do bot, coloca em você e o apaga em até 2 horas. Tudo aparece no registro de auditoria do servidor.</small></div></header>
    <div className="bd-support-actions">
      <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void run('invite')}><Link2 /> Gerar convite exclusivo</button>
      <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void run('access')}><KeyRound /> Liberar meu acesso</button>
      <span role="status">{message}</span>
    </div>
  </section>;
}
