import { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { describeError } from './api';
import { useBotAction } from './BotActions';
import { useDashboardContext } from './dashboardContext';

/** Imagens que o bot baixa e guarda; `settingKey` diz se já há alguma. Com `max` acima de 1, um link por linha. */
export function ImageControl({ label, kind, settingKey, max = 1 }: { label: string; kind: string; settingKey: string; max?: number }) {
  const { configMap, saveMap } = useDashboardContext();
  const { busy, message, run } = useBotAction(true);
  const [typed, setTyped] = useState('');
  const [removed, setRemoved] = useState('');
  const has = Boolean(configMap('settings')[settingKey]);
  const many = max > 1;
  const links = typed.split(/\s+/).filter(Boolean);
  const valid = links.length > 0 && links.length <= max && links.every((link) => link.startsWith('https://'));
  const input = { 'aria-label': many ? 'Links das imagens' : 'Link da imagem', placeholder: 'https://', maxLength: 500 * max, value: typed, disabled: busy };
  const remove = async () => {
    try { await saveMap('settings', { [settingKey]: undefined }); setRemoved(many ? 'Imagens removidas.' : 'Imagem removida.'); }
    catch (error) { setRemoved(describeError(error)); }
  };
  return <div className="bd-publish" role="group" aria-label={label}>
    <div className="bd-field"><span>{many ? 'Imagens' : 'Imagem'}</span>
      <small>{has ? `Já há ${many ? 'imagens salvas' : 'uma imagem salva'}. Envie de novo para trocar.`
        : `Cole ${many ? `até ${max} links, um por linha,` : 'o link'} de PNG, JPG, GIF ou WEBP de até 8 MB. O bot guarda uma cópia.`}</small>
      {many && <textarea {...input} onChange={(event) => setTyped(event.target.value)} />}
      <div className="bd-inline">
        {!many && <input type="url" {...input} onChange={(event) => setTyped(event.target.value)} />}
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || !valid} onClick={() => { setRemoved(''); void run(kind, many ? { urls: links.join('\n') } : { url: links[0] }).then((ok) => { if (ok) setTyped(''); }); }}><ImagePlus /> Enviar</button>
        {has && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void remove()}><Trash2 /> Remover</button>}
      </div>
      <small role="status">{removed || message}</small>
    </div>
  </div>;
}
