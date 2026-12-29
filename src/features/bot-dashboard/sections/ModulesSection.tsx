import { useState } from 'react';
import { describeError } from '../api';
import { useDashboardContext } from '../dashboardContext';
import { FieldControl } from '../FieldControl';
import { moduleFields } from './fields';

/** Só o suporte global liga e desliga módulos. */
export function ModulesSection() {
  const { moduleOn, saveModules } = useDashboardContext();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const change = async (key: string, on: boolean) => {
    setBusy(true); setMessage('');
    try {
      await saveModules(moduleFields.map((field) => field.key).filter((other) => (other === key ? !on : !moduleOn(other))));
      setMessage('Alterações salvas.');
    } catch (error) { setMessage(describeError(error)); }
    finally { setBusy(false); }
  };
  return <section className="bd-editor" aria-labelledby="modules-title">
    <header><div><h2 id="modules-title">Módulos do bot</h2><small>Desligado, os comandos somem do servidor e as configurações ficam guardadas.</small></div></header>
    <div className="bd-editor-body">
      <div className="bd-editor-grid">{moduleFields.map((field) => <FieldControl key={field.key} id={`module-${field.key}`} field={field} value={moduleOn(field.key)} disabled={busy} onChange={(on) => void change(field.key, on === true)} />)}</div>
      <p role="status">{message}</p>
    </div>
  </section>;
}
