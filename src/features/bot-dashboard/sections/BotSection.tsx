import { useState } from 'react';
import { useBotAction } from '../BotActions';
import { ConfigCard } from '../ConfigCard';
import { configFields } from './fields';

export function BotSection() {
  return <>
    <ConfigCard title="Aparência" fields={configFields.look} />
    <section className="bd-editor" aria-labelledby="bot-profile-title">
      <header><div><h2 id="bot-profile-title">Perfil do bot</h2><small>O apelido vale só neste servidor. Nome e foto mudam em todos os servidores onde este bot está, e o Discord aceita 2 trocas por hora.</small></div></header>
      <ProfileField kind="bot-nick" field="nick" label="Apelido neste servidor" placeholder="Vazio volta ao nome do bot" maxLength={32} button="Trocar apelido" />
      <ProfileField kind="bot-name" field="name" label="Nome do bot" placeholder="De 2 a 32 letras" minLength={2} maxLength={32} button="Trocar nome" confirm="Trocar o nome do bot em todos os servidores?" />
      <ProfileField kind="bot-avatar" field="url" label="Foto do bot" type="url" placeholder="https:// link de um PNG, JPG, GIF ou WEBP" minLength={9} maxLength={500} button="Trocar foto" confirm="Trocar a foto do bot em todos os servidores?" />
    </section>
  </>;
}

function ProfileField({ kind, field, label, type = 'text', placeholder, minLength = 0, maxLength, button, confirm }: {
  kind: string; field: string; label: string; type?: string; placeholder: string; minLength?: number; maxLength: number; button: string; confirm?: string;
}) {
  const { busy, message, run } = useBotAction();
  const [value, setValue] = useState('');
  return <div className="bd-publish">
    <div className="bd-field"><span>{label}</span>
      <div className="bd-inline">
        <input type={type} aria-label={label} placeholder={placeholder} maxLength={maxLength} value={value} disabled={busy} onChange={(event) => setValue(event.target.value)} />
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || value.trim().length < minLength}
          onClick={() => { if (!confirm || window.confirm(confirm)) void run(kind, { [field]: value.trim() }); }}>{button}</button>
      </div>
      <small role="status">{message}</small>
    </div>
  </div>;
}
