-- Run in the Supabase SQL Editor before using client registration uploads.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('client-documents', 'client-documents', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS client_documents_upload ON storage.objects;
CREATE POLICY client_documents_upload ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'client-documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Private images require SELECT permission to generate signed URLs.
DROP POLICY IF EXISTS client_documents_read_own ON storage.objects;
CREATE POLICY client_documents_read_own ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'client-documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Staff review needs a separate authorized staff SELECT policy or a server
-- endpoint using the service role. Never expose the service role in the browser.
