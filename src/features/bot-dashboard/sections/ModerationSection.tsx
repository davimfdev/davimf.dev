import { ConfigCard } from '../ConfigCard';
import { configFields } from './fields';

export function ModerationSection() {
  return <ConfigCard title="Punições e avisos" fields={configFields.moderation} />;
}
