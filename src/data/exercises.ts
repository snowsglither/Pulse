export type Muscle = 'dos' | 'biceps' | 'pectoraux' | 'triceps' | 'epaules' | 'arriere-epaules' | 'abdos' | 'obliques' | 'lombaires' | 'fessiers' | 'quadriceps' | 'ischios' | 'mollets' | 'chevilles' | 'hanches';
export const MUSCLE_LABEL: Record<Muscle, string> = {
  dos: 'Dos', biceps: 'Biceps', pectoraux: 'Pectoraux', triceps: 'Triceps', epaules: 'Épaules', 'arriere-epaules': 'Arrière des épaules',
  abdos: 'Abdominaux', obliques: 'Obliques', lombaires: 'Bas du dos', fessiers: 'Fessiers', quadriceps: 'Quadriceps', ischios: 'Ischio-jambiers',
  mollets: 'Mollets', chevilles: 'Chevilles', hanches: 'Hanches',
};
export const EQUIPMENT: { id: string; name: string; place: 'home' | 'gym'; optIn?: boolean }[] = [
  { id: 'barre', name: 'Barre de traction', place: 'home' }, { id: 'station-dips', name: 'Station à dips', place: 'home' },
  { id: 'kettlebell', name: 'Kettlebell', place: 'home' }, { id: 'halteres', name: '2 haltères', place: 'home' },
  { id: 'bouteilles', name: 'Bouteilles', place: 'home' }, { id: 'chaise', name: 'Chaise stable', place: 'home' },
  { id: 'tirage', name: 'Tirage vertical', place: 'gym' }, { id: 'poulie', name: 'Poulie réglable', place: 'gym' },
  { id: 'presse-pecs', name: 'Presse pectoraux', place: 'gym' }, { id: 'pec-deck', name: 'Pec deck inversé', place: 'gym' },
  { id: 'banc-halteres', name: 'Banc et haltères de salle', place: 'gym' }, { id: 'convergente', name: 'Presse convergente', place: 'gym' },
  { id: 'presse-cuisses', name: 'Presse à cuisses', place: 'gym' }, { id: 'leg-extension', name: 'Leg extension', place: 'gym' },
  { id: 'mollets-machine', name: 'Machine à mollets', place: 'gym' }, { id: 'leg-curl', name: 'Leg curl', place: 'gym' },
  { id: 'banc-hip', name: 'Banc ou machine hip thrust', place: 'gym' },
  // ajoutés ensuite : jamais supposés présents tant que la personne ne les déclare pas
  { id: 'corde', name: 'Corde à sauter', place: 'home', optIn: true }, { id: 'elastiques', name: 'Bandes élastiques', place: 'home', optIn: true },
  { id: 'banc', name: 'Banc de musculation', place: 'home', optIn: true }, { id: 'velo', name: 'Vélo d’appartement', place: 'home', optIn: true },
  { id: 'tapis', name: 'Tapis de course', place: 'home', optIn: true },
  { id: 'velo-salle', name: 'Vélo de salle', place: 'gym', optIn: true }, { id: 'tapis-salle', name: 'Tapis de course de salle', place: 'gym', optIn: true },
  { id: 'barre-musculation', name: 'Barre et disques', place: 'home', optIn: true }, { id: 'accessoires', name: 'Ballon, médecine-ball, rouleau', place: 'home', optIn: true },
  { id: 'barre-salle', name: 'Barres et disques de salle', place: 'gym', optIn: true }, { id: 'kettlebell-salle', name: 'Kettlebells de salle', place: 'gym', optIn: true },
  { id: 'traction-salle', name: 'Barre de traction de salle', place: 'gym', optIn: true }, { id: 'machines-salle', name: 'Autres machines guidées', place: 'gym', optIn: true },
  { id: 'accessoires-salle', name: 'Ballons et rouleaux de salle', place: 'gym', optIn: true },
  { id: 'rameur', name: 'Rameur', place: 'gym', optIn: true }, { id: 'elliptique', name: 'Elliptique', place: 'gym', optIn: true },
];
export interface Exercise {
  id: string; name: string; equipment: string[]; muscles: Muscle[]; goal: string;
  dose: string; load: string; rest: number; cues: string; errors: string; easier: string; mobility?: boolean; timed?: boolean;
  /** Saut ou cardio soutenu : écarté d'office si une contrainte physique ou médicale est déclarée. */
  impact?: boolean;
  /** Charge lourde ou technique avancée : réservé aux pratiquants confirmés sans contrainte. */
  advanced?: boolean;
  /** Fiche venue de la bibliothèque : attribution et illustrations. */
  source?: { text: string; url: string; english: boolean; images: { f: string; by: string; lic: string }[] };
}
function e(id: string, name: string, equipment: string, muscles: string, dose: string, load: string, rest: number,
  goal: string, cues: string, errors: string, easier: string, extra: Partial<Exercise> = {}): Exercise {
  return { id, name, equipment: equipment ? equipment.split(' ') : [], muscles: muscles.split(' ') as Muscle[], dose, load, rest, goal, cues, errors, easier, ...extra };
}
const MOB = { mobility: true } as const;
const CARDIO = { timed: true, impact: true } as const;

