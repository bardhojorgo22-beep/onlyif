// The apartment block. A shutter is up when that person's conditions hold, and
// the lift only leaves the ground floor when the plan is paid.
import { h, money } from './ui.js';

/**
 * `flats`: [{ name, state, note }] from the top floor down.
 * state: 'empty' nobody there yet, 'shut' waiting for others, 'open' conditions
 * hold, 'paid'. Updating in place lets the shutters move instead of jumping.
 */
export function building(size) {
  const flats = Array.from({ length: size }, (_, i) => {
    const name = h('span', { class: 'who' });
    const note = h('span', { class: 'note' });
    const el = h('li', { class: `flat wall-${(i * 3 + (i >> 1)) % 5}` },
      h('div', { class: 'window', 'aria-hidden': 'true' }, h('div', { class: 'room' }), h('div', { class: 'shutter' })),
      h('div', { class: 'plate' }, name, note));
    return { el, name, note };
  });
  const cabin = h('div', { class: 'cabin', 'aria-hidden': 'true' });
  const sign = h('p', { class: 'sign' });
  const el = h('section', { class: `building${size > 12 ? ' tall' : ''}`, 'aria-label': 'The building' },
    h('div', { class: 'roof', 'aria-hidden': 'true' }),
    h('div', { class: 'front' },
      h('ul', { class: 'flats' }, flats.map((f) => f.el)),
      h('div', { class: 'shaft', 'aria-hidden': 'true' }, cabin)),
    sign);

  return {
    el,
    update(people, { paid = false, text = '' } = {}) {
      flats.forEach((f, i) => {
        const p = people[i] ?? { state: 'empty' };
        f.el.dataset.state = p.state;
        f.el.style.setProperty('--delay', `${(p.order ?? 0) * 260}ms`);
        f.name.textContent = p.name ?? 'Empty flat';
        f.note.textContent = p.paid !== undefined ? `paid ${money(p.paid)}` : p.note ?? '';
      });
      el.classList.toggle('paid', paid);
      sign.textContent = text;
    },
  };
}

/** Turns a `findGroup` result into flats, in the order people arrived. */
export function flatsFor(people, result, nameOf) {
  return people.map((p) => {
    const at = result.group.findIndex((g) => g.who === p.who);
    const fell = result.out.findIndex((o) => o.pledge.who === p.who);
    const ifs = [p.minPeople > 1 && `${p.minPeople}+ join`, ...p.needs.map(nameOf)].filter(Boolean);
    return {
      name: nameOf(p.who),
      note: `up to ${money(p.cap)}${ifs.length ? `, if ${ifs.join(' and ')}` : ''}`,
      state: at >= 0 ? 'open' : 'shut',
      order: fell >= 0 ? fell : Math.max(at, 0),
    };
  });
}
