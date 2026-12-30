import { useState } from 'react';
import { Link } from 'react-router-dom';
import { describeError } from '../api';
import { useDashboardContext } from '../dashboardContext';
import { FieldControl } from '../FieldControl';
import { moduleFields } from './fields';

/** Só o suporte global liga e desliga módulos. */
export function ModulesSection() {
  const { data, moduleOn, saveModules } = useDashboardContext();
  const subscribed = Boolean(data.config.subscription_status);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const change = async (key: string, on: boolean) => {
    if (reason.trim().length < 3) { setMessage('Escreva o motivo antes de mudar um módulo.'); return; }
    setBusy(true); setMessage('');
    try {
      await saveModules(moduleFields.map((field) => field.key).filter((other) => (other === key ? !on : !moduleOn(other))), reason.trim());
      setReason(''); setMessage('Alterações salvas.');
    } catch (error) { setMessage(describeError(error)); }
    finally { setBusy(false); }
  };
  return <section className="bd-editor" aria-labelledby="modules-title">
    <header><div><h2 id="modules-title">Módulos do bot</h2><small>Desligado, os comandos somem do servidor e as configurações ficam guardadas.</small></div></header>
    <div className="bd-editor-body">
      {subscribed && <p>Este servidor tem assinatura: os módulos seguem o que está pago. Para liberar um módulo a mais, use <Link to="/dashboard/billing">Assinaturas</Link>.</p>}
      <div className="bd-editor-grid">{moduleFields.map((field) => <FieldControl key={field.key} id={`module-${field.key}`} field={field} value={moduleOn(field.key)} disabled={busy || subscribed} onChange={(on) => void change(field.key, on === true)} />)}
        {!subscribed && <label className="bd-field bd-field--wide"><span>Motivo da mudança</span><small>Fica registrado com o seu nome.</small><input maxLength={300} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>}
      </div>
      <p role="status">{message}</p>
    </div>
  </section>;
}
