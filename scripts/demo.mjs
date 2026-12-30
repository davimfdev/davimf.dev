/**
 * Demonstração local: o site e a API de verdade, com tudo ligado e nada real em volta.
 *
 *   npm run demo            → http://localhost:5173/dashboard
 *
 * Os dois bancos são Postgres em memória (PGlite), criados com as migrações deste repositório e do BaseBot, e somem ao
 * fechar. Discord, Mercado Pago, e-mail e o bot são falsos (scripts/demo/). Nenhum .env é lido e a API não sai da máquina.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { createServer as createVite } from 'vite';
import { startBot } from './demo/bot.mjs';
import { discordFetch } from './demo/discord.mjs';
import { PEOPLE, SUPPORT, seedBot, seedSite } from './demo/seed.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BOT_REPO = resolve(ROOT, process.env.BASEBOT_DIR ?? '../../Bots/Java/BaseBot');
const PORT = 5173; // a API só aceita gravações vindas desta origem local (lib/cors.ts)
const BOT_DB_PORT = 54331;
const SITE_DB_PORT = 54332;
const ORIGIN = `http://localhost:${PORT}`;

const migrator = join(BOT_REPO, 'src/main/java/dev/davimf/basebot/database/postgres/PostgresMigrator.java');
if (!existsSync(migrator)) {
  console.error(`Não achei o repositório do BaseBot em ${BOT_REPO}.\nA demonstração usa as migrações dele: informe a pasta em BASEBOT_DIR.`);
  process.exit(1);
}

// Uma credencial exportada no terminal também não pode chegar à API.
for (const name of Object.keys(process.env)) {
  if (/DATABASE|POSTGRES|NEON|DISCORD|MERCADOPAGO|RESEND|FIREBASE|PAYMENTS_|FMM_|ELF_|BOT_|DASHBOARD_|DB_|SECRET|TOKEN/i.test(name)) delete process.env[name];
}
const key = () => randomBytes(32).toString('base64');
const siteDbUrl = `postgres://postgres:postgres@127.0.0.1:${SITE_DB_PORT}/postgres`;
Object.assign(process.env, {
  NODE_ENV: 'development', URL: ORIGIN, PUBLIC_SITE_URL: ORIGIN, PAYMENTS_ENV: 'test',
  POSTGRES_URL: `postgres://postgres:postgres@127.0.0.1:${BOT_DB_PORT}/postgres`, DATABASE_URL: siteDbUrl, NETLIFY_DATABASE_URL: siteDbUrl, TICKETS_NEON: siteDbUrl,
  DB_POOL_MAX: '1', // o PGlite atende uma conexão por vez
  DASHBOARD_SESSION_SECRET: key(), DASHBOARD_TOKEN_ENCRYPTION_KEY: key(), BOT_TOKENS_KEY: key(), PAYMENTS_PAYER_ENCRYPTION_KEY: key(), PAYMENTS_LICENSE_ENCRYPTION_KEY: key(),
  BOT_SUPPORT_USER_IDS: SUPPORT, INTEGRATIONS_API_ENABLED: 'true', DISCORD_CLIENT_ID: 'demo', DISCORD_REDIRECT_URI: `${ORIGIN}/api/callback`,
});
globalThis.fetch = discordFetch;

async function database(port, files) {
  const db = await PGlite.create();
  for (const file of files) {
    try { await db.exec(readFileSync(file, 'utf8')); } catch (error) { throw new Error(`${file}: ${error.message}`); }
  }
  await new PGLiteSocketServer({ db, port, host: '127.0.0.1' }).start();
  const sql = async (strings, ...values) => (await db.query(strings.reduce((text, part, i) => `${text}$${i}${part}`), values)).rows;
  return sql;
}

// A lista do PostgresMigrator é a ordem em que o bot aplica; 003 e 004 do site são do banco do bot.
const botMigrations = [...readFileSync(migrator, 'utf8').matchAll(/"(\/db\/postgres\/[^"]+\.sql)"/g)].map(([, path]) => join(BOT_REPO, 'src/main/resources', path));
const siteDir = join(ROOT, 'db');
const forBot = /^00[34]_/;
const siteFiles = readdirSync(siteDir).filter((name) => name.endsWith('.sql')).sort();
const [bot, site] = await Promise.all([
  database(BOT_DB_PORT, [...botMigrations, ...siteFiles.filter((name) => forBot.test(name)).map((name) => join(siteDir, name))]),
  database(SITE_DB_PORT, siteFiles.filter((name) => !forBot.test(name)).map((name) => join(siteDir, name))),
]);

const http = createServer();
const vite = await createVite({
  root: ROOT, configFile: join(ROOT, 'vite.config.ts'), envDir: join(ROOT, 'scripts/demo'), cacheDir: join(ROOT, 'node_modules/.vite-demo'),
  logLevel: 'warn', server: { middlewareMode: true, hmr: { server: http } },
});
const load = (path) => vite.ssrLoadModule(path);
const { createApp } = await load('/server/src/app.ts');
const { createDashboardSession } = await load('/netlify/functions/lib/dashboard/session.ts');
await seedBot(bot);
await seedSite(site, bot, load);
startBot(bot, BOT_REPO);
const api = createApp();

const loginPage = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Entrar na demonstração</title>
<style>body{font:16px/1.5 system-ui;background:#111;color:#eee;display:grid;place-content:center;min-height:100vh;margin:0;padding:16px}a{display:block;padding:14px 18px;margin:8px 0;border:1px solid #555;border-radius:12px;color:#fff;text-decoration:none}a:hover,a:focus-visible{background:#222}small{display:block;color:#bbb}</style>
<main><h1>Entrar como</h1>${PEOPLE.filter((person) => person.as).map((person) => `<a href="/api/dashboard-login?as=${person.id}">${person.name}<small>${person.as}</small></a>`).join('')}</main>`;

http.on('request', async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  // No lugar do Discord: escolher quem entra. O resto do login (sessão, cookie, permissões) é o de verdade.
  if (url.pathname === '/api/dashboard-login') {
    const id = url.searchParams.get('as');
    if (!PEOPLE.some((person) => person.id === id && person.as)) { res.writeHead(200, { 'Content-Type': 'text/html' }).end(loginPage); return; }
    const session = await createDashboardSession({ userId: id, accessToken: id, scopes: ['identify', 'guilds', 'guilds.members.read'], expiresAt: new Date(Date.now() + 7 * 86_400_000) });
    res.writeHead(302, { Location: '/dashboard', 'Set-Cookie': `bot_dashboard_session=${encodeURIComponent(session)}; Path=/; HttpOnly; SameSite=Lax` }).end();
    return;
  }
  if (url.pathname.startsWith('/api/')) api(req, res); else vite.middlewares(req, res);
});
http.on('error', (error) => { console.error(error.code === 'EADDRINUSE' ? `A porta ${PORT} está em uso. Feche o outro servidor e tente de novo.` : error); process.exit(1); });
http.listen(PORT, 'localhost', () => console.log(`Demonstração em ${ORIGIN}/dashboard (Ctrl+C encerra e apaga os dados)`));
