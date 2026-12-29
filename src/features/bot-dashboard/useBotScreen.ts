import { useCallback, useEffect, useRef, useState } from 'react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';

/** Componente do Discord como o bot o envia (Components V2). `type` segue a numeração deles. */
export type BotComponent = {
  type: number; id?: number; custom_id?: string; label?: string; description?: string; content?: string; disabled?: boolean;
  style?: number; url?: string; emoji?: { name?: string; id?: string; animated?: boolean };
  components?: BotComponent[]; component?: BotComponent; accessory?: BotComponent;
  options?: Array<{ label: string; value: string; description?: string; default?: boolean; emoji?: { name?: string; id?: string } }>;
  default_values?: Array<{ id: string }>; placeholder?: string; min_values?: number; max_values?: number; channel_types?: number[];
  value?: string; required?: boolean; min_length?: number; max_length?: number;
  media?: { url: string }; file?: { url: string }; items?: Array<{ media: { url: string }; description?: string }>;
  divider?: boolean; accent_color?: number | null;
};
export type BotMessage = { id: string; content: string; components: BotComponent[]; files: Record<string, string>; public: boolean };
export type BotForm = { id: string; modal: { title: string; components: BotComponent[] } };
type Answer =
  | { type: 'messages'; messages: BotMessage[]; names: Record<string, string>; waiting?: string | null }
  | { type: 'modal' } & BotForm;

export type CommandOption = {
  type: number; name: string; description: string; required?: boolean; autocomplete?: boolean;
  choices?: Array<{ name: string; value: string | number }>; channel_types?: number[];
  min_value?: number; max_value?: number; min_length?: number; max_length?: number; options?: CommandOption[];
};
/** `quiet`: não usa canal, e a resposta fica só no site. */
export type BotCommand = { name: string; description: string; options: CommandOption[]; quiet: boolean };

type RawCommand = { name: string; description: string; options?: CommandOption[]; quiet: boolean };

/** Uma entrada por subcomando, como aparecem ao digitar `/` no Discord. */
export function flattenCommands(raw: RawCommand[]): BotCommand[] {
  return raw.flatMap(({ name, description, options = [], quiet }) => (options[0]?.type === 1
    ? options.map((sub) => ({ name: `${name} ${sub.name}`, description: sub.description, options: sub.options ?? [], quiet }))
    : [{ name, description, options, quiet }]));
}

/** Os comandos que a pessoa logada pode usar neste servidor. */
export function useBotCommands() {
  const { runAction, data } = useDashboardContext();
  const online = data.info?.online;
  const [commands, setCommands] = useState<BotCommand[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setCommands(flattenCommands(JSON.parse(await runAction('commands')) as RawCommand[])); }
    catch (reason) { setError(describeError(reason)); }
  }, [runAction]);
  useEffect(() => { if (online) void load(); }, [online, load]);
  return { commands, error, retry: load };
}

/** A conversa com o bot: manda comando, clique ou formulário e guarda o que ele mostrou. */
export function useBotScreen(onAnswer?: () => void) {
  const { runAction } = useDashboardContext();
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [form, setForm] = useState<BotForm | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const conversation = useRef(0);
  useEffect(() => () => { conversation.current++; }, []);

  const show = (answer: Extract<Answer, { type: 'messages' }>) => {
    setNames((prev) => ({ ...prev, ...answer.names }));
    setMessages((prev) => [
      ...prev.map((old) => answer.messages.find(({ id }) => id === old.id) ?? old),
      ...answer.messages.filter(({ id }) => !prev.some((old) => old.id === id)),
    ]);
  };

  /** Telas que o bot termina depois de responder ao clique. */
  const follow = async (id: string | null | undefined, mine: number) => {
    try {
      while (id) {
        const answer = JSON.parse(await runAction('wait', { id })) as Extract<Answer, { type: 'messages' }>;
        if (conversation.current !== mine || !answer.messages.length) return;
        show(answer); onAnswer?.();
        id = answer.waiting;
      }
    } catch { /* a tela já está mostrada; só não chegou atualização */ }
  };

  const reset = () => { conversation.current++; setMessages([]); setForm(null); setStatus(''); };

  const send = async (kind: 'command' | 'component' | 'modal', payload: Record<string, string>) => {
    if (kind === 'command') reset();
    const mine = conversation.current;
    setBusy(true); setStatus('Aguardando o bot…');
    try {
      const answer = JSON.parse(await runAction(kind, payload)) as Answer;
      if (conversation.current !== mine) return false;
      if (answer.type === 'modal') { setForm(answer); setStatus('O bot pediu mais informações.'); return true; }
      setForm(null);
      show(answer);
      setStatus(answer.messages.length ? 'O bot respondeu.' : answer.waiting ? '' : 'Feito.');
      onAnswer?.();
      void follow(answer.waiting, mine);
      return true;
    } catch (error) {
      if (conversation.current === mine) setStatus(describeError(error));
      return false;
    } finally { setBusy(false); }
  };

  return { messages, form, names, busy, status, send, reset, closeForm: () => { setForm(null); setStatus(''); } };
}
