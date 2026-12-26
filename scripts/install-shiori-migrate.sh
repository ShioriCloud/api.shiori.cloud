#!/bin/sh
# Install as root from a verified copy. No database changes during installation.
set -eu
[ "$(id -u)" = 0 ] && [ "$#" = 0 ] || exit 1
umask 077
cd /
work=$(mktemp -d /usr/local/sbin/.shiori-install.XXXXXXXX)
trap 'rm -f "$work/tool" "$work/rule"; rmdir "$work"' EXIT
cat > "$work/tool" <<'TOOL'
#!/bin/sh
set -eu
[ "$#" = 0 ] || exit 64
cd /
exec /usr/bin/env -i PATH=/usr/bin:/bin HOME=/root /usr/bin/docker exec -i shiori-postgres \
  /bin/sh -ec 'exec psql -X -w -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:?}" -d "${POSTGRES_DB:?}"' <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog, public;
DO $check$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema='public' AND column_name='id'
      AND table_name IN ('anime','genres','studios','translators','sponsor_campaigns')) < 5
  THEN RAISE EXCEPTION 'Unexpected Shiori database'; END IF;
END $check$;
ALTER TABLE public.genres ADD COLUMN IF NOT EXISTS alias text;
ALTER TABLE public.studios ADD COLUMN IF NOT EXISTS alias text;
ALTER TABLE public.translators ADD COLUMN IF NOT EXISTS alias text;
ALTER TABLE public.sponsor_campaigns
  ADD COLUMN IF NOT EXISTS starts_on date,
  ADD COLUMN IF NOT EXISTS ends_on date;
DO $verify$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema='public' AND is_nullable='YES'
      AND ((table_name IN ('genres','studios','translators') AND column_name='alias' AND data_type='text')
        OR (table_name='sponsor_campaigns' AND column_name IN ('starts_on','ends_on') AND data_type='date'))) <> 5
  THEN RAISE EXCEPTION 'Unexpected column definition'; END IF;
END $verify$;
COMMIT;
SQL
TOOL
echo 'shiori-deploy ALL=(root) NOPASSWD: NOSETENV: /usr/local/sbin/shiori-migrate ""' > "$work/rule"
chmod 0700 "$work/tool"
chmod 0440 "$work/rule"
/bin/sh -n "$work/tool"
/usr/sbin/visudo -cf "$work/rule"
mv -fT "$work/tool" /usr/local/sbin/shiori-migrate
install -o root -g root -m 0440 "$work/rule" /etc/sudoers.d/shiori-migrate
/usr/sbin/visudo -cq
echo 'Installed shiori-migrate'
