// Phone-friendly page at / for switching what the Kindle shows. The key is kept in this browser only.
export const controlPage = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kindle dash</title>
<style>
:root{--bg:#fff;--fg:#111;--mut:#666;--line:#ddd;--acc:#111}
@media (prefers-color-scheme:dark){:root{--bg:#111;--fg:#eee;--mut:#999;--line:#333;--acc:#eee}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.4 system-ui,-apple-system,sans-serif}
main{max-width:560px;margin:0 auto;padding:16px}
h1{font-size:22px;margin:4px 0 12px}
.row{display:flex;gap:8px;margin:8px 0}input,select{flex:1;min-width:0;font:inherit;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}
button{font:inherit;padding:12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);text-align:left;cursor:pointer}
button.on{border-color:var(--acc);box-shadow:inset 0 0 0 1px var(--acc);font-weight:600}
#msg{color:var(--mut);min-height:1.4em}img{width:100%;border:1px solid var(--line);border-radius:8px;background:#fff;margin-top:8px}
</style></head><body><main>
<h1>Kindle dash</h1>
<div class="row"><input id="key" type="password" placeholder="Key (SHOW_KEY)" autocomplete="current-password"></div>
<div class="grid" id="pages"></div>
<div class="row"><input id="tz" placeholder="Clock time zone, e.g. Asia/Seoul"><button id="settz">Set</button></div>
<div id="msg"></div>
<img id="prev" alt="What the Kindle shows">
</main><script>
const $=s=>document.querySelector(s);
try{$('#key').value=localStorage.getItem('kdkey')||''}catch(e){}
$('#key').onchange=()=>{try{localStorage.setItem('kdkey',$('#key').value)}catch(e){}};
async function load(){
  const r=await (await fetch('/pages')).json();
  $('#tz').value=r.tz;
  $('#pages').innerHTML='';
  for(const p of r.pages){const b=document.createElement('button');b.textContent=p.label;if(p.name===r.showing)b.className='on';b.onclick=()=>show({page:p.name});$('#pages').append(b);}
  $('#prev').src='/kindle.png?'+Date.now();
}
async function show(q){
  const u=new URLSearchParams({...q,key:$('#key').value});
  const r=await fetch('/show?'+u);$('#msg').textContent=r.ok?'Done. The Kindle picks it up within 15 seconds.':await r.text();
  if(r.ok)load();
}
$('#settz').onclick=()=>show({tz:$('#tz').value.trim()});
load();
</script></body></html>`;
