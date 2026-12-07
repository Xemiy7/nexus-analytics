-- Local development only: a separate database for the automated API test suite,
-- so running tests never touches the seeded development data.
-- Prisma Migrate also needs CREATE/DROP on a shadow database during `migrate dev`.
CREATE DATABASE IF NOT EXISTS nexus_test;
GRANT ALL PRIVILEGES ON nexus_test.* TO 'nexus'@'%';
GRANT CREATE, ALTER, DROP, REFERENCES, INDEX ON *.* TO 'nexus'@'%';
FLUSH PRIVILEGES;
