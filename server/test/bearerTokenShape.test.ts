import { describe, expect, it } from 'vitest';
import { isPlausibleBearerToken } from '../src/auth/bearerTokenShape';

describe('forma del token Bearer', () => {
  it.each([
    ['token tipo Discord di 30 caratteri', 'MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMj'],
    ['token finto dei test del sito', 'site-member'],
    ['token finto scaduto', 'scaduto'],
    ['tutti i simboli ammessi', 'a.b_c-d~e+f/g=h'],
    ['un solo carattere', 'x'],
    ['200 caratteri', 'a'.repeat(200)],
  ])('accetta: %s', (_description, token) => {
    expect(isPlausibleBearerToken(token)).toBe(true);
  });

  it.each([
    ['vuoto', ''],
    ['201 caratteri', 'a'.repeat(201)],
    ['spazio in mezzo', 'abc def'],
    ['spazio in fondo', 'abc '],
    ['punto esclamativo', '!!!'],
    ['carattere non ASCII', 'tokèn'],
    ['emoji', 'token🏁'],
    ['virgolette', 'abc"def'],
  ])('rifiuta: %s', (_description, token) => {
    expect(isPlausibleBearerToken(token)).toBe(false);
  });
});