export const EXERCISES: Exercise[] = [
  // tirage
  e('traction-pronation', 'Tractions pronation', 'barre', 'dos biceps', '3×6–8', 'Poids du corps', 120, 'Maintenir le tirage vertical', 'Paumes vers l’avant. Épaules basses, monte sans élan et contrôle la descente.', 'Projeter le menton ou se balancer', 'traction-assistee'),
  e('traction-assistee', 'Tractions assistées pieds sur chaise', 'barre chaise', 'dos biceps', '3×6–8', 'Aide des jambes', 90, 'Apprendre le tirage vertical', 'Garde un pied sur la chaise et pousse juste ce qu’il faut.', 'Sauter pour monter', 'rowing-bouteille'),
  e('traction-supination', 'Tractions supination', 'barre', 'dos biceps', '2×5–7', 'Poids du corps', 120, 'Seconde exposition au tirage', 'Paumes vers toi, mains largeur d’épaules, sans balancement.', 'Tirer par à-coups', 'traction-assistee'),
  e('rowing-haltere', 'Rowing haltère unilatéral', 'halteres chaise', 'dos biceps', '3×12', 'Un haltère', 75, 'Équilibrer tirage et poussée', 'Main libre sur un appui stable, coude vers la hanche.', 'Tourner le buste', 'rowing-bouteille'),
  e('rowing-kettlebell', 'Rowing kettlebell unilatéral', 'kettlebell chaise', 'dos biceps', '3×10', 'Kettlebell', 75, 'Milieu du dos', 'Dos plat, main libre sur la chaise, tire la poignée vers la hanche.', 'Arrondir le dos', 'rowing-haltere'),
  e('rowing-bouteille', 'Rowing penché avec bouteilles', 'bouteilles', 'dos arriere-epaules', '3×15', 'Bouteilles 1–2 L', 60, 'Tirage accessible', 'Buste penché, genoux souples, serre les omoplates.', 'Hausser les épaules', 'oiseau'),
  e('tirage-vertical', 'Tirage vertical à la poulie', 'tirage', 'dos biceps', '3×10', 'Charge à régler', 90, 'Tirage vertical guidé', 'Cuisses calées, amène la barre vers le haut de la poitrine.', 'Tirer derrière la nuque', 'rowing-bouteille'),
  e('tirage-neutre', 'Tirage prise neutre', 'tirage', 'dos biceps', '2×10', 'Charge à régler', 90, 'Seconde exposition au tirage', 'Paumes face à face, coudes vers les côtes.', 'Se pencher loin en arrière', 'rowing-bouteille'),
  e('rowing-poulie', 'Rowing assis à la poulie', 'poulie', 'dos biceps', '3×12', 'Charge à régler', 75, 'Tirage horizontal', 'Dos droit, coudes le long du corps, contrôle le retour.', 'Balancer le buste', 'rowing-bouteille'),
  // poussée
  e('pompes', 'Pompes', '', 'pectoraux triceps epaules', '3×15', 'Poids du corps', 75, 'Maintenir la poussée', 'Épaules, bassin et chevilles alignés.', 'Creuser le dos', 'pompes-inclinees'),
  e('pompes-inclinees', 'Pompes mains surélevées', 'chaise', 'pectoraux triceps', '3×12', 'Poids du corps', 60, 'Poussée accessible', 'Mains sur une chaise calée contre un mur, corps gainé.', 'Laisser glisser la chaise', 'wall-slides'),
  e('pompes-pieds', 'Pompes pieds surélevés', 'chaise', 'pectoraux epaules triceps', '3×12', 'Poids du corps', 90, 'Varier la poussée', 'Support bas et stable, tronc aligné.', 'Creuser le dos', 'pompes'),
  e('pompes-serrees', 'Pompes mains rapprochées', '', 'triceps pectoraux', '3×8–10', 'Poids du corps', 90, 'Conserver le travail des triceps', 'Coudes près du corps, descente contrôlée.', 'Écarter les coudes', 'pompes-inclinees'),
  e('dips', 'Dips aux barres', 'station-dips', 'triceps pectoraux', '3×6–9', 'Poids du corps', 120, 'Triceps et pectoraux', 'Descends lentement, dans une amplitude confortable.', 'Forcer le bas du mouvement', 'pompes-serrees'),
  e('presse-pectoraux', 'Presse pectoraux', 'presse-pecs', 'pectoraux triceps', '3×12', 'Charge à régler', 90, 'Poussée guidée', 'Poignées à hauteur de poitrine, omoplates contre le dossier.', 'Verrouiller brutalement les coudes', 'pompes-inclinees'),
  e('developpe-incline', 'Développé incliné haltères', 'banc-halteres', 'pectoraux epaules triceps', '3×10', 'Haltères à choisir', 90, 'Haut des pectoraux', 'Banc à 30°, pieds au sol, descends les haltères près de la poitrine.', 'Cambrer pour soulever', 'pompes-inclinees'),
  e('presse-convergente', 'Presse convergente', 'convergente', 'pectoraux triceps', '2×10', 'Charge à régler', 90, 'Seconde poussée guidée', 'Trajectoire naturelle, retour lent.', 'Décoller les épaules', 'pompes-inclinees'),
  // épaules
  e('oiseau', 'Oiseau sans charge', '', 'arriere-epaules', '2×15', 'Sans charge', 60, 'Contrôle des omoplates', 'Buste incliné, écarte les bras lentement.', 'Hausser les épaules', 'wall-slides'),
  e('pec-deck-inverse', 'Pec deck inversé', 'pec-deck', 'arriere-epaules dos', '2×15', 'Charge à régler', 60, 'Arrière des épaules', 'Poitrine contre le dossier, bras presque tendus.', 'Donner de l’élan', 'oiseau'),
  e('face-pull', 'Face pull à la poulie (facultatif)', 'poulie', 'arriere-epaules dos', '2×15', 'Charge légère', 60, 'Santé des épaules', 'Corde au niveau du visage, coudes hauts. À passer si la séance est longue.', 'Tirer avec le bas du dos', 'oiseau'),
  e('elevations-bouteilles', 'Élévations latérales avec bouteilles', 'bouteilles', 'epaules', '3×15', 'Bouteilles 1–2 L', 60, 'Largeur des épaules', 'Coudes souples, bras légèrement en avant.', 'Donner un élan du dos', 'wall-slides'),
  e('elevations-halteres', 'Élévations latérales haltères', 'banc-halteres', 'epaules', '3×15', 'Haltères légers', 60, 'Largeur des épaules', 'Monte jusqu’à l’horizontale, sans à-coups.', 'Monter les trapèzes', 'elevations-bouteilles'),
  e('wall-slides', 'Wall slides', '', 'epaules arriere-epaules', '2×10', 'Sans charge', 45, 'Mobilité des épaules', 'Fais glisser les avant-bras contre le mur.', 'Cambrer pour monter plus haut', 'wall-slides', MOB),
  // tronc
  e('dead-bug', 'Dead bug', '', 'abdos', '2×8', 'Sans charge', 45, 'Stabilité du tronc', 'Sur le dos, éloigne bras et jambe opposés en expirant.', 'Laisser le bas du dos se décoller', 'dead-bug-jambes'),
  e('dead-bug-jambes', 'Dead bug jambes seules', '', 'abdos', '2×8', 'Sans charge', 45, 'Stabilité accessible', 'Bras immobiles, pose un talon à la fois.', 'Laisser le bassin basculer', 'dead-bug-jambes'),
  e('bird-dog', 'Bird dog', '', 'lombaires abdos fessiers', '2×8', 'Sans charge', 45, 'Coordination tronc et bassin', 'À quatre pattes, allonge bras et jambe opposés.', 'Tourner le bassin', 'dead-bug'),
  e('gainage-lateral', 'Gainage latéral', '', 'obliques', '2×25 s', 'Poids du corps', 45, 'Stabilité latérale', 'Coude sous l’épaule, respiration fluide.', 'Bloquer la respiration', 'gainage-genoux', { timed: true }),
  e('gainage-genoux', 'Gainage latéral sur les genoux', '', 'obliques', '2×20 s', 'Poids du corps', 45, 'Version accessible', 'Appui sur le coude et les genoux, hanches hautes.', 'Laisser tomber les hanches', 'gainage-genoux', { timed: true }),
  e('pallof', 'Pallof press', 'poulie', 'obliques abdos', '2×10', 'Charge légère', 60, 'Résister à la rotation', 'De profil à la poulie, tends les bras sans tourner.', 'Se laisser entraîner', 'dead-bug'),
  // jambes
  e('goblet-squat', 'Goblet squat', 'kettlebell', 'quadriceps fessiers', '3×10', 'Kettlebell', 90, 'Contrôle du squat', 'Charge près du sternum, genoux dans l’axe des pieds.', 'Forcer la profondeur', 'squat-chaise'),
  e('squat-chaise', 'Squat vers une chaise', 'chaise', 'quadriceps fessiers', '2×12', 'Poids du corps', 75, 'Profondeur reproductible', 'Effleure l’assise, pieds à plat.', 'Se laisser tomber', 'squat-chaise'),
  e('presse-cuisses', 'Presse à cuisses', 'presse-cuisses', 'quadriceps fessiers', '3×12', 'Charge à régler', 90, 'Quadriceps avec dos soutenu', 'Pieds largeur de hanches, bassin collé au siège.', 'Verrouiller les genoux ou décoller le bassin', 'squat-chaise'),
  e('fentes-statiques', 'Fentes statiques', '', 'quadriceps fessiers', '3×8', 'Poids du corps', 75, 'Stabilité sur une jambe', 'Pieds décalés et écartés, descends verticalement.', 'Mettre les pieds sur une seule ligne', 'fentes-appui'),
  e('fentes-appui', 'Fentes statiques avec appui', 'chaise', 'quadriceps fessiers', '2×8', 'Poids du corps', 75, 'Version accessible', 'Une main sur le dossier, amplitude réduite.', 'Tirer sur la chaise', 'squat-chaise'),
  e('split-squat-assiste', 'Split squat assisté', '', 'quadriceps fessiers', '3×8', 'Appui stable', 75, 'Unilatéral guidé', 'Tiens un montant, genou arrière vers le sol.', 'Pousser sur le pied arrière', 'fentes-appui'),
  e('leg-extension', 'Leg extension', 'leg-extension', 'quadriceps', '2×12', 'Charge à régler', 75, 'Quadriceps isolés', 'Genou aligné avec l’axe de la machine, montée contrôlée.', 'Lancer la charge', 'squat-chaise'),
  e('mollets', 'Mollets debout', '', 'mollets', '3×15', 'Poids du corps', 60, 'Contrôle de la cheville', 'Monte sur les pointes, redescends doucement.', 'Rebondir', 'mollets-assis'),
  e('mollets-assis', 'Mollets assis', 'chaise', 'mollets', '2×15', 'Poids du corps', 45, 'Version accessible', 'Assis, soulève les talons.', 'Aller trop vite', 'mollets-assis'),
  e('mollets-machine', 'Mollets à la machine', 'mollets-machine', 'mollets', '3×15', 'Charge à régler', 60, 'Mollets chargés modérément', 'Amplitude complète et lente.', 'Rebondir en bas', 'mollets'),
  e('cheville', 'Mobilité de cheville au mur', '', 'chevilles mollets', '2×10', 'Sans charge', 30, 'Mobilité utile au squat', 'Avance le genou vers le mur, talon posé.', 'Décoller le talon', 'cheville', MOB),
  // chaîne postérieure
  e('charniere', 'Charnière de hanche', '', 'ischios fessiers', '2×10', 'Sans charge', 60, 'Apprendre le mouvement de hanche', 'Recule les hanches, genoux souples.', 'Transformer le geste en squat', 'charniere'),
  e('roumain', 'Soulevé de terre roumain', 'halteres', 'ischios fessiers lombaires', '3×12', 'Deux haltères', 90, 'Chaîne postérieure', 'Haltères près des cuisses, arrête avant de perdre la position.', 'Vouloir toucher le sol', 'charniere'),
  e('roumain-salle', 'Soulevé de terre roumain haltères', 'banc-halteres', 'ischios fessiers lombaires', '3×10', 'Haltères modérés', 90, 'Chaîne postérieure', 'Dos long, hanches vers l’arrière, haltères près du corps.', 'Arrondir le dos', 'charniere'),
  e('leg-curl', 'Leg curl', 'leg-curl', 'ischios', '3×12', 'Charge à régler', 75, 'Ischio-jambiers', 'Hanches plaquées, retour lent.', 'Décoller le bassin', 'pont-avance'),
  e('pont-avance', 'Pont fessier pieds avancés', '', 'ischios fessiers', '2×10', 'Poids du corps', 60, 'Ischio-jambiers sans machine', 'Talons loin des fesses, monte sans cambrer.', 'Pousser avec le dos', 'pont-fessier'),
  e('pont-fessier', 'Pont fessier', '', 'fessiers', '3×15', 'Poids du corps', 60, 'Extension de hanche', 'Pousse dans les pieds, monte le bassin en expirant.', 'Cambrer les lombaires', 'pont-fessier'),
  e('hip-thrust', 'Hip thrust', 'banc-hip', 'fessiers ischios', '3×12', 'Charge à régler', 90, 'Fessiers', 'Haut du dos sur le banc, menton rentré.', 'Hyperétendre le bas du dos', 'pont-fessier'),
  e('fentes-arriere', 'Fentes arrière', '', 'fessiers quadriceps', '3×8', 'Poids du corps', 75, 'Stabilité sur une jambe', 'Recule un pied, poids sur le pied avant entier.', 'Perdre l’équilibre en reculant', 'fentes-appui'),
  // bras, pectoraux et épaules
  e('curl-halteres', 'Curl biceps haltères', 'halteres', 'biceps', '3×10', 'Haltères', 60, 'Biceps', 'Coudes près du corps, montée sans élan.', 'Balancer le buste', 'curl-bouteilles'),
  e('curl-bouteilles', 'Curl biceps avec bouteilles', 'bouteilles', 'biceps', '3×15', 'Bouteilles 1–2 L', 45, 'Biceps accessible', 'Coudes immobiles, descente lente.', 'Avancer les coudes', 'curl-bouteilles'),
  e('curl-marteau', 'Curl marteau', 'banc-halteres', 'biceps', '3×10', 'Haltères', 60, 'Biceps et avant-bras', 'Paumes face à face, coudes fixes.', 'Donner un à-coup', 'curl-poulie'),
  e('curl-poulie', 'Curl à la poulie', 'poulie', 'biceps', '3×12', 'Charge à régler', 60, 'Biceps sous tension continue', 'Coudes collés, amplitude complète.', 'Reculer le buste', 'curl-poulie'),
  e('extension-triceps', 'Extension triceps au-dessus de la tête', 'bouteilles', 'triceps', '3×12', 'Une bouteille', 45, 'Triceps', 'Coudes pointés vers le haut, bas du dos neutre.', 'Écarter les coudes', 'extension-triceps'),
  e('extension-poulie', 'Extension triceps à la poulie', 'poulie', 'triceps', '3×12', 'Charge à régler', 60, 'Triceps', 'Coudes collés au corps, tends complètement.', 'Se pencher sur la charge', 'extension-poulie'),
  e('developpe-sol', 'Développé au sol haltères', 'halteres', 'pectoraux triceps', '3×10', 'Haltères', 75, 'Pectoraux à la maison', 'Allongé, les coudes effleurent le sol.', 'Laisser retomber les coudes', 'pompes'),
  e('developpe-halteres', 'Développé couché haltères', 'banc-halteres', 'pectoraux triceps epaules', '3×10', 'Haltères modérés', 90, 'Pectoraux', 'Omoplates serrées, pieds au sol.', 'Décoller le bassin', 'presse-pectoraux'),
  e('ecarte-halteres', 'Écarté couché haltères', 'banc-halteres', 'pectoraux', '2×12', 'Haltères légers', 60, 'Étirement des pectoraux', 'Coudes légèrement fléchis, amplitude confortable.', 'Descendre trop bas', 'presse-pectoraux'),
  e('developpe-epaules', 'Développé épaules haltères', 'halteres', 'epaules triceps', '3×10', 'Haltères', 75, 'Épaules', 'Gainé, pousse sans cambrer.', 'Cambrer le bas du dos', 'developpe-bouteilles'),
  e('developpe-bouteilles', 'Développé épaules avec bouteilles', 'bouteilles', 'epaules triceps', '3×15', 'Bouteilles 1–2 L', 45, 'Épaules accessible', 'Assis ou debout, monte sans verrouiller.', 'Hausser les épaules', 'wall-slides'),
  e('souleve-kettlebell', 'Soulevé de terre kettlebell', 'kettlebell', 'ischios fessiers lombaires', '3×12', 'Kettlebell', 75, 'Mouvement de hanche chargé', 'Dos long, pousse les hanches vers l’avant.', 'Arrondir le dos', 'charniere'),
  e('rowing-elastique', 'Tirage à la bande élastique', 'elastiques', 'dos biceps', '3×15', 'Bande', 45, 'Tirage accessible', 'Coudes vers l’arrière, omoplates serrées.', 'Hausser les épaules', 'rowing-elastique'),
  // cardio modéré et mobilité
  e('marche', 'Marche active', '', 'quadriceps mollets', '1×20 min', 'Allure où l’on peut parler', 0, 'Endurance douce', 'Allure régulière, respiration aisée.', 'Forcer jusqu’à ne plus pouvoir parler', 'marche', { timed: true }),
  e('velo-doux', 'Vélo d’appartement', 'velo', 'quadriceps mollets', '1×20 min', 'Résistance modérée', 0, 'Endurance sans impact', 'Selle à hauteur de hanche, allure régulière.', 'Résistance trop forte', 'marche', { timed: true }),
  e('velo-salle', 'Vélo de salle', 'velo-salle', 'quadriceps mollets', '1×20 min', 'Résistance modérée', 0, 'Endurance sans impact', 'Allure régulière, on peut encore parler.', 'Partir trop vite', 'marche', { timed: true }),
  e('tapis-marche', 'Marche sur tapis', 'tapis-salle', 'quadriceps mollets fessiers', '1×20 min', 'Pente légère', 0, 'Endurance', 'Regard devant, sans te tenir en permanence.', 'S’agripper aux poignées', 'marche', { timed: true }),
  e('tapis-maison', 'Marche sur tapis à la maison', 'tapis', 'quadriceps mollets', '1×20 min', 'Allure confortable', 0, 'Endurance', 'Allure régulière.', 'Regarder ses pieds', 'marche', { timed: true }),
  e('rameur-doux', 'Rameur à allure modérée', 'rameur', 'dos quadriceps', '1×10 min', 'Résistance modérée', 0, 'Endurance corps entier', 'Jambes, puis buste, puis bras.', 'Arrondir le dos', 'marche', { timed: true }),
  e('elliptique-doux', 'Elliptique', 'elliptique', 'quadriceps fessiers', '1×20 min', 'Résistance modérée', 0, 'Endurance sans impact', 'Buste droit, mouvement fluide.', 'S’appuyer sur les poignées', 'marche', { timed: true }),
  e('corde-a-sauter', 'Corde à sauter à allure modérée', 'corde', 'mollets chevilles', '5×60 s', 'Poids du corps', 60, 'Cardio et coordination', 'Petits sauts bas, poignets qui tournent la corde.', 'Sauter trop haut', 'marche', CARDIO),
  e('chat-vache', 'Chat-vache', '', 'lombaires abdos', '2×10', 'Sans charge', 30, 'Mobilité du dos', 'Alterne dos rond et dos creux avec la respiration.', 'Forcer l’amplitude', 'chat-vache', MOB),
  e('etirement-pecs', 'Étirement des pectoraux au mur', '', 'pectoraux epaules', '2×30 s', 'Sans charge', 15, 'Récupération', 'Avant-bras au mur, tourne doucement le buste.', 'Tirer sur l’épaule', 'etirement-pecs', { mobility: true, timed: true }),
  e('hanches', 'Mobilité de hanche', '', 'hanches', '1×5 min', 'Sans charge', 0, 'Rotation de hanche', 'Assis, genoux fléchis, bascule doucement de gauche à droite.', 'Forcer en fin de course', 'hanches', { mobility: true, timed: true }),
];
export const EXERCISE_BY_ID: Record<string, Exercise> = Object.fromEntries(EXERCISES.map((x) => [x.id, x]));
/** Les fiches de la bibliothèque adoptées par la personne rejoignent le catalogue. */
export const registerExercises = (list: Exercise[]) => {
  for (const x of list) if (x?.id && !EXERCISE_BY_ID[x.id]) { const full = { ...blankExercise(x.id), ...x }; EXERCISE_BY_ID[x.id] = full; EXERCISES.push(full); }
};
/** Fiche de secours : une référence inconnue ou incomplète ne doit jamais faire tomber un écran. */
export const blankExercise = (id: string): Exercise => ({
  id, name: 'Exercice sans fiche', equipment: [], muscles: [], goal: '—', dose: '3×10', load: '—', rest: 60,
  cues: 'La fiche de cet exercice est introuvable sur cet appareil.', errors: '—', easier: id,
});
export const exerciseOf = (id: string): Exercise => EXERCISE_BY_ID[id] ?? blankExercise(id);

