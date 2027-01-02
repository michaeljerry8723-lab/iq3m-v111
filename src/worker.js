const json=(x,s)=>new Response(JSON.stringify(x),{status:s||200,headers:{"content-type":"application/json"}});
const validPair=s=>typeof s==="string"&&s.length===7&&s[3]==="/"&&/^[A-Z]{6}$/.test(s.slice(0,3)+s.slice(4));
async function gw(env,path,init){const base=String(env.FOREX_GATEWAY_URL||"").replace(/\/$/,"");if(!base||!env.PRICE_ACTION_GATEWAY_SECRET)throw new Error("Forex gateway not configured");const headers=Object.assign({Authorization:"Bearer "+env.PRICE_ACTION_GATEWAY_SECRET},init&&init.headers||{});const r=await fetch(base+path,Object.assign({},init||{},{headers}));const raw=await r.text().catch(()=> "");let d=null;try{d=raw?JSON.parse(raw):null;}catch{}if(!r.ok||!d||d.ok===false){const detail=d&&d.error?String(d.error):raw.slice(0,700);throw new Error("Gateway "+path+" HTTP "+r.status+" "+(detail||"empty or non-JSON response"));}return d;}
async function state(env,op,key,value,prefix){return gw(env,"/internal/price-action/state",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({op,key,value,prefix,limit:500})});}
async function getState(env,key){return (await state(env,"get",key)).value;}
async function putState(env,key,value){await state(env,"put",key,value);}
async function listState(env,prefix){const all=[];let startAfter=null;const seen=new Set();for(let page=0;page<1000;page++){const payload={op:"list",prefix,limit:500};if(startAfter)payload.startAfter=startAfter;const d=await gw(env,"/internal/price-action/state",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});if(Array.isArray(d.items))all.push(...d.items);const next=d.nextStartAfter||null;if(!next)break;if(seen.has(next))throw new Error("Storage pagination key repeated");seen.add(next);startAfter=next;}return all;}
async function candleData(env,s){if(!validPair(s))throw new Error("Regular forex pairs only");const d=await gw(env,"/internal/price-action/candles?symbol="+encodeURIComponent(s));const bars=(d.candles||[]).filter(x=>x.timestamp+60000<=Date.now()).sort((a,b)=>a.timestamp-b.timestamp);return {bars,source:d.source||"unknown"};}
async function candles(env,s){return (await candleData(env,s)).bars;}
async function send(env,chatId,text){return gw(env,"/internal/price-action/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chatId,text})});}
async function notify(env,text){return gw(env,"/internal/price-action/notify",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text})});}
async function isPaused(env){const v=await getState(env,"paused");return v===true||v==="true";}
async function pause(env,v){return putState(env,"paused",Boolean(v));}
function signalKey(symbol,time){return "signal:"+String(Date.parse(time)).padStart(13,"0")+":"+encodeURIComponent(symbol);}
function analyse(env,symbol,c){
 const last=c[c.length-1],prev=c[c.length-2],body=x=>Math.abs(x.close-x.open),range=x=>Math.max(x.high-x.low,1e-12),bull=x=>x.close>x.open,bear=x=>x.close<x.open;
 const checks={structure:{call:false,put:false},rejection:{call:false,put:false},engulfing:{call:false,put:false},momentum:{call:false,put:false},liquiditySweep:{call:false,put:false}};
 const reasons=[],warnings=[];
 const older=c.slice(-21,-11),newer=c.slice(-11,-1);
 if(Math.max(...newer.map(x=>x.high))>Math.max(...older.map(x=>x.high))&&Math.min(...newer.map(x=>x.low))>Math.min(...older.map(x=>x.low))){checks.structure.call=true;reasons.push("Higher highs and higher lows");}
 else if(Math.min(...newer.map(x=>x.low))<Math.min(...older.map(x=>x.low))&&Math.max(...newer.map(x=>x.high))<Math.max(...older.map(x=>x.high))){checks.structure.put=true;reasons.push("Lower highs and lower lows");}
 const p=c.slice(-21,-1),support=Math.min(...p.map(x=>x.low)),resistance=Math.max(...p.map(x=>x.high)),tol=Math.max((resistance-support)*.12,range(last)*.35);
 if(Math.abs(last.low-support)<=tol&&(Math.min(last.open,last.close)-last.low)/range(last)>=.45){checks.rejection.call=true;reasons.push("Support rejection");}
 if(Math.abs(last.high-resistance)<=tol&&(last.high-Math.max(last.open,last.close))/range(last)>=.45){checks.rejection.put=true;reasons.push("Resistance rejection");}
 if(bull(last)&&bear(prev)&&last.open<=prev.close&&last.close>=prev.open){checks.engulfing.call=true;reasons.push("Bullish engulfing");}
 if(bear(last)&&bull(prev)&&last.open>=prev.close&&last.close<=prev.open){checks.engulfing.put=true;reasons.push("Bearish engulfing");}
 const avg=c.slice(-11,-1).reduce((s,x)=>s+body(x),0)/10;
 if(bull(last)&&body(last)>avg*1.25){checks.momentum.call=true;reasons.push("Strong bullish body");}
 if(bear(last)&&body(last)>avg*1.25){checks.momentum.put=true;reasons.push("Strong bearish body");}
 const q=c.slice(-11,-1),hi=Math.max(...q.map(x=>x.high)),lo=Math.min(...q.map(x=>x.low));
 if(last.high>hi&&last.close<hi){checks.liquiditySweep.put=true;reasons.push("Buy-side liquidity sweep");}
 if(last.low<lo&&last.close>lo){checks.liquiditySweep.call=true;reasons.push("Sell-side liquidity sweep");}
 const results=Object.entries(checks).map(([name,v])=>({name,call:v.call,put:v.put}));
 const call=results.filter(x=>x.call).length,put=results.filter(x=>x.put).length,score=Math.max(call,put);
 let direction="NO TRADE";
 if(call>put&&put===0)direction="CALL";else if(put>call&&call===0)direction="PUT";
 if(call>0&&put>0)warnings.push("Conflicting direction evidence");
 const configured=Number(env.MIN_SIGNAL_SCORE||4)||4,floor=Math.max(1,Math.min(5,configured));
 if(score<floor){direction="NO TRADE";warnings.push("Below minimum evidence score "+floor+"/5");}
 if(call===put)warnings.push("Direction tied or absent");
 return {symbol,candleTime:last.datetime,direction,score,callScore:call,putScore:put,checks:results,reasons,warnings,entryReference:last.close,outcome:null,exitReference:null};
}
async function settle(env){
 const items=await listState(env,"signal:");
 const result={checked:0,settled:0,pending:0,errors:[],latestPending:null};
 for(const item of items){const x=item.value;if(!x||x.outcome||!["CALL","PUT"].includes(x.direction))continue;
  result.checked++;
  try{
   const target=Date.parse(x.candleTime)+60000;
   if(!Number.isFinite(target)){result.errors.push(x.symbol+": invalid signal candle time");continue;}
   const bars=await candles(env,x.symbol),exit=bars.find(b=>b.timestamp>=target);
   if(!exit){result.pending++;if(!result.latestPending)result.latestPending={symbol:x.symbol,direction:x.direction,candleTime:x.candleTime,entryReference:x.entryReference,requiredExitAt:new Date(target).toISOString(),latestAvailableCandle:bars.length?bars[bars.length-1].datetime:null};continue;}
   const px=exit.close,entry=x.entryReference,outcome=px===entry?"TIE":((x.direction==="CALL"&&px>entry)||(x.direction==="PUT"&&px<entry))?"WIN":"LOSS";
   await putState(env,item.key,Object.assign({},x,{outcome,exitReference:px,evaluatedAt:new Date().toISOString()}));result.settled++;
  }catch(e){const message=String(e&&e.message||e);result.errors.push(x.symbol+": "+message);console.error("settlement",x.symbol,message);}
 }
 await putState(env,"last_settlement",result);
 return result;
}
async function scan(env,chatId){
 if(await isPaused(env)){const summary={paused:true,checked:0,candidates:0,stale:0,errors:[]};await putState(env,"last_scan",summary);if(chatId)await send(env,chatId,"Scanner is paused. Use /pa resume.");return summary;}
 let checked=0,candidates=0,stale=0,duplicatePairs=0;const errors=[],pairDiagnostics=[];const list=String(env.WATCHLIST||"EUR/USD,GBP/USD,USD/JPY,AUD/USD,GBP/JPY,AUD/JPY,EUR/CAD").split(",").map(x=>x.trim().toUpperCase()).filter(validPair);
 for(const s of list){try{const data=await candleData(env,s),bars=data.bars,source=data.source;if(bars.length<30){pairDiagnostics.push({symbol:s,source,retrieved:bars.length,status:"insufficient_history",latestCandle:null,ageSeconds:null});errors.push(s+": fewer than 30 completed candles");continue;}const last=bars[bars.length-1],ageSeconds=Math.round((Date.now()-(last.timestamp+60000))/1000),diag={symbol:s,source,retrieved:bars.length,status:"new",latestCandle:last.datetime,ageSeconds};if(ageSeconds>150){stale++;diag.status="stale";pairDiagnostics.push(diag);continue;}const key=signalKey(s,last.datetime),exists=await getState(env,key);if(exists){duplicatePairs++;diag.status="already_processed";pairDiagnostics.push(diag);continue;}const a=analyse(env,s,bars);await putState(env,key,a);checked++;diag.status="analysed";diag.direction=a.direction;diag.score=a.score;diag.callScore=a.callScore;diag.putScore=a.putScore;diag.checks=a.checks;pairDiagnostics.push(diag);if(a.direction!=="NO TRADE"){candidates++;await notify(env,"🔎 PRICE-ACTION CANDIDATE — "+s+"\nDirection: "+a.direction+"\nExpiry study: 60 seconds\nChart: 1-minute completed candles\nEvidence: "+a.score+"/5 (heuristic, not probability)\nReference: "+a.entryReference+"\nReasons: "+a.reasons.join("; ")+"\nSHADOW ONLY — no trades placed. Provider candles may differ from Pocket Option quotes.");}}
  catch(e){pairDiagnostics.push({symbol:s,status:"error",reason:String(e&&e.message||e)});errors.push(s+": "+String(e&&e.message||e));console.error("scan",s,String(e));}}
 await settle(env);const summary={checked,candidates,stale,duplicatePairs,pairDiagnostics,errors};await putState(env,"last_scan",summary);if(chatId)await send(env,chatId,"Manual scan complete. New candles checked: "+checked+"; CALL/PUT candidates: "+candidates+"; stale pairs: "+stale+"; already processed: "+duplicatePairs+"; data issues: "+errors.length+".");return summary;
}
async function command(env,chatId,text){
 await putState(env,"subscriber_chat_id",String(chatId));
 const sub=String(text).trim().split(" ").filter(Boolean)[1]||"help";
 if(sub==="pause"){await pause(env,true);return send(env,chatId,"Price-action scanner paused.");}
 if(sub==="resume"){await pause(env,false);return send(env,chatId,"Price-action scanner resumed.");}
 if(sub==="scan"){await send(env,chatId,"Manual scan started.");return scan(env,chatId);}
 if(sub==="status"){
  const settlement=await settle(env),items=await listState(env,"signal:");
  const records=items.map(x=>({key:x.key,value:x.value})).filter(x=>x.value&&typeof x.value==="object");
  const candidates=records.filter(x=>["CALL","PUT"].includes(x.value.direction));
  const noTrade=records.filter(x=>x.value.direction==="NO TRADE");
  const settled=candidates.filter(x=>x.value.outcome),pending=candidates.filter(x=>!x.value.outcome);
  const wins=settled.filter(x=>x.value.outcome==="WIN").length,losses=settled.filter(x=>x.value.outcome==="LOSS").length,ties=settled.filter(x=>x.value.outcome==="TIE").length;
  const last=await getState(env,"last_scan");
  const latest=records.slice().sort((a,b)=>String(b.key).localeCompare(String(a.key)))[0]?.value;
  const lines=["PRICE-ACTION SCANNER","State: "+((await isPaused(env))?"PAUSED":"RUNNING"),
   "Stored analyses: "+records.length+" | CALL/PUT candidates: "+candidates.length+" | NO TRADE: "+noTrade.length,
   "Pending: "+pending.length+" | Settled: "+settled.length,
   "Wins: "+wins+" | Losses: "+losses+" | Ties: "+ties];
  if(latest)lines.push("Latest analysis: "+latest.symbol+" "+latest.direction+" ("+(latest.score??0)+"/5; CALL "+(latest.callScore??0)+", PUT "+(latest.putScore??0)+") @ "+latest.candleTime);
  if(settlement.latestPending){const p=settlement.latestPending;lines.push("Pending detail: "+p.symbol+" "+p.direction+" @ "+p.candleTime+"; waiting for completed candle from "+p.requiredExitAt+(p.latestAvailableCandle?"; latest available "+p.latestAvailableCandle:""));}
  if(settlement.errors.length){lines.push("Settlement issues:");for(const e of settlement.errors.slice(0,5))lines.push(String(e).slice(0,160));}
  if(last){lines.push("Last scan: checked "+(last.checked||0)+", candidates "+(last.candidates||0)+", stale "+(last.stale||0)+", duplicates "+(last.duplicatePairs||0)+", data issues "+((last.errors||[]).length));lines.push("Pair diagnostics:");for(const d of (last.pairDiagnostics||[]).slice(0,7)){const detail=d.reason?" — "+String(d.reason).slice(0,120):d.direction?" — "+d.direction+" (CALL "+(d.callScore||0)+", PUT "+(d.putScore||0)+")":"";lines.push(String(d.symbol||"Unknown")+": "+String(d.status||"unknown")+(d.latestCandle?" @ "+d.latestCandle:"")+detail);}if((last.errors||[]).length){lines.push("Data issue details:");for(const e of last.errors.slice(0,7))lines.push(String(e).slice(0,160));}}else lines.push("No scan recorded yet.");
  lines.push("Outcomes use a 1m candle-close proxy, not exact broker tick settlement.");
  return send(env,chatId,lines.join("\n").slice(0,3600));
 }
 return send(env,chatId,"Commands: /pa status | /pa scan | /pa pause | /pa resume\nScanner only • 1m candles • 60s expiry study • regular forex • no OTC • no auto-trading.");
}
export default {
 async fetch(request,env){
  const u=new URL(request.url);
  if(u.pathname==="/health")return json({ok:true,service:"pocket-price-action-scanner",mode:"shadow",expirySeconds:60,storage:"existing TickHub Durable Object"});
  if((u.pathname==="/internal/run"||u.pathname==="/internal/telegram")&&request.method==="POST"){
   if(request.headers.get("Authorization")!=="Bearer "+env.PRICE_ACTION_GATEWAY_SECRET)return new Response("Unauthorized",{status:401});
   const requestId=crypto.randomUUID();
   let stage=u.pathname==="/internal/telegram"?"telegram_command":"scheduled_scan";
   try{
    if(u.pathname==="/internal/run"){const result=await scan(env);return json({ok:true,result,requestId});}
    const b=await request.json().catch(()=>null);
    if(!b||b.chatId==null)return json({ok:false,error:"invalid_command",requestId},400);
    stage="telegram_command_execution";
    await command(env,String(b.chatId),String(b.text||""));
    return json({ok:true,requestId});
   }catch(e){
    const detail={ok:false,error:"scanner_runtime_exception",stage,requestId,message:String(e&&e.message||e),stack:String(e&&e.stack||"").slice(0,1800)};
    console.error("PA_DIAGNOSTIC_EXCEPTION",JSON.stringify(detail));
    return json(detail,500);
   }
  }
  return new Response("Not found",{status:404});
 },
 async scheduled(_e,env,ctx){ctx.waitUntil(scan(env).catch(e=>console.error("PA_SCHEDULED_EXCEPTION",String(e&&e.stack||e))));}
};