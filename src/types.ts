import type { Exercise } from './data/exercises';
import type { ISODate } from './core/date';

export type Slot = 'breakfast' | 'lunch' | 'dinner';
export type RecipeSlot = Slot | 'snack';
export const SLOTS: Slot[] = ['breakfast', 'lunch', 'dinner'];
export const SLOT_LABEL: Record<RecipeSlot, string> = { breakfast: 'Déjeuner', lunch: 'Dîner', dinner: 'Souper', snack: 'Collation' };

export interface Food {
  id: string; name: string; unit: 'g' | 'ml' | 'piece'; aisle: string; family: string | null;
  kcal: number; p: number; c: number; f: number; fib: number | null;
  source: 'ciqual' | 'a-verifier' | 'etiquette';
  /** Ajouté après coup : proposé seulement si le profil l'accepte. */
  extra?: boolean;
  /** Allergènes et régimes : gluten, lait, oeuf, poisson, crustaces, soja, arachide, coque, porc, viande. */
  tags?: string[];
  ciqual?: string; ciqualName?: string; gramsPerUnit?: number;
}
export type Role = 'protein' | 'carb' | 'fat' | 'veg' | 'fixed' | 'sauce';
export interface Item { food: string; qty: number; role: Role }
export type SauceId = 'none' | 'mayo' | 'fromage' | 'creme';
export interface Recipe {
  id: string; name: string; slot: RecipeSlot; protein: string; prep: number; cook: number;
  items: Item[]; sauce: SauceId; steps: string[]; economic: string; quick: string; airfryer?: string;
}
export interface Totals { kcal: number; p: number; c: number; f: number; fib: number; fibPartial: boolean }
export interface SnapshotItem extends Totals { name: string; qty: number; unit: Food['unit'] }
export type MealStatus = 'planned' | 'eaten' | 'skipped';
export interface Meal {
  uid: string; recipeId: string | null; name: string; items: Item[]; sauce: SauceId;
  locked: boolean; status: MealStatus;
  /** Figé au moment de la consommation : ne change plus jamais. */
  snapshot?: { items: SnapshotItem[]; totals: Totals };
  /** Aliment hors programme saisi à la main. */
  manual?: { quantity: string; kcal: number; p: number; c: number | null; f: number | null; estimated: boolean; fib?: number | null;
    /** Détail d'un repas décrit au coach : valeurs pour 100 g issues d'une base, corrigeables. */
    items?: LoggedItem[] };
  /** Repas prévu que celui-ci a remplacé : rendu si l'enregistrement est annulé. */
  replaced?: Meal;
}
export interface DayLog {
  weight?: number; waist?: number; chest?: number; arm?: number; thigh?: number; hips?: number;
  sleep?: number; energy?: number; hunger?: number; stress?: number; soreness?: number; steps?: number; note?: string;
}
export interface Day {
  date: ISODate;
  meals: Partial<Record<Slot, Meal>>;
  extras: Meal[];
  water: number;
  log: DayLog;
  location?: Location;
  /** Lieu choisi exprès pour UNE séance ce jour-là : il ne vaut pas pour une autre. */
  place?: { code: SessionCode; location: Location } | null; // null : retour à l'original, transmis aux autres appareils
  /** Variantes choisies avec « Changer », par position dans la séance. */
  swaps?: Record<string, string>;
  trainingSkipped?: boolean;
  /** Séance adaptée à la forme et au temps du jour. */
  adjust?: Adjust | null;
}
export interface Adjust { code?: SessionCode; items?: SessionItem[]; minutes?: number; fatigue?: number; exercises?: { slot: number; exercise: string; sets: number; reps: string }[] }
export type Location = 'home' | 'gym';
/** Modèle fourni (A à D, E1 à E3) ou identifiant d'une séance enregistrée par la personne. */
export type SessionCode = string;
export interface SessionItem { exercise: string; sets: number; reps: string; rest?: number; load?: string }
export interface SavedSession { id: string; name: string; location: Location; items: SessionItem[]; createdAt: string; source: 'ia' | 'manuel' }
/** Ce que le coach a retenu ; consultable, modifiable et effaçable. */
export interface Memo { id: string; text: string; date: ISODate }
export interface LoggedItem { name: string; grams: number; kcal: number; p: number; c: number; f: number; fib: number | null; source: string; approx: boolean }
export type ExceptionType = 'exam' | 'vacation' | 'work' | 'busy' | 'rest' | 'unavailable' | 'recovery' | 'session';
export interface CalendarException {
  id: string; date: ISODate; type: ExceptionType; session?: SessionCode | null; optional?: boolean; note?: string;
}
export interface Move { id: string; from: ISODate; to: ISODate; code: SessionCode }
export type Goal = 'seche' | 'maintien' | 'masse' | 'recomposition' | 'force' | 'endurance' | 'mobilite';
export interface Cycle { id: string; name: string; start: ISODate; days: number; goal: Goal }
export type Store = 'colruyt' | 'lidl' | 'aldi';
export interface Price {
  id: string; food: string; store: Store; product: string; brand?: string;
  /** Contenu d'un conditionnement, dans l'unité de l'aliment (g, ml ou pièces). */
  packQty: number; price: number; url?: string; checkedAt: ISODate | null;
  promo?: string; validFrom?: ISODate; validTo?: ISODate; origin: 'verifie' | 'manuel';
}
export type GoalKind = 'seche-progressive' | 'seche-moderee' | 'seche-agressive' | 'masse-progressive' | 'lean-bulk' | 'recomposition' | 'maintien' | 'force' | 'endurance' | 'performance' | 'personnalise';
export type Sex = 'femme' | 'homme' | 'nc';
export type Activity = 'faible' | 'moyenne' | 'elevee';
export interface GoalInputs {
  kind: GoalKind; secondary?: GoalKind[]; start: string; end?: string;
  age: number; sex: Sex; height: number; weight: number; targetWeight?: number;
  /** % du poids par semaine ; absent : déduit de la durée. */
  pace?: number;
  activity: Activity; steps?: number; sessions: number; minutes: number;
  /** Les séances sont déjà dans les pas ou l'activité : elles ne sont pas ajoutées une seconde fois. */
  trainingIncluded?: boolean;
  constraints: Constraint[]; priorities?: string;
}
export interface GoalPlan {
  inputs: GoalInputs; start: string; kind: GoalKind; requested: GoalKind; adjusted: boolean; notes: string[];
  bmr: number; tdee: number; training: number;
  kcal: number; protein: number; proteinMin: number; proteinMax: number; carbs: number; fat: number; fibre: number; waterMl: number;
  pace: number; weeklyKg: number; end: string | null; targetWeight: number | null; expectedWeight: number | null;
  direction: 'cut' | 'gain' | 'hold';
}
/** Ancien objectif conservé. `kind` nul : repères saisis avant le moteur d'objectifs. */
export interface PastGoal { kind: GoalKind | null; start: string | null; until: string; kcal: number; proteinMin: number; carbs: number; fat: number }

