// Small helpers for building the page. Text always goes in as text, never as
// HTML, because names and titles come from other people.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'disabled' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

/** Euros, with cents only when there are any. */
export const money = (units) => {
  const n = Number(units) / 1e7;
  return `€${n.toLocaleString('en', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/**
 * Reads an amount someone typed. Returns null if it isn't one. Both "1,200.50" and
 * "1.200,50" work: three digits after a separator are thousands, never cents.
 */
export function parseMoney(text) {
  const plain = text.replace(/[\s€]/g, '');
  const m = /^(\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*|\d{1,9})(?:([.,])(\d{1,2}))?$/.exec(plain);
  if (!m || (m[2] && m[2] === m[3])) return null;
  return BigInt(m[1].replace(/[.,]/g, '')) * 10_000_000n + BigInt((m[4] ?? '').padEnd(7, '0'));
}

export const txLink = (hash, text = 'See the transaction') =>
  h('a', { href: `https://stellar.expert/explorer/testnet/tx/${hash}`, target: '_blank', rel: 'noopener' }, text);

export const listNames = (names) => names.length < 2 ? names.join('')
  : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** "up to €200, only if at least 5 people join and Ana is in" */
export function terms({ cap, minPeople, needs }, nameOf) {
  const ifs = [];
  if (minPeople > 1) ifs.push(`at least ${minPeople} people join`);
  if (needs.length) ifs.push(`${listNames(needs.map(nameOf))} ${needs.length > 1 ? 'are' : 'is'} in`);
  return `up to ${money(cap)}${ifs.length ? `, only if ${ifs.join(' and ')}` : ', no conditions'}`;
}

/** Why someone is not in the group yet. */
export function whyOut({ pledge, why, missing, size }, nameOf) {
  const who = nameOf(pledge.who);
  if (why === 'people') return `${who} wants ${pledge.minPeople} people and there ${size === 1 ? 'is only 1' : `are only ${size}`}.`;
  return `${who} only joins if ${listNames(missing.map(nameOf))} ${missing.length > 1 ? 'do' : 'does'}.`;
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
