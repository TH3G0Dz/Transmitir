// Synthetic WebRTC test. Only the ephemeral public key and aggregate counters leave the runner.
const fs = require('node:fs');
const { webcrypto: { subtle } } = require('node:crypto');
const root = 'https://th-transmissoes.earlycurl4.chatgpt.site/';
const keyPath = process.env.RUNNER_TEMP + '/viewer.jwk';
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const curve = {name:'ECDH',namedCurve:'P-256'};
async function prepare() {
  const pair = await subtle.generateKey(curve,true,['deriveKey']);
  const id = Buffer.from(await subtle.exportKey('raw',pair.publicKey)).toString('base64url');
  fs.writeFileSync(keyPath,JSON.stringify(await subtle.exportKey('jwk',pair.privateKey)),{mode:0o600});
  fs.writeFileSync('public.txt',id);
  fs.appendFileSync(process.env.GITHUB_OUTPUT,'id='+id+'\n');
}
async function test() {
  const {chromium} = require('playwright-core');
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,
    args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
  try {
    const control = await browser.newPage();
    await control.goto(root);
    await control.evaluate(async ({jwk,id,run})=>{
      const {RoomSignal}=await import('/js/webrtc/room-signal.js');
      const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDH',namedCurve:'P-256'},false,['deriveKey']);
      const bus=new RoomSignal({key,id});
      bus.addEventListener('signal',({detail})=>{
        if(detail.type==='answer'&&!window.invite&&typeof detail.url==='string'){
          window.invite=detail.url;
          window.report=async stats=>{bus.send({type:'offer',target:detail.from,stats});await bus.outbox};
        }
      });
      await bus.connect({roomId:'test-'+run});
    },{jwk:JSON.parse(fs.readFileSync(keyPath)),id:fs.readFileSync('public.txt','utf8'),run:process.env.GITHUB_RUN_ID});
    fs.unlinkSync(keyPath);
    console.log('Ready for encrypted invite');
    await control.waitForFunction(()=>!!window.invite,null,{timeout:900000});
    const url=await control.evaluate(()=>window.invite);
    if(!url.startsWith(root+'#room=')||!/^#room=[a-f0-9-]{36}&key=[\w-]{87}$/.test(new URL(url).hash))throw Error();
    const report=async stats=>{
      console.log(JSON.stringify(stats));
      await control.evaluate(stats=>window.report(stats),stats).catch(()=>{});
    };
    const readers=[];
    async function enter() {
      const page=await browser.newPage();
      await page.addInitScript(()=>{
        window.states=[];
        window.RTCPeerConnection=class extends RTCPeerConnection{
          constructor(...args){
            super(...args);
            window.currentPeer=this;
            this.addEventListener('connectionstatechange',()=>window.states.push(this.connectionState));
          }
        };
      });
      await page.goto(url);
      try {
        await page.waitForFunction(()=>document.querySelector('video')?.getVideoPlaybackQuality().totalVideoFrames>2,null,{timeout:95000});
      } catch {
        await report({failedJoin:readers.length+1,states:await page.evaluate(()=>window.states)});
        throw Error();
      }
      readers.push({page,last:0,stalls:0,maxFreeze:0});
    }
    await report({accepted:true});
    await enter();
    const start=performance.now();
    let lastReport=-60;
    while(true){
      const seconds=Math.floor((performance.now()-start)/1000);
      const stats=[];
      for(const reader of readers){
        const row=await reader.page.evaluate(async ()=>{
          const video=document.querySelector('video');
          const stats=[...(await window.currentPeer.getStats()).values()];
          const v=stats.find(x=>x.type==='inbound-rtp'&&x.kind==='video');
          const a=stats.find(x=>x.type==='inbound-rtp'&&x.kind==='audio');
          return {frames:video.getVideoPlaybackQuality().totalVideoFrames,decoded:v?.framesDecoded,audio:a?.packetsReceived,
            freezes:v?.freezeCount,freezeSeconds:v?.totalFreezesDuration,states:window.states.slice(-20)};
        });
        if(row.frames<=reader.last) reader.stalls++;
        reader.last=row.frames;
        stats.push({...row,stalls:reader.stalls});
      }
      if(seconds-lastReport>=60||seconds>=3605){
        await report({seconds,stats});
        lastReport=seconds;
      }
      if(seconds>=1805&&readers.length===1){
        await enter();
        await report({secondAt:Math.floor((performance.now()-start)/1000),sameInvite:true});
      }
      if(seconds>=3605){
        if(stats.length!==2||stats.some(s=>s.stalls||s.states.includes('failed')||s.states.includes('disconnected')||!s.audio||!s.decoded))process.exitCode=1;
        await sleep(1500);
        break;
      }
      await sleep(5000);
    }
  } finally {await browser.close()}
}
(process.argv[2]==='key'?prepare():test()).catch(()=>{console.error('WebRTC test failed. Private parameters omitted.');process.exitCode=1});
