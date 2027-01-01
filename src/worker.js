
const json=(x,s)=>new Response(JSON.stringify(x),{status:s||200,headers:{"content-type":"application/json"}});
async function gw(env,path,init){const base=env.FOREX_GATEWAY_URL;const headers=Object.assign({Authorization:"Bearer "+env.PRICE_ACTION_GATEWAY_SECRET},init&&init.headers||{});const r=await fetch(base+path,Object.assign({},init||{},{headers}));const d=await r.json().catch(()=>null);if(!r.ok||!d||d.ok===false)throw new Error(d&&d.error||"Gateway HTTP "+r.status);return d;}
async function candles(env,s){if(!(typeof s==="string"&&s.length===7&&s[3]==="/"&&/^[A-Z]{6}$/.test(s.slice(0,3)+s.slice(4))))throw new Error("Regular forex pairs only");const d=await gw(env,"/internal/price-action/candles?symbol="+encodeURIComponent(s));return (d.candles||[]).filter(x=>x.timestamp+60000<=Date.now()).sort((a,b)=>a.timestamp-b.timestamp);}
async function send(env,chatId,text){return gw(env,"/internal/price-action/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chatId,text})});}
async function notify(env,text){return gw(env,"/internal/price-action/notify",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text})});}
async function isPaused(env){const r=await env.DB.prepare("SELECT value FROM scanner_state WHERE key='paused'").first();return r&&r.value==="true";}
async function pause(env,v){await env.DB.prepare("INSERT INTO scanner_state(key,value,updated_at) VALUES('paused',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(String(v),new Date().toISOString()).run();}
function analyse(symbol,c){
 const last=c[c.length-1],prev=c[c.length-2],body=x=>Math.abs(x.close-x.open),range=x=>Math.max(x.high-x.low,1e-12),bull=x=>x.close>x.open,bear=x=>x.close<x.open;
 const reasons=[],warnings=[];let call=0,put=0;
 const older=c.slice(-21,-11),newer=c.slice(-11,-1);
 if(Math.max(...newer.map(x=>x.high))>Math.max(...older.map(x=>x.high))&&Math.min(...newer.map(x=>x.low))>Math.min(...older.map(x=>x.low))){call++;reasons.push("Higher highs and higher lows");}
 else if(Math.min(...newer.map(x=>x.low))<Math.min(...older.map(x=>x.low))&&Math.max(...newer.map(x=>x.high))<Math.max(...older.map(x=>x.high))){put++;reasons.push("Lower highs and lower lows");}
 const p=c.slice(-21,-1),support=Math.min(...p.map(x=>x.low)),resistance=Math.max(...p.map(x=>x.high)),tol=Math.max((resistance-support)*.12,range(last)*.35);
 if(Math.abs(last.low-support)<=tol&&(Math.min(last.open,last.close)-last.low)/range(last)>=.45){call++;reasons.push("Support rejection");}
 if(Math.abs(last.high-resistance)<=tol&&(last.high-Math.max(last.open,last.close))/range(last)>=.45){put++;reasons.push("Resistance rejection");}
 if(bull(last)&&bear(prev)&&last.open<=prev.close&&last.close>=prev.open){call++;reasons.push("Bullish engulfing");}
 if(bear(last)&&bull(prev)&&last.open>=prev.close&&last.close<=prev.open){put++;reasons.push("Bearish engulfing");}
 const avg=c.slice(-11,-1).reduce((s,x)=>s+body(x),0)/10;
 if(bull(last)&&body(last)>avg*1.25){call++;reasons.push("Strong bullish body");}
 if(bear(last)&&body(last)>avg*1.25){put++;reasons.push("Strong bearish body");}
 const q=c.slice(-11,-1),hi=Math.max(...q.map(x=>x.high)),lo=Math.min(...q.map(x=>x.low));
 if(last.high>hi&&last.close<hi){put++;reasons.push("Buy-side liquidity sweep");}
 if(last.low<lo&&last.close>lo){call++;reasons.push("Sell-side liquidity sweep");}
 const score=Math.max(call,put);let direction="NO TRADE";
 if(call>put&&put===0)direction="CALL";else if(put>call&&call===0)direction="PUT";
 if(call>0&&put>0)warnings.push("Conflicting direction evidence");
 if(score<Number(env.MIN_SIGNAL_SCORE||4)){direction="NO TRADE";warnings.push("Below minimum evidence score");}
 if(call===put)warnings.push("Direction tied or absent");
 return {symbol,candleTime:last.datetime,direction,score,reasons,warnings,entryReference:last.close};
}
async function settle(env){
 const q=await env.DB.prepare("SELECT id,symbol,candle_time,direction,entry_reference FROM signals WHERE direction IN ('CALL','PUT') AND outcome IS NULL").all();
 for(const x of q.results||[]){try{const bars=await candles(env,x.symbol),target=Date.parse(x.candle_time)+60000,exit=bars.find(b=>b.timestamp>=target);if(!exit)continue;const px=exit.close,entry=x.entry_reference,outcome=px===entry?"TIE":((x.direction==="CALL"&&px>entry)||(x.direction==="PUT"&&px<entry))?"WIN":"LOSS";await env.DB.prepare("UPDATE signals SET outcome=?,exit_reference=?,evaluated_at=? WHERE id=? AND outcome IS NULL").bind(outcome,px,new Date().toISOString(),x.id).run();}catch(e){console.error("settlement",x.id,String(e));}}
}
async function scan(env,chatId){
 if(await isPaused(env)){const summary={paused:true,checked:0,candidates:0,stale:0,errors:[]};await env.DB.prepare("INSERT INTO scanner_state(key,value,updated_at) VALUES('last_scan',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(JSON.stringify(summary),new Date().toISOString()).run();if(chatId)await send(env,chatId,"Scanner is paused. Use /pa resume.");return summary;}
 let checked=0,candidates=0,stale=0;const errors=[];const list=String(env.WATCHLIST||"EUR/USD,GBP/USD,USD/JPY,AUD/USD").split(",").map(x=>x.trim().toUpperCase());
 for(const s of list){try{const bars=await candles(env,s);if(bars.length<30){errors.push(s+": fewer than 30 completed candles");continue;}const last=bars[bars.length-1];if(Date.now()-(last.timestamp+60000)>150000){stale++;continue;}const exists=await env.DB.prepare("SELECT id FROM signals WHERE symbol=? AND candle_time=?").bind(s,last.datetime).first();if(exists)continue;const a=analyse(s,bars);await env.DB.prepare("INSERT OR IGNORE INTO signals(symbol,candle_time,direction,score,entry_reference,reasons_json,warnings_json) VALUES(?,?,?,?,?,?,?)").bind(a.symbol,a.candleTime,a.direction,a.score,a.entryReference,JSON.stringify(a.reasons),JSON.stringify(a.warnings)).run();checked++;if(a.direction!=="NO TRADE"){candidates++;await notify(env,"🔎 PRICE-ACTION CANDIDATE — "+s+"\nDirection: "+a.direction+"\nExpiry study: 60 seconds\nChart: 1-minute completed candles\nEvidence: "+a.score+"/6 (heuristic, not probability)\nReference: "+a.entryReference+"\nReasons: "+a.reasons.join("; ")+"\nSHADOW ONLY — no trades placed. Tiingo may differ from Pocket Option quotes.");}}catch(e){errors.push(s+": "+String(e&&e.message||e));console.error("scan",s,String(e));}}
 await settle(env);const summary={checked,candidates,stale,errors};await env.DB.prepare("INSERT INTO scanner_state(key,value,updated_at) VALUES('last_scan',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(JSON.stringify(summary),new Date().toISOString()).run();if(chatId)await send(env,chatId,"Manual scan complete. New candles checked: "+checked+"; CALL/PUT candidates: "+candidates+"; stale pairs: "+stale+"; data issues: "+errors.length+".");return summary;
}
async function command(env,chatId,text){const sub=String(text).trim().split(" ")[1]||"help";
 if(sub==="pause"){await pause(env,true);return send(env,chatId,"Price-action scanner paused.");}
 if(sub==="resume"){await pause(env,false);return send(env,chatId,"Price-action scanner resumed.");}
 if(sub==="scan"){await send(env,chatId,"Manual scan started.");return scan(env,chatId);}
 if(sub==="status"){const s=await env.DB.prepare("SELECT COUNT(*) total,SUM(CASE WHEN outcome='WIN' THEN 1 ELSE 0 END) wins,SUM(CASE WHEN outcome='LOSS' THEN 1 ELSE 0 END) losses,SUM(CASE WHEN outcome='TIE' THEN 1 ELSE 0 END) ties FROM signals WHERE outcome IS NOT NULL").first();return send(env,chatId,"PRICE-ACTION SCANNER\nState: "+((await isPaused(env))?"PAUSED":"RUNNING")+"\nSettled: "+(s.total||0)+" | Wins: "+(s.wins||0)+" | Losses: "+(s.losses||0)+" | Ties: "+(s.ties||0)+"\nOutcomes use 1m candle-close proxy, not exact broker tick settlement.");}
 return send(env,chatId,"Commands: /pa status | /pa scan | /pa pause | /pa resume\nScanner only • 1m candles • 60s expiry study • regular forex • no OTC • no auto-trading.");
}
export default {
 async fetch(request,env){const u=new URL(request.url);if(u.pathname==="/health")return json({ok:true,service:"pocket-price-action-scanner",mode:"shadow",expirySeconds:60});if(u.pathname==="/internal/run"&&request.method==="POST"){if(request.headers.get("Authorization")!=="Bearer "+env.PRICE_ACTION_GATEWAY_SECRET)return new Response("Unauthorized",{status:401});const result=await scan(env);return json({ok:true,result});}if(u.pathname==="/internal/telegram"&&request.method==="POST"){if(request.headers.get("Authorization")!=="Bearer "+env.PRICE_ACTION_GATEWAY_SECRET)return new Response("Unauthorized",{status:401});const b=await request.json().catch(()=>null);if(!b||b.chatId==null)return json({ok:false,error:"invalid_command"},400);await command(env,String(b.chatId),String(b.text||""));return json({ok:true});}return new Response("Not found",{status:404});},
 async scheduled(_e,env,ctx){ctx.waitUntil(scan(env));}
};
