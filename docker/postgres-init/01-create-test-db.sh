#!/bin/sh
# PostgreSQL konteyneri ilk kez (boş volume ile) başlarken bir kez çalışır.
# Gerçek veritabanı testleri (npm run test:db) için ayrı bir veritabanı oluşturur;
# testler bu veritabanını her çalıştırmada boşaltır, geliştirme verisine dokunmaz.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-SQL
  CREATE DATABASE ${POSTGRES_DB}_test OWNER "$POSTGRES_USER";
SQL
