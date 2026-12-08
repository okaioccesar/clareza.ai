insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('profile-photos','profile-photos',false,2097152,ARRAY['image/jpeg','image/png','image/webp']);
create policy "profile_photo_read" on storage.objects for select to authenticated using (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "profile_photo_insert" on storage.objects for insert to authenticated with check (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "profile_photo_delete" on storage.objects for delete to authenticated using (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
