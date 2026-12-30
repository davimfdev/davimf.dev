/** O modelo como o bot o devolve: com todas as listas presentes. O formato está em SERVER_TEMPLATES.md, no repositório do bot. */
export type TemplateRole = { key: string; name: string; color?: string; hoist: boolean; permissions: string[]; slots: string[]; module?: string };
export type TemplateChannel = { key: string; name: string; type: 'text' | 'voice'; topic?: string; view?: string[]; readOnly?: boolean; write?: string[]; slots: string[]; module?: string };
export type TemplateCategory = { key: string; name: string; view?: string[]; readOnly: boolean; write: string[]; module?: string; channels: TemplateChannel[] };
export type ServerTemplate = {
  format: string; version: number; name: string; description?: string; roles: TemplateRole[]; categories: TemplateCategory[]; logs: boolean;
  toggles: Record<string, boolean>; settings: Record<string, string>;
  selfRoles: Array<{ title: string; description?: string; style: string; unique: boolean; roles: string[]; channel?: string }>;
  levelRewards: Array<{ level: number; role: string }>;
  tickets: Array<{ name: string; emoji?: string; description?: string; category: string; staff: string[] }>;
  panels: Array<{ kind: string; channel: string }>;
};

export type Action = 'CREATE' | 'REUSE' | 'REPLACE' | 'KEEP' | 'SKIP';
export type Step = { id: string; action: Action; name: string; targetId?: string; target?: string; detail?: string };
export type Preview = { template: ServerTemplate; steps: Step[]; warnings: Array<{ text: string; confirm: boolean }>; problems: string[]; seen: string };
export type Item = { id: string; name: string; action: Action; status: 'PENDING' | 'DONE' | 'SKIPPED' | 'FAILED'; message?: string };
export type Report = { done: number; total: number; failed: number; items: Item[] };
export type Entry = { id: string; own: boolean; template: ServerTemplate };
export type Library = { limit: number; templates: Entry[]; run?: { name: string; startedAt: string; status: 'running' | 'interrupted' | 'finished'; report: Partial<Report> } };

/** Tira um item e tudo que dependia dele: o bot recusa um modelo que aponta para algo que não está nele. */
export function without(t: ServerTemplate, id: string): ServerTemplate {
  const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
  const keep = (list: string[]) => list.filter((item) => item !== key);
  switch (kind) {
    case 'role': return {
      ...t,
      roles: t.roles.filter((role) => role.key !== key),
      // Um canal restrito que perde o último cargo fica só para administradores, nunca aberto a todos.
      categories: t.categories.map((category) => ({
        ...category, view: category.view && keep(category.view), write: keep(category.write),
        channels: category.channels.map((channel) => ({ ...channel, view: channel.view && keep(channel.view), write: channel.write && keep(channel.write) })),
      })),
      selfRoles: t.selfRoles.map((panel) => ({ ...panel, roles: keep(panel.roles) })).filter((panel) => panel.roles.length),
      levelRewards: t.levelRewards.filter((reward) => reward.role !== key),
      tickets: t.tickets.map((ticket) => ({ ...ticket, staff: keep(ticket.staff) })).filter((ticket) => ticket.staff.length),
    };
    case 'channel': return {
      ...t,
      categories: t.categories.map((category) => ({ ...category, channels: category.channels.filter((channel) => channel.key !== key) })),
      selfRoles: t.selfRoles.map((panel) => (panel.channel === key ? { ...panel, channel: undefined } : panel)),
      panels: t.panels.filter((panel) => panel.channel !== key),
    };
    case 'category': {
      const gone = t.categories.find((category) => category.key === key)?.channels ?? [];
      const rest = gone.reduce((next, channel) => without(next, `channel:${channel.key}`), t);
      return { ...rest, categories: rest.categories.filter((category) => category.key !== key), tickets: rest.tickets.filter((ticket) => ticket.category !== key) };
    }
    case 'ticket': return { ...t, tickets: t.tickets.filter((ticket) => ticket.name !== key) };
    case 'level': return { ...t, levelRewards: t.levelRewards.filter((reward) => String(reward.level) !== key) };
    case 'selfroles': return { ...t, selfRoles: t.selfRoles.filter((panel) => panel.title !== key) };
    case 'panel': return { ...t, panels: t.panels.filter((panel) => panel.kind !== key) };
    default: return t;
  }
}

/** Um identificador que ainda não existe no modelo. */
export function newKey(t: ServerTemplate): string {
  const used = new Set([...t.roles, ...t.categories, ...t.categories.flatMap((category) => category.channels)].map((item) => item.key));
  let n = 1;
  while (used.has(`novo-${n}`)) n++;
  return `novo-${n}`;
}

/** Quem vê e quem escreve, em uma frase; vazia quando o canal é aberto como qualquer outro. */
export function accessText(t: ServerTemplate, item: { view?: string[]; readOnly?: boolean; write?: string[] }): string {
  const names = (keys: string[]) => {
    const all = keys.map((key) => t.roles.find((role) => role.key === key)?.name ?? key);
    return all.length > 1 ? `${all.slice(0, -1).join(', ')} e ${all[all.length - 1]}` : all[0];
  };
  const only = (keys: string[] | undefined, one: string, many: string) => (keys?.length ? `só ${names(keys)} ${keys.length === 1 ? one : many}` : `só administradores ${many}`);
  const parts = [item.view && only(item.view, 'vê', 'veem'), item.readOnly && only(item.write, 'escreve', 'escrevem')].filter(Boolean).join('; ');
  return parts && `${parts[0].toUpperCase()}${parts.slice(1)}.`;
}
