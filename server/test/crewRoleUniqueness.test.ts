import { describe, expect, it } from 'vitest';
import { createMigratedSqliteDatabase } from './support/inMemorySqlDatabase';

/**
 * L'equipaggio di chi scrive dal sito si riconosce solo dall'ID del ruolo Discord collegato nella scheda:
 * lo stesso ID non può stare su due equipaggi, e lo garantisce il database stesso (indice unico), oltre al server.
 */
describe('ruolo Discord unico per equipaggio, nel database', () => {
  const ROLE = '1571641908688588963';
  const insertCrew = (database: ReturnType<typeof createMigratedSqliteDatabase>, id: number, roleId: string | null) =>
    database
      .prepare('INSERT INTO crews (id, name, name_key, number, created_by_discord_id, discord_role_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, `Equipaggio ${id}`, `equipaggio ${id}`, id, 'discord-42', roleId);

  it('rifiuta un secondo equipaggio con lo stesso ID del ruolo', () => {
    const database = createMigratedSqliteDatabase();
    insertCrew(database, 1, ROLE);
    expect(() => insertCrew(database, 2, ROLE)).toThrow(/UNIQUE/);
    // Anche spostando il ruolo con una modifica.
    insertCrew(database, 3, null);
    expect(() => database.prepare('UPDATE crews SET discord_role_id = ? WHERE id = 3').run(ROLE)).toThrow(/UNIQUE/);
  });

  it('accetta più equipaggi senza ruolo collegato', () => {
    const database = createMigratedSqliteDatabase();
    insertCrew(database, 1, null);
    insertCrew(database, 2, null);
    expect(database.prepare('SELECT COUNT(*) AS crews FROM crews WHERE discord_role_id IS NULL').get()).toEqual({ crews: 2 });
  });
});
