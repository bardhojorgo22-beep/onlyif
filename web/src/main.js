import '@fontsource-variable/familjen-grotesk';
import './style.css';
import { demo } from './demo.js';
import { newPlan, planPage } from './plan.js';

const app = document.getElementById('app');
let leave = () => {};

function route() {
  leave();
  const [, page, id] = location.hash.split('/');
  const view = page === 'plan' && /^[0-9a-f]{64}$/.test(id ?? '') ? planPage(id) : page === 'new' ? newPlan() : demo();
  leave = view.leave ?? (() => {});
  app.replaceChildren(view.el);
  scrollTo(0, 0);
}

addEventListener('hashchange', route);
route();
