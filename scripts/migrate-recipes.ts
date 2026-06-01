/* eslint-disable no-console */
import { sqlite } from '@/db/client';

function hasColumn(table: string, col: string): boolean {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some(r => r.name === col);
}

function main(): void {
  if (!hasColumn('base_list_items', 'unit')) {
    console.log('[migrate-recipes] adding base_list_items.unit');
    sqlite.exec('ALTER TABLE base_list_items ADD COLUMN unit text;');
  }
  if (!hasColumn('shopping_items', 'unit')) {
    console.log('[migrate-recipes] adding shopping_items.unit');
    sqlite.exec('ALTER TABLE shopping_items ADD COLUMN unit text;');
  }

  console.log('[migrate-recipes] creating recipes/recipe_ingredients (if not exist)');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS recipes (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      servings integer NOT NULL DEFAULT 1,
      instructions text NOT NULL,
      notes text,
      created_at integer NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id text PRIMARY KEY NOT NULL,
      recipe_id text NOT NULL REFERENCES recipes(id),
      base_list_item_id text NOT NULL REFERENCES base_list_items(id),
      qty real NOT NULL,
      unit text NOT NULL,
      created_at integer NOT NULL
    );
  `);

  console.log('[migrate-recipes] done.');
}

main();
