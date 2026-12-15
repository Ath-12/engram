-- Run as the owner of the dedicated demo database, in one transaction.
DO $demo$
DECLARE
    managed_host boolean := current_setting('engram.demo_managed_host', true) IS NOT DISTINCT FROM 'on';
BEGIN
    IF current_database() <> 'engram_demo' OR session_user <> 'engram_demo_owner'
       OR current_user <> 'engram_demo_owner'
       OR NOT EXISTS (SELECT FROM pg_database WHERE datname = current_database()
                      AND datdba = current_user::regrole) THEN
        RAISE EXCEPTION 'Expected the dedicated demo database and owner';
    END IF;

    PERFORM pg_advisory_xact_lock(1162757970, 22);
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'engram_demo_web') THEN
        CREATE ROLE engram_demo_web LOGIN NOINHERIT NOSUPERUSER NOCREATEDB
            NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'engram_demo_web'
               AND (NOT rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb
                    OR rolcreaterole OR rolreplication OR rolbypassrls))
       OR EXISTS (SELECT FROM pg_auth_members WHERE member = 'engram_demo_web'::regrole
                  AND (roleid <> 'engram_search'::regrole OR admin_option
                       OR inherit_option OR NOT set_option))
       OR EXISTS (SELECT FROM pg_shdepend WHERE refclassid = 'pg_authid'::regclass
                  AND refobjid = 'engram_demo_web'::regrole AND deptype = 'o') THEN
        RAISE EXCEPTION 'The existing demo login is not restricted';
    END IF;

    GRANT CONNECT ON DATABASE engram_demo TO engram_demo_web;
    GRANT engram_search TO engram_demo_web WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
    REVOKE INSERT ON engram.retrieval_logs, engram.retrieval_log_items FROM engram_search;

    -- The administrator runs db/demo-large-objects.sql before provisioning.
    IF NOT managed_host AND EXISTS (
        SELECT FROM pg_proc p
        CROSS JOIN (VALUES ('engram_demo_web'), ('engram_search')) AS roles(role_name)
        WHERE p.pronamespace = 'pg_catalog'::regnamespace
          AND p.proname IN ('lo_create', 'lo_creat', 'lo_from_bytea', 'lo_put', 'lowrite',
                            'lo_unlink', 'lo_import', 'lo_export', 'lo_open',
                            'lo_truncate', 'lo_truncate64')
          AND has_function_privilege(roles.role_name, p.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'The demo login can execute large-object write functions'
            USING ERRCODE = 'P2001';
    END IF;

    IF EXISTS (
        SELECT FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN (VALUES ('engram_demo_web'), ('engram_search')) AS roles(role_name)
        WHERE n.nspname IN ('engram', 'public')
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND (has_table_privilege(roles.role_name, c.oid,
                  'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
               OR has_any_column_privilege(roles.role_name, c.oid, 'INSERT, UPDATE, REFERENCES'))
    ) OR EXISTS (
        SELECT FROM (VALUES ('engram_demo_web'), ('engram_search')) AS roles(role_name)
        WHERE has_database_privilege(roles.role_name, current_database(), 'CREATE, TEMPORARY')
           OR has_schema_privilege(roles.role_name, 'engram', 'CREATE')
           OR has_schema_privilege(roles.role_name, 'public', 'CREATE')
    ) THEN
        RAISE EXCEPTION 'The demo login has unexpected write privileges';
    END IF;

    IF managed_host THEN
        ALTER ROLE engram_demo_web SET default_transaction_read_only = on;

        -- A database-specific role setting wins over the role-wide default.
        IF NOT EXISTS (
            SELECT FROM pg_catalog.pg_db_role_setting s
            WHERE s.setrole = 'engram_demo_web'::regrole AND s.setdatabase = 0
              AND 'default_transaction_read_only=on' = ANY(s.setconfig)
        ) OR EXISTS (
            SELECT FROM pg_catalog.pg_db_role_setting s
            CROSS JOIN LATERAL unnest(s.setconfig) AS settings(setting)
            WHERE s.setrole = 'engram_demo_web'::regrole
              AND s.setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())
              AND split_part(setting, '=', 1) = 'default_transaction_read_only'
              AND NOT split_part(setting, '=', 2)::boolean
        ) THEN
            RAISE EXCEPTION 'The demo reader default is not read-only'
                USING ERRCODE = 'P2002';
        END IF;
    END IF;
END
$demo$;
