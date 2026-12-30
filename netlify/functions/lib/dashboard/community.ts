// Números da comunidade para a Visão geral. O bot soma por dia (community_days); aqui só se recorta o período.
import { botSql, type DashboardSql } from '../botDb';

export const PERIODS = [7, 30, 90];
const VIP_SOON_DAYS = 30;
const FULL_DAY_MINUTES = 1440;

type Invite = { source: string; code: string | null; inviter: string | null; joins: number; stayed: number };
export type DayRow = {
  day: string; members: number | null; joins: number; leaves: number; active: number | null;
  active_7: number | null; active_30: number | null; active_90: number | null; kept_7: number | null; kept_30: number | null;
  online_minutes: number; hours: Array<[number, number]>; channels: Array<[string, number, number]>;
  invites: Invite[]; modules: Record<string, Record<string, number>>;
};
export type Vips = { active: number; before: number; expiring: Array<{ userId: string; plan: string; expiresAt: string }> };

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
/** `day` é uma data sem hora; em UTC, somar dias nunca esbarra em fuso. */
const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const range = (from: string, length: number) => Array.from({ length }, (_, index) => shift(from, index));

/** Das entradas destes dias que já completaram o prazo, quantas ficaram. */
function retention(rows: Array<DayRow | undefined>, key: 'kept_7' | 'kept_30') {
  const done = rows.filter((row): row is DayRow => row !== undefined && row[key] !== null);
  return { joins: sum(done.map((row) => row.joins)), kept: sum(done.map((row) => row[key] ?? 0)) };
}

