(function(){
  'use strict';
  document.querySelectorAll('[data-split-root]').forEach(root=>{
    const handle=root.querySelector('[data-split-handle]');if(!handle)return;
    const key='km.one.handbook.pane.'+root.id,min=320;
    let desired=0,dragging=false;
    try{const value=Number(localStorage.getItem(key));if(Number.isFinite(value)&&value>=min)desired=value;}catch(e){}
    function bounds(){return Math.max(min,Math.min(920,root.clientWidth-320));}
    function apply(value,save=false){
      const width=Math.round(Math.max(min,Math.min(bounds(),value)));
      root.style.setProperty('--detail-width',width+'px');handle.setAttribute('aria-valuenow',String(width));handle.setAttribute('aria-valuemax',String(bounds()));
      if(save){desired=width;try{localStorage.setItem(key,String(width));}catch(e){}}
    }
    function resize(){if(root.clientWidth>700)apply(desired||root.clientWidth*0.4);}
    handle.addEventListener('pointerdown',e=>{if(e.button!==0||!e.isPrimary)return;dragging=true;handle.setPointerCapture(e.pointerId);root.classList.add('is-resizing');e.preventDefault();});
    handle.addEventListener('pointermove',e=>{if(dragging)apply(root.getBoundingClientRect().right-e.clientX);});
    const finish=()=>{if(!dragging)return;dragging=false;root.classList.remove('is-resizing');apply(Number.parseFloat(root.style.getPropertyValue('--detail-width')),true);};
    handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
    handle.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const now=Number(handle.getAttribute('aria-valuenow'))||min,step=e.shiftKey?64:32;apply(e.key==='Home'?min:e.key==='End'?bounds():now+(e.key==='ArrowLeft'?step:-step),true);});
    handle.addEventListener('dblclick',()=>apply(root.clientWidth*0.4,true));
    root.querySelector('[data-reading-toggle]')?.addEventListener('click',()=>apply(Number(handle.getAttribute('aria-valuenow'))>root.clientWidth*0.5?root.clientWidth*0.4:root.clientWidth*0.65,true));
    new ResizeObserver(resize).observe(root);resize();
  });
})();
