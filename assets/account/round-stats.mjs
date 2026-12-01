// Private, transactional statistics. No inventory mutations and no public inventory projection.
import {doc,getDocFromServer,getDocsFromServer,collection,query,where,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-firestore.js';
import {canonical,digest} from './app-snapshot.mjs?mcp=4443cb952a659be46557';
import {berlinPeriod,serverPeriod} from './rounds.mjs?mcp=4443cb952a659be46557';
const own=(o,k)=>Object.hasOwn(o,k),copy=x=>structuredClone(x),natural=x=>Number.isSafeInteger(x)&&x>=0;
export function inventories(data){const out={'mcp:mcp':data.collections.mcp.owned};for(const [world,key]of [['pocket','pocket'],['live','live'],['lc','lorcana'],['op','onepiece']])for(const [id,set]of Object.entries(data.collections[key].sets))out[world+':'+id]=set.owned;return out;}
function presence(data){return Object.fromEntries(Object.entries(inventories(data)).filter(([,v])=>Object.values(v).some(n=>n>0)).map(([k,v])=>[k,Object.keys(v).filter(id=>v[id]>0)]));}
function baselineData(b){const d={collections:{mcp:{owned:{}},pocket:{sets:{}},live:{sets:{}},lorcana:{sets:{}},onepiece:{sets:{}}}};for(const [key,ids]of Object.entries(b)){const n=key.indexOf(':'),w=key.slice(0,n),id=key.slice(n+1),owned=Object.fromEntries(ids.map(id=>[id,1]));if(w==='mcp')d.collections.mcp.owned=owned;else d.collections[{lc:'lorcana',op:'onepiece'}[w]||w].sets[id]={owned};}return d;}
export function initialStats(data,period,project,evidence){const state={schema:1,sincePeriod:period,baseline:presence(data),first:{},months:{},gifts:{},giftSince:period,giftCoverage:false,...(evidence?{baselineEvidence:copy(evidence)}:{})};return updateStats(state,data,data,'baseline',period,project);}
export function rebaseImport(state,data,evidence){const s=copy(state);for(const [key,ids]of Object.entries(presence(data)))if(!own(s.first,key)){s.baseline[key]=ids;if(s.baselineEvidence)delete s.baselineEvidence[key];if(evidence?.[key])(s.baselineEvidence??={})[key]=copy(evidence[key]);}return s;}
export function validateStats(s){if(s?.schema!==1||!/^\d{4}-\d{2}$/.test(s.sincePeriod)||!/^\d{4}-\d{2}$/.test(s.giftSince)||!s.baseline||!s.first||!s.months||!s.gifts||typeof s.giftCoverage!=='boolean'||!s.current||![s.current.complete,s.current.cards].every(n=>n===null||natural(n))||!natural(s.current.unknown)||[s.baseline,s.first,s.months,s.gifts].some(x=>Array.isArray(x)||typeof x!=='object')||Object.values(s.baseline).some(ids=>!Array.isArray(ids)||ids.some(id=>typeof id!=='string'))||Object.values(s.first).some(v=>!['baseline','earned','unresolved'].includes(v.kind))||Object.values(s.months).some(v=>!natural(v.sets)||!natural(v.gifts)||typeof v.gap!=='boolean')||new TextEncoder().encode(JSON.stringify(s)).length>600000)throw Error('Sammlerrunden-Auswertung unbekannt oder zu groß · Original bleibt erhalten');return reconciliationShape(s);}
function month(s,p){return own(s.months,p)?s.months[p]:(s.months[p]={sets:0,gifts:0,gap:false});}
function reconciliationShape(s){
 const map=x=>x&&typeof x==='object'&&!Array.isArray(x),period=x=>typeof x==='string'&&/^\d{4}-\d{2}$/.test(x);
 if(s.baselineEvidence!==undefined&&(!map(s.baselineEvidence)||Object.values(s.baselineEvidence).some(e=>!map(e)||!period(e.period)||typeof e.sourceImport!=='string'||!/^[a-f0-9]{64}$/.test(e.catalogueHash))))throw Error('Katalognachweise unklar');
 if(s.reconciliations!==undefined&&(!map(s.reconciliations)||Object.values(s.reconciliations).some(r=>!map(r)||typeof r.operationId!=='string'||!/^[a-f0-9]{64}$/.test(r.basisHash)||!/^[a-f0-9]{64}$/.test(r.catalogueHash))))throw Error('Abgleichbelege unklar');
 for(const r of Object.values(s.first))if(r.uncertainFrom!==undefined&&(!period(r.uncertainFrom)||!period(r.uncertainThrough)||r.uncertainFrom>r.uncertainThrough))throw Error('Ungeklärter Zeitraum unklar');
 for(const m of Object.values(s.months))if(m.completionGaps!==undefined&&(!Array.isArray(m.completionGaps)||m.completionGaps.some(k=>typeof k!=='string')||typeof m.preExistingGap!=='boolean'))throw Error('Monatslücken unklar');return s;
}
export function updateStats(original,before,after,kind,period,project){const s=copy(original),base=project(baselineData(s.baseline)),old=project(before),next=project(after),beforeInv=inventories(before),afterInv=inventories(after),earned=['open','trade-wish','card-accept'].includes(kind);
 for(const [key,row]of Object.entries(next.sets)){
  if(own(s.first,key))continue;
  if(base.sets[key]?.complete){s.first[key]={kind:'baseline'};continue;}
  if(earned&&row.unknown&&Object.entries(afterInv[key]||{}).some(([id,n])=>n>(beforeInv[key]?.[id]||0))){month(s,period).gap=true;s.first[key]={kind:'unresolved'};continue;}
  if(!row.complete)continue;
  if(earned&&(!old.sets[key]||!old.sets[key].unknown&&!old.sets[key].complete)&&!base.sets[key]?.unknown){s.first[key]={kind:'earned',period};month(s,period).sets++;}
  else if(kind!=='baseline'&&kind!=='refresh')s.first[key]={kind:'unresolved'};
 }
 s.current={complete:next.complete,cards:next.cards,unknown:next.unknown};return validateStats(s);
}
export function recordGift(original,gift,period){const s=copy(original),g=gift;if(!g||g.state!=='accepted'||g.card?.category!=='regular'||String(g.card.cardId).startsWith('mcp-promo:')||!natural(g.quantity)||g.quantity<1||!g.id||!g.sendProof||!g.acceptedAt)throw Error('Kein endgültiger regulärer Geschenkbeleg');const binding=JSON.stringify([g.quantity,g.sendOp,g.sendProof,g.acceptedAt]);if(own(s.gifts,g.id)){if(s.gifts[g.id]!==binding)throw Error('Geschenkbeleg geändert');return s;}Object.defineProperty(s.gifts,g.id,{value:binding,enumerable:true,writable:true,configurable:true});s.giftSince=period<s.giftSince?period:s.giftSince;month(s,period).gifts+=g.quantity;return validateStats(s);}
export function observeCompletionGaps(original,data,period,project,{includePrevious=true}={}){
 const s=copy(original),next=project(data),previous=period.endsWith('-01')?(Number(period.slice(0,4))-1)+'-12':period.slice(0,5)+String(Number(period.slice(5))-1).padStart(2,'0');
 for(const [key,row]of Object.entries(next.sets)){
  if(row.unknown||!row.complete||['baseline','earned'].includes(s.first[key]?.kind))continue;
  const first=s.first[key]??={kind:'unresolved'};
  first.uncertainFrom??=s.baselineEvidence?.[key]?.period||s.sincePeriod;first.uncertainThrough??=period;
  for(const p of includePrevious?[previous,period]:[period])if(p>=first.uncertainFrom&&p<=first.uncertainThrough){const m=month(s,p);if(!Array.isArray(m.completionGaps)){m.preExistingGap=m.gap;m.completionGaps=[];}if(!m.completionGaps.includes(key))m.completionGaps.push(key);m.gap=true;}
 }return validateStats(s);
}
export function reconciliationCheck(s,data,key,period,project,{catalogueHash,sourceImport,reviewed=false}={}){
 validateStats(s);if(!/^(?:mcp|pocket|live|lc|op):[^\s]{1,100}$/.test(key))return{eligible:false,reason:'Kein reguläres Set'};
 const first=s.first[key];if(['earned','baseline'].includes(first?.kind))return{eligible:false,reason:'Bereits dauerhaft erfasst'};
 const base=project(baselineData(s.baseline)).sets[key],next=project(data).sets[key],e=s.baselineEvidence?.[key];
 if(!base||base.unknown||base.complete||!next?.complete||next.unknown)return{eligible:false,reason:'Keine vollständige unveränderte Katalogklammer'};
 if(e&&e.sourceImport!==sourceImport)return{eligible:false,reason:'Importkontext der Ausgangsbasis geändert'};
 if(!/^[a-f0-9]{64}$/.test(catalogueHash||''))return{eligible:false,reason:'Katalognachweis fehlt'};
 const start=e?e.period:reviewed?s.sincePeriod:undefined;
 if(start!==period||s.sincePeriod!==period)return{eligible:false,reason:'Monat der Klammer nicht eindeutig'};
 if(e?e.catalogueHash!==catalogueHash:!reviewed)return{eligible:false,reason:'Basiskatalog oder Importkontext ungeklärt'};
 return{eligible:true,period,previous:first?.kind||'',reason:'same-period-incomplete-to-complete'};
}
export function promoteCompletion(original,key,period,receipt){
 const s=copy(original),old=s.first[key];if(['earned','baseline'].includes(old?.kind))throw Error('Set bereits erfasst');
 (s.reconciliations??={})[key]={...copy(receipt),previous:copy(old||null)};
 s.first[key]={kind:'earned',period,source:'reconciled',operationId:receipt.operationId};month(s,period).sets++;
 const m=month(s,period);if(Array.isArray(m.completionGaps)){m.completionGaps=m.completionGaps.filter(k=>k!==key);const other=Object.entries(s.first).some(([k,v])=>k!==key&&v.kind==='unresolved'&&(!v.uncertainFrom||period>=v.uncertainFrom&&period<=v.uncertainThrough));m.gap=!!m.preExistingGap||m.completionGaps.length>0||other;}
 return validateStats(s);
}
export function statsFor(s,p){if(!s)return null;validateStats(s);return{sets:p>=s.sincePeriod&&!s.months[p]?.gap?(s.months[p]?.sets||0):null,gifts:s.giftCoverage&&p>=s.giftSince?(s.months[p]?.gifts||0):null,since:s.sincePeriod,complete:s.current.complete,cards:s.current.cards,unknown:s.current.unknown};}
const root=(a,uid,...p)=>a.production?['users',uid,...p]:['integrationTests','v150','players',uid,...p];
export async function metricsAvailable(a){try{await getDocFromServer(doc(a.db,...root(a,a.auth.currentUser.uid,'roundStats','state')));return true;}catch(e){if(e.code==='permission-denied')return false;throw e;}}
export async function reconciliationAvailable(a){try{await getDocFromServer(doc(a.db,...root(a,a.auth.currentUser.uid,'roundReconcileCapability','current')));return true;}catch(e){if(e.code==='permission-denied')return false;throw e;}}
export function createRoundMetrics(a,{project,scope=()=>a.auth.currentUser?.uid,prefix='',now=()=>new Date(),reconcile=false,idle=()=>true}={}){
 const uid=a.auth.currentUser?.uid,ref=doc(a.db,...root(a,uid,'roundStats','state')),meta=doc(a.db,...root(a,uid));
 function guard(){if(prefix.includes('mcp_dev_v1:')||prefix.includes('mcp_v150_stage:')&&a.production||!uid||scope()!==uid||a.auth.currentUser?.uid!==uid||!a.auth.currentUser.emailVerified||!a.online||a.live||a.cache?.meta?.deletionRequested||globalThis.document?.documentElement?.dataset?.mcpBuild==='developer')throw Error('Auswertung nur im eigenen verbundenen Konto');}
 const read=snap=>{if(!snap.exists())return null;const d=snap.data(),s=validateStats(JSON.parse(d.payload)),earned=Object.fromEntries(Object.entries(s.first).filter(([,v])=>v.kind==='earned').map(([k,v])=>[k,v.period])),base=Object.fromEntries(Object.entries(s.first).filter(([,v])=>v.kind!=='earned').map(([k,v])=>[k,v.kind]));if(canonical(earned)!==canonical(d.earnedSets)||canonical(base)!==canonical(d.baseSets))throw Error('Auswertungsbelege widersprüchlich');for(const [p,n]of Object.entries(d.knownMonthSets||{}))if(n!==null&&(!natural(n)||n!==(s.months[p]?.sets||0)))throw Error('Monatsbelege widersprüchlich');return s;};
 async function hashes(data){const rows=project(data).sets,out={};for(const [key,row]of Object.entries(rows))if(!row.unknown&&typeof row.catalogue==='string')out[key]=await digest(row.catalogue);return out;}
 async function evidence(data,period){if(!reconcile)return undefined;const out={};for(const [key,catalogueHash]of Object.entries(await hashes(data)))out[key]={catalogueHash,sourceImport:a.cache.meta.importDigest||'',period};return out;}
 function knownCounts(state,old){const previous=old?.knownMonthSets||old?.monthSets||{};return Object.fromEntries(Object.entries(state.months).map(([p,m])=>[p,previous[p]===null?null:m.sets]));}
 function envelope(state,old,revision,op,mode,giftId='',proof){const known=reconcile?knownCounts(state,old):null;return{schema:1,sourceImport:a.cache.meta.importDigest||'',startedAt:old?.startedAt||serverTimestamp(),revision:(old?.revision||0)+1,payload:JSON.stringify(validateStats(state)),sincePeriod:state.sincePeriod,earnedSets:Object.fromEntries(Object.entries(state.first).filter(([,v])=>v.kind==='earned').map(([k,v])=>[k,v.period])),baseSets:Object.fromEntries(Object.entries(state.first).filter(([,v])=>v.kind!=='earned').map(([k,v])=>[k,v.kind])),currentSets:state.current.complete,cards:state.current.cards,unknown:state.current.unknown,monthSets:Object.fromEntries(Object.entries(state.months).map(([p,m])=>[p,m.gap?null:known?known[p]:m.sets])),monthGifts:Object.fromEntries(Object.entries(state.months).map(([p,m])=>[p,m.gifts])),giftCoverage:state.giftCoverage,giftSince:state.giftSince,gameRevision:revision,lastOp:op,mode,giftId,updatedAt:serverTimestamp(),...(known?{knownMonthSets:known}:{}),...(proof?{reconcile:proof}:mode==='coverage'&&old?.reconcile?{reconcile:copy(old.reconcile)}:{})};}
 async function prepare(tx,owner,old,next,data,operationId,period,event){
  guard();if(owner!==uid||a.cache?.meta.revision!==old.revision||a.cache.meta.dataDigest!==old.dataDigest)throw Error('Statistikbasis gehört zu anderem Spielstand');
  const snap=await tx.get(ref);guard();const before=a.cache.data,proofs=await evidence(before,period),state=read(snap)||initialStats(before,period,project,proofs),based=snap.exists()&&snap.data().sourceImport!==(a.cache.meta.importDigest||'')?rebaseImport(state,before,proofs):state;
  if(event.kind==='round-reconcile'){
   if(!reconcile||!idle()||!snap.exists())throw Error('Abgleich nicht freigegeben oder anderer Vorgang offen');
   const t=event.ticket,month=t?.period;await verifyTicket(t,snap,before,month);if(operationId!==t.operationId||next.dataDigest!==old.dataDigest)throw Error('Abgleich darf Bestand nicht ändern');
   const value=promoteCompletion(based,t.key,month,{operationId,basisHash:t.basisHash,catalogueHash:t.catalogueHash,basisRevision:t.statsRevision,gameRevision:t.gameRevision,reason:'same-period-incomplete-to-complete'});
   const known=snap.data().knownMonthSets||snap.data().monthSets,count=known[month]??(own(known,month)?null:0);if(!natural(count))throw Error('Monatszähler ohne gesicherte Ausgangszahl');
   const r={key:t.key,period:month,previous:t.previous,fromRevision:t.statsRevision,fromGameRevision:t.gameRevision,basisHash:t.basisHash,catalogueHash:t.catalogueHash,operationId,previousCount:count};
   return()=>tx.set(ref,envelope(value,snap.data(),next.revision,operationId,'reconcile','',r));
  }
  let updated=updateStats(based,before,data,event.kind,period,project);if(reconcile)updated=observeCompletionGaps(updated,data,period,project,{includePrevious:false});
  const value=envelope(updated,snap.data(),next.revision,operationId,'game');return()=>tx.set(ref,value);
 }
 async function summary(p,tx){guard();const s=await (tx?tx.get(ref):getDocFromServer(ref));guard();const info=statsFor(read(s),p);if(info&&s.data().knownMonthSets?.[p]===null)info.sets=null;return info?{...info,sinceAt:s.data().startedAt.toDate().toISOString(),sinceStamp:s.data().startedAt}:null;}
 async function verifyTicket(t,snap,data,period){
  guard();if(!t||t.uid!==uid||t.period!==period||t.statsRevision!==snap.data().revision||t.gameRevision!==a.cache.meta.revision||t.dataDigest!==a.cache.meta.dataDigest||t.sourceImport!==(a.cache.meta.importDigest||'')||snap.data().sourceImport!==t.sourceImport||t.startedAt!==snap.data().startedAt.toDate().toISOString()||t.basisHash!==await digest(snap.data().payload))throw Error('Abgleichbeleg veraltet oder anderer Kontokontext');
  const h=(await hashes(data))[t.key];if(h!==t.catalogueHash)throw Error('Katalog seit Vorschau geändert');
  const check=reconciliationCheck(read(snap),data,t.key,period,project,{catalogueHash:h,sourceImport:t.sourceImport,reviewed:t.reviewed===true});
  if(!check.eligible||check.previous!==t.previous)throw Error(check.reason||'Abgleichvoraussetzung geändert');
 }
 async function previewReconciliation(key,{review}={}){
  guard();if(!reconcile)throw Error('Abgleich noch nicht freigegeben');await a.load();guard();const snap=await getDocFromServer(ref);if(!snap.exists())throw Error('Gesicherte Ausgangsbasis fehlt');
  const s=read(snap);if(s.first[key]?.kind==='earned')return{alreadyRecorded:true,key,period:s.first[key].period};
  if(snap.data().sourceImport!==(a.cache.meta.importDigest||''))return{eligible:false,key,reason:'Importkontext seit Basis geändert'};
  const period=await serverPeriod(a),basisHash=await digest(snap.data().payload),catalogueHash=(await hashes(a.cache.data))[key],sourceImport=a.cache.meta.importDigest||'',startedAt=snap.data().startedAt.toDate().toISOString();
  let reviewed=false;if(review){reviewed=review.uid===uid&&review.key===key&&review.period===period&&review.statsRevision===snap.data().revision&&review.gameRevision===a.cache.meta.revision&&review.basisHash===basisHash&&review.sourceImport===sourceImport&&review.catalogueHash===catalogueHash&&review.startedAt===startedAt&&review.reason==='same-period-operator-reviewed';if(!reviewed)throw Error('Einzelprüfung passt nicht zur frischen Vorschau');}
  const check=reconciliationCheck(s,a.cache.data,key,period,project,{catalogueHash,sourceImport,reviewed});if(!check.eligible){const structural=reconciliationCheck(s,a.cache.data,key,period,project,{catalogueHash,sourceImport,reviewed:true}),known=(snap.data().knownMonthSets||snap.data().monthSets)[period];return{eligible:false,key,reason:check.reason,...(structural.eligible&&known!==null?{reviewCandidate:{uid,key,period,statsRevision:snap.data().revision,gameRevision:a.cache.meta.revision,basisHash,catalogueHash,sourceImport,startedAt,reason:'same-period-operator-reviewed'}}:{})};}
  const count=(snap.data().knownMonthSets||snap.data().monthSets)[period];if(count===null)return{eligible:false,key,reason:'Monatszähler nicht verlässlich erfasst'};
  return{eligible:true,uid,key,period,statsRevision:snap.data().revision,gameRevision:a.cache.meta.revision,dataDigest:a.cache.meta.dataDigest,sourceImport,startedAt,basisHash,catalogueHash,previous:check.previous,reviewed,operationId:'round-fix-'+(await digest(uid+'\0'+key)).slice(0,40)};
 }
 async function resolveReconciliation(t){guard();if(!t||t.uid!==uid)throw Error('Anderer Kontokontext');const [snap,op]=await Promise.all([getDocFromServer(ref),getDocFromServer(doc(a.db,...root(a,uid,'operations',t.operationId)))]);guard();const s=read(snap);return!!op.exists()&&op.data().binding?.proof===await digest(canonical(t))&&s?.first[t.key]?.kind==='earned'&&s.reconciliations?.[t.key]?.operationId===t.operationId;}
 async function reconcileCompletion(t){
  guard();if(!reconcile||!idle())throw Error('Abgleich nicht freigegeben oder anderer Vorgang offen');if(await resolveReconciliation(t))return{alreadyRecorded:true};
  await a.load();guard();if(a.status!=='Gespeichert')throw Error('Nur Ansicht: aktives Gerät zuerst übernehmen');const snap=await getDocFromServer(ref),period=await serverPeriod(a);await verifyTicket(t,snap,a.cache.data,period);
  return a.commitGame(copy(a.cache.data),{operationId:t.operationId,expected:a.cache.meta,kind:'save',binding:{uid,kind:'game-save',source:a.cache.meta.dataDigest,proof:await digest(canonical(t)),units:0},statsEvent:{kind:'round-reconcile',ticket:t}});
 }
 async function sync(){guard();await a.load();guard();let p=berlinPeriod(now());async function baseline(){return runTransaction(a.db,async tx=>{const [m,snap]=await Promise.all([tx.get(meta),tx.get(ref)]);guard();if(m.data().dataDigest!==a.cache.meta.dataDigest||m.data().deletionRequested)throw Error('Aktuellen Kontostand laden');const data=a.cache.data,proofs=await evidence(data,p),state=read(snap)||initialStats(data,p,project,proofs),based=snap.exists()&&snap.data().sourceImport!==(a.cache.meta.importDigest||'')?rebaseImport(state,data,proofs):state;let updated=updateStats(based,data,data,'refresh',p,project);if(reconcile)updated=observeCompletionGaps(updated,data,p,project);if(!snap.exists()||JSON.stringify(updated)!==JSON.stringify(state)||snap.data().gameRevision!==m.data().revision||snap.data().lastOp!==m.data().lastOp||snap.data().sourceImport!==(a.cache.meta.importDigest||''))tx.set(ref,envelope(updated,snap.data(),m.data().revision,m.data().lastOp,'refresh'));return updated;});}let seen;try{seen=await baseline();}catch(e){if(e.code!=='permission-denied')throw e;p=await serverPeriod(a);seen=await baseline();}
  if(reconcile&&a.status==='Gespeichert'&&idle()){for(const key of Object.keys(seen.first).filter(k=>seen.first[k].kind==='unresolved'&&seen.baselineEvidence?.[k])){const t=await previewReconciliation(key);if(t.eligible)await reconcileCompletion(t);}}
  let gifts;try{gifts=await getDocsFromServer(query(collection(a.db,'cardGifts'),where('sender','==',uid)));guard();}catch(e){if(e.code==='permission-denied')return;throw e;}
  for(const item of gifts.docs){const g=item.data();if(g.state!=='accepted'||own(seen.gifts,item.id))continue;await runTransaction(a.db,async tx=>{const mark=doc(a.db,...root(a,uid,'roundGiftMarks',item.id));const [snap,gs,op,marked]=await Promise.all([tx.get(ref),tx.get(item.ref),tx.get(doc(a.db,...root(a,uid,'operations',g.sendOp))),tx.get(mark)]);guard();const live=gs.data(),receipt=op.data();if(live.sender!==uid||live.state!=='accepted'||receipt?.revision!==live.sendRevision||receipt?.binding?.proof!==live.sendProof)throw Error('Geschenkbeleg unklar · keine Gutschrift der Kennzahl');const state=read(snap),gift={...live,id:item.id,acceptedAt:live.acceptedAt.toDate().toISOString()},updated=recordGift(state,gift,berlinPeriod(live.acceptedAt.toDate()));if(marked.exists()){if(!own(state.gifts,item.id))throw Error('Geschenkzähler und Beleg widersprüchlich');return;}if(JSON.stringify(updated)!==JSON.stringify(state)){tx.set(ref,envelope(updated,snap.data(),snap.data().gameRevision,snap.data().lastOp,'gift',item.id));tx.set(mark,{period:berlinPeriod(live.acceptedAt.toDate()),quantity:live.quantity,proof:live.sendProof});}});}
  await runTransaction(a.db,async tx=>{const snap=await tx.get(ref);guard();const state=read(snap);if(!state.giftCoverage){state.giftCoverage=true;tx.set(ref,envelope(state,snap.data(),snap.data().gameRevision,snap.data().lastOp,'coverage'));}});
 }
 return{prepare,summary,sync,previewReconciliation,reconcileCompletion,resolveReconciliation};
}