export function buildCommunityReport(rows: DayRow[], { days, today, since, disabledModules, vips }: {
  days: number; today: string; since: string | null; disabledModules: string[]; vips: Vips;
}) {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const at = (from: string, length: number) => range(from, length).map((day) => byDay.get(day));
  // Hoje ainda não acabou: entraria como queda em todo gráfico.
  const from = shift(today, -days);
  const previousFrom = shift(from, -days);

  const window = (start: string) => {
    const found = at(start, days);
    const present = found.filter((row): row is DayRow => row !== undefined);
    const hourly = present.flatMap((row) => row.hours);
    return {
      present,
      points: found.map((row, index) => {
        // Média de 7 dias: um dia com duas entradas não pode fazer a linha ir de 0 a 100%.
        const week = retention(at(shift(start, index - 13), 7), 'kept_7');
        return {
          day: shift(start, index),
          members: row?.members ?? null, joins: row?.joins ?? null, leaves: row?.leaves ?? null, active: row?.active ?? null,
          messages: row ? sum(row.hours.map(([messages]) => messages)) : null, voiceMs: row ? sum(row.hours.map(([, voice]) => voice)) : null,
          retention: week.joins ? week.kept / week.joins : null,
        };
      }),
      totals: {
        members: present.filter((row) => row.members !== null).at(-1)?.members ?? null,
        joins: sum(present.map((row) => row.joins)), leaves: sum(present.map((row) => row.leaves)),
        active: found[days - 1]?.[`active_${days}` as 'active_7'] ?? null,
        messages: sum(hourly.map(([messages]) => messages)), voiceMs: sum(hourly.map(([, voice]) => voice)),
        kept7: retention(at(shift(start, -7), days), 'kept_7'), kept30: retention(at(shift(start, -30), days), 'kept_30'),
      },
    };
  };
  const current = window(from);
  // Contra um período que o bot não acompanhou inteiro, todo número pareceria crescimento.
  const comparable = since !== null && since <= previousFrom;
  const previous = comparable ? window(previousFrom) : null;

  const heat = Array.from({ length: 7 }, (_, weekday) => {
    const same = current.present.filter((row) => new Date(row.day).getUTCDay() === weekday);
    return Array.from({ length: 24 }, (_, hour): [number, number] | null => same.length === 0 ? null
      : [sum(same.map((row) => row.hours[hour]?.[0] ?? 0)) / same.length, sum(same.map((row) => row.hours[hour]?.[1] ?? 0)) / same.length]);
  });

  const channels = new Map<string, { id: string; messages: number; voiceMs: number }>();
  const invites = new Map<string, Invite>();
  const modules: Record<string, Record<string, number>> = {};
  for (const row of current.present) {
    for (const [id, messages, voiceMs] of row.channels) {
      const channel = channels.get(id) ?? { id, messages: 0, voiceMs: 0 };
      channels.set(id, { id, messages: channel.messages + messages, voiceMs: channel.voiceMs + voiceMs });
    }
    for (const invite of row.invites) {
      const key = `${invite.source}:${invite.code}`;
      const known = invites.get(key);
      invites.set(key, { ...invite, joins: invite.joins + (known?.joins ?? 0), stayed: invite.stayed + (known?.stayed ?? 0) });
    }
    for (const [name, values] of Object.entries(row.modules)) {
      if (disabledModules.includes(name)) continue;
      const total = (modules[name] ??= {});
      for (const [key, value] of Object.entries(values)) total[key] = (total[key] ?? 0) + value;
    }
  }
  const top = (key: 'messages' | 'voiceMs') => [...channels.values()].filter((channel) => channel[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 5);
  const known = [...invites.values()].filter(({ source }) => source !== 'unknown').sort((a, b) => b.joins - a.joins);

  return {
    days, from, to: shift(today, -1), since, comparable,
    coverage: { recorded: current.present.length, partial: current.present.filter((row) => row.online_minutes < FULL_DAY_MINUTES * 0.9).length },
    points: current.points, previousPoints: previous?.points ?? null,
    totals: current.totals, previousTotals: previous?.totals ?? null,
    heat, topText: top('messages'), topVoice: top('voiceMs'),
    invites: { unknown: sum([...invites.values()].filter(({ source }) => source === 'unknown').map(({ joins }) => joins)), rows: known.slice(0, 8), more: Math.max(0, known.length - 8) },
    vips,
    modules: Object.fromEntries(Object.entries(modules).filter(([, values]) => Object.values(values).some((value) => value > 0))),
  };
}

export type CommunityReport = ReturnType<typeof buildCommunityReport>;

/** A migração 060 do bot ainda não rodou neste banco: é o mesmo que não ter dado nenhum. */
const tableMissing = (error: unknown) => (error as { code?: string } | null)?.code === '42P01';

export async function readCommunityReport(guildId: string, days: number, sql: DashboardSql = botSql): Promise<CommunityReport> {
  const [{ today }] = await sql`SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date::text AS today` as Array<{ today: string }>;
  // Dois períodos e os 30 dias antes deles, que a retenção de 30 dias precisa.
  const first = shift(today, -2 * days - 30);
  const start = `${shift(today, -days)}T00:00:00-03:00`;
  const [config, vipCount, expiring, days_] = await Promise.all([
    sql`SELECT disabled_modules FROM guild_config WHERE guild_id = ${guildId}`,
    sql`SELECT count(*) FILTER (WHERE active AND (expires_at IS NULL OR expires_at > now()))::int AS active,
               count(*) FILTER (WHERE granted_at < ${start}::timestamptz AND coalesce(revoked_at, 'infinity') > ${start}::timestamptz
                                  AND coalesce(expires_at, 'infinity') > ${start}::timestamptz)::int AS before
          FROM vip_grants WHERE guild_id = ${guildId}`,
    sql`SELECT g.user_id, g.expires_at, p.name FROM vip_grants g JOIN vip_plans p ON p.id = g.plan_id
         WHERE g.guild_id = ${guildId} AND g.active AND g.expires_at BETWEEN now() AND now() + make_interval(days => ${VIP_SOON_DAYS})
         ORDER BY g.expires_at LIMIT 8`,
    Promise.all([
      sql`SELECT day::text, members, joins, leaves, active, active_7, active_30, active_90, kept_7, kept_30, online_minutes, hours, channels, invites, modules
            FROM community_days WHERE guild_id = ${guildId} AND day >= ${first}::date AND day < ${today}::date ORDER BY day`,
      sql`SELECT min(day)::text AS since FROM community_days WHERE guild_id = ${guildId}`,
    ]).catch((error: unknown) => { if (tableMissing(error)) return [[], []]; throw error; }),
  ]);
  const disabled = config[0]?.disabled_modules;
  return buildCommunityReport(days_[0] as DayRow[], {
    days, today, since: (days_[1][0]?.since as string | null | undefined) ?? null,
    // Sem linha de config o servidor nasce só com a Base.
    disabledModules: Array.isArray(disabled) ? disabled.map(String) : ['Tickets', 'Sales', 'Facs'],
    vips: {
      active: Number(vipCount[0]?.active ?? 0), before: Number(vipCount[0]?.before ?? 0),
      expiring: expiring.map((row) => ({ userId: String(row.user_id), plan: String(row.name), expiresAt: new Date(String(row.expires_at)).toISOString() })),
    },
  });
}

/** Como está agora. `state` é o que o bot publicou por último; nulo se ele ainda não publica isto. */
export async function readCommunityLive(guildId: string, sql: DashboardSql = botSql) {
  const read = async (): Promise<Record<string, unknown> | undefined> => {
    try {
      return (await sql`SELECT g.last_seen_at > now() - interval '3 minutes' AS online, l.state, l.updated_at
        FROM bot_guilds g LEFT JOIN community_live l ON l.guild_id = g.guild_id WHERE g.guild_id = ${guildId}`)[0];
    } catch (error) {
      if (!tableMissing(error)) throw error;
      return (await sql`SELECT last_seen_at > now() - interval '3 minutes' AS online FROM bot_guilds WHERE guild_id = ${guildId}`)[0];
    }
  };
  const row = await read();
  return { online: Boolean(row?.online), updatedAt: row?.updated_at ? new Date(String(row.updated_at)).toISOString() : null, state: row?.state ?? null };
}

/** Server-Sent Events: manda só o que mudou. Termina sozinho em `life`, e o navegador volta conferindo o acesso de novo. */
export function eventStream(read: () => Promise<unknown>, { every = 3000, ping = 15_000, life = 300_000 } = {}): ReadableStream<Uint8Array> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let open = true;
  let last = '';
  let sentAt = 0;
  return new ReadableStream({
    start(controller) {
      const send = (text: string) => { controller.enqueue(new TextEncoder().encode(text)); sentAt = Date.now(); };
      const tick = async () => {
        try {
          const next = JSON.stringify(await read());
          if (!open) return;
          if (next !== last) { send(`data: ${next}\n\n`); last = next; }
          else if (Date.now() - sentAt >= ping) send(': ainda aqui\n\n'); // sem isto o proxy corta a conexão parada
        } catch (error) {
          if (!open) return;
          console.error('community stream failed', error);
          open = false; controller.close();
          return;
        }
        if (Date.now() - started >= life) { open = false; controller.close(); return; }
        timer = setTimeout(() => void tick(), every);
      };
      void tick();
    },
    cancel() { open = false; clearTimeout(timer); },
  });
}
