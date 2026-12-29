SELECT 'CREATE DATABASE gogo_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'gogo_test')\gexec
