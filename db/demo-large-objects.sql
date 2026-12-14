-- Run as a PostgreSQL administrator on the dedicated demo database.
DO $demo$
DECLARE
    routine regprocedure;
    grantees text;
BEGIN
    IF current_database() <> 'engram_demo'
       OR NOT EXISTS (SELECT FROM pg_database WHERE datname = current_database()
                      AND datdba = 'engram_demo_owner'::regrole)
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND rolsuper) THEN
        RAISE EXCEPTION 'Expected a superuser on the dedicated demo database';
    END IF;

    PERFORM pg_advisory_xact_lock(1162757970, 22);
    PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);

    SELECT concat_ws(', ', 'PUBLIC', string_agg(quote_ident(rolname), ', ')) INTO grantees
    FROM pg_roles WHERE rolname IN ('engram_demo_web', 'engram_search');

    FOR routine IN
        SELECT p.oid::regprocedure FROM pg_proc p
        WHERE p.pronamespace = 'pg_catalog'::regnamespace
          AND p.proname IN ('lo_create', 'lo_creat', 'lo_from_bytea', 'lo_put', 'lowrite',
                            'lo_unlink', 'lo_import', 'lo_export', 'lo_open',
                            'lo_truncate', 'lo_truncate64')
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %s', routine, grantees);
    END LOOP;
END
$demo$;
