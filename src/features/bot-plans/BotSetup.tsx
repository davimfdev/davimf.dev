import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { plansApi, type Contract, type Server } from './api';

type Run = (action: () => Promise<unknown>, done?: string) => Promise<void>;

/** Do pagamento ao bot no servidor: token, convite e escolha do servidor. */
export function BotSetup({ contract, busy, run }: { contract: Contract; busy: boolean; run: Run }) {
  const [token, setToken] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [found, setFound] = useState<{ inviteUrl: string; servers: Server[] } | null>(null);
  const [error, setError] = useState('');
  const { id } = contract;
  const choosing = Boolean(contract.bot) && !contract.guild;

  const refresh = useCallback(() => {
    setError('');
    plansApi.servers(id).then(setFound).catch((caught: Error) => setError(caught.message));
  }, [id]);
  useEffect(() => { if (choosing) refresh(); }, [choosing, refresh]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const saved = await plansApi.registerBot(id, token);
      setToken(''); setReplacing(false);
      return saved.enabled ? `${saved.botName} cadastrado. Ele entra no ar em até um minuto.`
        : `${saved.botName} já rodava em outro lugar e entrou parado. Fale com o suporte para fazer a troca.`;
    });
  };

  if (!contract.bot || replacing) {
    return (
      <form onSubmit={submit} className="mt-4 max-w-xl flex flex-col gap-3">
        <h3 className="font-semibold text-fg">{contract.bot ? 'Trocar o token' : '1. Cadastre o seu bot'}</h3>
        {!contract.bot && <ol className="text-sm text-fg-muted list-decimal pl-5 space-y-1">
          <li>Abra o <a className="underline text-fg" href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer">portal de desenvolvedores do Discord</a> e crie um aplicativo.</li>
          <li>Em Bot, ligue Server Members Intent e Message Content Intent.</li>
          <li>Clique em Reset Token e cole o token aqui.</li>
        </ol>}
        <label className="text-sm text-fg flex flex-col gap-1.5">Token do bot
          <input required type="password" autoComplete="off" value={token} disabled={busy} onChange={(event) => setToken(event.target.value)}
            className="bg-surface-2 border border-line rounded-lg px-3.5 py-2.5 text-fg" />
        </label>
        <p className="text-xs text-fg-muted">O token é guardado cifrado e não aparece de novo em nenhuma tela.</p>
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className="btn-primary text-sm py-2 px-4 disabled:opacity-60">Salvar bot</button>
          {contract.bot && <button type="button" className="btn-secondary text-sm py-2 px-4" onClick={() => setReplacing(false)}>Voltar</button>}
        </div>
      </form>
    );
  }

  if (contract.guild) {
    return <button type="button" disabled={busy} className="text-sm text-fg-muted underline mt-3" onClick={() => setReplacing(true)}>Trocar o token do bot</button>;
  }

  return (
    <div className="mt-4 max-w-xl">
      <h3 className="font-semibold text-fg">2. Escolha o servidor</h3>
      <p className="text-sm text-fg-muted mt-1">Convide o bot com permissão de administrador e escolha onde ele vai trabalhar. Só aparecem servidores que você administra. Os módulos desse servidor passam a seguir esta assinatura.</p>
      {error && <p role="alert" className="text-sm text-danger mt-2">{error}</p>}
      <div className="flex flex-wrap gap-3 mt-3">
        {found && <a href={found.inviteUrl} target="_blank" rel="noopener noreferrer" className="btn-primary text-sm py-2 px-4">Convidar o bot</a>}
        <button type="button" className="btn-secondary text-sm py-2 px-4" onClick={refresh}>Atualizar lista</button>
        <button type="button" className="text-sm text-fg-muted underline" onClick={() => setReplacing(true)}>Trocar o token</button>
      </div>
      {found?.servers.length === 0 && <p className="text-sm text-fg-muted mt-3">O bot ainda não está em nenhum servidor seu.</p>}
      <ul className="mt-3 flex flex-col gap-2">
        {found?.servers.map((server) => (
          <li key={server.id} className="flex items-center justify-between gap-3 border border-line rounded-lg px-4 py-3">
            <span className="text-fg text-sm">{server.name}{!server.admin && <small className="block text-fg-muted">O bot está sem permissão de administrador aqui.</small>}</span>
            <button type="button" disabled={busy} className="btn-secondary text-sm py-1.5 px-4" aria-label={`Usar em ${server.name}`} onClick={() => {
              if (window.confirm(`Usar a assinatura em ${server.name}? Depois, só o suporte troca o servidor.`)) void run(() => plansApi.linkServer(id, server.id), `Bot ligado em ${server.name}.`);
            }}>Usar aqui</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
