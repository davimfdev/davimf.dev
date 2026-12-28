import { ConfigMapEditor } from '../ConfigMapEditor';
import { useDashboardContext } from '../dashboardContext';
import { automodSettingFields, automodToggleFields, contentFields, toggleFields } from './fields';

export function SecuritySection() {
  const { configMap, saveMap } = useDashboardContext();
  const settings = configMap('settings');
  const content = String(settings['sec:automod-content'] ?? '').split(',');
  return (
    <>
      <ConfigMapEditor title="Módulos e proteções" column="toggles" values={configMap('toggles')} fields={toggleFields} onSave={saveMap} />
      {/* Avisar e bloquear convites já vêm ligados no bot quando ninguém mexeu. */}
      <ConfigMapEditor title="AutoMod" column="toggles" fields={automodToggleFields} onSave={saveMap}
        values={{ 'sec:automod-warn': true, 'sec:automod-block-invites': true, ...configMap('toggles') }} />
      <ConfigMapEditor title="Limites e palavras" column="settings" values={settings} fields={automodSettingFields} onSave={saveMap} />
      <ConfigMapEditor title="Verificação de conteúdo (IA)" column="settings" fields={contentFields}
        description="O que estiver ligado é apagado e conta como violação. Mensagens e imagens são enviadas à OpenAI para análise."
        values={Object.fromEntries(contentFields.map(({ key }) => [key, content.includes(key)]))}
        onSave={(column, values) => saveMap(column, {
          ...settings, 'sec:automod-content': contentFields.filter(({ key }) => values[key]).map(({ key }) => key).join(','),
        })} />
    </>
  );
}
