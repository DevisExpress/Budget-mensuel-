(function(root){
function classify(dx,dy,elapsed,x,width){if(x<24||x>width-24||elapsed>650||Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.6)return 0;return dx<0?1:-1}
function contextGesture(dx,dy,elapsed,x,width){return classify(dx,dy,elapsed,x,width)!==0||(elapsed>=550&&Math.hypot(dx,dy)<12&&x>=24&&x<=width-24)}
root.ORION_GESTURE={classify,contextGesture};if(typeof document==='undefined')return;
const view=document.getElementById('view'),nav=document.getElementById('nav'),sheet=document.getElementById('sheet');let start=null,suppress=0;
function clear(){if(start)clearTimeout(start.timer);start=null}
function edit(s){if(!s.tx?.isConnected||sheet.classList.contains('open'))return;clear();suppress=Date.now()+450;s.tx.click();if(navigator.vibrate)try{navigator.vibrate(12)}catch{}}
view.addEventListener('touchstart',e=>{clear();const t=e.touches[0];if(e.touches.length!==1||sheet.classList.contains('open')||e.target.closest('button,a,input,select,textarea,[contenteditable],canvas,svg,[role=slider]'))return;const tx=e.target.closest('[data-edit-tx]');start={x:t.clientX,y:t.clientY,time:Date.now(),tx};const s=start;if(tx&&s.x>=24&&s.x<=innerWidth-24)s.timer=setTimeout(()=>{if(start===s)edit(s)},550)},{passive:true});
view.addEventListener('touchmove',e=>{if(!start)return;const t=e.touches[0];if(e.touches.length!==1){clear();return}if(Math.hypot(t.clientX-start.x,t.clientY-start.y)>12)clearTimeout(start.timer)},{passive:true});
view.addEventListener('touchcancel',clear,{passive:true});
view.addEventListener('touchend',e=>{if(!start)return;const s=start;clear();const t=e.changedTouches[0],dx=t.clientX-s.x,dy=t.clientY-s.y,elapsed=Date.now()-s.time;if(s.tx){if(contextGesture(dx,dy,elapsed,s.x,innerWidth))edit(s);return}const d=classify(dx,dy,elapsed,s.x,innerWidth);if(!d)return;const buttons=[...nav.querySelectorAll('[data-page]')],i=buttons.findIndex(b=>b.classList.contains('active'));if(i>=0&&buttons[i+d]){suppress=Date.now()+450;buttons[i+d].click()}},{passive:true});
view.addEventListener('click',e=>{if(e.isTrusted&&Date.now()<suppress){e.preventDefault();e.stopImmediatePropagation()}},true);
view.addEventListener('contextmenu',e=>{if(e.target.closest('[data-edit-tx]'))e.preventDefault()});
let sy=null;const handle=sheet.querySelector('.handle');handle.addEventListener('touchstart',e=>{sy=e.touches.length===1?e.touches[0].clientY:null},{passive:true});handle.addEventListener('touchcancel',()=>sy=null);handle.addEventListener('touchend',e=>{if(sy!==null&&e.changedTouches[0].clientY-sy>70)document.getElementById('sheetClose').click();sy=null},{passive:true});
/* Browser back closes a sheet before leaving the current screen. No financial state in history. */
let marker=false,backClosing=false;
new MutationObserver(()=>{const open=sheet.classList.contains('open');if(open&&!marker){history.pushState({...history.state,orionSheet:true},'');marker=true}else if(!open&&marker&&!backClosing){marker=false;if(history.state?.orionSheet)history.back()}}).observe(sheet,{attributes:true,attributeFilter:['class']});
window.addEventListener('popstate',()=>{if(marker){marker=false;backClosing=true;document.getElementById('sheetClose').click();backClosing=false}});
})(typeof window!=='undefined'?window:globalThis);
