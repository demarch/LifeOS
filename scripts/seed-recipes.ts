/* eslint-disable no-console */
import { seedRecipes } from '@/lib/recipes';

const res = seedRecipes();
console.log(`[seed-recipes] recipes inserted=${res.recipes} baseItems inserted=${res.baseItems}`);
