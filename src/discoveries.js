/**
 * Everything the player has been to and found, kept between visits.
 *
 * One record per place, in the browser's own database because each carries
 * pictures. Without one, as in a private window, it lasts until the page closes.
 */

const DATABASE = 'cosminova-log';
const STORE = 'places';

/** What the player calls a place, by key: shown everywhere in place of its own name. */
export const givenNames = new Map();

export class Discoveries {
  constructor() {
    this.places = new Map();
    this.changed = () => {};
    this.db = null;
    this.ready = this._open().catch((error) => console.warn('The log will not be kept after this visit:', error));
  }

  async _open() {
    const ask = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    if (!globalThis.indexedDB) throw new Error('no database here');
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'key' });
    this.db = await ask(opening);
    for (const place of await ask(this.db.transaction(STORE).objectStore(STORE).getAll())) {
      const now = this.places.get(place.key);
      this.places.set(place.key, now ? { ...place, ...now, finds: { ...place.finds, ...now.finds } } : place);
      if (place.given) givenNames.set(place.key, place.given);
    }
    this.changed();
  }

  get(key) { return this.places.get(key); }

  /** Newest first. */
  list() { return [...this.places.values()].sort((a, b) => b.at - a.at); }

  save(place) {
    this.places.set(place.key, place);
    if (place.given) givenNames.set(place.key, place.given);
    else givenNames.delete(place.key);
    if (this.db) {
      const doing = this.db.transaction(STORE, 'readwrite');
      doing.objectStore(STORE).put(place);
      doing.onerror = () => console.warn('A place could not be saved to the log:', doing.error);
    }
    this.changed(place);
    return place;
  }

  update(key, change) {
    const place = this.places.get(key);
    return place ? this.save({ ...place, ...change }) : null;
  }

  totals() {
    let species = 0, sights = 0, first = 0;
    for (const place of this.places.values()) {
      if (place.invented) first++;
      for (const find of Object.values(place.finds ?? {})) if (find.sort === 'life') species++; else sights++;
    }
    return { places: this.places.size, first, species, sights };
  }
}
