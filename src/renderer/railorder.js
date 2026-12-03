/* Spec 005 FR-194, FR-216: the rail's List view. Pure rules: no DOM, no timers, no storage. In the page: window.DurbarRail; in Node:
   module.exports (scripts/test-railorder.ts).
   group(items): the rows by folder. Each item is {id, room, rank, needs, since, prio, i}: the folder key, the folder's place in the office's
   room order, whether the session needs you (`needsMe`), since when (`NEED_SINCE`, ms), its `prio` and its creation order. Folders with
   someone needing you come first, oldest wait first, then the office's room order; inside a folder those needing you first, oldest first,
   then `prio`, then creation order. group(items, sort) takes FR-341's choice (see SORTS below). Time never reorders anything: only `needs` and `since`, which change with a status, do.
   loadFolds / foldsJSON: the collapsed folders, kept by path (the key the app already stores for the view, durbar.ui's `ws`). A corrupt,
   oversized or wrong-typed value loads as "nothing collapsed", never an error. */
(function(root, api){
  if(typeof module==='object'&&module.exports) module.exports=api; else root.DurbarRail=api;
})(typeof self!=='undefined'?self:this, (function(){
  'use strict';
  const FOLD_KEY='durbar.railFolds', MAX_FOLDS=200, MAX_PATH=1024;
  const num=v=>typeof v==='number'&&Number.isFinite(v);
  /* spec 005 FR-341 (issue 1961): the rail's sort choice. 'needs' is FR-194's order exactly. The others reorder the rows inside each folder by
     one key, ties by FR-194's order; folders are ordered by their first row under the same key, ties by FR-194's folder order. `created` is the
     session's creation time (ms) or missing: missing sorts last under 'oldest' and first under 'newest'. Still no clock: only status and the
     fixed creation time move a row. */
  const SORTS=[
    ['needs','Needs you first'],['working','Working first'],['waiting','Waiting first'],
    ['oldest','Oldest first'],['newest','Newest first']];
  const SORT_KEY='durbar.railSort', DEFAULT_SORT='needs';
  const isSort=v=>typeof v==='string'&&SORTS.some(s=>s[0]===v);
  const sortLabel=k=>(SORTS.find(s=>s[0]===k)||SORTS[0])[1];
  function loadSort(raw){return isSort(raw)?raw:DEFAULT_SORT;} /* anything else (corrupt, wrong type, an old build's value) is the default */
  /* the key of one row under a choice: a number, lower first; 0 for every row when the choice has no key of its own */
  function primary(sort,x){
    if(sort==='working')return x.working?0:x.needs?1:2;
    if(sort==='waiting')return x.needs?0:x.working?1:2;
    if(sort==='oldest')return num(x.created)?x.created:Infinity;
    if(sort==='newest')return num(x.created)?-x.created:-Infinity;
    return 0;
  }
  /* FR-341: when each session was first seen (`durbar.railBorn`, {id: ms}), the creation time the rail sorts by. loadBorn: string ids up to 200
     characters, finite positive times, at most MAX_BORN entries; anything else loads as an empty map. stampBorn adds `now` for each id without
     a time (one batch shares one time, so ties fall to FR-194's order). bornJSON is the value to store: only ids still listed (as pruneNumbers
     does, and, before the session list has loaded (`listed` false), every saved id is kept), or null to remove the key. */
  const BORN_KEY='durbar.railBorn', MAX_BORN=500;
  function loadBorn(raw){
    let o=raw; if(typeof raw==='string'){try{o=JSON.parse(raw);}catch(e){return {};}}
    const out={}; if(!o||typeof o!=='object'||Array.isArray(o))return out;
    let n=0;
    for(const [id,t] of Object.entries(o)){if(n>=MAX_BORN)break;if(id&&id.length<=200&&num(t)&&t>0){out[id]=t;n++;}}
    return out;
  }
  function stampBorn(map,ids,now){
    const out=Object.assign({},map||{});
    for(const id of Array.isArray(ids)?ids:[])if(typeof id==='string'&&id&&!Object.prototype.hasOwnProperty.call(out,id))out[id]=now;
    return out;
  }
  function bornJSON(map,ids,listed){
    const keep=new Set(ids||[]), out={}; let n=0;
    for(const [id,t] of Object.entries(map||{})){if(n>=MAX_BORN)break;if(listed===false||keep.has(id)){out[id]=t;n++;}}
    return n?JSON.stringify(out):null;
  }
  function group(items,sort){
    const how=isSort(sort)?sort:DEFAULT_SORT;
    const by=new Map();
    for(const x of Array.isArray(items)?items:[]){
      if(!x||typeof x.id!=='string')continue;
      let g=by.get(x.room); if(!g){g={room:x.room,rank:num(x.rank)?x.rank:1e9,first:by.size,rows:[],needN:0,since:Infinity};by.set(x.room,g);}
      g.rows.push(x);
      if(x.needs){g.needN++;const t=num(x.since)?x.since:Infinity;if(t<g.since)g.since=t;}
    }
    const inGroup=(p,q)=>{
      if(!!p.needs!==!!q.needs)return p.needs?-1:1;
      if(p.needs){const a=num(p.since)?p.since:Infinity,b=num(q.since)?q.since:Infinity;if(a!==b)return a<b?-1:1;}
      return (p.prio||0)-(q.prio||0)||(p.i||0)-(q.i||0);
    };
    const cmp=(p,q)=>{const a=primary(how,p),b=primary(how,q);return a===b?inGroup(p,q):a<b?-1:1;};
    const gs=[...by.values()];
    for(const g of gs)g.rows.sort(cmp);
    const dflt=(a,b)=>{
      if(!!a.needN!==!!b.needN)return a.needN?-1:1;
      if(a.needN&&a.since!==b.since)return a.since<b.since?-1:1;
      return a.rank-b.rank||a.first-b.first;
    };
    gs.sort((a,b)=>{
      const x=primary(how,a.rows[0]),y=primary(how,b.rows[0]);
      return x===y?dflt(a,b):x<y?-1:1;
    });
    return gs.map(g=>({room:g.room,ids:g.rows.map(r=>r.id),needN:g.needN}));
  }
  /* spec 005 FR-178..FR-189 (issue 880, owner decision 2026-12-01): favourites and manual order. View-independent: no DOM, no view name (the Plan view shows
     the same favourites group when R2 builds it). place = {favs, order}: ids only, arrays (never object keys, so `__proto__` is just an id).
     loadPlace: version 1, at most MAX_PLACE ids per list, ids of 1..MAX_ID characters, duplicates dropped; anything wrong loads as empty, never an error.
     placeJSON: the value to store, or null; only ids still listed are kept (before the list has loaded, `listed` false, every saved id is).
     toggleFav: starring appends (starring order), unstarring removes. stampOrder: an id the order does not know goes to its end (a new session
     goes to the end; a session that starts waiting is already known, so it keeps its place). arrange: the Favourites group first (the favs
     order, only sessions that exist), then group() of the rest; with `manual` the rows of a folder follow `order` (unknown ids last, in group()'s order).
     moveIn: one place inside one list (a folder's rows or the favourites). */
  const PLACE_KEY='durbar.railPlace', MANUAL_KEY='durbar.railManual', MAX_PLACE=500, MAX_ID=200;
  const okId=v=>typeof v==='string'&&v.length>0&&v.length<=MAX_ID;
  function cleanIds(a){
    if(!Array.isArray(a)||a.length>MAX_PLACE)return null;
    const seen=new Set(), out=[];
    for(const id of a){if(!okId(id))return null;if(!seen.has(id)){seen.add(id);out.push(id);}}
    return out;
  }
  function loadPlace(raw){
    let o=raw; if(typeof raw==='string'){try{o=JSON.parse(raw);}catch(e){return {favs:[],order:[]};}}
    if(!o||typeof o!=='object'||Array.isArray(o)||o.v!==1)return {favs:[],order:[]};
    return {favs:cleanIds(o.favs)||[],order:cleanIds(o.order)||[]};
  }
  function placeJSON(place,ids,listed){
    const keep=new Set(Array.isArray(ids)?ids:[]), all=listed===false, p=place||{};
    const f=a=>(Array.isArray(a)?a:[]).filter(id=>okId(id)&&(all||keep.has(id))).slice(0,MAX_PLACE);
    const favs=f(p.favs), order=f(p.order);
    return favs.length||order.length?JSON.stringify({v:1,favs,order}):null;
  }
  const prunePlace=(place,ids)=>{const k=new Set(ids||[]),f=a=>(a||[]).filter(id=>k.has(id));return {favs:f(place&&place.favs),order:f(place&&place.order)};};
  function toggleFav(favs,id){
    const a=Array.isArray(favs)?favs:[];
    if(!okId(id))return a.slice();
    return a.includes(id)?a.filter(x=>x!==id):a.length>=MAX_PLACE?a.slice():[...a,id];
  }
  function stampOrder(order,ids){
    const out=(Array.isArray(order)?order:[]).slice(), seen=new Set(out);
    for(const id of Array.isArray(ids)?ids:[])if(okId(id)&&!seen.has(id)&&out.length<MAX_PLACE){seen.add(id);out.push(id);}
    return out;
  }
  function arrange(items,sort,opt){
    const o=opt||{}, list=(Array.isArray(items)?items:[]).filter(x=>x&&typeof x.id==='string');
    const have=new Map(list.map(x=>[x.id,x])), favIds=[];
    for(const id of Array.isArray(o.favs)?o.favs:[])if(have.has(id)&&!favIds.includes(id))favIds.push(id);
    const isFav=new Set(favIds);
    const groups=group(list.filter(x=>!isFav.has(x.id)),sort);
    if(o.manual){
      const at=new Map((Array.isArray(o.order)?o.order:[]).map((id,i)=>[id,i]));
      for(const g of groups){const base=new Map(g.ids.map((id,i)=>[id,i]));g.ids.sort((a,b)=>{const p=at.has(a)?at.get(a):Infinity,q=at.has(b)?at.get(b):Infinity;return p===q?base.get(a)-base.get(b):p<q?-1:1;});}
    }
    return {favs:{ids:favIds,needN:favIds.filter(id=>have.get(id).needs).length},groups};
  }
  /* one place up (dir -1) or down (+1) inside `ids`: {ids, pos (1-based, of the row), n, moved, edge} */
  function moveIn(ids,id,dir){
    const a=Array.isArray(ids)?ids.slice():[], i=a.indexOf(id), n=a.length;
    if(i<0)return {ids:a,pos:0,n,moved:false,edge:'none'};
    const j=i+(dir<0?-1:1);
    if(n<2)return {ids:a,pos:i+1,n,moved:false,edge:'only'};
    if(j<0||j>=n)return {ids:a,pos:i+1,n,moved:false,edge:dir<0?'first':'last'};
    a[i]=a[j];a[j]=id;
    return {ids:a,pos:j+1,n,moved:true,edge:''};
  }
  function moveSaid(name,r){
    if(r.moved)return 'Moved '+name+' to position '+r.pos+' of '+r.n;
    return r.edge==='only'?name+' is the only session':r.edge==='first'?name+' is already first':r.edge==='last'?name+' is already last':'';
  }
  /* apply a move: kind 'fav' reorders the favourites; 'folder' puts the folder's rows (`shown`, as displayed) in their new sequence into the slots they held in `order` */
  function applyMove(place,kind,shown,id,dir){
    const r=moveIn(shown,id,dir), p={favs:(place&&place.favs||[]).slice(),order:(place&&place.order||[]).slice()};
    if(!r.moved)return {place:p,res:r};
    if(kind==='fav'){const rest=p.favs.filter(x=>!r.ids.includes(x));p.favs=[...r.ids,...rest];}
    else{
      p.order=stampOrder(p.order,shown);
      const slots=p.order.map((x,i)=>shown.includes(x)?i:-1).filter(i=>i>=0);
      slots.forEach((s,k)=>{p.order[s]=r.ids[k];});
    }
    return {place:p,res:r};
  }
  function loadFolds(raw){
    let o=raw;
    if(typeof raw==='string'){try{o=JSON.parse(raw);}catch(e){return new Set();}}
    if(!o||typeof o!=='object'||Array.isArray(o)||o.v!==1||!Array.isArray(o.closed)||o.closed.length>MAX_FOLDS)return new Set();
    const out=new Set();
    for(const p of o.closed){if(typeof p!=='string'||!p.length||p.length>MAX_PATH)return new Set();out.add(p);}
    return out;
  }
  /* the value to store, or null to remove the key: only paths that are still folders (`known`), at most MAX_FOLDS. Before the session list
     has loaded (`listed` false) every saved path is kept, as pruneNumbers does: a folder whose sessions have not appeared yet is not lost */
  function foldsJSON(closed,known,listed){
    const k=known instanceof Set?known:new Set(known||[]), all=listed===false, list=[];
    for(const p of closed instanceof Set?closed:[]){if(typeof p==='string'&&p.length&&p.length<=MAX_PATH&&(all||k.has(p)))list.push(p);if(list.length>=MAX_FOLDS)break;}
    return list.length?JSON.stringify({v:1,closed:list}):null;
  }
  /* spec 005 FR-340 (issue 1905): folders whose display names are equal (case folded) are told apart on screen by the nearest parent folder that
     differs: `rooms` is [{id,name,path}] (the path as the app shows it, home as ~); the result is a Map id -> label for the folders that share their
     name with another, nothing for a unique one. One parent first ("acme"), then two ("clients/acme") while the labels still collide; when the
     parents are all equal too (renamed folders), the folder's own last segment. Never throws, never reads more than MAX_PATH characters of a path. */
  function parentNames(rooms){
    const by=new Map(), out=new Map();
    for(const r of Array.isArray(rooms)?rooms:[]){
      if(!r||typeof r.id!=='string')continue;
      const k=String(r.name==null?'':r.name).trim().toLowerCase(), segs=String(r.path==null?'':r.path).slice(0,MAX_PATH).split(/[\\/]+/).filter(Boolean);
      let g=by.get(k); if(!g){g=[];by.set(k,g);}
      g.push({id:r.id,leaf:segs.pop()||'',up:segs});
    }
    for(const g of by.values()){
      if(g.length<2)continue;
      const most=Math.max(...g.map(x=>x.up.length));
      let lab=null;
      for(let d=1;d<=Math.max(1,most);d++){
        const l=g.map(x=>x.up.slice(-d).join('/'));
        if(new Set(l).size===g.length){lab=l;break;}
      }
      if(!lab)lab=g.map(x=>x.leaf); /* the same parents: the folder's own name tells them apart */
      g.forEach((x,i)=>out.set(x.id,lab[i]));
    }
    return out;
  }
  return {PLACE_KEY,MANUAL_KEY,MAX_PLACE,MAX_ID,loadPlace,placeJSON,prunePlace,toggleFav,stampOrder,arrange,moveIn,moveSaid,applyMove,FOLD_KEY,BORN_KEY,MAX_BORN,loadBorn,stampBorn,bornJSON,SORT_KEY,DEFAULT_SORT,SORTS,sortLabel,loadSort,MAX_FOLDS,MAX_PATH,group,loadFolds,foldsJSON,parentNames};
})());
