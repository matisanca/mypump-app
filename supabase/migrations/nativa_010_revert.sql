-- nativa_010_revert.sql — SIN APLICAR.
-- =============================================================================
-- Vuelve mypump_get_cliente_info a la definición viva del 22/12/2026, textual. Mismos dueño y permisos.
-- La columna `primer_ingreso_en` se deja: no molesta y borrarla pierde las fechas guardadas.
-- mypump_ver_cliente_info también se deja: solo lee, y la web y mini-vision la pueden estar usando.
-- Ojo: quien entre por primera vez con la vuelta puesta queda sin fecha, aunque después se reaplique nativa_010.
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE v record;
BEGIN
  SELECT md5(p.prosrc) AS m, pg_get_userbyid(p.proowner) AS d, p.prosecdef AS s, p.proconfig::text AS c INTO v
    FROM pg_proc p WHERE p.oid = to_regprocedure('public.mypump_get_cliente_info(text)');
  IF v.m IS NULL OR v.m NOT IN ('67e7469d27ec9c38777e039d01533cc3', '34503bae42a4b64409a43f4d66f7254c') THEN
    RAISE EXCEPTION 'nativa_010_revert: la función viva no es la esperada (md5 %). No se tocó nada.', v.m;
  END IF;
  IF v.d <> 'postgres' OR NOT v.s OR v.c IS DISTINCT FROM '{search_path=public}' THEN
    RAISE EXCEPTION 'nativa_010_revert: dueño, security definer o search_path distintos de los esperados. No se tocó nada.';
  END IF;
END $guarda$;

CREATE OR REPLACE FUNCTION public.mypump_get_cliente_info(p_token text)
 RETURNS TABLE(cliente_id text, nombre text, perfil text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE mypump_clientes
  SET last_accessed_at = NOW()
  WHERE access_token = p_token AND access_token_active = TRUE;

  RETURN QUERY
  SELECT c.cliente_id, c.nombre, c.perfil
  FROM mypump_clientes c
  WHERE c.access_token = p_token AND c.access_token_active = TRUE;
END;
$function$;

DO $cierre$
DECLARE v record;
BEGIN
  SELECT md5(p.prosrc) AS m, pg_get_userbyid(p.proowner) AS d, p.prosecdef AS s, p.proconfig::text AS c,
         pg_get_function_result(p.oid) AS r,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS a,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS u,
         has_function_privilege('service_role', p.oid, 'EXECUTE') AS k INTO v
    FROM pg_proc p WHERE p.oid = to_regprocedure('public.mypump_get_cliente_info(text)');
  IF v.m IS DISTINCT FROM '67e7469d27ec9c38777e039d01533cc3' OR v.d <> 'postgres' OR NOT v.s OR v.c IS DISTINCT FROM '{search_path=public}'
     OR v.r <> 'TABLE(cliente_id text, nombre text, perfil text)' OR NOT v.a OR NOT v.u OR NOT v.k THEN
    RAISE EXCEPTION 'nativa_010_revert: la función no quedó como se esperaba. Se deshace todo.';
  END IF;
END $cierre$;

COMMIT;
