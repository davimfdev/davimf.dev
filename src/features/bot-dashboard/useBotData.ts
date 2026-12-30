import { useCallback, useEffect, useState } from 'react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';

/** Consulta o bot e guarda a resposta; `refresh` atualiza sem tirar o que já está na tela. */
export function useBotData<T>(kind: string, payload: Record<string, string>) {
  const { runAction } = useDashboardContext();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(payload);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    let current = true;
    setLoading(true); setError('');
    runAction(kind, JSON.parse(key) as Record<string, string>).then((result) => { if (current) setData(JSON.parse(result) as T); })
      .catch((reason) => { if (current) setError(describeError(reason)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [runAction, kind, key, version]);
  return { data, error, loading, refresh };
}
