import { ConfigCard } from '../ConfigCard';
import { ImageControl } from '../ImageControl';
import { configFields } from './fields';

export function WelcomeSection() {
  return <>
    <ConfigCard title="Boas-vindas" fields={configFields.welcome}><ImageControl label="Imagem das boas-vindas" kind="welcome-image" settingKey="welcome:image" /></ConfigCard>
    <ConfigCard title="Despedida" fields={configFields.farewell} />
  </>;
}
