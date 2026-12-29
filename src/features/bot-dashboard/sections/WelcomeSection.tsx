import { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { describeError } from '../api';
import { useBotAction } from '../BotActions';
import { ConfigCard } from '../ConfigCard';
import { useDashboardContext } from '../dashboardContext';
import { configFields } from './fields';

export function WelcomeSection() {
  return <>
    <ConfigCard title="Boas-vindas" fields={configFields.welcome}><WelcomeImage /></ConfigCard>
    <ConfigCard title="Despedida" fields={configFields.farewell} />
  </>;
}

function WelcomeImage() {
  const { configMap, saveMap } = useDashboardContext();
  const { busy, message, run } = useBotAction(true);
  const [url, setUrl] = useState('');
  const [removed, setRemoved] = useState('');
  const has = Boolean(configMap('settings')['welcome:image']);
  const remove = async () => {
    try { await saveMap('settings', { 'welcome:image': undefined }); setRemoved('Imagem removida.'); }
    catch (error) { setRemoved(describeError(error)); }
  };
  return <div className="bd-publish" role="group" aria-label="Imagem das boas-vindas">
    <div className="bd-field"><span>Imagem</span><small>{has ? 'Há uma imagem salva. Envie outra para trocar.' : 'Cole o link de um PNG, JPG, GIF ou WEBP de até 8 MB. O bot guarda uma cópia.'}</small>
      <div className="bd-inline">
        <input type="url" aria-label="Link da imagem" placeholder="https://" maxLength={500} value={url} disabled={busy} onChange={(event) => setUrl(event.target.value)} />
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || !url.startsWith('https://')} onClick={() => { setRemoved(''); void run('welcome-image', { url }).then((ok) => { if (ok) setUrl(''); }); }}><ImagePlus /> Enviar</button>
        {has && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void remove()}><Trash2 /> Remover</button>}
      </div>
      <small role="status">{removed || message}</small>
    </div>
  </div>;
}
