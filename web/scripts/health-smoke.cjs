const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
  const p=await b.newPage({viewport:{width:844,height:390}});
  p.setDefaultTimeout(5000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/api/**',r=>r.abort());
  await p.addInitScript(()=>{
   Object.defineProperty(window,'speechSynthesis',{value:undefined});
   localStorage.setItem('neckrehab.settings',JSON.stringify({reduce:true}));
  });
  await p.route('**/audio/**',r=>r.abort());
  await p.goto('http://127.0.0.1:5183/screening');
  await p.getByText('模擬資料',{exact:true}).first().waitFor();
  const click=name=>p.getByRole('button',{name,exact:true}).first().click();
  const radio=name=>p.getByRole('radio',{name,exact:true});
  await click('開始');
  await p.getByText(/語音無法播放/).waitFor();
  await radio('是').click();
  await click('下一題');await click('上一題');
  assert.equal(await radio('是').getAttribute('aria-checked'),'true');
  for(let i=0;i<8;i++){
   await radio('否').click();
   await click(i<7?'下一題':'下一步');
  }
  await radio('0').waitFor();
  assert.equal(await radio('0').getAttribute('aria-checked'),'false');
  await radio('0').click();await click('沒有疼痛，略過問卷');
  await p.getByText('前往裝置頁',{exact:true}).waitFor();
  assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('PASS: no speech, 8 manual questions, edit, 0 pain, skip, no device, landscape');
 } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
