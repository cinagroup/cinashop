-- Optional ordinary membership task archive and editor. Apply once as schema owner.
BEGIN;
SET LOCAL search_path TO pg_catalog, public, pg_temp;
SET LOCAL lock_timeout = '1s';
CREATE TABLE public.system_user_task (
  id serial PRIMARY KEY CHECK (id > 0),
  level_id integer NOT NULL REFERENCES public.system_user_level(id) ON DELETE RESTRICT,
  task_type varchar(50) NOT NULL CHECK (task_type IN ('SatisfactionIntegral','ConsumptionAmount','ConsumptionFrequency',
    'CumulativeAttendance','InviteGoodFriends','InviteGoodFriendsLevel')),
  name varchar(255) NOT NULL,
  real_name varchar(255) NOT NULL,
  number integer NOT NULL CHECK (number >= 1 AND number <= CASE
    WHEN task_type = 'CumulativeAttendance' THEN 365
    WHEN task_type IN ('InviteGoodFriends','InviteGoodFriendsLevel') THEN 1000
    ELSE 2147483647 END),
  sort integer NOT NULL DEFAULT 0 CHECK (sort >= 0),
  is_show smallint NOT NULL DEFAULT 1 CHECK (is_show IN (0,1)),
  is_must smallint NOT NULL DEFAULT 1 CHECK (is_must IN (0,1)),
  illustrate varchar(255) NOT NULL DEFAULT '',
  add_time integer NOT NULL CHECK (add_time > 0)
);
CREATE INDEX system_user_task_level ON public.system_user_task(level_id,id);
CREATE TABLE public.user_task_finish (
  id serial PRIMARY KEY CHECK (id > 0),
  task_id integer NOT NULL REFERENCES public.system_user_task(id) ON DELETE RESTRICT,
  uid integer NOT NULL CHECK (uid > 0),
  status smallint NOT NULL DEFAULT 0 CHECK (status IN (0,1)),
  add_time integer NOT NULL CHECK (add_time > 0)
);
CREATE INDEX user_task_finish_history ON public.user_task_finish(task_id,status,uid);
REVOKE ALL ON public.system_user_task, public.user_task_finish FROM PUBLIC;

-- Serialize owner imports with the editor without giving the worker write access to history.
CREATE FUNCTION public.ordinary_task_import_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  LOCK TABLE public.system_user_task IN SHARE MODE;
  RETURN NULL;
END $$;
CREATE TRIGGER ordinary_task_import BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.user_task_finish
FOR EACH STATEMENT EXECUTE FUNCTION public.ordinary_task_import_lock();

CREATE FUNCTION public.ordinary_task_parent_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.system_user_task WHERE level_id = OLD.id) THEN
    RAISE EXCEPTION 'ordinary level has retained tasks' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ordinary_task_parent BEFORE UPDATE OF mer_id,is_del ON public.system_user_level
FOR EACH ROW WHEN (NEW.mer_id <> 0 OR NEW.is_del <> 0)
EXECUTE FUNCTION public.ordinary_task_parent_guard();
COMMIT;
