-- nativa_010_primer_ingreso.sql — APLICADA el 23/12/2026 13:20 con OK de Mati.
-- =============================================================================
-- Guarda cuándo cada alumno abre la app por primera vez (pedido de PUMP OS, 22/12/2026, Pieza 1).
--
--  1. mypump_clientes suma `primer_ingreso_en timestamptz`, vacía y sin valor por defecto. No se rellena hacia atrás.
--     Vacía con last_accessed_at cargado = «entró antes de que se guardara». Vacía sin last_accessed_at = nunca entró.
--  2. mypump_get_cliente_info: cambia solo el UPDATE. Mismos dueño, permisos, SECURITY DEFINER, search_path,
--     parámetro y respuesta: las apps no se tocan.
--  3. mypump_ver_cliente_info (nueva): la misma respuesta sin escribir nada. La usan «Ver app» del panel (la web con
--     &vista=panel) y mini-vision al validar un acceso, para que mirar la app de un alumno no cuente como su apertura.
--
-- La fecha es la primera apertura del link sin esa marca: no prueba que la abrió el alumno ni que instaló la app.
-- Guardas: aborta sin tocar nada si la función viva no es la del 22/12 ni la nueva. Reaplicable, también tras volver.
-- Aplicar como postgres, fuera de las videollamadas. Vuelta atrás: nativa_010_revert.sql.
-- NO ensayar en producción con ROLLBACK: la tabla queda tomada mientras dure y quien abre la app recibe un error.
-- No borrar la columna con esta función puesta: nadie abre la app. Antes, correr nativa_010_revert.sql.
-- Ensayo: scripts/nativa/primer_ingreso/ensayo.py (Postgres local, alumnos inventados).
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE v record;
BEGIN
  SELECT md5(p.prosrc) AS m, pg_get_userbyid(p.proowner) AS d, p.prosecdef AS s, p.proconfig::text AS c INTO v
    FROM pg_proc p WHERE p.oid = to_regprocedure('public.mypump_get_cliente_info(text)');
  IF v.m IS NULL OR v.m NOT IN ('67e7469d27ec9c38777e039d01533cc3', '34503bae42a4b64409a43f4d66f7254c') THEN
    RAISE EXCEPTION 'nativa_010: la función viva no es la esperada (md5 %). No se tocó nada.', v.m;
  END IF;
  IF v.d <> 'postgres' OR NOT v.s OR v.c IS DISTINCT FROM '{search_path=public}' THEN
    RAISE EXCEPTION 'nativa_010: dueño, security definer o search_path distintos de los esperados. No se tocó nada.';
  END IF;
END $guarda$;

ALTER TABLE public.mypump_clientes ADD COLUMN IF NOT EXISTS primer_ingreso_en timestamptz;

COMMENT ON COLUMN public.mypump_clientes.primer_ingreso_en IS 'La escribe mypump_get_cliente_info. No borrar sin correr antes nativa_010_revert.sql: sin ella nadie abre la app.';

CREATE OR REPLACE FUNCTION public.mypump_get_cliente_info(p_token text)
 RETURNS TABLE(cliente_id text, nombre text, perfil text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE mypump_clientes
  SET primer_ingreso_en = CASE WHEN last_accessed_at IS NULL
                               THEN COALESCE(primer_ingreso_en, NOW())
                               ELSE primer_ingreso_en END,
      last_accessed_at = NOW()
  WHERE access_token = p_token AND access_token_active = TRUE;

  RETURN QUERY
  SELECT c.cliente_id, c.nombre, c.perfil
  FROM mypump_clientes c
  WHERE c.access_token = p_token AND c.access_token_active = TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mypump_ver_cliente_info(p_token text)
 RETURNS TABLE(cliente_id text, nombre text, perfil text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT c.cliente_id, c.nombre, c.perfil
  FROM mypump_clientes c
  WHERE c.access_token = p_token AND c.access_token_active = TRUE;
$function$;
ALTER FUNCTION public.mypump_ver_cliente_info(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.mypump_ver_cliente_info(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mypump_ver_cliente_info(text) TO anon, authenticated, service_role;

DO $cierre$
DECLARE v record;
BEGIN
  SELECT md5(p.prosrc) AS m, pg_get_userbyid(p.proowner) AS d, p.prosecdef AS s, p.proconfig::text AS c,
         pg_get_function_result(p.oid) AS r,
         p.proacl::text AS a INTO v
    FROM pg_proc p WHERE p.oid = to_regprocedure('public.mypump_get_cliente_info(text)');
  IF v.m IS DISTINCT FROM '34503bae42a4b64409a43f4d66f7254c' OR v.d <> 'postgres' OR NOT v.s OR v.c IS DISTINCT FROM '{search_path=public}'
     OR v.r <> 'TABLE(cliente_id text, nombre text, perfil text)'
     OR v.a IS DISTINCT FROM '{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'nativa_010: la función no quedó como se esperaba. Se deshace todo.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.mypump_ver_cliente_info(text)')
                  AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef AND p.provolatile = 's'
                  AND p.proconfig::text = '{search_path=public}'
                  AND pg_get_function_result(p.oid) = 'TABLE(cliente_id text, nombre text, perfil text)'
                  AND has_function_privilege('anon', p.oid, 'EXECUTE')
                  AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                  AND has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'nativa_010: mypump_ver_cliente_info no quedó como se esperaba. Se deshace todo.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.mypump_clientes'::regclass
                  AND attname = 'primer_ingreso_en' AND atttypid = 'timestamptz'::regtype
                  AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped) THEN
    RAISE EXCEPTION 'nativa_010: la columna no quedó como se esperaba. Se deshace todo.';
  END IF;
END $cierre$;

COMMIT;
