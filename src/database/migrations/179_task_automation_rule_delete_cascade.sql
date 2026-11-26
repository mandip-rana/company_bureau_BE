-- Ensure deleting a task_automation_rules row cascades audit logs only;
-- tasks created by the rule are kept (automation_rule_id → NULL).

DO $$
DECLARE
  r RECORD;
BEGIN
  -- task_automation_logs.rule_id → CASCADE (delete execution audit rows with the rule)
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    INNER JOIN pg_class rel ON rel.oid = con.conrelid
    INNER JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    INNER JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'task_automation_logs'
      AND con.contype = 'f'
      AND att.attname = 'rule_id'
  LOOP
    EXECUTE format('ALTER TABLE public.task_automation_logs DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'task_automation_logs'
      AND column_name = 'rule_id'
  ) THEN
    ALTER TABLE public.task_automation_logs
      ADD CONSTRAINT fk_task_automation_logs_rule_id
      FOREIGN KEY (rule_id) REFERENCES public.task_automation_rules(id) ON DELETE CASCADE;
  END IF;

  -- tasks.automation_rule_id → SET NULL (preserve completed/open auto tasks, unlink rule)
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    INNER JOIN pg_class rel ON rel.oid = con.conrelid
    INNER JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    INNER JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'tasks'
      AND con.contype = 'f'
      AND att.attname = 'automation_rule_id'
  LOOP
    EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'tasks'
      AND column_name = 'automation_rule_id'
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT fk_tasks_automation_rule_id
      FOREIGN KEY (automation_rule_id) REFERENCES public.task_automation_rules(id) ON DELETE SET NULL;
  END IF;
END $$;

COMMENT ON CONSTRAINT fk_task_automation_logs_rule_id ON public.task_automation_logs IS
  'Deleting a rule removes its automation execution log rows only.';
COMMENT ON CONSTRAINT fk_tasks_automation_rule_id ON public.tasks IS
  'Deleting a rule unlinks auto-created tasks; tasks themselves are not deleted.';
