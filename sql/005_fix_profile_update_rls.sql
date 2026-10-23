-- +------------------------------------------------------------------+
-- ¦  Fix: Allow ADMIN & SCRUM_MASTER to update any profile row      ¦
-- ¦  Run this in the Supabase SQL Editor                            ¦
-- +------------------------------------------------------------------+

-- Drop the old restrictive policy (users can only update their own profile)
DROP POLICY IF EXISTS "auth_update_own_profile" ON public.profiles;

-- Allow users to update ONLY their own profile (for self-profile edits)
CREATE POLICY "auth_update_own_profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid());

-- Allow ADMIN and SCRUM_MASTER to update ANY profile (for activate/deactivate, role changes)
CREATE POLICY "admin_scrum_update_any_profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('ADMIN', 'SCRUM_MASTER')
    )
  );
