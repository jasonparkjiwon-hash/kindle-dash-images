// Phone page at /: battery and front light at the top, then four big page cards with live previews. The key is kept in this browser only.
export const controlPage = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#111"><title>Kindle</title>
<style>
:root{--bg:#f4f4f2;--card:#fff;--fg:#111;--mut:#6b6b6b;--line:#e2e2de;--on:#111;--onfg:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0e0e0e;--card:#1a1a1a;--fg:#f2f2f2;--mut:#9a9a9a;--line:#2c2c2c;--on:#f2f2f2;--onfg:#111}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
main{max-width:560px;margin:0 auto;padding:max(16px,env(safe-area-inset-top)) 16px 32px}
header{display:flex;align-items:baseline;justify-content:space-between;margin:6px 2px 14px}
h1{font-size:28px;letter-spacing:-.02em;margin:0}
#seen{color:var(--mut);font-size:13px;display:flex;align-items:center;gap:6px}
#seen i{width:8px;height:8px;border-radius:50%;background:var(--mut)}#seen.live i{background:#2fa84f}
.status{background:var(--card);border:1px solid var(--line);border-radius:16px;margin:0 0 14px;overflow:hidden}
.tile{padding:10px 12px;display:flex;align-items:center;gap:10px;min-height:54px}.tile+.tile{border-top:1px solid var(--line)}
.batt{position:relative;width:30px;height:15px;border:2px solid var(--fg);border-radius:4px;flex:none}
.batt::after{content:"";position:absolute;right:-5px;top:3px;width:3px;height:5px;background:var(--fg);border-radius:0 2px 2px 0}
.batt b{position:absolute;left:1px;top:1px;bottom:1px;width:0;background:var(--fg);border-radius:1px;transition:width .3s}
.batt.low b{background:#d33}
.bt{display:flex;align-items:baseline;gap:10px;min-width:0}.bt b{font-size:20px;font-weight:650;letter-spacing:-.01em}.bt span{color:var(--mut);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.light{gap:6px;padding:8px 8px 8px 10px}
.light svg{flex:none;color:var(--mut);margin:0 5px 0 4px}
.light input[type=range]{flex:1;min-width:0;padding:0;border:0;background:none;accent-color:var(--fg);height:28px}
.light .pm{width:34px;height:34px;flex:none;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);font:600 18px/1 inherit;cursor:pointer;padding:0}
.light output{min-width:22px;text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
.light small{display:block;color:var(--mut);font-size:11px;text-align:right;min-width:22px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.card{position:relative;display:block;width:100%;padding:0;border:2px solid var(--line);border-radius:16px;background:var(--card);color:inherit;text-align:left;font:inherit;cursor:pointer;overflow:hidden;transition:transform .08s}
.card:active{transform:scale(.98)}
.card img{display:block;width:100%;aspect-ratio:1236/1648;object-fit:cover;background:#fff;border-bottom:1px solid var(--line)}
.card .t{padding:10px 12px 12px}.card b{display:block;font-size:17px}.card span{color:var(--mut);font-size:13px}
.card.on{border-color:var(--on);box-shadow:0 0 0 2px var(--on)}
.card.on::after{content:"On Kindle";position:absolute;top:10px;left:10px;background:var(--on);color:var(--onfg);font-size:12px;font-weight:600;padding:4px 8px;border-radius:99px}
.card.busy{opacity:.6}
#msg{min-height:22px;margin:14px 2px 0;color:var(--mut);font-size:14px}
details{margin-top:18px;border-top:1px solid var(--line);padding-top:12px}
summary{cursor:pointer;color:var(--mut);font-size:14px}
label{display:block;font-size:13px;color:var(--mut);margin:12px 0 4px}
.row{display:flex;gap:8px}input{flex:1;min-width:0;font:inherit;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--fg)}
.btn{font:inherit;font-weight:600;padding:11px 14px;border:0;border-radius:10px;background:var(--on);color:var(--onfg);cursor:pointer}
.hint{font-size:13px;color:var(--mut);margin:6px 0 0}
</style></head><body><main>
<header><h1>Kindle</h1><span id="seen"><i></i><span></span></span></header>
<div class="status">
  <div class="tile" id="battile" title="Battery"><div class="batt" id="batt"><b></b></div><div class="bt"><b id="batpct">–</b><span id="batage">waiting for the Kindle</span></div></div>
  <div class="tile light" title="Front light">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
    <button class="pm" id="ldn" aria-label="Dimmer">−</button>
    <input type="range" id="lv" min="0" max="24" step="1" value="0" aria-label="Front light">
    <button class="pm" id="lup" aria-label="Brighter">+</button>
    <div><output id="lo">–</output><small id="lnote"></small></div>
  </div>
</div>
<div class="grid" id="pages"></div>
<div id="msg"></div>
<details id="set"><summary>Settings</summary>
  <label for="key">Key</label><div class="row"><input id="key" type="password" placeholder="SHOW_KEY" autocomplete="current-password"><button class="btn" id="savekey">Save</button></div>
  <p class="hint">Saved in this browser only.</p>
  <label for="tz">Clock time zone</label><div class="row"><input id="tz" placeholder="Africa/Juba"><button class="btn" id="settz">Set</button></div>
  <label for="tt">Now playing (when Last.fm isn't connected)</label>
  <div class="row"><input id="tt" placeholder="Title"><input id="ta" placeholder="Artist"></div>
  <div class="row" style="margin-top:8px"><input id="tb" placeholder="Album (optional)"><button class="btn" id="settrack">Set</button></div>
</details>
</main><script>
const $=s=>document.querySelector(s);let key='';
try{key=localStorage.getItem('kdkey')||''}catch(e){}
$('#key').value=key;if(!key)$('#set').open=true;
$('#savekey').onclick=()=>{key=$('#key').value.trim();try{localStorage.setItem('kdkey',key)}catch(e){};msg('Key saved.')};
const msg=t=>{$('#msg').textContent=t};
let showing='';
async function load(first){
  const r=await (await fetch('/pages',{cache:'no-store'})).json();showing=r.showing;
  if(first){$('#tz').value=r.tz;const g=$('#pages');g.innerHTML='';
    for(const p of r.pages){const b=document.createElement('button');b.className='card';b.dataset.name=p.name;
      b.innerHTML='<img alt="" loading="lazy" src="/page/'+p.name+'.png?t='+Date.now()+'"><div class="t"><b></b><span></span></div>';
      b.querySelector('b').textContent=p.label;b.querySelector('span').textContent=p.sub;b.onclick=()=>pick(b,p);g.append(b)}}
  document.querySelectorAll('.card').forEach(c=>c.classList.toggle('on',c.dataset.name===showing));
  got=Date.now();st=r;paint();
  const L=r.light||{};$('#lv').max=L.max||24;
  if(!dragging&&!pending){const v=L.want??L.now;if(v!=null){$('#lv').value=v;$('#lo').textContent=v}}
  $('#lnote').textContent=L.want!=null&&L.now!=null&&L.want!==L.now&&!pending?'now '+L.now:'';
}
// Ages count up between checks, from what the Worker said when it was asked.
let st=null,got=0;
const ago=ms=>{const s=Math.max(0,Math.round(ms/1000));return s<60?s+' s ago':s<3600?Math.round(s/60)+' min ago':s<172800?Math.round(s/3600)+' h ago':Math.round(s/86400)+' days ago'};
function paint(){
  if(!st)return;const d=Date.now()-got,b=st.battery;
  if(b){const lv=Math.round(b.level);$('#batpct').textContent=lv+'%'+(b.charging?' ⚡':'');
    $('#batt b').style.width=Math.max(2,Math.min(100,lv))*.22+'px';$('#batt').classList.toggle('low',lv<=15&&!b.charging);
    $('#batage').textContent=(b.charging?'charging · ':'')+'read '+ago(b.age+d)}
  else{$('#batpct').textContent='–';$('#batage').textContent='not heard from the Kindle yet'}
  const s=st.seenAge!=null?st.seenAge+d:null,live=s!=null&&s<60000;
  $('#seen').classList.toggle('live',live);
  $('#seen span').textContent=s==null?'Kindle offline':(live?'Kindle online':'Kindle last seen '+ago(s))+(st.ip?' · '+st.ip:'');
}
setInterval(paint,1000);
// Front light: send the level when the slider is let go (or after a short pause on −/+).
let dragging=false,pending=null,lt=null;
function want(v){v=Math.max(0,Math.min(+$('#lv').max,v));$('#lv').value=v;$('#lo').textContent=v;$('#lnote').textContent='';
  clearTimeout(lt);pending=v;lt=setTimeout(sendLight,400)}
async function sendLight(){const v=pending;const r=await call('/show',{light:v});pending=null;
  if(r){msg(v==0?'Front light off. The Kindle sets it within a few seconds.':'Front light '+v+' of '+$('#lv').max+'. The Kindle sets it within a few seconds.');load()}}
$('#lv').oninput=()=>{dragging=true;$('#lo').textContent=$('#lv').value};
$('#lv').onchange=()=>{dragging=false;want(+$('#lv').value)};
$('#ldn').onclick=()=>want(+$('#lv').value-1);$('#lup').onclick=()=>want(+$('#lv').value+1);
async function call(path,q){
  if(!key){$('#set').open=true;msg('Enter your key in Settings first.');return null}
  const r=await fetch(path+'?'+new URLSearchParams({...q,key}),{cache:'no-store'});
  if(!r.ok){msg(r.status===403?'Wrong key. Check it in Settings.':await r.text());if(r.status===403)$('#set').open=true;return null}
  return r;
}
async function pick(b,p){b.classList.add('busy');const r=await call('/show',{page:p.name});b.classList.remove('busy');
  if(r){msg(p.label+' is on its way. The Kindle updates within 15 seconds.');load()}}
$('#settz').onclick=async()=>{const r=await call('/show',{tz:$('#tz').value.trim()});if(r){msg('Time zone set.');refreshImgs()}};
$('#settrack').onclick=async()=>{const r=await call('/nowplaying',{title:$('#tt').value.trim(),artist:$('#ta').value.trim(),album:$('#tb').value.trim()});if(r){msg('Track set.');refreshImgs()}};
function refreshImgs(){document.querySelectorAll('.card img').forEach(i=>{i.src=i.src.replace(/t=\\d+/,'t='+Date.now())})}
load(true);setInterval(()=>{if(!document.hidden)load()},10000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
</script></body></html>`;
