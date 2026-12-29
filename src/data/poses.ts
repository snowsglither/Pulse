/** Schémas de position (départ → arrivée), affichés quand aucune photo exacte n'est disponible.
 *  Points : tête, cou, bassin, coude, main, genou, pied, coude 2, main 2, genou 2, pied 2. */
export interface Pose { labels: [string, string]; a: string; b: string; gear?: string; front?: boolean; weight?: number }
const P = (labels: string, a: string, b: string, gear = '', front = false, weight = 0): Pose =>
  ({ labels: labels.split('|') as [string, string], a, b, gear, front, weight });

const pull = P('Bras tendus|Montée', '70 36 70 50 70 81 48 30 33 10 60 105 60 128 92 30 107 10 80 105 80 128', '70 10 70 24 70 55 42 39 33 10 60 79 60 102 98 39 107 10 80 79 80 102', 'M19 9H121', true);
const row = P('Bras tendu|Coude vers la hanche', '112 46 95 50 53 60 96 73 97 95 69 93 58 125 107 68 117 87', '112 46 95 50 53 60 71 43 75 66 69 93 58 125 107 68 117 87', 'M107 88H131V126');
const push = P('Bras tendus|Descente', '119 66 104 73 65 93 104 99 104 125 36 109 10 124', '120 98 104 102 62 111 80 110 104 125 35 118 10 124');
const squat = P('Debout|Descente', '75 14 72 30 69 62 91 45 88 27 76 94 74 126', '68 35 61 51 46 82 83 63 78 46 84 90 74 126', '', false, 9);
const lunge = P('Pieds décalés|Descente verticale', '70 14 70 29 70 62 84 47 76 64 92 90 106 126 55 47 64 64 45 91 22 126', '70 35 70 50 70 83 84 68 76 85 106 92 106 126 55 68 64 85 56 116 22 126');
const calf = P('Pieds à plat|Talons levés', '70 23 70 38 70 68 77 62 82 83 70 97 70 126', '70 13 70 28 70 58 77 52 82 73 70 87 70 116', 'M70 126H87');
const bridge = P('Bassin au sol|Hanches relevées', '16 116 32 119 74 119 57 124 81 124 100 87 125 125', '16 116 32 119 70 99 57 124 81 124 104 80 125 125');
const hinge = P('Debout|Hanches en arrière', '75 14 72 30 69 62 88 46 75 60 76 94 74 126', '98 41 84 49 52 67 91 69 76 58 74 94 74 126');
const rdl = P('Debout|Charnière de hanche', '75 14 72 30 69 62 80 51 84 73 76 94 74 126', '101 43 86 50 52 68 85 73 84 95 74 94 74 126', '', false, 4);
const lateral = P('Bras bas|Élévation', '70 20 70 36 70 69 51 60 48 84 56 98 53 126 89 60 92 84 84 98 87 126', '70 20 70 36 70 69 35 39 10 37 56 98 53 126 105 39 130 37 84 98 87 126', '', true);
const deadBug = P('Sur le dos|Membres opposés', '20 116 36 117 76 117 36 94 36 71 76 87 108 87 45 94 45 71 86 87 118 87', '20 116 36 117 76 117 22 96 8 77 103 110 131 103 45 94 45 71 76 87 108 87');
const fly = P('Bras devant|Bras ouverts', '70 24 70 39 70 74 58 52 62 68 53 98 50 126 82 52 78 68 87 98 90 126', '70 24 70 39 70 74 37 42 11 36 53 98 50 126 103 42 129 36 87 98 90 126', '', true);
const pulldown = P('Bras hauts|Barre à la poitrine', '70 34 70 48 70 92 45 30 36 8 100 94 100 126 95 30 104 8', '70 34 70 48 70 92 38 68 40 46 100 94 100 126 102 68 100 46', 'M36 8H104M70 8V2M55 96H85M70 96V126', true);
const cableRow = P('Bras tendus|Coudes en arrière', '52 42 52 57 56 100 72 68 95 72 92 92 120 108', '46 42 46 57 56 100 30 80 60 76 92 92 120 108', 'M42 104H70M132 60V126M95 72L132 80');
const chestPress = P('Coudes pliés|Bras tendus', '46 40 46 55 46 96 26 72 56 66 84 96 84 126', '46 40 46 55 46 96 70 62 98 62 84 96 84 126', 'M36 40V104H62M46 104V126');
const incline = P('Haltères à la poitrine|Bras tendus', '34 62 46 72 80 102 40 94 58 76 110 96 116 126', '34 62 46 72 80 102 52 48 58 26 110 96 116 126', 'M28 70L84 110H96M56 90V126', false, 4);
const legPress = P('Genoux pliés|Jambes poussées', '26 62 34 74 56 108 46 96 62 104 72 70 100 80', '26 62 34 74 56 108 46 96 62 104 88 84 116 62', 'M20 76L50 118H72M112 44L128 80');
const legExt = P('Genoux pliés|Jambes tendues', '48 32 48 47 48 88 58 68 54 88 88 88 88 122', '48 32 48 47 48 88 58 68 54 88 88 88 126 82', 'M38 34V94H76M52 94V126');
const legCurl = P('Jambes tendues|Talons vers les fesses', '24 74 38 80 82 84 40 100 24 100 108 86 130 88', '24 74 38 80 82 84 40 100 24 100 108 86 100 56', 'M28 90H114M46 90V126M100 90V126');
const facePull = P('Bras tendus|Corde au visage', '60 28 60 43 60 82 82 46 104 46 54 104 50 126', '60 28 60 43 60 82 40 40 66 30 54 104 50 126', 'M128 8V126M104 46L128 44');
const pallof = P('Mains à la poitrine|Bras tendus', '64 22 64 38 64 76 46 58 64 58 56 100 52 126 82 58 64 58 72 100 76 126', '64 22 64 38 64 76 52 52 64 56 56 100 52 126 76 52 64 56 72 100 76 126', 'M8 8V126M8 58H64', true);

