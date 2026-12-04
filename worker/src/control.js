// Phone page at /: four big page cards with live previews. The key is kept in this browser only.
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
#bat{color:var(--mut);font-size:15px}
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
<header><h1>Kindle</h1><span id="bat"></span></header>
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
$('#savekey').onclick=()=>{key=$('#key').value.trim();try{localStorage.setItem('kdkey',key)}catch(e){};msg('Key saved.');load(true)};
const msg=t=>{$('#msg').textContent=t};
let showing='';
async function load(first){
  const k=encodeURIComponent(key);const r=await (await fetch('/pages?key='+k,{cache:'no-store'})).json();showing=r.showing;
  if(first){$('#tz').value=r.tz;const g=$('#pages');g.innerHTML='';
    for(const p of r.pages){const b=document.createElement('button');b.className='card';b.dataset.name=p.name;
      b.innerHTML='<img alt="" loading="lazy" src="/page/'+p.name+'.png?key='+k+'&t='+Date.now()+'"><div class="t"><b></b><span></span></div>';
      b.querySelector('b').textContent=p.label;b.querySelector('span').textContent=p.sub;b.onclick=()=>pick(b,p);g.append(b)}}
  document.querySelectorAll('.card').forEach(c=>c.classList.toggle('on',c.dataset.name===showing));
  const bits=[];if(r.battery)bits.push((r.battery.charging?'charging ':'')+Math.round(r.battery.level)+'%');if(r.ip)bits.push(r.ip);
  if(r.lastSeen&&Date.now()-r.lastSeen>120000)bits.push('last seen '+Math.round((Date.now()-r.lastSeen)/60000)+' min ago');
  $('#bat').textContent=bits.length?'Kindle '+bits.join(' · '):'';
}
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
load(true);setInterval(()=>{if(!document.hidden)load()},20000);
</script></body></html>`;
