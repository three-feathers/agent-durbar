/* General and floor rules in the window (spec 114 T007 and T008; FR-010, FR-011, FR-012, FR-013, FR-070). Two parts:
   - the pure part (countLine, rulesLabel, previewParts, WORDS): no DOM, in Node through module.exports (scripts/test-rules-words.ts);
   - the page part: the state kept from `rules:get` and `rules:changed` (`start`), the Settings > General rules section (`mount`) and the editor (`openEditor`),
     one dialog for both kinds of rules: a form of the shared askDialog (size l, so Esc cancels, Tab stays inside and the focus goes back), painted with
     textContent only. The text is checked by main (and by the simulator's copy of the same validator); this file adds no rule of its own, it only
     shows what `rules:put` answers: an error (names the field and maybe the line, never the text) or `masked` (the held save, FR-005).
   Rules are instructions the agent reads, never permissions (FR-012). Sent with a chat's first typed message, shown in the composer before it goes (spec 114 T015).
   In the page: window.DurbarRules; in Node: module.exports. */
(function(root, api){
  if(typeof module==='object'&&module.exports) module.exports=api; else root.DurbarRules=api;
})(typeof self!=='undefined'?self:this, (function(){
  'use strict';
  /* the limits of a text the person writes (src/shared/instructiontext.ts TEXT_LIMITS; scripts/test-rules-words.ts compares the two numbers) */
  const LIMITS={chars:4000,lines:80};
  const WORDS={
    note:'Sent to every agent, in front of the first message of each chat. These are instructions to the agent, not permissions: Durbar’s mode, limits and approvals still apply.',
    more:'More: each agent app also loads the folder’s own instruction files, and they may disagree with these rules. Rules lower the risk; they are not a guarantee.',
    goes:'They go with a chat’s first typed message; the composer shows them before you send it.',
    perChat:'In a chat, turn off Send rules above the message box to keep them out of that chat.',
    floorNote:'Instructions to the agent, not permissions: Durbar’s mode, limits and approvals still apply. They go with a chat’s first typed message.',
    none:'No general rules.',
    aside:'The rules file could not be read, so it was kept aside; rules that could not be read are not in the list.',
    blocked:'The rules file cannot be read or set aside, so changes may not be saved.',
    loadFailed:'The rules could not be loaded. Try again.',
    saveFailed:'The rules could not be saved. Nothing was changed.',
    masked:'Part of this text looks like a secret, so Durbar hides it before it is saved or sent. This is the text with it hidden:',
    delSure:' Its rules are deleted too.',
    delMaybe:' Any rules it has are deleted too.',
    removeAsk:'Press Remove rules again to delete them.'
  };
  const num=n=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const cpLen=s=>Array.from(String(s==null?'':s)).length;
  const lineLen=s=>{const t=String(s==null?'':s).replace(/\r\n?/g,'\n');return t.trim()===''?0:t.split('\n').length;};

  /* "1,240 of 4,000 characters, 12 of 80 lines" (FR-003), in words; over a limit it says so in words, not by colour alone */
  function countLine(text){
    const c=cpLen(text), l=lineLen(text);
    if(!c&&!l)return {text:'Empty: no rules. 0 of '+num(LIMITS.chars)+' characters, 0 of '+LIMITS.lines+' lines.',over:false};
    const over=c>LIMITS.chars||l>LIMITS.lines;
    return {text:num(c)+' of '+num(LIMITS.chars)+' characters, '+l+' of '+LIMITS.lines+' lines'+(over?'. Too long: shorten it.':''),over};
  }
  /* "Rules of Client A: set" / "none": the accessible name and tooltip of a floor row's control (FR-011) */
  function rulesLabel(name,set){return 'Rules of '+String(name)+': '+(set?'set':'none');}
  /* what an agent would get, in order (P1: the two texts; P2 puts the chain here): [{title,text}], general first. Never an empty list. */
  function previewParts(state,floorId,floorName){
    const out=[];
    const g=state&&state.general&&state.general.text;
    if(g)out.push({title:'General rules',text:g});
    const f=state&&Array.isArray(state.floors)?state.floors.find(x=>x&&x.floor===floorId):null;
    if(f&&f.text)out.push({title:'Rules of '+String(floorName||'this floor'),text:f.text});
    if(!out.length)out.push({title:'Nothing',text:'No rules are set, so nothing would be added.'});
    return out;
  }

  /* ---------------------------------------------------------------- the page part */
  let preview={on:false,floor:''}; /* the preview's open state and chosen floor outlive a repaint of Settings (spec 114 review, Q2) */
  let X=null, ST=null, loadFailed=false, ASIDE=false, stopListening=null;
  const painters=new Set();
  function init(ctx){X=ctx;}
  /* shown once the window has called `init` and the bridge has the calls (screens.js asks) */
  function shown(){return !!(X&&X.bridge&&typeof X.bridge.rulesGet==='function'&&typeof X.bridge.rulesPut==='function');}
  const floorsList=()=>{try{const l=X&&typeof X.floors==='function'?X.floors():[];return Array.isArray(l)?l:[];}catch(e){return [];}};
  const say=t=>{if(X&&typeof X.announce==='function'&&t)X.announce(t);};
  const changed=()=>{for(const p of [...painters])p();if(X&&typeof X.onChange==='function')X.onChange();};
  function take(s){
    if(!s||typeof s!=='object'||!s.general)return false;
    ST=s;loadFailed=false;if(s.setAside)ASIDE=true;return true;
  }
  async function refresh(){
    let r=null;try{r=await X.bridge.rulesGet();}catch(e){r=null;}
    if(!take(r))loadFailed=true;
    changed();return !loadFailed;
  }
  /* one `rules:changed` listener for the window (a second start drops the first) */
  function start(){
    if(!shown())return Promise.resolve(false);
    if(stopListening){try{stopListening();}catch(e){}stopListening=null;}
    if(typeof X.bridge.onRulesChanged==='function')stopListening=X.bridge.onRulesChanged(s=>{if(take(s))changed();})||null;
    return refresh();
  }
  /* does this floor have rules (the Rules… control of its row says so in words) */
  function floorSet(id){return !!(ST&&Array.isArray(ST.floors)&&ST.floors.some(f=>f&&f.floor===id&&f.text));}
  /* the sentence the delete-floor question adds: the store drops a floor's rules with it, so when the rules did not load we cannot say it has some (spec 114 review, Q1) */
  function deleteNote(id){return floorSet(id)?WORDS.delSure:(ST?'':WORDS.delMaybe);}
  const floorName=id=>{const f=floorsList().find(x=>x&&x.id===id);return f?String(f.name):'';};

  function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  /* the editor's Cancel/Save bar is sticky at the bottom of the dialog: a control focused near the end must show above it (WCAG 2.4.11), so the reveal keeps the bar's height clear */
  const barClear=t=>{const b=t&&t.closest?t.closest('.rl-ed-ov .dlg'):null,bar=b&&b.querySelector('.dbtn');return bar?Math.ceil(bar.getBoundingClientRect().height)+8:0;};
  const focusEl=t=>{if(!t||typeof t.focus!=='function')return;if(window.DurbarScroll&&window.DurbarScroll.focus)window.DurbarScroll.focus(t,{margin:barClear(t)});else t.focus({preventScroll:true});};

  /* ---------------------------------------------------------------- the editor (FR-011, FR-013) */
  /* o: {scope: 'general' or a floor id, name: the floor's name, opener: the control that opened it, or a function that finds it again}.
     Resolves true when something was saved or removed. */
  async function openEditor(o){
    if(!shown()||!o||typeof o.scope!=='string')return false;
    if(!ST&&!(await refresh()))return false;
    const general=o.scope==='general';
    const name=general?'':String(o.name||floorName(o.scope)||'this floor');
    const cur=general?ST.general:(ST.floors.find(f=>f.floor===o.scope)||null);
    const startText=cur&&cur.text?cur.text:'';
    const had=!!startText;
    let busy=false, removeArmed=false, held=null;
    const node=el('div','rl-ed');node.setAttribute('role','group');node.setAttribute('aria-label',general?'General rules':'Rules of '+name);
    const err=el('p','derr','');err.id='rlErr';err.tabIndex=-1;err.hidden=true;
    const lab=el('label',null,general?'General rules':'Rules for '+name);lab.htmlFor='rlText';
    const ta=el('textarea','rl-text');ta.id='rlText';ta.rows=12;ta.value=typeof o.draft==='string'?o.draft:startText;ta.spellcheck=false;ta.autocomplete='off';
    const hint=el('small','dhint','Plain text. '+WORDS.floorNote);hint.id='rlHint';
    const count=el('p','rl-count','');count.id='rlCount';
    const maskBox=el('div','rl-masked');maskBox.id='rlMasked';maskBox.hidden=true;
    const maskNote=el('p','dhint',WORDS.masked);maskNote.id='rlMaskNote';
    const maskPre=el('pre','rl-maskpre');maskPre.id='rlMaskText';maskPre.tabIndex=0;maskPre.setAttribute('aria-label','The text with the secret hidden');
    const useMask=el('button','btn sm','Use the masked text');useMask.type='button';useMask.id='rlUseMask';
    maskBox.append(maskNote,maskPre,useMask);
    const rm=el('button','btn sm danger','Remove rules');rm.type='button';rm.id='rlRemove';
    if(!had){rm.disabled=true;rm.setAttribute('aria-label','Remove rules (there are none to remove)');}
    node.append(err,lab,ta,hint,count,maskBox,rm);
    node.addEventListener('focusin',e=>{const t=e.target;if(window.DurbarScroll&&window.DurbarScroll.reveal&&t&&t.getClientRects)window.DurbarScroll.reveal(t,{margin:barClear(t)});}); /* Tab too, not only the focus the editor sets itself */
    const base=['rlHint','rlCount'];
    const setDesc=(withErr,withMask)=>{ta.setAttribute('aria-describedby',[...base,...(withMask?['rlMaskNote']:[]),...(withErr?['rlErr']:[])].join(' '));};
    const clearErr=()=>{err.hidden=true;err.textContent='';err.removeAttribute('role');ta.removeAttribute('aria-invalid');setDesc(false,!maskBox.hidden);};
    const showErr=t=>{err.textContent=t;err.hidden=false;err.setAttribute('role','alert');ta.setAttribute('aria-invalid','true');setDesc(true,!maskBox.hidden);say(t);};
    const paintCount=()=>{const c=countLine(ta.value);count.textContent=c.text;count.classList.toggle('over',c.over);};
    setDesc(false,false);paintCount();
    ta.addEventListener('input',()=>{paintCount();if(!err.hidden)clearErr();if(!maskBox.hidden){maskBox.hidden=true;setDesc(false,false);}});
    useMask.onclick=()=>{ta.value=maskPre.textContent;maskBox.hidden=true;maskPre.textContent='';setDesc(false,false);paintCount();say('The masked text is in the box. Press Save to keep it.');focusEl(ta);};
    rm.addEventListener('blur',()=>{if(removeArmed){removeArmed=false;rm.textContent='Remove rules';}});

    const put=async text=>{
      let r=null;busy=true;try{r=await X.bridge.rulesPut(o.scope,text);}catch(e){r=null;}busy=false;
      return r;
    };
    /* Save: the dialog's confirming button runs this; false keeps the dialog open with what was typed */
    const save=async()=>{
      if(busy)return false;
      clearErr();
      const r=await put(ta.value);
      if(r&&r.ok===true){if(r.state)take(r.state);say(ta.value.trim()===''?(general?'General rules removed.':'Rules of '+name+' removed.'):(general?'General rules saved.':'Rules of '+name+' saved.'));changed();return true;}
      if(r&&r.ok===false&&typeof r.masked==='string'){
        maskPre.textContent=r.masked;maskBox.hidden=false;setDesc(false,true);say('Not saved yet: part of the text looks like a secret. Choose Use the masked text, or change the text.');
        focusEl(useMask);return false;
      }
      showErr(r&&r.ok===false&&typeof r.error==='string'&&r.error?r.error:WORDS.saveFailed);
      focusEl(ta);return false;
    };
    rm.onclick=async()=>{
      if(busy||rm.disabled)return;
      if(!removeArmed){removeArmed=true;rm.textContent='Press again to remove';say(WORDS.removeAsk);return;}
      removeArmed=false;clearErr();
      const r=await put('');
      if(r&&r.ok===true){if(r.state)take(r.state);say(general?'General rules removed.':'Rules of '+name+' removed.');changed();if(closeIt)closeIt('removed');return;}
      rm.textContent='Remove rules';showErr(r&&r.ok===false&&typeof r.error==='string'&&r.error?r.error:WORDS.saveFailed);focusEl(rm);
    };
    let closeIt=null;
    const asked=X.askDialog({title:general?'General rules':'Rules for the floor '+name,
      body:general?'Sent to every agent, in front of the first message of each chat. Empty means no rules.':'Sent to agents of this floor, after the general rules. Empty means no rules.',
      size:'l',overlayClass:'rl-ed-ov',returnFocus:o.opener||null,
      custom:{node,value:()=>null,valid:()=>true,confirm:()=>save(),dismiss:()=>{if(busy)return false;if(ta.value===startText)return true;if(closeIt)closeIt('discard?');return false;}},
      buttons:[{label:'Cancel',value:null},{label:'Save',value:'save',cls:'primary'}],
      auto:close=>{closeIt=close;return ()=>{};}});
    Promise.resolve().then(()=>focusEl(ta)); /* the text field first, once the dialog is in the page */
    const ans=await asked;
    if(ans&&ans.value==='discard?'){ /* Esc, Cancel or the backdrop with a changed text: ask first, as the teams editor does (the editor is closed meanwhile, the text is kept) */
      if(await self.DurbarDialog.askDiscard(X.askDialog,'What you typed in these rules will be lost.',o.opener||null))return false;
      return openEditor({...o,draft:ta.value});
    }
    return !!(ans&&(ans.value==='save'||ans.value==='removed'));
  }

  /* ---------------------------------------------------------------- Settings > General rules (FR-010) */
  /* box: an empty element inside the Settings section. Returns {repaint}. */
  function mount(box){
    if(!box||!shown())return {repaint(){}};
    const doc=box.ownerDocument;
    function paint(){
      const keep=doc.activeElement&&box.contains(doc.activeElement)?doc.activeElement.id:'';
      box.textContent='';
      const g=ST&&ST.general?ST.general:null, text=g&&g.text?g.text:'';
      box.appendChild(el('p','scr-note',WORDS.note));
      box.appendChild(el('p','scr-note small',WORDS.goes)).id='rlNotSent';
      box.appendChild(el('p','scr-note small',WORDS.perChat)).id='rlPerChat';
      box.appendChild(el('p','scr-note small',WORDS.more)).id='rlMore';
      if(loadFailed){
        const f=el('p','scr-note warn',WORDS.loadFailed+' ');f.id='rlFailed';f.setAttribute('role','note');
        const b=el('button','btn sm','Try again');b.type='button';b.id='rlRetry';b.onclick=()=>{void refresh().then(()=>focusEl(box.querySelector(loadFailed?'#rlRetry':'#rlEdit')));};
        f.appendChild(b);box.appendChild(f);
      }
      if(ST&&ST.blocked){const b=el('p','scr-note warn',WORDS.blocked);b.id='rlBlocked';b.setAttribute('role','note');box.appendChild(b);}
      if(ASIDE){
        const a=el('p','scr-note warn',WORDS.aside+' ');a.id='rlAside';a.setAttribute('role','note');
        const d=el('button','btn sm','Dismiss');d.type='button';d.id='rlAsideX';d.setAttribute('aria-label','Dismiss the notice about the rules file kept aside');
        d.onclick=()=>{ASIDE=false;paint();focusEl(box.querySelector('#rlEdit'));};a.appendChild(d);box.appendChild(a);
      }
      if(ST&&ST.dropped){const d=el('p','scr-note small','Some saved rules were not valid or belonged to a floor that is gone, and were left out.');d.id='rlDropped';box.appendChild(d);}
      const view=el('pre','rl-view',text||WORDS.none);view.id='rlView';view.tabIndex=0;view.setAttribute('role','region');view.setAttribute('aria-label',text?'General rules, read only':'General rules: none');
      if(!text)view.classList.add('empty');
      box.appendChild(view);
      const cl=el('p','scr-note small',g?countLine(text).text:'');cl.id='rlCountView';box.appendChild(cl);
      const bar=el('div','scr-tools');
      const eb=el('button','btn','Edit…');eb.type='button';eb.id='rlEdit';eb.setAttribute('aria-label','Edit general rules');
      eb.onclick=()=>{void openEditor({scope:'general',opener:()=>box.querySelector('#rlEdit')});};
      bar.appendChild(eb);
      const pb=el('button','btn','Preview what an agent gets');pb.type='button';pb.id='rlPreview';pb.setAttribute('aria-expanded',preview.on?'true':'false');pb.setAttribute('aria-controls','rlPrev');
      pb.onclick=()=>{preview.on=!preview.on;paint();focusEl(box.querySelector('#rlPreview'));};
      bar.appendChild(pb);box.appendChild(bar);
      if(preview.on){
        const fl=floorsList();
        const wrap=el('div','rl-prev');wrap.id='rlPrev';wrap.setAttribute('role','region');wrap.setAttribute('aria-label','What an agent gets');
        if(fl.length){
          if(!fl.some(f=>f.id===preview.floor))preview.floor=fl[0].id;
          const l=el('label','rl-prevfloor','For an agent on the floor ');l.htmlFor='rlPrevFloor';
          const s=el('select','rl-prevsel');s.id='rlPrevFloor';
          fl.forEach(f=>{const o=el('option',null,String(f.name));o.value=String(f.id);if(f.id===preview.floor)o.selected=true;s.appendChild(o);});
          s.onchange=()=>{preview.floor=s.value;paint();focusEl(box.querySelector('#rlPrevFloor'));};
          l.appendChild(s);wrap.appendChild(l);
        }
        previewParts(ST,preview.floor,floorName(preview.floor)).forEach((p,i)=>{
          const h=el('p','rl-prevh',p.title);h.id='rlPrevH'+i;wrap.appendChild(h);
          const pre=el('pre','rl-view',p.text);pre.tabIndex=0;pre.setAttribute('role','region');pre.setAttribute('aria-labelledby','rlPrevH'+i);wrap.appendChild(pre);
        });
        wrap.appendChild(el('p','scr-note small','Shown as the two texts in order. '+WORDS.goes));
        box.appendChild(wrap);
      }
      if(keep){const e=box.querySelector('#'+keep);if(e&&!e.disabled)focusEl(e);}
    }
    painters.clear();painters.add(paint);
    paint();
    if(!ST&&!loadFailed)void refresh();
    return {repaint:()=>refresh()};
  }
  return {LIMITS,WORDS,countLine,rulesLabel,previewParts,init,shown,start,floorSet,deleteNote,openEditor,mount,refresh};
})());
