#!/usr/bin/env bash
# Riwaq: complete PostgreSQL dump. Run ONLY on your own machine, not GitHub Actions.
set -euo pipefail
if ! command -v pg_dump >/dev/null 2>&1; then echo 'يجب تثبيت PostgreSQL client (pg_dump) أولاً'; exit 1; fi
if [ -z "${DATABASE_URL:-}" ]; then echo 'ضع رابط اتصال قاعدة البيانات في متغير DATABASE_URL محليًا، لا تحفظه في مستودع GitHub.'; exit 1; fi
mkdir -p "${HOME}/riwaq-private-backups"
DEST="${HOME}/riwaq-private-backups/riwaq-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --no-acl --file="$DEST" "$DATABASE_URL"
chmod 600 "$DEST"
echo "تم حفظ نسخة PostgreSQL: $DEST"
echo 'مهم: اختبر الاستعادة في قاعدة تجريبية قبل اعتبارها نسخة قابلة للاسترجاع.'
