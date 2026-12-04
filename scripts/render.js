// Renders stock.html once per data/*.json into charts/<name>.png.
// Pages are laid out at 1072x1448 and scaled up to the screen size in SIZE (e.g. 1264x1680); gray.py pads to the exact size.
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..');
const [SW,SH]=(process.env.SIZE||fs.readFileSync(path.join(root,'SIZE'),'utf8')).trim().split('x').map(Number);
const scale=Math.min(SW/1072,SH/1448);
(async()=>{
  const b=await chromium.launch();
  for(const f of fs.readdirSync(path.join(root,'data')).filter(f=>f.endsWith('.json'))){
    const data=JSON.parse(fs.readFileSync(path.join(root,'data',f),'utf8'));
    const p=await b.newPage({viewport:{width:1072,height:1448},deviceScaleFactor:scale});
    await p.addInitScript(d=>{window.DATA=d},data);
    p.on('pageerror',e=>{console.error(f,'page error:',e.message);process.exitCode=1});
    await p.goto('file://'+path.join(__dirname,'stock.html'));
    await p.waitForFunction(()=>window.__ready===true,null,{timeout:20000});
    const out=path.join(root,'charts',f.replace(/\.json$/,'.png'));
    await p.screenshot({path:out});await p.close();console.log('wrote',out);
  }
  await b.close();
})();
