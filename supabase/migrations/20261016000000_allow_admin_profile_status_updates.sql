-- Allow administrators and scrum masters to activate or deactivate profiles.
-- Keep the existing self-update policy for normal profile edits.
DROP POLICY IF EXISTS "admin_scrum_update_any_profile" ON public.profiles;

CREATE POLICY "admin_scrum_update_any_profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles AS caller
      WHERE caller.id = auth.uid()
        AND caller.role IN ('ADMIN', 'SCRUM_MASTER')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles AS caller
      WHERE caller.id = auth.uid()
        AND caller.role IN ('ADMIN', 'SCRUM_MASTER')
    )
  );