const curl = P('Bras tendus|Coudes fléchis', '70 20 70 36 70 69 70 52 72 70 66 98 66 126 68 52 70 70 76 98 76 126', '70 20 70 36 70 69 70 52 84 40 66 98 66 126 68 52 82 40 76 98 76 126', '', false, 4);
const overhead = P('Mains aux épaules|Bras en l’air', '70 30 70 46 70 76 56 58 62 44 62 100 60 126 84 58 78 44 80 100 82 126', '70 30 70 46 70 76 56 30 62 8 62 100 60 126 84 30 78 8 80 100 82 126', '', true, 4);
const walk = P('Un pas|L’autre pas', '70 18 70 34 70 68 60 50 52 66 58 96 46 126 80 50 90 64 86 94 92 126', '70 18 70 34 70 68 80 50 90 64 86 94 92 126 60 50 52 66 58 96 46 126');

export const POSES: Record<string, Pose> = {
  'curl-halteres': curl, 'curl-bouteilles': curl, 'curl-marteau': curl, 'curl-poulie': curl,
  'extension-triceps': overhead, 'extension-poulie': curl, 'developpe-sol': chestPress, 'developpe-halteres': incline, 'ecarte-halteres': fly,
  'developpe-epaules': overhead, 'developpe-bouteilles': overhead, 'souleve-kettlebell': rdl, 'rowing-elastique': cableRow,
  marche: walk, 'velo-doux': legPress, 'velo-salle': legPress, 'tapis-marche': walk, 'tapis-maison': walk, 'rameur-doux': cableRow,
  'elliptique-doux': walk, 'corde-a-sauter': calf, 'chat-vache': deadBug, 'etirement-pecs': fly,
  'traction-pronation': pull, 'traction-supination': { ...pull, labels: ['Paumes vers toi', 'Montée'] },
  'traction-assistee': { ...pull, labels: ['Pied sur la chaise', 'Montée assistée'], gear: 'M19 9H121M56 128H84V140' },
  'rowing-haltere': { ...row, weight: 4 }, 'rowing-kettlebell': { ...row, weight: 4 }, 'rowing-bouteille': { ...row, weight: 4 },
  'tirage-vertical': pulldown, 'tirage-neutre': { ...pulldown, labels: ['Bras hauts', 'Coudes vers les côtes'] }, 'rowing-poulie': cableRow,
  pompes: push, 'pompes-serrees': { ...push, labels: ['Mains rapprochées', 'Descente'] },
  'pompes-inclinees': P('Mains sur la chaise|Descente', '112 40 100 50 66 80 100 70 108 88 40 102 14 124', '110 62 98 70 62 90 80 74 108 88 38 108 14 124', 'M96 90H132V126M100 90V126'),
  'pompes-pieds': P('Pieds sur support|Descente', '121 68 106 73 67 79 106 99 106 125 38 84 12 88', '121 103 106 103 66 96 83 115 106 125 38 92 12 88', 'M5 92H29V126'),
  dips: P('En appui|Flexion contrôlée', '78 13 73 28 68 60 72 50 71 74 67 93 37 103', '89 35 80 48 66 77 57 59 71 74 65 110 35 119', 'M50 76H97M74 76V126'),
  'presse-pectoraux': chestPress, 'presse-convergente': chestPress, 'developpe-incline': incline,
  oiseau: P('Buste incliné|Bras ouverts', '70 30 70 46 70 74 56 72 60 98 53 98 50 126 84 72 80 98 87 98 90 126', '70 30 70 46 70 74 40 48 12 42 53 98 50 126 100 48 128 42 87 98 90 126', '', true),
  'pec-deck-inverse': fly, 'face-pull': facePull, 'elevations-bouteilles': lateral, 'elevations-halteres': lateral,
  'wall-slides': P('Coudes pliés|Glisser vers le haut', '70 36 70 50 70 80 38 53 37 30 59 103 58 126 102 53 103 30 81 103 82 126', '70 36 70 50 70 80 45 32 41 9 59 103 58 126 95 32 99 9 81 103 82 126', '', true),
  'dead-bug': deadBug, 'dead-bug-jambes': deadBug,
  'bird-dog': P('Quatre appuis|Allonger en diagonale', '106 66 91 72 50 73 91 99 91 125 50 125 17 125', '102 66 88 72 50 73 109 71 132 70 28 73 6 73 88 99 88 125 50 125 17 125'),
  'gainage-lateral': P('Appui sur le coude|Bassin aligné', '21 90 37 100 74 119 37 125 13 125 102 122 129 125 55 100 71 110', '21 77 37 85 74 100 37 125 13 125 102 111 129 125 55 78 71 94'),
  'gainage-genoux': P('Genoux au sol|Bassin aligné', '21 90 37 100 70 119 37 125 13 125 96 125 118 108', '21 80 37 88 70 102 37 125 13 125 96 125 118 108'),
  pallof,
  'goblet-squat': squat, 'squat-chaise': { ...squat, labels: ['Debout', 'Effleurer la chaise'], gear: 'M12 92H51M17 92V126M47 92V126', weight: 0 },
  'presse-cuisses': legPress, 'fentes-statiques': lunge, 'fentes-appui': { ...lunge, gear: 'M112 70H134V126M112 70V126' },
  'split-squat-assiste': { ...lunge, gear: 'M118 20V126' }, 'leg-extension': legExt,
  mollets: calf, 'mollets-machine': { ...calf, gear: 'M70 126H87M44 30H70M44 30V126' },
  'mollets-assis': P('Talons au sol|Talons levés', '54 34 54 49 54 90 70 68 86 86 90 90 90 126', '54 34 54 49 54 90 70 66 86 80 90 82 90 118', 'M40 96H66M45 96V126'),
  cheville: P('Talon au sol|Genou vers le mur', '68 24 67 39 58 70 89 48 109 44 92 92 92 125 87 55 109 54 42 101 15 125', '88 32 82 47 69 78 94 61 109 44 108 95 92 125 95 69 109 54 49 111 15 125', 'M112 12V126M91 126H108'),
  charniere: hinge, roumain: rdl, 'roumain-salle': rdl, 'leg-curl': legCurl,
  'pont-avance': { ...bridge, labels: ['Talons éloignés', 'Hanches relevées'] }, 'pont-fessier': bridge,
  'hip-thrust': { ...bridge, gear: 'M6 122H44V140' },
  'fentes-arriere': P('Debout|Un pas en arrière', '88 14 86 29 85 62 99 47 91 64 99 92 105 126 71 47 79 64 76 93 79 126', '70 35 70 50 70 83 84 68 76 85 106 92 106 126 55 68 64 85 56 116 22 126'),
  hanches: P('Rotation gauche|Rotation droite', '70 41 70 57 70 99 40 77 24 122 30 108 56 125 100 77 116 122 52 86 94 125', '70 41 70 57 70 99 40 77 24 122 88 86 46 125 100 77 116 122 110 108 84 125', '', true),
};
