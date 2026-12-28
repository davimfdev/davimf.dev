import { ConfigMapEditor } from '../ConfigMapEditor';
import { useDashboardContext } from '../dashboardContext';
import { automodSettingFields, automodToggleFields, contentFields, toggleFields } from './fields';

export function SecuritySection() {
  const { configMap, saveMap } = useDashboardContext();
  const settings = configMap('settings');
  const saved = String(settings['sec:automod-content'] ?? '').split(',');
  const contentKeys = contentFields.flatMap(({ switches = [] }) => switches.map(({ key }) => key));
  return (
    <>
      <ConfigMapEditor title="Módulos e proteções" column="toggles" values={configMap('toggles')} fields={toggleFields} onSave={saveMap} />
      {/* Avisar e bloquear convites já vêm ligados no bot quando ninguém mexeu. */}
      <ConfigMapEditor title="AutoMod" column="toggles" fields={automodToggleFields} onSave={saveMap}
        values={{ 'sec:automod-warn': true, 'sec:automod-block-invites': true, ...configMap('toggles') }} />
      <ConfigMapEditor title="Limites e palavras" column="settings" values={settings} fields={automodSettingFields} onSave={saveMap} />
      {/* Categoria salva sem sufixo é do formato antigo e vale para texto e imagem. */}
      <ConfigMapEditor title="Verificação de conteúdo (IA)" column="settings" fields={contentFields}
        description="O balão verifica os textos e a foto, as imagens anexadas (vídeos e links não). O que for flagrado é apagado e conta como violação. Textos e imagens são enviados à OpenAI para análise."
        values={Object.fromEntries(contentKeys.map((key) => [key, saved.includes(key) || saved.includes(key.split(':')[0])]))}
        onSave={(column, values) => saveMap(column, { ...settings, 'sec:automod-content': contentKeys.filter((key) => values[key]).join(',') })} />
    </>
  );
}