/** Geste travaillé : deux exercices ne sont équivalents que s'ils partagent geste, objectif et format. */
const PATTERNS: Record<string, string> = {
  'tirage-vertical': 'traction-pronation traction-assistee traction-supination tirage-vertical tirage-neutre',
  'tirage-horizontal': 'rowing-haltere rowing-kettlebell rowing-bouteille rowing-poulie rowing-elastique',
  poussee: 'pompes pompes-inclinees pompes-pieds presse-pectoraux developpe-incline presse-convergente developpe-sol developpe-halteres',
  'poussee-triceps': 'pompes-serrees dips', 'poussee-verticale': 'developpe-epaules developpe-bouteilles', elevation: 'elevations-bouteilles elevations-halteres',
  ecarte: 'ecarte-halteres', 'arriere-epaules': 'oiseau pec-deck-inverse face-pull', 'mobilite-epaules': 'wall-slides',
  tronc: 'dead-bug dead-bug-jambes bird-dog', 'gainage-lateral': 'gainage-lateral gainage-genoux', 'anti-rotation': 'pallof',
  squat: 'goblet-squat squat-chaise presse-cuisses', fente: 'fentes-statiques fentes-appui split-squat-assiste fentes-arriere',
  'extension-genou': 'leg-extension', mollets: 'mollets mollets-assis mollets-machine', charniere: 'charniere roumain roumain-salle souleve-kettlebell',
  'flexion-genou': 'leg-curl pont-avance', fessiers: 'pont-fessier hip-thrust', curl: 'curl-halteres curl-bouteilles curl-marteau curl-poulie',
  triceps: 'extension-triceps extension-poulie', cardio: 'marche velo-doux velo-salle tapis-marche tapis-maison rameur-doux elliptique-doux corde-a-sauter',
  cheville: 'cheville', hanches: 'hanches', 'chat-vache': 'chat-vache', 'etirement-pecs': 'etirement-pecs',
};
export const PATTERN: Record<string, string> = Object.fromEntries(Object.entries(PATTERNS).flatMap(([p, ids]) => ids.split(' ').map((id) => [id, p])));
