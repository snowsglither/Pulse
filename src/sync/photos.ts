/** Photos de progression : dossier privé par compte dans Supabase Storage, seulement si la personne l’a choisi. */
import { getMeta, listPhotos, removePhotoLocally, savePhoto, setMeta } from '../storage/db';
import { supabase } from './client';

interface Meta { date: string; view: string; type: string; deleted?: boolean }

export async function syncPhotos(userId: string) {
  if (!(await getMeta<boolean>('syncPhotos')) || !navigator.onLine) return;
  const bucket = supabase.storage.from('photos');
  const record = (id: string, data: Meta) => supabase.from('records')
    .upsert({ kind: 'photo', id, data, modified_at: new Date().toISOString() }, { onConflict: 'user_id,kind,id' }).then((r) => { if (r.error) throw r.error; });
  const rows = await supabase.from('records').select('id,data').eq('kind', 'photo');
  if (rows.error) throw rows.error;
  const remote = new Map(rows.data.map((r) => [r.id as string, r.data as Meta]));

  const deleted = (await getMeta<string[]>('deletedPhotos')) ?? [];
  for (const id of deleted) {
    const meta = remote.get(id);
    if (!meta) continue;
    const gone = await bucket.remove([`${userId}/${id}`]);
    if (gone.error) throw gone.error;
    await record(id, { ...meta, deleted: true });
    remote.set(id, { ...meta, deleted: true });
  }
  await setMeta('deletedPhotos', []);

  const local = await listPhotos();
  for (const p of local) {
    const meta = remote.get(p.id);
    if (meta?.deleted) await removePhotoLocally(p.id);
    else if (!meta) {
      const sent = await bucket.upload(`${userId}/${p.id}`, new Blob([p.bytes], { type: p.type }), { contentType: p.type || 'image/jpeg', upsert: true });
      if (sent.error) throw sent.error;
      await record(p.id, { date: p.date, view: p.view, type: p.type });
    }
  }
  const here = new Set(local.map((p) => p.id));
  for (const [id, meta] of remote) {
    if (meta.deleted || here.has(id)) continue;
    const file = await bucket.download(`${userId}/${id}`);
    if (file.error) throw file.error;
    await savePhoto({ id, date: meta.date, view: meta.view, type: meta.type, bytes: await file.data.arrayBuffer() });
  }
}
