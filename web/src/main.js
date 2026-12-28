import '@fontsource-variable/familjen-grotesk';
import './style.css';
import { demo } from './demo.js';
import { newPlan } from './new.js';
import { planPage } from './plan.js';
import { h } from './ui.js';

const app = document.getElementById('app');
let leave = () => {};

const brokenLink = () => ({ el: h('div', { class: 'page' },
  h('h1', {}, 'This link looks incomplete'), h('p', {}, 'Part of it is missing. Ask whoever sent it to send it again.'),
  h('a', { class: 'button', href: '#/' }, 'See how OnlyIf works')) });

function route() {
  leave();
  const [, page, id] = location.hash.split('/');
  const views = { plan: () => (/^[0-9a-f]{64}$/.test(id ?? '') ? planPage(id) : brokenLink()), new: newPlan };
  const view = (views[page] ?? demo)();
  leave = view.leave ?? (() => {});
  app.replaceChildren(view.el);
  scrollTo(0, 0);
}

addEventListener('hashchange', route);
route();
