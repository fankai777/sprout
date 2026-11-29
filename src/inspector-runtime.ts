// Injected only in the editor preview, never in public shared applications.
export const inspectorRuntime = String.raw`
(() => {
  let enabled = false;
  let hovered = null;
  const overlay = document.createElement('div');
  overlay.dataset.sproutInspector = 'overlay';
  overlay.setAttribute('aria-hidden','true');
  overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #458966;background:#45896612;border-radius:4px;display:none;box-sizing:border-box;';
  const label = document.createElement('div');
  label.style.cssText = 'position:absolute;left:-2px;top:0;transform:translateY(-100%);padding:4px 7px;background:#326c4f;color:white;font:12px system-ui;white-space:nowrap;border-radius:4px 4px 0 0;max-width:280px;overflow:hidden;text-overflow:ellipsis;';
  overlay.append(label);
  document.body.append(overlay);
  const emit = (type, extra = {}) => parent.postMessage({channel:'sprout-inspector',type,...extra},'*');
  function targetOf(target) {
    if (!(target instanceof Element)) return null;
    if (target.closest('[data-sprout-inspector]')) return null;
    const el = target.closest('button,a,label') || (target instanceof HTMLElement ? target : target.closest('svg')?.parentElement);
    if (!el || el === document.body || el === document.documentElement || el.id === 'root') return null;
    return el;
  }
  function draw(el) {
    hovered = el;
    if (!enabled || !el) { overlay.style.display='none'; return; }
    const rect = el.getBoundingClientRect();
    Object.assign(overlay.style,{display:'block',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
    label.textContent = el.tagName.toLowerCase() + (el.id ? '#'+el.id : '') + ' · 点击选中';
    label.style.top = rect.top < 30 ? '100%' : '0';
    label.style.transform = rect.top < 30 ? 'none' : 'translateY(-100%)';
  }
  function selectorFor(el) {
    const parts=[];
    for(let node=el;node && node!==document.body && parts.length<6;node=node.parentElement){
      if(node.id){parts.unshift('#'+CSS.escape(node.id));break;}
      const tag=node.tagName.toLowerCase();
      const classes=Array.from(node.classList).slice(0,3).map(c=>'.'+CSS.escape(c)).join('');
      const siblings=node.parentElement?Array.from(node.parentElement.children).filter(n=>n.tagName===node.tagName):[];
      parts.unshift(tag+classes+(siblings.length>1?':nth-of-type('+(siblings.indexOf(node)+1)+')':''));
    }
    return parts.join(' > ').slice(0,700);
  }
  function describe(el) {
    const copy=el.cloneNode(true);
    copy.querySelectorAll('input,textarea,select,script,style').forEach(node=>node.remove());
    const style=getComputedStyle(el);
    const section=el.closest('section,article,header,form');
    return {
      tag:el.tagName.toLowerCase(),
      selector:selectorFor(el),
      text:el.matches('input,textarea,select')?'':(copy.textContent||'').trim().replace(/\s+/g,' ').slice(0,200),
      label:(el.getAttribute('aria-label')||'').slice(0,160),
      classes:Array.from(el.classList).join(' ').slice(0,400),
      section:(section?.querySelector('h1,h2,h3,legend')?.textContent||'').trim().slice(0,160),
      styles:{color:style.color,backgroundColor:style.backgroundColor,fontSize:style.fontSize,borderRadius:style.borderRadius,padding:style.padding}
    };
  }
  window.addEventListener('message',e=>{
    if(e.source!==parent || e.data?.channel!=='sprout-inspector' || e.data.type!=='mode')return;
    enabled=e.data.enabled===true;
    if(!enabled)draw(null);
  });
  function context(e, keyboard) {
    const target=e.target;
    if (!(target instanceof Element) || target.closest('input,textarea,select') || target.isContentEditable || window.getSelection()?.toString()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const el=targetOf(target);
    const rect=target.getBoundingClientRect();
    emit('context',{x:keyboard?rect.left:e.clientX,y:keyboard?rect.bottom:e.clientY,element:el?describe(el):null});
  }
  document.addEventListener('contextmenu', e=>context(e,false),true);
  document.addEventListener('keydown', e=>{
    if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))context(e,true);
  },true);
  document.addEventListener('pointermove',e=>{if(enabled)draw(targetOf(e.target));},true);
  document.addEventListener('pointerdown',e=>{
    if(!enabled)return;
    e.preventDefault();e.stopImmediatePropagation();
  },true);
  document.addEventListener('click',e=>{
    if(!enabled)return;
    e.preventDefault();e.stopImmediatePropagation();
    const el=targetOf(e.target);if(!el)return;
    emit('selected',{element:describe(el)});
    enabled=false;draw(null);
  },true);
  document.addEventListener('submit',e=>{if(enabled){e.preventDefault();e.stopImmediatePropagation();}},true);
  window.addEventListener('keydown',e=>{if(enabled&&e.key==='Escape'){enabled=false;draw(null);emit('cancelled');}},true);
  window.addEventListener('scroll',()=>draw(hovered),true);
  window.addEventListener('resize',()=>draw(hovered));
  emit('ready');
})();
`;
