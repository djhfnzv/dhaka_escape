// Just enough DOM for netui.js, shaped like game/index.html's start, creator and pause panels.
let htmlWrites = 0;
class Text { constructor(t) { this.text = String(t); this.parentElement = null; } get textContent() { return this.text; } }
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.parentElement = null; this.attrs = {}; this.style = {}; this.dataset = {}; this.className = ''; this.hidden = false; this._text = ''; this.listeners = {}; this.value = ''; }
  get id() { return this.attrs.id || ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); if (k === 'value') this.value = String(v); if (k === 'style') for (const d of String(v).split(';')) { const [a, b] = d.split(':'); if (a) this.style[a.trim()] = (b || '').trim(); } }
  getAttribute(k) { return this.attrs[k] ?? null; }
  get classList() { const el = this, set = () => new Set(el.className.split(/\s+/).filter(Boolean)); return { add: c => { const s = set(); s.add(c); el.className = [...s].join(' '); }, remove: c => { const s = set(); s.delete(c); el.className = [...s].join(' '); }, toggle: (c, on) => { const s = set(); if (on ?? !s.has(c)) s.add(c); else s.delete(c); el.className = [...s].join(' '); }, contains: c => set().has(c) }; }
  _adopt(c) { if (typeof c === 'string') c = new Text(c); c.parentElement?.children && (c.parentElement.children = c.parentElement.children.filter(x => x !== c)); c.parentElement = this; return c; }
  append(...cs) { for (const c of cs) this.children.push(this._adopt(c)); }
  insertBefore(c, ref) { const i = this.children.indexOf(ref); if (ref && i < 0) throw new Error('NotFoundError: reference is not a child'); c = this._adopt(c); if (!ref) this.children.push(c); else this.children.splice(this.children.indexOf(ref), 0, c); }
  replaceChildren(...cs) { this.children = []; this.append(...cs); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(x => x !== this); this.parentElement = null; }
  get firstChild() { return this.children[0] || null; } get lastChild() { return this.children[this.children.length - 1] || null; }
  set textContent(t) { this.children = []; this._text = String(t); } get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  textAll() { return this.textContent; }
  set innerHTML(v) { htmlWrites++; this._text = String(v); this.children = []; } get innerHTML() { return this._text; }
  addEventListener(k, f) { (this.listeners[k] ||= []).push(f); }
  focus() { document.activeElement = this; } blur() { if (document.activeElement === this) document.activeElement = null; }
  get offsetParent() { return this.parentElement; }
  *walk() { for (const c of this.children) if (c instanceof El) { yield c; yield* c.walk(); } }
  _match(sel) { if (sel.startsWith('.')) return this.className.split(/\s+/).includes(sel.slice(1)); if (sel.startsWith('#')) return this.id === sel.slice(1); return this.tag === sel; }
  querySelectorAll(sel) {
    const m = /^:scope > (\w+):last-of-type$/.exec(sel);
    if (m) { const ps = this.children.filter(c => c instanceof El && c.tag === m[1]); return ps.length ? [ps[ps.length - 1]] : []; }
    if (sel === 'p:last-of-type') { const out = []; for (const e of this.walk()) { const sib = e.parentElement.children.filter(c => c instanceof El && c.tag === 'p'); if (e.tag === 'p' && sib[sib.length - 1] === e) out.push(e); } return out; }
    return [...this.walk()].filter(e => e._match(sel));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
const h = (tag, props = {}, kids = []) => { const e = new El(tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...kids); return e; };
export let document;
export function install() {
  htmlWrites = 0;
  const body = h('body', {}, [
    h('div', { id: 'start', class: 'screen' }, [h('div', { class: 'panel' }, [h('p'), h('div', { class: 'keys' }), h('div', { id: 'prog' }), h('div', { id: 'progt' }), h('p', { style: 'display:flex' }, [h('button', { id: 'cont' }), h('button', { id: 'go' })]), h('p')])]),
    h('div', { id: 'create', class: 'screen' }, [h('div', { class: 'panel wide' }, [h('h2'), h('div', { class: 'cgrid' }, [h('div', { class: 'cprev' }, [h('canvas', { id: 'cprev' }), h('p', { id: 'cperk' })]), h('div', { class: 'cform' })]), h('p', {}, [h('button', { id: 'cStart' })])])]),
    h('div', { id: 'pause', class: 'screen' }, [h('div', { class: 'panel' }, [h('button'), h('h2'), h('p'), h('p')])]),
  ]);
  document = { head: h('head'), body, activeElement: null, createElement: t => new El(t), createTextNode: t => new Text(t), getElementById: id => [...body.walk()].find(e => e.id === id) || null };
  Object.assign(globalThis, { document, location: { search: '?room=abc23', origin: 'http://x', pathname: '/' }, localStorage: { getItem: () => null, setItem() {} } });
}
export function uninstall() { delete globalThis.document; delete globalThis.location; delete globalThis.localStorage; }
export const htmlWrites_ = () => htmlWrites;
export { htmlWrites_ as htmlWrites };
