import { useId, useState, type CSSProperties, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import type { BotComponent, BotMessage, useBotScreen } from './useBotScreen';
import { DiscordText, emojiUrl, NamesContext } from './DiscordText';
import { ValuePicker } from './pickers';
import { roleColorToHex } from './roleColor';

type Screen = ReturnType<typeof useBotScreen>;
type Click = (customId: string, values?: string[]) => void;

const defaults = (menu: BotComponent) => (menu.options?.filter((option) => option.default).map(({ value }) => value) ?? menu.default_values?.map(({ id }) => id) ?? []);

function Emoji({ emoji }: { emoji: NonNullable<BotComponent['emoji']> }) {
  return emoji.id ? <img className="bd-emoji" src={emojiUrl(emoji.id, emoji.animated)} alt="" /> : <span aria-hidden>{emoji.name}</span>;
}

function BotImage({ url, alt, files, small }: { url: string; alt?: string; files: Record<string, string>; small?: boolean }) {
  const src = url.startsWith('attachment://') ? files[url.slice('attachment://'.length)] : url;
  if (!src || !/^(https:|data:image\/)/.test(src)) return <p className="bd-discord-small">Imagem disponível só no Discord.</p>;
  return <img className={small ? 'bd-bot-thumb' : 'bd-bot-image'} src={src} alt={alt ?? 'Imagem enviada pelo bot'} />;
}

/** Uma escolha vai direto para o bot; várias esperam o botão, como no Discord. */
function MessageSelect({ menu, busy, onClick }: { menu: BotComponent; busy: boolean; onClick: Click }) {
  const [values, setValues] = useState(() => defaults(menu));
  const several = (menu.max_values ?? 1) > 1;
  const disabled = busy || menu.disabled;
  return <div className="bd-bot-select">
    <ValuePicker menu={menu} label={menu.placeholder ?? 'Escolha uma opção'} values={values} disabled={disabled}
      onChange={(next) => { setValues(next); if (!several && next.length) onClick(menu.custom_id!, next); }} />
    {(several || menu.min_values === 0) && <button type="button" className="bd-button bd-button--quiet" disabled={disabled || values.length < (menu.min_values ?? 1)}
      onClick={() => onClick(menu.custom_id!, values)}>Confirmar escolha</button>}
  </div>;
}

function Component({ item, files, busy, onClick }: { item: BotComponent; files: Record<string, string>; busy: boolean; onClick: Click }) {
  const children = item.components?.map((child, index) => <Component key={`${child.id ?? index}-${JSON.stringify(defaults(child))}`} item={child} files={files} busy={busy} onClick={onClick} />);
  switch (item.type) {
    case 1: return <div className="bd-bot-row">{children}</div>;
    case 2: {
      const content = <>{item.emoji && <Emoji emoji={item.emoji} />}{item.label}</>;
      if (item.style === 5) return item.url && /^https?:/.test(item.url)
        ? <a className="bd-button bd-button--quiet" href={item.url} target="_blank" rel="noreferrer">{content}<ExternalLink /></a> : null;
      const tone = item.style === 1 || item.style === 3 ? 'bd-button--primary' : item.style === 4 ? 'bd-button--quiet is-danger' : 'bd-button--quiet';
      return <button type="button" className={`bd-button ${tone}`} aria-label={item.label ?? item.emoji?.name} disabled={busy || item.disabled} onClick={() => onClick(item.custom_id!)}>{content}</button>;
    }
    case 3: case 5: case 6: case 7: case 8: return <MessageSelect menu={item} busy={busy} onClick={onClick} />;
    case 9: return <div className="bd-bot-section"><div>{children}</div>{item.accessory && <Component item={item.accessory} files={files} busy={busy} onClick={onClick} />}</div>;
    case 10: return <DiscordText text={item.content ?? ''} />;
    case 11: return item.media ? <BotImage url={item.media.url} alt={item.description} files={files} small /> : null;
    case 12: return <div className="bd-bot-gallery">{item.items?.map((entry, index) => <BotImage key={index} url={entry.media.url} alt={entry.description} files={files} />)}</div>;
    case 13: {
      const name = item.file?.url.replace('attachment://', '') ?? '';
      return files[name] ? <a className="bd-button bd-button--quiet" href={files[name]} download={name}>Baixar {name}</a> : <p className="bd-discord-small">Arquivo disponível só no Discord.</p>;
    }
    case 14: return item.divider === false ? <div className="bd-bot-space" /> : <hr />;
    case 17: return <div className="bd-bot-container" style={{ '--bot-accent': roleColorToHex(item.accent_color ?? null) ?? undefined } as CSSProperties}>{children}</div>;
    default: return <p className="bd-discord-small">Parte da resposta só aparece no Discord.</p>;
  }
}

function Message({ message, busy, onClick }: { message: BotMessage; busy: boolean; onClick: Click }) {
  return <article className="bd-bot-message" aria-label="Resposta do bot">
    {message.public && <small>Também publicada no canal do Discord.</small>}
    {message.content && <DiscordText text={message.content} />}
    {message.components.map((item, index) => <Component key={`${item.id ?? index}-${JSON.stringify(defaults(item))}`} item={item} files={message.files} busy={busy} onClick={onClick} />)}
    {!message.components.length && Object.entries(message.files).map(([name, url]) => <BotImage key={name} url={url} files={{}} />)}
  </article>;
}

/** A janela de formulário do bot, aberta no lugar onde a pessoa já está. */
function ModalForm({ screen }: { screen: Screen }) {
  const id = useId();
  const { modal, id: modalId } = screen.form!;
  const fields = modal.components.flatMap((label) => (label.type === 18 && label.component ? [{ ...label.component, label: label.label ?? '', description: label.description }] : []));
  const [values, setValues] = useState<Record<string, string | string[]>>(() => Object.fromEntries(fields.map((field) => [field.custom_id, field.type === 4 ? field.value ?? '' : defaults(field)])));
  const submit = (event: FormEvent) => { event.preventDefault(); void screen.send('modal', { modalId, values: JSON.stringify(values) }); };
  return <form className="bd-bot-message" aria-label={modal.title} onSubmit={submit}>
    <h3>{modal.title}</h3>
    {modal.components.filter(({ type }) => type === 10).map((text) => <DiscordText key={text.id} text={text.content ?? ''} />)}
    {fields.map((field, index) => {
      const key = field.custom_id!;
      const fieldId = `${id}-${key}`;
      const input = { id: fieldId, value: String(values[key] ?? ''), required: field.required !== false, minLength: field.min_length, maxLength: field.max_length, placeholder: field.placeholder, disabled: screen.busy, autoFocus: index === 0 };
      return <div key={key} className="bd-field">
        {field.type === 4 ? <label htmlFor={fieldId}>{field.label}</label> : <span>{field.label}</span>}{field.description && <small>{field.description}</small>}
        {field.type === 4
          ? field.style === 2 ? <textarea {...input} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /> : <input type="text" {...input} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
          : <ValuePicker menu={field} label={field.label} disabled={screen.busy} values={values[key] as string[]} onChange={(next) => setValues((prev) => ({ ...prev, [key]: next }))} />}
      </div>;
    })}
    <div className="bd-bot-row">
      <button type="submit" className="bd-button bd-button--primary" disabled={screen.busy}>Enviar</button>
      <button type="button" className="bd-button bd-button--quiet" disabled={screen.busy} onClick={screen.closeForm}>Cancelar</button>
    </div>
  </form>;
}

/** O que o bot mostrou, com os mesmos botões, menus e formulários do Discord. */
export function BotScreen({ screen }: { screen: Screen }) {
  return <NamesContext.Provider value={screen.names}>
    <p className="bd-bot-status" role="status">{screen.status}</p>
    {screen.form && <ModalForm key={screen.form.id} screen={screen} />}
    {screen.messages.map((message) => <Message key={message.id} message={message} busy={screen.busy}
      onClick={(customId, values) => void screen.send('component', { messageId: message.id, customId, ...(values && { values: JSON.stringify(values) }) })} />)}
  </NamesContext.Provider>;
}
