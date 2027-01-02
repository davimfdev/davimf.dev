#!/bin/bash
# Aplica db/100_bot_subscriptions.sql no banco do site, na VPS, com o administrador do Postgres.
# Deixe os dois arquivos na mesma pasta. Uso: sudo bash migrar-assinaturas.sh
set -euo pipefail
umask 077
die() { echo; echo "PAREI: $*"; exit 1; }

sql="$(dirname "$0")/100_bot_subscriptions.sql"
[ -s "$sql" ] || die "não achei $sql. Nada foi alterado."
docker ps >/dev/null || die "não consegui usar o docker (rodou com sudo?). Nada foi alterado."
api=$(docker ps --no-trunc --format '{{.Names}} {{.Command}}' | grep 'dist/server/src/index.js' | cut -d' ' -f1 | head -1) || true
[ -n "$api" ] || die "não achei o container do davimf-api. Nada foi alterado."

# Consulta com a mesma conexão do site: $1 = site ou bot, $2 = SQL. Escreve a primeira coluna da primeira linha.
site() {
  docker exec -e Q="$2" -e ALVO="$1" "$api" node -e '
    const e = process.env;
    const url = e.ALVO === "bot" ? e.POSTGRES_URL || e.BOT_CONFIG_DATABASE_URL : e.NETLIFY_DATABASE_URL || e.DATABASE_URL;
    const sql = require("postgres")(url, { max: 1, connect_timeout: 10 });
    sql.unsafe(e.Q).then((r) => { console.log(r.length ? String(Object.values(r[0])[0] ?? "") : ""); return sql.end(); })
      .catch((erro) => { console.error(erro.message); process.exit(1); });'
}

# O container do Postgres é o que responde com a mesma hora de início que o site enxerga.
who="SELECT current_database() || '|' || extract(epoch FROM pg_postmaster_start_time())"
me=$(site site "$who") || die "o site não conseguiu conectar no banco. Nada foi alterado."
db=${me%%|*}
admin() { docker exec -i "$1" sh -c 'PGPASSWORD="${POSTGRES_PASSWORD:-}" psql -X -q -v ON_ERROR_STOP=1 -At -U "${POSTGRES_USER:-postgres}" -d "$0" -f -' "$db"; }
pg=
for c in $(docker ps -q); do
  if [ "$(echo "$who;" | admin "$c" 2>/dev/null || true)" = "$me" ]; then pg=$c; break; fi
done
[ -n "$pg" ] || die "não achei o container do Postgres nesta máquina. Nada foi alterado."

echo "Site:     container $api"
echo "Postgres: container $(docker inspect -f '{{.Name}}' "$pg")"
echo "Banco:    $db"
read -r -p "É o banco do site? Digite sim para copiar e migrar: " ok
[ "$ok" = sim ] || die "nada foi alterado."

out=${BACKUP_TO:-/root/site-backup-$(date +%Y%m%d-%H%M%S)}
mkdir -p "$out"
echo; echo "1/3 Copiando o banco..."
docker exec "$pg" sh -c 'PGPASSWORD="${POSTGRES_PASSWORD:-}" pg_dump -Fc -U "${POSTGRES_USER:-postgres}" -d "$0"' "$db" > "$out/$db.dump" || die "a cópia falhou. Nada foi alterado."
docker exec -i "$pg" pg_restore -l < "$out/$db.dump" | grep 'TABLE DATA.*orders' >/dev/null || die "a cópia não tem a tabela orders. Nada foi alterado."

echo "2/3 Aplicando a migração..."
{
  printf '%s\n' '\set VERBOSITY terse' 'SET client_min_messages = warning;' 'BEGIN;' "SET LOCAL lock_timeout = '15s';" 'SET LOCAL search_path = public;'
  tr -d '\r' < "$sql" | sed -E '/^(BEGIN|COMMIT);$/d' # uma transação só, junto com o bloco de permissões
  cat <<'FIM'
-- Mesmo dono da tabela orders, e acesso para quem já usa a orders.
DO $$
DECLARE
    t RECORD; g RECORD; s RECORD;
    dono NAME := (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'orders'::regclass);
BEGIN
    FOR t IN SELECT oid, oid::regclass AS name FROM pg_class
             WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname ~ '^bot_(plan|contract)' LOOP
        EXECUTE format('ALTER TABLE %s OWNER TO %I', t.name, dono);
        FOR g IN SELECT pg_get_userbyid(a.grantee) AS who, bool_or(a.privilege_type = 'UPDATE') AS writes
                 FROM pg_class c, aclexplode(c.relacl) a
                 WHERE c.oid = 'orders'::regclass AND a.grantee NOT IN (0, c.relowner) AND a.privilege_type IN ('SELECT', 'UPDATE') GROUP BY 1 LOOP
            EXECUTE format('GRANT %s ON %s TO %I', CASE WHEN g.writes THEN 'SELECT, INSERT, UPDATE, DELETE' ELSE 'SELECT' END, t.name, g.who);
            FOR s IN SELECT d.objid::regclass AS name FROM pg_depend d JOIN pg_class q ON q.oid = d.objid AND q.relkind = 'S' WHERE d.refobjid = t.oid AND d.classid = 'pg_class'::regclass LOOP
                IF g.writes THEN EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO %I', s.name, g.who); END IF;
            END LOOP;
        END LOOP;
    END LOOP;
END $$;
COMMIT;
FIM
} | admin "$pg" || die "a migração falhou e foi desfeita por inteiro. Me mande este texto."

echo "3/3 Conferindo com o usuário do site..."
falta=$(site site "SELECT string_agg(t, ', ') FROM unnest(ARRAY['bot_plan_modules','bot_plan_settings','bot_plan_promotions','bot_contracts','bot_contract_modules','bot_contract_grants','bot_contract_charges','bot_contract_events']) t WHERE NOT (has_table_privilege('public.' || t, 'SELECT') AND has_table_privilege('public.' || t, 'INSERT') AND has_table_privilege('public.' || t, 'UPDATE') AND has_table_privilege('public.' || t, 'DELETE'))") || die "a migração entrou, mas não consegui conferir o acesso do site. Me mande este texto."
[ -z "$falta" ] || die "a migração entrou, mas o site ficou sem acesso a: $falta. Me mande este texto."
echo "Cópia do banco em $out"
site bot "SELECT c.subscription_status, b.billing_suspended, b.billing_managed FROM guild_config c, hosted_bots b LIMIT 0" >/dev/null \
  || die "o banco do site está certo, mas falta a migração 110 no banco do bot. Rode o migrar-vps.sh do bot e recarregue a página."
echo; echo "PRONTO. Recarregue /dashboard/billing."
