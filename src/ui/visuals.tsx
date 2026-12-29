import { useState } from 'react';
import { Utensils } from 'lucide-react';
import images from '../data/images.json';
import { MUSCLE_LABEL, type Exercise, type Muscle } from '../data/exercises';
import { POSES, type Pose } from '../data/poses';

export interface ImageInfo {
  base: string; alt: string; w: number; h: number; note?: string;
  author: string; license: string; licenseUrl: string; source: string;
}
export const IMAGES = images as unknown as Record<string, ImageInfo[]>;
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`;

export function Photo({ id, index = 0, className = '', sizes = '200px', eager = false }: { id: string; index?: number; className?: string; sizes?: string; eager?: boolean }) {
  const info = IMAGES[id]?.[index];
  const [broken, setBroken] = useState(false);
  if (!info || broken) return <span className={`photo placeholder ${className}`} role="img" aria-label="Photo non disponible"><Utensils size={22} /></span>;
  return (
    <img className={`photo ${className}`} alt={info.alt} loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(true)}
      src={asset(`img/${info.base}-480.webp`)} srcSet={`${asset(`img/${info.base}-480.webp`)} 480w, ${asset(`img/${info.base}-960.webp`)} 960w`} sizes={sizes} />
  );
}

function Figure({ pose, position, x }: { pose: Pose; position: 0 | 1; x: number }) {
  const p = (position === 0 ? pose.a : pose.b).match(/\d+ \d+/g)!;
  const line = (ids: number[], cls: string, w: number) => <polyline className={cls} points={ids.map((i) => p[i]).join(' ')} strokeWidth={w} fill="none" />;
  const dot = (i: number, cls: string, r: number) => { const [cx, cy] = p[i].split(' '); return <circle className={cls} cx={cx} cy={cy} r={r} />; };
  const front = !!pose.front;
  return (
    <g transform={`translate(${x} 0)`} strokeLinejoin="round" strokeLinecap="round">
      <path className="gear" d={`M9 131H131 ${pose.gear ?? ''}`} fill="none" strokeWidth={3} />
      {p[7] && line([1, 7, 8], front ? 'limb' : 'far', 6)}
      {p[9] && line([2, 9, 10], front ? 'body' : 'far', 7)}
      {line([0, 1], 'body', 5)}{line([2, 5, 6], 'body', 8)}{line([1, 2], 'limb', 14)}{line([1, 3, 4], 'limb', 6)}
      {dot(0, 'head', 8)}{dot(3, 'joint', 3)}{dot(5, 'joint', 3)}
      {!!pose.weight && dot(4, 'load', pose.weight)}
      <text x="70" y="149" textAnchor="middle">{pose.labels[position]}</text>
    </g>
  );
}
export function Sketch({ exercise }: { exercise: Exercise }) {
  const pose = POSES[exercise.id];
  if (!pose) return null;
  return (
    <svg className="sketch" viewBox="0 0 310 156" role="img" aria-label={`Schéma : ${exercise.name}, ${pose.labels.join(' puis ')}`}>
      <Figure pose={pose} position={0} x={0} />
      <path className="arrow" d="M143 70h22m-8 -8l8 8 -8 8" fill="none" strokeWidth={3} />
      <Figure pose={pose} position={1} x={170} />
    </svg>
  );
}
/** Photo exacte quand elle existe, sinon schéma des deux positions. */
export function ExerciseVisual({ exercise, sizes = '400px' }: { exercise: Exercise; sizes?: string }) {
  const photos = IMAGES[exercise.id] ?? [];
  return (
    <div className="visual">
      {photos.length > 0 && <div className={`shots n${photos.length}`}>{photos.map((p, i) => (
        <figure key={p.base}><Photo id={exercise.id} index={i} sizes={sizes} />{p.note && <figcaption>{p.note}</figcaption>}</figure>
      ))}</div>}
      {exercise.source ? (
        <>
          {exercise.source.images.length > 0 && <div className={`shots n${exercise.source.images.length}`}>{exercise.source.images.map((i) => (
            <figure key={i.f}><img src={asset(`img/lib/${i.f}`)} alt={exercise.name} loading="lazy" /><figcaption>{i.by} · {i.lic}</figcaption></figure>
          ))}</div>}
          <p className="muted small">{exercise.source.english && 'Consignes en anglais (texte d’origine). '}Fiche non relue par PULSE : <a href={exercise.source.url} target="_blank" rel="noreferrer">{exercise.source.text}</a></p>
        </>
      ) : <Sketch exercise={exercise} />}
    </div>
  );
}

// Silhouettes simplifiées : [face, dos] ; chaque zone est une ellipse (cx, cy, rx, ry).
const ZONES: Record<Muscle, [number, number, number, number, number][]> = {
  pectoraux: [[0, 30, 36, 9, 6], [0, 50, 36, 9, 6]], epaules: [[0, 17, 32, 6, 6], [0, 63, 32, 6, 6]],
  biceps: [[0, 14, 46, 4, 9], [0, 66, 46, 4, 9]], abdos: [[0, 40, 55, 8, 13]], obliques: [[0, 28, 58, 3, 10], [0, 52, 58, 3, 10]],
  quadriceps: [[0, 31, 93, 7, 17], [0, 49, 93, 7, 17]], chevilles: [[0, 31, 140, 4, 5], [0, 49, 140, 4, 5]], hanches: [[0, 29, 72, 6, 5], [0, 51, 72, 6, 5]],
  dos: [[1, 31, 47, 8, 13], [1, 49, 47, 8, 13]], 'arriere-epaules': [[1, 18, 32, 6, 5], [1, 62, 32, 6, 5]], triceps: [[1, 14, 46, 4, 9], [1, 66, 46, 4, 9]],
  lombaires: [[1, 40, 63, 9, 7]], fessiers: [[1, 32, 76, 8, 8], [1, 48, 76, 8, 8]], ischios: [[1, 31, 96, 7, 13], [1, 49, 96, 7, 13]], mollets: [[1, 31, 124, 5, 11], [1, 49, 124, 5, 11]],
};
export function MuscleMap({ muscles }: { muscles: Muscle[] }) {
  const body = 'M40 4a9 9 0 110 18 9 9 0 110-18zM28 25h24l14 6 6 40-6 1-9-28-3 24 2 14-2 33-3 33h-8l-2-52h-2l-2 52h-8l-3-33-2-33 2-14-3-24-9 28-6-1 6-40z';
  return (
    <svg className="muscles" viewBox="0 0 180 156" role="img" aria-label={`Muscles sollicités : ${muscles.map((m) => MUSCLE_LABEL[m]).join(', ')}`}>
      {[0, 1].map((side) => (
        <g key={side} transform={`translate(${side * 100} 0)`}>
          <path className="silhouette" d={body} />
          {muscles.flatMap((m) => ZONES[m].filter((z) => z[0] === side).map((z, i) => <ellipse key={m + i} className="active" cx={z[1]} cy={z[2]} rx={z[3]} ry={z[4]} />))}
          <text x="40" y="154" textAnchor="middle">{side ? 'Dos' : 'Face'}</text>
        </g>
      ))}
    </svg>
  );
}
