import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Catalogo delle rotte del server, usato dai test di caratterizzazione (matrice dei ruoli e rotte del Worker).
 * Descrive il comportamento ATTUALE: chi può chiamare ogni rotta. Una rotta nuova in app.ts che non compare qui
 * (né nella tabella dei ruoli né tra le rotte pubbliche) fa fallire accessMatrix.test.ts.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
export const HTTP_METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];

/**
 * Chi può chiamare una rotta protetta:
 * - organization, raceControl, stewards: ruolo Discord richiesto dall'app (withAccess);
 * - any: uno qualsiasi dei tre ruoli dell'app;
 * - site: chi è entrato nel sito con Discord ed è nel server della lega (authorizeSiteMember o profilo del sito).
 */
export type RouteAccess = 'organization' | 'raceControl' | 'stewards' | 'any' | 'site';

export interface ProtectedRoute {
  readonly method: HttpMethod;
  readonly path: string;
  readonly access: RouteAccess;
}

export interface PublicRoute {
  readonly method: HttpMethod;
  readonly path: string;
}

/** Negli indirizzi con un id si usa sempre 1 (nei dati di prova esistono gara, equipaggio e campionato 1). */
export const PROTECTED_ROUTES: readonly ProtectedRoute[] = [
  // Equipaggi
  { method: 'GET', path: '/crews', access: 'any' },
  { method: 'POST', path: '/crews', access: 'organization' },
  { method: 'DELETE', path: '/crews', access: 'organization' },
  { method: 'GET', path: '/crews/1', access: 'any' },
  { method: 'PUT', path: '/crews/1', access: 'organization' },
  { method: 'GET', path: '/crews/discord-roles', access: 'organization' },
  // Gare
  { method: 'GET', path: '/races', access: 'any' },
  { method: 'POST', path: '/races', access: 'organization' },
  { method: 'DELETE', path: '/races', access: 'organization' },
  { method: 'GET', path: '/races/1', access: 'any' },
  { method: 'PUT', path: '/races/1', access: 'organization' },
  { method: 'PUT', path: '/races/1/driver-swaps', access: 'stewards' },
  { method: 'GET', path: '/races/1/weather', access: 'any' },
  { method: 'PUT', path: '/races/1/weather', access: 'raceControl' },
  // Penalità e reprimende
  { method: 'GET', path: '/races/1/penalties', access: 'organization' },
  { method: 'POST', path: '/races/1/penalties', access: 'organization' },
  { method: 'DELETE', path: '/races/1/penalties', access: 'organization' },
  { method: 'GET', path: '/races/1/penalties/1', access: 'organization' },
  { method: 'PUT', path: '/races/1/penalties/1', access: 'organization' },
  { method: 'GET', path: '/races/1/reprimands', access: 'organization' },
  // Campionati
  { method: 'GET', path: '/championships', access: 'any' },
  { method: 'POST', path: '/championships', access: 'organization' },
  { method: 'DELETE', path: '/championships', access: 'organization' },
  { method: 'GET', path: '/championships/1', access: 'any' },
  { method: 'PUT', path: '/championships/1', access: 'organization' },
  // Tracciati e vetture
  { method: 'GET', path: '/tracks', access: 'any' },
  { method: 'POST', path: '/tracks/refresh', access: 'organization' },
  { method: 'GET', path: '/cars', access: 'any' },
  { method: 'POST', path: '/cars/refresh', access: 'organization' },
  // Ticket di disconnessione (app)
  { method: 'GET', path: '/disconnection-tickets', access: 'raceControl' },
  { method: 'POST', path: '/disconnection-tickets/1/result', access: 'raceControl' },
  { method: 'GET', path: '/disconnection-tickets/availability', access: 'raceControl' },
  { method: 'PUT', path: '/disconnection-tickets/availability', access: 'raceControl' },
  // Proteste (app)
  { method: 'GET', path: '/protests', access: 'stewards' },
  { method: 'GET', path: '/protests/1', access: 'stewards' },
  { method: 'GET', path: '/protests/1/video', access: 'stewards' },
  { method: 'PUT', path: '/protests/1/review', access: 'stewards' },
  // Sito: accesso con Discord
  { method: 'GET', path: '/public/discord/me', access: 'site' },
  // Sito: ticket di disconnessione
  { method: 'GET', path: '/public/disconnection-tickets/crew', access: 'site' },
  { method: 'GET', path: '/public/disconnection-tickets/mine', access: 'site' },
  { method: 'POST', path: '/public/disconnection-tickets', access: 'site' },
  { method: 'GET', path: '/public/disconnection-tickets/1', access: 'site' },
  // Sito: proteste
  { method: 'GET', path: '/public/protests/form', access: 'site' },
  { method: 'GET', path: '/public/protests/mine', access: 'site' },
  { method: 'POST', path: '/public/protests', access: 'site' },
  { method: 'GET', path: '/public/protests/1', access: 'site' },
  { method: 'GET', path: '/public/protests/1/video', access: 'site' },
  { method: 'PUT', path: '/public/protests/1/video', access: 'site' },
  { method: 'PUT', path: '/public/protests/1/youtube', access: 'site' },
];

