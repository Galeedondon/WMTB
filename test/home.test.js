import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Exercise media lifecycle without a browser or real third-party playback.
const source = await readFile(new URL('../public/home.js', import.meta.url), 'utf8');
class Element {
  listeners = new Map(); attrs = new Map(); values = new Map(); classes = new Set();
  hidden = false; open = false; dataset = {}; clientWidth = 1200; clientHeight = 700;
  plays = 0; pauses = 0;
  style = { setProperty:(key,value) => this.values.set(key,value) };
  classList = { add:key => this.classes.add(key), remove:key => this.classes.delete(key), toggle:(key,value) => value ? this.classes.add(key) : this.classes.delete(key) };
  addEventListener(type, callback) { this.listeners.set(type,[...(this.listeners.get(type) || []),callback]); }
  emit(type) { for (const callback of this.listeners.get(type) || []) callback({ target:this }); }
  setAttribute(key,value) { this.attrs.set(key,value); }
  getAttribute(key) { return key === 'src' ? this.src : this.attrs.get(key); }
  querySelector() { return this.iframe; }
  showModal() { this.open = true; }
  close() { this.open = false; this.emit('close'); }
  play() { ++this.plays; return Promise.resolve(); }
  pause() { ++this.pauses; }
  load() {}
}
async function setup({ reduced = false, delayedAPI = false } = {}) {
  const selectors = ['.home-hero','.hero-video-stage','#film-dialog','#archive-video','#film-loading','[data-motion-toggle]','[data-motion-label]','[data-motion-symbol]','#hero-media-status','#film-youtube','#film-title','#film-caption','[data-close-film]'];
  const elements = Object.fromEntries(selectors.map(key=>[key,new Element()]));
  const open = new Element(); open.dataset.openFilm = 'youtube';
  const choices = ['youtube','1','2','3'].map(value => { const e=new Element();e.dataset.filmChoice=value;return e; });
  const document = new Element(); document.body=new Element(); document.head=new Element(); document.head.append=()=>{};
  document.querySelector = key => elements[key];
  document.querySelectorAll = key => key==='[data-open-film]' ? [open] : key==='[data-film-choice]' ? choices : [];
  document.createElement = () => new Element();
  const players = [];
  const YT = { Player:class {
    plays=0; pauses=0; iframe=new Element();
    constructor(id,options) {
      this.id=id;this.options=options;players.push(this);
      if(id==='hero-youtube') elements['.hero-video-stage'].iframe=this.iframe;
      queueMicrotask(()=>options.events.onReady({target:this}));
    }
    getIframe() { return this.iframe; }
    mute() {}
    playVideo() { ++this.plays; }
    pauseVideo() { ++this.pauses; }
  } };
  const window = new Element(); if(!delayedAPI) window.YT=YT;
  const context = vm.createContext({ document, window, navigator:{}, location:{origin:'http://localhost:3000'},
    matchMedia:()=>Object.assign(new Element(),{matches:reduced}),
    IntersectionObserver:class{constructor(callback){this.callback=callback}observe(){this.callback([{isIntersecting:true}])}},
    ResizeObserver:class{observe(){}}, requestAnimationFrame:()=>1,
    setTimeout:()=>1, clearTimeout:()=>{}, innerHeight:900
  });
  vm.runInContext(source,context);
  const flush = async()=>{await new Promise(resolve=>setImmediate(resolve));};
  await flush();
  return {elements,document,window,YT,players,open,choices,flush};
}
test('motion control pauses/resumes background and closing the film stops audio',async()=>{
  const t=await setup();
  const hero=t.players.find(p=>p.id==='hero-youtube');
  assert.ok(hero.plays>0);
  t.elements['[data-motion-toggle]'].emit('click');
  assert.ok(t.document.body.classes.has('motion-paused'));assert.ok(hero.pauses>0);
  t.elements['[data-motion-toggle]'].emit('click');
  assert.equal(t.document.body.classes.has('motion-paused'),false);
  t.open.emit('click');await t.flush();
  const player=t.players.find(p=>p.id==='film-youtube');
  assert.ok(player.plays>0);assert.ok(t.document.body.classes.has('motion-suspended'));
  t.elements['[data-close-film]'].emit('click');
  assert.ok(player.pauses>0);assert.equal(t.document.body.classes.has('motion-suspended'),false);
});
test('reduced motion prevents autoplay until the visitor explicitly requests it',async()=>{
  const t=await setup({reduced:true});
  assert.equal(t.players.length,0);assert.ok(t.document.body.classes.has('motion-paused'));
  t.elements['[data-motion-toggle]'].emit('click');await t.flush();
  assert.equal(t.players.length,1);assert.ok(t.players[0].plays>0);
});
test('a delayed YouTube response cannot override a newly selected local film',async()=>{
  const t=await setup({delayedAPI:true});
  t.open.emit('click');t.choices[1].emit('click');await t.flush();
  t.window.YT=t.YT;t.window.onYouTubeIframeAPIReady();await t.flush();
  assert.equal(t.players.filter(p=>p.id==='film-youtube').length,0);
  assert.equal(t.elements['#archive-video'].hidden,false);
  assert.equal(t.elements['#archive-video'].src,'/video/1.mp4');
  assert.ok(t.elements['#archive-video'].plays>0);
  const pauses=t.elements['#archive-video'].pauses;
  t.elements['[data-close-film]'].emit('click');
  assert.ok(t.elements['#archive-video'].pauses>pauses);
});
