-- Optional prerequisite for local, never-sent chat template removal.
-- Install as owner only after importing both tables. Existing orphans must
-- stop installation. No grant, data repair or provider operation is implicit.
ALTER TABLE public.work_group_msg_relation
  ADD CONSTRAINT work_group_msg_template_reference
  FOREIGN KEY (template_id) REFERENCES public.work_group_template(id)
  ON UPDATE RESTRICT ON DELETE RESTRICT NOT DEFERRABLE;
