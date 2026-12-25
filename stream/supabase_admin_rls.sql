-- Run in Supabase SQL editor if Admin page gets RLS permission errors
-- when adding, editing, reordering, or deleting movies or home_rows.

-- 1. movies DELETE policy (INSERT/UPDATE already in supabase_movies_rls.sql)
CREATE POLICY "Allow authenticated delete access"
ON public.movies
FOR DELETE
TO authenticated
USING (true);

-- 2. home_rows INSERT / UPDATE / DELETE policies
CREATE POLICY "Allow authenticated insert home_rows"
ON public.home_rows
FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Allow authenticated update home_rows"
ON public.home_rows
FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Allow authenticated delete home_rows"
ON public.home_rows
FOR DELETE
TO authenticated
USING (true);