/** Réaction à un plat : « never » est rangé dans refusedRecipes. */
/** Préférences d'un moment de la journée : jamais ces aliments, acceptés malgré la règle par défaut, ou « seulement » ceux-ci. */
export interface MomentPref { avoid: string[]; allow: string[]; only: string[] }
/** Produit ou aliment personnel : valeurs pour 100 g ou 100 ml recopiées d'une étiquette ou d'Open Food Facts. */
export interface Product { id: string; name: string; brand?: string; kcal: number; p: number; c: number; f: number; fib: number | null; portion: number; unit: 'g' | 'ml'; source: string; barcode?: string }
export type Taste = 'like' | 'dislike' | 'redo';
export type Appliance = 'plaques' | 'four' | 'airfryer' | 'micro-ondes';

export interface Settings {
  theme: 'dark' | 'light';
  targets: { breakfast: [number, number]; lunch: [number, number]; dinner: [number, number] };
  daily: { kcal: number; proteinMin: number; proteinMax: number; carbs: number; fat: number; waterMl: number; fibre?: number };
  excludedTerms: string[]; excludedFoods: string[];
  /** Restrictions médicales, distinctes des préférences ci-dessus : jamais levées par une demande. */
  medicalTerms: string[]; medicalFoods: string[];
  /** Exclusions et préférences pour lesquelles les menus à venir ont déjà été revus. */
  menusChecked?: string;
  useWhey: boolean;
  potatoMax: number;
  favorites: string[];
  foodOverrides: Record<string, Partial<Food>>;
  equipment: string[];
  defaultLocation: Location;
  exceptions: CalendarException[];
  moves: Move[];
  /** « libre » : aucune séance imposée par le jour ; « semaine » : modèle hebdomadaire modifiable. */
  planning: 'libre' | 'semaine';
  week: (SessionCode | null)[];
  /** Choix fait à la main pour un jour (séance ajoutée, remplacée, ou null = annulée). Prime sur tout. */
  overrides: Record<ISODate, SessionCode | null>;
  /** Charges personnelles affichées à la place des libellés génériques. */
  loads: Record<string, string>;
  medicalNote: string;
  cycles: Cycle[];
  stepRanges: { from: ISODate; to: ISODate; steps: number | null }[];
  stepsAfter: number | null;
  weighFrequency: 'monthly' | 'biweekly' | 'custom' | 'off';
  weighEveryDays: number;
  firstReview: ISODate | null;
  customPrices: Price[];
  pantry: Record<string, number>;
  checked: Record<string, number>;
  shoppingExtras: { food: string; qty: number }[];
  budgetWeek: number | null; budgetMonth: number | null;
  analysis: string;
  reviewedMonths: string[];
  medicalAck: boolean;
  lastExport: ISODate | null;
  /** Réponses au questionnaire (null pour un profil importé ou existant). */
  profile: Profile | null;
  /** Exercices écartés à cause d'une contrainte physique. */
  avoid: string[];
  /** Variante préférée par position, ex. « A:home:0 ». */
  preferred: Record<string, string>;
  coachHistory: { role: 'user' | 'assistant'; text: string }[];
  /** Retours personnels : ils orientent les propositions et les menus. */
  likedExercises: string[]; refusedExercises: string[]; refusedRecipes: string[];
  /** Proposer aussi les aliments et recettes ajoutés au catalogue d'origine. */
  extendedFoods: boolean;
  sessions: SavedSession[];
  memory: Memo[];
  /** Recettes créées par le coach à partir des aliments du catalogue. */
  recipes: Recipe[]; library: Exercise[];
  /** Objectif en cours, calculé par le moteur, et objectifs précédents. */
  goalPlan: GoalPlan | null; goalHistory: PastGoal[];
  /** PULSE Chef : réactions, plats déjà proposés, conversation séparée de celle du coach. */
  tastes: Record<string, Taste>; chefSeen: string[];
  chefHistory: { role: 'user' | 'assistant'; text: string }[];
  appliances: Appliance[];
  /** Date limite des aliments à utiliser en priorité (stock dans `pantry`). */
  pantryExpiry: Record<string, ISODate>;
  /** Aliments ajoutés depuis la table CIQUAL. */
  myFoods: Food[];
  moments: Partial<Record<RecipeSlot, MomentPref>>;
  /** Nouveaux aliments validés un par un. */
  acceptedFoods: string[];
  products: Product[];
}
export type Constraint = 'genoux' | 'epaules' | 'dos' | 'poignets' | 'coeur' | 'grossesse' | 'alimentaire';
export interface Profile {
  age: number; sex: 'femme' | 'homme' | 'nc'; height: number; weight: number; goal: Goal;
  level: 'debutant' | 'intermediaire' | 'avance'; experience: string;
  trainingDays: number[]; minutes: number; activity: 'faible' | 'moyenne' | 'elevee';
  budgetWeek: number | null; constraints: Constraint[]; medical: string;
  customGoal: string; place: 'home' | 'gym' | 'both'; difficulty: 'douce' | 'normale' | 'soutenue';
  likedFoods: string[]; allergies: string[]; diet: 'tout' | 'sans-porc' | 'vegetarien' | 'vegetalien';
  cookMinutes: number; habits: string;
}
export interface SetLog { reps: number | null; load: number | null; done: boolean }
export interface ExerciseLog { exerciseId: string; slot: number; sets: SetLog[] }
export interface Workout {
  id: string; date: ISODate; code: SessionCode; location: Location;
  exercises: ExerciseLog[];
  startedAt: number; endedAt?: number; pausedMs: number; pausedAt: number | null;
  index: number; restUntil: number | null;
  rpe?: number; comment?: string; durationSec?: number;
  /** Nom au moment de la séance : reste lisible si la séance est renommée ou supprimée. */
  name?: string;
  /** Séance commune PULSE Together. */
  shared?: string;
}
export interface Photo { id: string; date: ISODate; view: string; type: string; bytes: ArrayBuffer }
export interface AppData { settings: Settings; days: Record<ISODate, Day>; workouts: Workout[]; active: Workout | null }
