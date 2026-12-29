import type { SessionCode } from '../types';

export interface SlotDef {
  /** Première option = tableau du cahier des charges ; les suivantes sont équivalentes (même mouvement). */
  home: string[]; gym: string[];
  homeDose?: string; gymDose?: string;
  /** Mouvement principal : stable 4 semaines. Les secondaires alternent toutes les 2 semaines. */
  main?: boolean;
}
const s = (home: string, gym: string, homeDose = '', gymDose = '', main = false): SlotDef => ({
  home: home.split(' '), gym: gym.split(' '), homeDose: homeDose || undefined, gymDose: gymDose || undefined, main,
});

const E_ROW = s('rowing-haltere rowing-bouteille', 'rowing-poulie rowing-haltere', '2×12', '2×12');
const E_PUSH = s('pompes pompes-inclinees', 'presse-pectoraux pompes-inclinees', '2×10', '2×10');
const E_SQUAT = s('squat-chaise goblet-squat', 'presse-cuisses squat-chaise', '2×12', '2×12');
const E_CALF_MOB = s('cheville', 'cheville', '2×10', '2×10');

export const SESSIONS: Record<SessionCode, SlotDef[]> = {
  A: [
    s('traction-pronation traction-assistee', 'tirage-vertical tirage-neutre', '3×6–8', '3×10', true),
    s('rowing-haltere rowing-kettlebell rowing-bouteille', 'rowing-poulie rowing-haltere', '3×12', '3×12'),
    s('pompes pompes-serrees pompes-inclinees', 'presse-pectoraux developpe-incline pompes', '3×15', '3×12'),
    s('oiseau rowing-bouteille', 'pec-deck-inverse oiseau', '2×15', '2×15'),
    s('wall-slides', 'face-pull wall-slides', '2×10', '2×15'),
    s('dead-bug bird-dog', 'dead-bug pallof', '2×8', '2×8'),
  ],
  B: [
    s('goblet-squat squat-chaise', 'presse-cuisses goblet-squat', '3×10', '3×12', true),
    s('fentes-statiques fentes-appui', 'split-squat-assiste fentes-statiques', '3×8', '3×8'),
    s('squat-chaise goblet-squat', 'leg-extension squat-chaise', '2×12', '2×12'),
    s('mollets mollets-assis', 'mollets-machine mollets', '3×15', '3×15'),
    s('cheville', 'cheville', '2×10', '2×10'),
    s('bird-dog dead-bug', 'bird-dog pallof', '2×8', '2×8'),
  ],
  C: [
    s('pompes-pieds pompes pompes-inclinees', 'developpe-incline presse-pectoraux', '3×12', '3×10', true),
    s('dips pompes-serrees', 'presse-convergente presse-pectoraux', '3×6–9', '2×10'),
    s('rowing-haltere rowing-kettlebell', 'rowing-poulie rowing-haltere', '3×12', '3×12'),
    s('traction-supination traction-assistee', 'tirage-neutre tirage-vertical', '2×5', '2×10'),
    s('elevations-bouteilles', 'elevations-halteres elevations-bouteilles', '3×15', '3×15'),
    s('gainage-lateral gainage-genoux', 'gainage-lateral gainage-genoux', '2×25 s', '2×25 s'),
  ],
  D: [
    s('charniere', 'charniere', '2×10', '2×10'),
    s('roumain charniere', 'roumain-salle roumain', '3×12', '3×10', true),
    s('pont-avance pont-fessier', 'leg-curl pont-avance', '2×10', '3×12'),
    s('pont-fessier pont-avance', 'hip-thrust pont-fessier', '3×15', '3×12'),
    s('fentes-arriere fentes-appui', 'fentes-arriere fentes-statiques', '3×8', '3×8'),
    s('dead-bug bird-dog', 'pallof dead-bug', '2×8', '2×10'),
    s('hanches', 'hanches', '1×5 min', '1×5 min'),
  ],
  E1: [E_ROW, E_PUSH, E_SQUAT, s('dead-bug bird-dog', 'dead-bug', '2×8', '2×8'), E_CALF_MOB],
  E2: [E_SQUAT, E_ROW, s('pont-fessier pont-avance', 'hip-thrust pont-fessier', '2×15', '2×12'), s('bird-dog dead-bug', 'bird-dog', '2×8', '2×8'), s('hanches', 'hanches', '1×5 min', '1×5 min')],
  E3: [E_PUSH, s('fentes-statiques fentes-appui', 'split-squat-assiste fentes-statiques', '2×8', '2×8'), E_ROW, s('wall-slides', 'wall-slides', '2×10', '2×10'), E_CALF_MOB],
};
