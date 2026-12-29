import { WifiOff } from 'lucide-react';

export function BotOffline({ what }: { what: string }) {
  return <div className="bd-guidance"><WifiOff aria-hidden /><div><strong>O bot está offline</strong><p>Ligue o bot para {what}. Assim que ele voltar, atualize esta página.</p></div></div>;
}
