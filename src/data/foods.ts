import raw from './foods.json';
import type { Food } from '../types';
export const BASE_FOODS = raw as unknown as Food[];
export const FOOD_IDS = new Set(BASE_FOODS.map((f) => f.id));
export function foodTable(overrides: Record<string, Partial<Food>> = {}, added: Food[] = []): Record<string, Food> {
  return Object.fromEntries([...BASE_FOODS, ...added].map((f) => [f.id, { ...f, ...overrides[f.id], id: f.id, unit: f.unit }]));
}
