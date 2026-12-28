import { Vector3 } from 'three';
import { dialog, panel, segmented } from './components.js';
import { css, el, show, text } from './dom.js';

/**
 * What exploring looks like: the sweep over a world being scanned, the marks
 * over what it found, the list of them, the card for a thing scanned on foot,
 * and the log.
 */

const day = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SORTS = { life: 'Living things', formation: 'Landmarks', place: 'Places' };
const GROUP = { life: 'Life', formation: 'Landmark', place: 'Place' };
const CARD_MS = 9000;

function distance(km) {
  if (km < 1) return `${Math.max(Math.round((km * 1000) / 10) * 10, 10)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km).toLocaleString()} km`;
}

export function createDiscoveryUI({ ui, explore, app }) {
  const { log } = explore;
  const layer = el('div', { class: 'finds-layer' });
  document.body.append(layer);

  // ------------------------------------------------------------ the sweep

  const disc = el('div', { class: 'scan-disc', hidden: true }, [el('div', { class: 'scan-line' })]);
  layer.append(disc);
  let sweeping = null;

  function sweep(key, ms) {
    sweeping = key;
    show(disc, Boolean(key));
    if (!key) return;
    disc.style.setProperty('--sweep', `${ms}ms`);
    disc.classList.remove('is-on');
    void disc.offsetWidth;
    disc.classList.add('is-on');
  }

  // ------------------------------------------------------------- the marks

  let marks = [], open = null;

  const nameOf = (site, found) => (site.sort !== 'life' || found[site.id] ? site.name : `Unknown ${site.species.group === 'Animal' ? 'animal' : site.species.group === 'Plant' ? 'plant' : 'microbes'}`);

  function setMarks(at, world, state) {
    for (const m of marks) m.node.remove();
    marks = at ? world.sites.map((site) => {
      const node = el('button', { type: 'button', class: `find-mark is-${site.sort}${state.found[site.id] ? ' is-found' : ''}`, title: `Land by ${nameOf(site, state.found)}`, onClick: () => explore.landBy(at.key, site) }, [el('i'), el('span', { text: nameOf(site, state.found) })]);
      layer.append(node);
      return { site, node };
    }) : [];
  }

  const p = new Vector3(), eye = new Vector3();

  /** Keeps the marks over their places, and hides the ones round the back. */
  function placeMarks(at, walking) {
    const { camera } = app, w = window.innerWidth, h = window.innerHeight;
    const u = at.planet.material.uniforms, axes = u.uAxisScale.value, R = at.surface.radius;
    eye.copy(u.uCameraLocal.value);
    const far = eye.length(), taken = [];
    for (const { site, node } of marks) {
      p.copy(site.dir).multiplyScalar(R).multiply(axes);
      const km = p.distanceTo(eye), over = p.dot(eye) / (p.length() * far) > R / far + 0.02;
      const near = walking && km < 40;
      p.sub(eye).applyQuaternion(at.surface.orientation).applyQuaternion(app.cameraTurn()).applyMatrix4(camera.projectionMatrix);
      const seen = (walking ? near && km > 0.03 : over) && p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05;
      show(node, seen);
      if (!seen) continue;
      const x = (p.x * 0.5 + 0.5) * w, y = (0.5 - p.y * 0.5) * h;
      node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      // Names only where they do not run over one another; the dot always shows.
      const clear = taken.every(([tx, ty]) => Math.abs(tx - x) > 128 || Math.abs(ty - y) > 19);
      css(node, 'is-bare', !clear);
      if (clear) taken.push([x, y]);
      if (walking) text(node.lastChild, `${nameOf(site, open?.state.found ?? {})} \u00b7 ${distance(km)}`);
    }
  }

  // -------------------------------------------------------------- the list

  const listBody = el('div', { class: 'finds' });
  ui.addPanel('finds', panel({ id: 'finds', title: 'Scan', body: [listBody], actions: [el('button', { type: 'button', class: 'btn is-icon is-quiet', text: '\u00d7', 'aria-label': 'Close', onClick: () => explore.close() })] }));

  function results(at, world, state) {
    if (!at) {
      open = null;
      setMarks(null);
      ui.togglePanel('finds', false);
      return;
    }
    const fresh = open?.at.key !== at.key;
    open = { at, world, state };
    setMarks(at, world, state);
    const row = (site) => {
      const found = state.found[site.id];
      return el('button', { type: 'button', class: `find-row is-${site.sort}${found ? ' is-found' : ''}`, onClick: () => explore.landBy(at.key, site), title: 'Land here' }, [
        found?.pic ? el('img', { src: found.pic, alt: '' }) : el('i'),
        el('span', { class: 'find-name', text: nameOf(site, state.found) }),
        el('span', { class: 'find-go', text: found ? 'Scanned' : 'Land' }),
      ]);
    };
    const body = [];
    const { life, lifeFound } = state;
    body.push(el('p', { class: 'finds-sum' }, [
      el('strong', { text: at.name }),
      el('span', { text: [life ? `${lifeFound} of ${life} species scanned` : at.real ? '' : 'No life found', state.sights ? `${state.sightsFound} of ${state.sights} places visited` : ''].filter(Boolean).join(' \u00b7 ') }),
    ]));
    if (!world.sites.length) body.push(el('p', { class: 'obj-empty', text: world.seaKm !== null ? 'Nothing but open water. If anything lives here, it is under the surface.' : 'Bare ground, with nothing standing out. Walk around and you may still come across something.' }));
    for (const [sort, title] of Object.entries(SORTS)) {
      const mine = world.sites.filter((s) => s.sort === sort);
      if (mine.length) body.push(el('div', { class: 'section-title', text: title }), ...mine.map(row));
    }
    if (world.sites.length) body.push(el('p', { class: 'finds-tip', text: `Pick one to land beside it. On foot, point at it and press ${app.touch ? 'Scan' : 'T'}.` }));
    listBody.replaceChildren(...body);
    if (fresh) ui.togglePanel('finds', true);
  }

  // ----------------------------------------------- the card and the hint

  const card = el('div', { class: 'find-card', hidden: true, role: 'status' });
  document.body.append(card);
  let cardTimer = 0, cardFor = null;

  function showCard(children, ms = CARD_MS) {
    card.replaceChildren(...children);
    show(card, true);
    card.classList.remove('is-in');
    void card.offsetWidth;
    card.classList.add('is-in');
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => show(card, false), ms);
  }

  function foundCard(at, site, state, fresh) {
    cardFor = `${at.key}|${site.id}`;
    const count = site.sort === 'life' ? `${state.lifeFound} of ${state.life} species here` : `${state.sightsFound} of ${state.sights} places here`;
    const has = site.sort === 'life' ? state.life : state.sights && explore.worldOf(at).sites.some((s) => s.id === site.id);
    showCard([
      el('div', { class: 'find-pic' }),
      el('div', { class: 'find-about' }, [
        el('span', { class: 'find-kind', text: `${fresh ? 'New: ' : ''}${site.species?.group ?? GROUP[site.sort]}` }),
        el('strong', { text: site.name }),
        el('p', { text: site.text }),
        has ? el('span', { class: 'find-count', text: count }) : null,
      ]),
    ]);
    pictured(at.key, site);
  }

  function pictured(key, site) {
    const pic = log.get(key)?.finds?.[site.id]?.pic, box = card.querySelector('.find-pic');
    if (cardFor === `${key}|${site.id}` && box && pic) box.style.backgroundImage = `url(${pic})`;
    if (open?.at.key === key) results(open.at, open.world, explore.progress(key));
  }

  const hint = el('button', { type: 'button', class: 'find-hint', hidden: true, onClick: () => explore.scan() });
  const dot = el('div', { class: 'aim-dot', hidden: true });
  document.body.append(hint, dot);

  function frame({ at, walking, aimed, known }) {
    const shown = ui.isImmersive?.() !== true;
    show(layer, shown);
    if (sweeping) {
      const place = app.placeOf(sweeping);
      if (place) {
        disc.style.transform = `translate(${place.x}px, ${place.y}px)`;
        disc.style.setProperty('--r', `${place.radiusPx}px`);
      }
    }
    if (at && marks.length && shown) placeMarks(at, walking);
    else for (const m of marks) show(m.node, false);
    show(dot, walking && shown);
    show(hint, Boolean(walking && aimed && shown));
    if (aimed) {
      css(dot, 'is-on', true);
      const name = known || aimed.site.sort !== 'life' ? aimed.site.name : `Unknown ${aimed.site.species.group === 'Animal' ? 'animal' : aimed.site.species.group === 'Plant' ? 'plant' : 'microbes'}`;
      const said = known ? name : `${app.touch ? 'Scan' : 'T  Scan'}: ${name}`;
      text(hint, said);
      css(hint, 'is-known', known);
    } else css(dot, 'is-on', false);
  }

  // --------------------------------------------------------------- the log

  const totals = el('p', { class: 'log-sum' }), grid = el('div', { class: 'log-grid' });
  let which = 'all', reading = null;
  const filter = segmented({ options: [{ value: 'all', label: 'Everywhere' }, { value: 'first', label: 'Discovered' }, { value: 'finds', label: 'With finds' }], value: 'all', onChange: (v) => { which = v; filter.set(v); fill(); } });
  const head = el('div', { class: 'log-head' }, [totals, filter.root]);
  const made = dialog({ title: 'Discoveries', body: [head, grid], onClose: () => ui.toggleDialog('log', false) });
  made.root.classList.add('is-log');
  ui.addDialog('log', made, () => { reading = null; fill(); });

  const credit = (place) => (place.invented ? 'First discovered by you' : 'First visited by you');
  const photo = (pic) => el('div', { class: 'log-pic', style: pic ? { backgroundImage: `url(${pic})` } : {} });

  function fill() {
    if (reading) { read(reading); return; }
    show(head, true);
    const t = log.totals();
    text(totals, t.places ? [plural(t.places, 'place'), t.first ? `${t.first} discovered` : '', t.species ? `${t.species} species` : '', t.sights ? plural(t.sights, 'landmark') : ''].filter(Boolean).join(' \u00b7 ') : '');
    const all = log.list().filter((place) => which === 'all' || (which === 'first' ? place.invented : Object.keys(place.finds ?? {}).length));
    grid.className = 'log-grid';
    grid.replaceChildren(...(all.length ? all.slice(0, 400).map((place) => {
      const n = Object.keys(place.finds ?? {}).length;
      return el('button', { type: 'button', class: 'log-card', onClick: () => read(place.key) }, [
        photo(place.pic),
        el('strong', { text: place.given ?? place.name }),
        el('span', { text: place.kind }),
        el('span', { class: 'log-when', text: `${credit(place)} \u00b7 ${day(place.at)}` }),
        n ? el('span', { class: 'log-count', text: plural(n, 'find') }) : null,
      ]);
    }) : [el('p', { class: 'obj-empty', text: which === 'all' ? 'Nowhere yet. Everywhere you go is kept here, with a picture and the date.' : 'Nothing here yet.' })]));
  }

  function read(key) {
    const place = log.get(key);
    if (!place) { reading = null; fill(); return; }
    reading = key;
    show(head, false);
    const finds = Object.values(place.finds ?? {}).sort((a, b) => b.at - a.at);
    const name = place.given ?? place.name;
    const input = place.invented ? el('input', { type: 'text', class: 'log-name', value: name, maxlength: '40', 'aria-label': 'Name of this world', spellcheck: 'false' }) : null;
    input?.addEventListener('change', () => { explore.rename(key, input.value); input.value = log.get(key).given ?? place.name; });
    input?.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') input.blur(); });
    grid.className = 'log-page';
    grid.replaceChildren(
      el('button', { type: 'button', class: 'btn is-quiet log-back', text: '\u2039 All discoveries', onClick: () => { reading = null; fill(); } }),
      photo(place.pic),
      el('div', { class: 'log-about' }, [
        input ?? el('h3', { text: name }),
        input ? el('span', { class: 'log-hint', text: place.given ? `Catalogue name: ${place.name}` : 'Click the name to give it your own.' }) : null,
        el('p', { text: `${place.kind}${place.group && place.group !== place.name ? `, at ${place.group}` : ''}` }),
        el('p', { class: 'log-when', text: `${credit(place)} on ${day(place.at)}${place.visits > 1 ? `. ${place.visits} visits.` : '.'}` }),
        el('div', { class: 'log-do' }, [
          el('button', { type: 'button', class: 'btn is-primary', text: 'Go back', onClick: () => { ui.toggleDialog('log', false); explore.goBack(key); } }),
          app.isHere(key) ? el('button', { type: 'button', class: 'btn', text: 'New picture', onClick: () => explore.newPicture(key) }) : null,
        ]),
      ]),
      ...(finds.length ? [el('div', { class: 'section-title', text: `Found here (${finds.length})` }), el('div', { class: 'log-finds' }, finds.map((f) => el('div', { class: 'log-find' }, [photo(f.pic), el('div', {}, [el('strong', { text: f.name }), el('span', { text: f.group ?? GROUP[f.sort] }), el('p', { text: f.text })])])))] : []),
    );
  }

  log.changed = () => { if (!made.root.hidden && document.activeElement?.className !== 'log-name') fill(); };

  return {
    sweep, results, card: foundCard, pictured, frame,
    arrive(name, why) { cardFor = null; showCard([el('div', { class: 'find-about' }, [el('span', { class: 'find-kind', text: 'Surprise' }), el('strong', { text: name }), el('p', { text: why })])], 12000); },
    logged() { ui.pulseRail('log'); },
  };
}