/** Rotte che rispondono senza alcun accesso. Ogni voce è una scelta: aggiungerne una va deciso, non fatto di passaggio. */
export const PUBLIC_ROUTES: readonly PublicRoute[] = [
  { method: 'GET', path: '/health' },
  { method: 'GET', path: '/public/races' },
  { method: 'GET', path: '/public/races/1' },
  { method: 'GET', path: '/public/races/1/report.pdf' },
  { method: 'GET', path: '/public/disconnection-tickets/availability' },
  // Inizio, rinnovo e fine dell'accesso al sito: il token arriva nel corpo (codice o token di rinnovo), non nell'intestazione.
  { method: 'POST', path: '/public/discord/session' },
  { method: 'POST', path: '/public/discord/refresh' },
  { method: 'POST', path: '/public/discord/sign-out' },
];

export const routeKey = (route: { readonly method: string; readonly path: string }) => `${route.method} ${route.path}`;

export const appTextOf = () => readFileSync(join(import.meta.dirname, '../../src/app.ts'), 'utf8');

/** Nomi delle risorse di app.ts (blocco `const resources`): crews, races, … */
export function resourceNamesIn(appText: string): string[] {
  const resourcesBlock = /const resources: Record<string, ResourceRoutes> = \{([\s\S]*?)\n {2}\};/.exec(appText)?.[1];
  if (resourcesBlock === undefined) throw new Error('Blocco "const resources" non trovato in app.ts: aggiornare routeCatalog.ts');
  return [...resourcesBlock.matchAll(/^ {4}(\w+): \{$/gm)].map((match) => match[1] ?? '');
}

/** Percorsi scritti per intero in app.ts, es. '/health', '/public/discord/session'. */
export const literalPathsIn = (appText: string) => [...new Set([...appText.matchAll(/'(\/[a-z][a-z0-9/.-]*)'/g)].map((match) => match[1] ?? ''))];

/** Sorgenti delle espressioni regolari dei percorsi in app.ts (`const …_PATTERN = /…/;`). */
export function pathPatternsIn(appText: string): string[] {
  return [...appText.matchAll(/^const \w+_PATTERN = \/(.+)\/;$/gm)].map((match) => match[1] ?? '');
}

/**
 * Tutti i percorsi che un'espressione regolare di app.ts accetta, con 1 al posto di ogni id e i nomi delle risorse
 * al posto di [a-z]+. Conosce solo i costrutti usati oggi in app.ts: con uno nuovo si ferma, così il controllo di
 * completezza non diventa mai silenziosamente parziale.
 */
export function expandPathPattern(source: string, resourceNames: readonly string[]): string[] {
  let position = 0;
  const unsupported = () => new Error(`Costrutto non gestito in /${source}/ alla posizione ${position}: aggiornare expandPathPattern in routeCatalog.ts`);
  const cross = (left: readonly string[], right: readonly string[]) => left.flatMap((prefix) => right.map((suffix) => prefix + suffix));
  const consume = (text: string) => {
    if (!source.startsWith(text, position)) throw unsupported();
    position += text.length;
  };

  function parseAtom(): string[] {
    const character = source[position];
    if (character === '^' || character === '$') {
      position += 1;
      return [''];
    }
    if (character === '\\') {
      if (source.startsWith('\\d{1,9}', position)) {
        position += '\\d{1,9}'.length;
        return ['1'];
      }
      const escaped = source[position + 1] ?? '';
      if (!['/', '.', '-'].includes(escaped)) throw unsupported();
      position += 2;
      return [escaped];
    }
    if (character === '[') {
      consume('[a-z]+');
      return [...resourceNames];
    }
    if (character === '(') {
      position += 1;
      if (source.startsWith('?:', position)) position += 2;
      const options = parseAlternatives();
      consume(')');
      return options;
    }
    if (character !== undefined && /[a-z0-9_-]/.test(character)) {
      position += 1;
      return [character];
    }
    throw unsupported();
  }

  function parseSequence(): string[] {
    let results = [''];
    while (position < source.length && source[position] !== '|' && source[position] !== ')') {
      const options = parseAtom();
      const next = source[position];
      if (next === '?') {
        position += 1;
        results = cross(results, [...options, '']);
      } else if (next === '+' || next === '*' || next === '{') {
        throw unsupported();
      } else {
        results = cross(results, options);
      }
    }
    return results;
  }

  function parseAlternatives(): string[] {
    const options = parseSequence();
    while (source[position] === '|') {
      position += 1;
      options.push(...parseSequence());
    }
    return options;
  }

  const paths = parseAlternatives();
  if (position !== source.length) throw unsupported();
  return [...new Set(paths)];
}

/** Ogni percorso che app.ts potrebbe servire: percorsi scritti per intero + quelli delle espressioni regolari. */
export function candidatePathsIn(appText: string): string[] {
  const resourceNames = resourceNamesIn(appText);
  const fromPatterns = pathPatternsIn(appText).flatMap((pattern) => expandPathPattern(pattern, resourceNames));
  return [...new Set([...literalPathsIn(appText), ...fromPatterns])].sort();
}
