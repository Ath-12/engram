-- Run transactionally as the administrator of a dedicated Engram database.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

DO $bootstrap$
DECLARE
    vector_schema name;
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'engram_app') THEN
        CREATE ROLE engram_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'engram_search') THEN
        CREATE ROLE engram_search NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS;
    END IF;

    IF EXISTS (
        SELECT FROM pg_roles
        WHERE rolname = 'engram_app'
          AND (NOT rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
    ) OR EXISTS (
        SELECT FROM pg_auth_members
        WHERE member = 'engram_app'::regrole
          AND (roleid <> 'engram_search'::regrole OR admin_option OR inherit_option OR NOT set_option)
    ) THEN
        RAISE EXCEPTION 'engram_app must be a restricted login with only SET access to engram_search';
    END IF;

    IF EXISTS (
        SELECT FROM pg_roles
        WHERE rolname = 'engram_search'
          AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
    ) OR EXISTS (
        SELECT FROM pg_auth_members
        WHERE member = 'engram_search'::regrole
    ) THEN
        RAISE EXCEPTION 'engram_search must be a restricted NOLOGIN role without role memberships';
    END IF;

    IF EXISTS (
        SELECT FROM pg_database
        WHERE datname = current_database()
          AND datdba IN ('engram_app'::regrole, 'engram_search'::regrole)
    ) THEN
        RAISE EXCEPTION 'Engram runtime roles must not own the Engram database';
    END IF;

    IF NOT EXISTS (
        SELECT FROM pg_auth_members
        WHERE member = 'engram_app'::regrole AND roleid = 'engram_search'::regrole
    ) THEN
        GRANT engram_search TO engram_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
    END IF;

    EXECUTE format('REVOKE CONNECT, CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
    EXECUTE format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM engram_app', current_database());
    EXECUTE format('REVOKE CONNECT, CREATE, TEMPORARY ON DATABASE %I FROM engram_search', current_database());
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO engram_app', current_database());

    SELECT n.nspname INTO STRICT vector_schema
    FROM pg_extension AS e
    JOIN pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'vector';

    REVOKE CREATE ON SCHEMA public FROM engram_app, engram_search;
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM PUBLIC, engram_app, engram_search', vector_schema);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO engram_app, engram_search', vector_schema);
END
$bootstrap$;
