-- Capturas de pantalla que se le enseñan a Funny IA. Almacén privado: cada persona sólo sube, ve y borra lo de su
-- carpeta (<su id>/archivo). La función funny-ai las lee con la clave de servicio.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('funny-capturas', 'funny-capturas', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "funny capturas: owner insert" on storage.objects;
create policy "funny capturas: owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'funny-capturas' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "funny capturas: owner select" on storage.objects;
create policy "funny capturas: owner select" on storage.objects
  for select to authenticated
  using (bucket_id = 'funny-capturas' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "funny capturas: owner delete" on storage.objects;
create policy "funny capturas: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'funny-capturas' and (storage.foldername(name))[1] = auth.uid()::text);
