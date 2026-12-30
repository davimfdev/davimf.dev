import { useCallback, useEffect, useState } from 'react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';

/** Abre uma tela que vem inteira do bot; `run` pede uma mudança e guarda a tela como ficou. Mudar o pedido busca de novo. */
export function useBot<T>(kind: string, payload: Record<string, string> = {}) {
  const { runAction } = useDashboardContext();
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  const key = JSON.stringify(payload);
  const run = useCallback(async (action: string, input: Record<string, string>, done: string | ((data: T) => string) = '') => {
    setBusy(true); setStatus('Consultando o bot…');
    try {
      const next = JSON.parse(await runAction(action, input)) as T;
      setData(next); setStatus(typeof done === 'function' ? done(next) : done);
      return true;
    } catch (reason) { setStatus(describeError(reason)); return false; }
    finally { setBusy(false); }
  }, [runAction]);
  const load = useCallback(() => run(kind, JSON.parse(key)), [run, kind, key]);
  useEffect(() => { void load(); }, [load]);
  return { data, busy, status, run, load };
}
