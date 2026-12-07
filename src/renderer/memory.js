/* Settings > Office memory (spec 116 T007; FR-002, FR-003, FR-053, FR-054, FR-070; US1.2, US1.3; Q12). Two parts:
   - the pure part (statusLine, confirmParts, remoteLine, failText, WORDS): no DOM, in Node through module.exports (scripts/test-memory-ui.ts);
   - the section (mount): the folder as `~` path, Choose folder..., Stop using, the switch, the status line, and the fixed sentences. Plain buttons and the
     same `button.swt[role=switch]` markup the other Settings rows use (keyboard only: every control is a button with a name). Choosing and turning on go
     through the shared askDialog with Cancel focused (a `warn` primary makes dialog.js focus Cancel). Only the existing `memory:*` calls are used
     (`memoryStatus`, `memoryPick`, `memoryApply`, `memorySetOn`, `memoryStop`, `onMemoryChanged`); the window never sends a path. Answers are fixed words.
   In the page: window.DurbarMemory; in Node: module.exports. */
(function(root, api){
  if(typeof module==='object'&&module.exports) module.exports=api; else root.DurbarMemory=api;
})(typeof self!=='undefined'?self:this, (function(){
  'use strict';
  /* FR-054 (Q12 a), FR-053, and the line under the switch (US1.5): the exact sentences */
  const WORDS={
    allowAll:'An agent in Allow all can also change files in your memory folder.',
    injection:'Files in this folder are notes for the agent that reads them, not orders for Durbar. An agent that reads a hostile file may follow it, as with any file in a project; its mode still decides what it may do, so Read-only stays read-only.',
    restart:'Running sessions keep it until they restart. Turning the memory off or choosing another folder changes new sessions only.',
    intro:'A folder of your own notes that every agent can read. Durbar never runs git, pushes or pulls.',
  };
  /* T009 (FR-022): the two words of the memory note. The text itself is main's (`src/main/memorynote.ts`) and is shown exactly as it came, with textContent. */
  /* spec 114 T019 (FR-023): the Send rules switch of the composer line, state in words */
  const RULES_WORDS={label:'Send rules',on:'On: the rules go with your next message.',wait:'Off: saving this choice...',off:'Rules not sent in this chat. It stays off here; a new chat sends them.'};
  /* spec 114 T018 (FR-026, FR-027): the quiet chat note for a chat that already got the rules; nothing is sent by it. The floor names are the person's own (set with textContent after `safeText`). */
  const STALE_WORDS={changed:'The rules changed since this chat got them.',add:'Add the updated rules to my next message',dismiss:'Dismiss',armed:'The updated rules go with your next message.',undo:'Do not add',noAdd:'The updated rules could not be added to your next message.',label:'Rules changed',floor:'another floor'};
  const NOTE_WORDS={preview:'Sent with your next message: ',lead:'This is what the agent reads first:'};
  /* spec 114 T015 (FR-024): the composer line names the parts of the first-message chain that will go, in the order they go. PART_ORDER is a copy of `PART_ORDER` in
     `src/shared/rulesframe.ts` (the window cannot import it; `test:firstchain` keeps the two equal); `updated` is the Updated rules frame, which goes alone and first. */
  const PART_ORDER=['general','floor','memory','role'];
  const PART_LABEL={updated:'updated rules',general:'rules',floor:'rules',memory:'memory note',role:'role brief'};
  /* "rules, memory note": the known kinds of main's `parts`, in PART_ORDER (never in the order main happened to list them), each name once. '' when there is no part. */
  function partsLine(parts){
    if(!Array.isArray(parts))return '';
    const have=PART_ORDER.filter(k=>parts.includes(k)),names=[];
    if(parts.includes('updated'))names.push(PART_LABEL.updated);
    for(const k of have){const n=PART_LABEL[k];if(!names.includes(n))names.push(n);}
    return names.join(', ');
  }
  const HOST_CUT=64;

  /* Text from main or from a folder's own name, made safe to show: the shared hidden-character definition (`unhide`, src/shared/redact.ts, passed in
     by app.js as the other windows take it; FR-031) removes the zero-width, bidi, C1 and separator characters a name can hide in; line breaks and tabs become
     a space. FAILS CLOSED: no `unhide` (or one that throws) shows nothing from main. Paths arrive from main already as `~/...` (win32: `~\\...`), so there is no
     home folder to cut here. */
  function clean(t){
    let u=null;
    try{u=X&&typeof X.unhide==='function'?X.unhide(String(t==null?'':t)):null;}catch(e){u=null;}
    return typeof u==='string'?u.replace(/[\r\n\t]+/g,' '):'';
  }

  /* D (T618): a path read aloud as "tilde slash notes slash brain" is noise; the readable form is built from the same cleaned text (the shown text stays `~/...`). */
  function spokenPath(t){
    const parts=clean(t).split(/[\\/]+/).filter(Boolean).map((x,i)=>i===0&&x==='~'?'home folder':x); /* only a LEADING ~ is the home folder */
    return parts.join(' \u203a ');
  }
  /* the office folder main names at the end of a clash refusal ("... The folder: ~/work", memoryops.said): the path after the last marker, or '' */
  function clashPath(reason){
    const r=clean(reason), k=r.lastIndexOf(' The folder: ');
    return k<0?'':r.slice(k+13);
  }

  /* T618 D: the HTML of a status or notice line with every shown path wrapped in a span that reads it ("home folder > notes"); the visible text is the same.
     Built from the cleaned paths and escaped by the page's escaper; no `unhide` gives no path, so the text is shown plain (fails closed as `clean` does). */
  function withPaths(text,paths){
    let out='',rest=String(text==null?'':text);
    const ps=[...new Set((paths||[]).map(clean).filter(Boolean))].sort((a,b)=>b.length-a.length);
    for(let guard=0;guard<8&&rest;guard++){
      let at=-1,hit='';
      for(const q of ps){const i=rest.indexOf(q);if(i>=0&&(at<0||i<at)){at=i;hit=q;}}
      if(at<0)break;
      out+=esc(rest.slice(0,at))+'<span role="img" aria-label="'+esc(spokenPath(hit))+'">'+esc(hit)+'</span>';
      rest=rest.slice(at+hit.length);
    }
    return out+esc(rest);
  }

  /* FR-002: On / Off / Not found / Refused: reason. `cls` is the scr-note tone; the state is in the words, never only the colour (FR-070). */
  function statusLine(st){
    if(!st||typeof st!=='object'||!st.path)return {text:'Not set up. Choose a folder to start.',cls:''};
    const where=clean(st.path), why=clean(st.reason);
    if(st.state==='refused')return {text:'Refused: '+(why||'this folder cannot be used')+' ('+where+') The memory is off until that is fixed, then it comes back on by itself.',cls:'warn'};
    if(st.state==='notFound')return {text:'Not found: '+where+' is not there or cannot be read. New sessions get nothing from it until it is back.',cls:'warn'};
    if(st.state==='on'&&st.on)return {text:'On. New sessions can read this folder.',cls:'ok'};
    return {text:'Off. New sessions get nothing from this folder.',cls:''};
  }

  /* US1.3 / FR-055: hosts arrive masked and cut by main; cut again here, control characters out, so a bad answer cannot flood the dialog. */
  function remoteLine(remote){
    if(!remote||typeof remote!=='object')return '';
    if(remote.kind==='remote'){
      const hs=(Array.isArray(remote.hosts)?remote.hosts:[]).map(h=>clean(h).slice(0,HOST_CUT)).filter(Boolean).slice(0,8);
      return 'This folder has a git remote ('+(hs.length?hs.join(', '):'unknown host')+'). Durbar cannot tell whether it is public.';
    }
    if(remote.kind==='unknown')return 'Durbar could not check whether this folder has a git remote, so it cannot tell whether it is public.';
    return '';
  }

  /* US1.2 (+ US1.3): the confirmation before the memory is on; `remote` only when a pick found one (turning an already saved folder on has no pick) */
  function confirmParts(path, remote){
    const lines=['Every agent can read every file in it, in every mode.','Durbar writes only its own durbar/ folder in it.','Durbar never runs git, pushes or pulls.','The chat index holds names and dates, never chat text.'];
    const r=remoteLine(remote);if(r)lines.push(r);
    return {title:'Use this folder as your office memory?',body:clean(path),bodyPath:{text:clean(path),label:spokenPath(path)},lines,
      buttons:[{label:'Cancel',value:null},{label:'Use this folder',value:'ok',cls:'primary warn'}]};
  }

  function failText(res){
    if(res&&res.error==='refused')return 'Refused: '+(clean(res.reason)||'this folder cannot be used')+(clean(res.path)?' ('+clean(res.path)+')':'')+' Nothing was changed.';
    if(res&&res.error==='invalid')return 'That choice has expired. Choose the folder again.';
    if(res&&res.error==='noFolder')return 'Choose a folder first.';
    return 'That did not work. Nothing was changed.';
  }

  let X=null;
  function init(ctx){X=ctx;}
  /* the page's own escaper, as teams.js takes it from app.js (FR-031) */
  const esc=s=>X.esc(s);
  /* the one `memory:changed` listener of this window: a new mount drops the old one first (12 Settings opens = 1 listener) */
  let stopListening=null;
  /* shown everywhere once the window has called `init` (spec 116 T619, 2026-11-29): the gate that kept it to the simulator lifted after one run of the real app drove
     Settings > Office memory through the real `memory:*` main side (scripts/check-116-real-settings.js). A bridge without `memoryStatus` still shows no section (screens.js). */
  function shown(){return !!X;}

  /* box: an empty element inside the Settings section; ctx via init(). */
  function mount(box){
    if(!box||!X||!X.bridge||!X.bridge.memoryStatus)return {repaint(){}};
    let st=null, notice='', noticePaths=[], busy=false;
    const doc=box.ownerDocument;
    const say=(t,res)=>{notice=t;noticePaths=res&&typeof res==='object'?[res.path,clashPath(res.reason)]:[];if(X.announce&&t)X.announce(t);};
    function paint(focusId){
      const keep=focusId||(doc.activeElement&&box.contains(doc.activeElement)?doc.activeElement.id:'');
      const has=!!(st&&st.path), line=statusLine(st), on=!!(st&&st.state==='on'&&st.on);
      const canSwitch=has&&st.state!=='refused'&&!busy;
      box.innerHTML=`<p class="scr-note">${esc(WORDS.intro)}</p>
        <p class="scr-note mem-path" id="memPath"><b>Folder:</b> ${has?`<code id="memPathText" role="img"></code>`:'<span>none chosen</span>'}</p>
        <div class="scr-tools"><button class="btn" type="button" id="memChoose"${busy?' disabled':''}>Choose folder…</button><button class="btn" type="button" id="memStop"${has&&!busy?'':' disabled'} aria-label="Stop using this memory folder">Stop using</button>
          <span class="swrow" style="display:flex;align-items:center;gap:10px"><b id="memSwLabel" aria-hidden="true">Use office memory</b><button class="swt${on?' on':''}" type="button" id="memSw" role="switch" aria-checked="${on?'true':'false'}" aria-labelledby="memSwLabel"${canSwitch||busy?'':' aria-describedby="memStatus"'}${canSwitch?'':' disabled'}><i></i></button></span></div>
        <p class="scr-note ${line.cls}" id="memStatus"></p>
        <p class="scr-note small" id="memNotice"></p>
        <p class="scr-note">${esc(WORDS.restart)}</p>
        <p class="scr-note">${esc(WORDS.allowAll)}</p>
        <p class="scr-note">${esc(WORDS.injection)}</p>`;
      const pt=box.querySelector('#memPathText');if(pt){pt.textContent=clean(st.path);pt.setAttribute('aria-label',spokenPath(st.path));}
      box.querySelector('#memStatus').innerHTML=withPaths(line.text,[st&&st.path,st&&clashPath(st.reason)]);
      box.querySelector('#memNotice').innerHTML=withPaths(notice,[...noticePaths,st&&st.path]);
      box.querySelector('#memChoose').onclick=()=>void choose();
      box.querySelector('#memStop').onclick=()=>void stop();
      box.querySelector('#memSw').onclick=()=>void toggle(!on);
      if(keep){const e=box.querySelector('#'+keep);if(e&&!e.disabled&&typeof e.focus==='function')e.focus({preventScroll:true});}
    }
    async function load(){let r=null;try{r=await X.bridge.memoryStatus();}catch(e){r=null;}st=r&&typeof r==='object'?r:{on:false,state:'off',keepInGit:false};}
    async function ask(path,remote){
      const p=confirmParts(path,remote);
      const a=await X.askDialog({title:p.title,body:p.body,bodyPath:p.bodyPath,lines:p.lines,buttons:p.buttons,returnFocus:()=>box.querySelector('#memChoose')||null});
      return !!a&&a.value==='ok';
    }
    async function choose(){
      if(busy)return;busy=true;paint();
      let pk=null;try{pk=await X.bridge.memoryPick();}catch(e){pk=null;}
      if(!pk||pk.ok===false&&pk.error==='cancelled'){busy=false;paint('memChoose');return;}
      if(pk.ok===false){say(failText(pk),pk);busy=false;paint('memChoose');return;}
      const yes=await ask(pk.path,pk.remote);
      if(!yes){say('Nothing was changed.');busy=false;await load();paint('memChoose');return;}
      let ap=null;try{ap=await X.bridge.memoryApply(pk.token);}catch(e){ap=null;}
      busy=false;
      if(ap&&ap.ok===true){say('Office memory is on.');}else say(failText(ap),ap);
      await load();paint('memChoose');
    }
    async function toggle(want){
      if(busy||!st||!st.path)return;busy=true;paint();
      if(want&&!(await ask(st.path,null))){busy=false;paint('memSw');return;}
      let r=null;try{r=await X.bridge.memorySetOn(want);}catch(e){r=null;}
      busy=false;
      say(r&&r.ok===true?(want?'Office memory is on.':'Office memory is off.'):failText(r),r);
      await load();paint('memSw');
    }
    async function stop(){
      if(busy)return;busy=true;paint();
      let r=null;try{r=await X.bridge.memoryStop();}catch(e){r=null;}
      busy=false;
      say(r&&r.ok===true?'Stopped using the folder. Its files are untouched.':failText(r),r);
      await load();paint('memChoose');
    }
    if(stopListening){stopListening();stopListening=null;}
    if(typeof X.bridge.onMemoryChanged==='function'){
      const off=X.bridge.onMemoryChanged(v=>{
        if(!box.isConnected){if(typeof off==='function')off();if(stopListening===off)stopListening=null;return;}
        if(!v||typeof v!=='object')return;
        const was=st;st=v;
        if(!was||was.state!==v.state||was.on!==v.on||was.path!==v.path||was.reason!==v.reason){notice='';if(X.announce)X.announce(statusLine(v).text);} /* a pushed change: the old notice is stale; say the new state */
        paint();
      });
      stopListening=typeof off==='function'?off:null;
    }
    void load().then(paint);
    return {repaint:paint};
  }

  /* T009: text from main (the note, the path in it) made safe to show with the shared `unhide` (the T007 rule above): hidden and direction characters out, line
     breaks kept (the note is several lines). FAILS CLOSED: no `unhide`, or one that throws, shows nothing. Returns null for nothing to show. */
  function safeText(t){
    let u=null;
    const raw=String(t==null?'':t);
    try{u=X&&typeof X.unhide==='function'?X.unhide(raw):null;}catch(e){u=null;}
    return typeof u==='string'&&u!==''&&u===raw?u:null; /* fails closed: a text that `unhide` would change (hidden or direction characters) is not shown cleaned, it is not shown */
  }
  /* T009: a closed <details> holding the exact text (textContent, never HTML), under a plain line that says what it is. Returns the element, or null. */
  function noteDetails(doc,summary,text,cls){
    const t=safeText(text);if(t===null)return null;
    const d=doc.createElement('details');d.className=cls;
    const s=doc.createElement('summary');s.textContent=summary;
    const p=doc.createElement('p');p.className='mem-note-lead';p.textContent=NOTE_WORDS.lead;
    const pre=doc.createElement('pre');pre.className='mem-note-text';pre.textContent=t;pre.tabIndex=0; /* spec 114 T015: the open text is capped in height and scrolls inside itself, so the keyboard reaches it */
    d.appendChild(s);d.appendChild(p);d.appendChild(pre);return d;
  }
  /* T009 US1.2: the preview above the composer. `p` is main's {id,text} or anything else (nothing to send: the box is empty and hidden). Only after `init` (`shown`). */
  function paintNotePreview(host,p,said,onSkip){
    if(!host)return null;
    /* the 5-minute refresh paints again: an open disclosure stays open, and focus inside it moves to the new summary, so a person reading the note is not interrupted */
    const prev=host.querySelector?host.querySelector('details'):null,doc0=host.ownerDocument;
    const hadSw=!!(doc0&&doc0.activeElement&&doc0.activeElement.id==='memRulesSw')||host.dataset&&host.dataset.swFocus==='1';if(host.dataset)delete host.dataset.swFocus; /* T019: the switch is replaced by the plain line: focus moves on, never to the page start */
    const wasOpen=!!(prev&&prev.open),hadFocus=!!(prev&&doc0&&doc0.activeElement&&prev.contains&&prev.contains(doc0.activeElement));
    host.textContent='';
    const ok=shown()&&p&&typeof p==='object'&&typeof p.id==='string'&&typeof p.text==='string'&&p.text!==''&&partsLine(p.parts)!=='';
    /* spec 114 T015: the gate is "there is a part": the line names exactly the parts main says will go, and nothing left to send hides it */
    const d=ok?noteDetails(host.ownerDocument,NOTE_WORDS.preview+partsLine(p.parts),p.text,'nt-notice mem-note-box'):null;
    /* spec 114 T019 (FR-023): main says `rulesSkipped` when the person turned off Send rules for this chat: a plain line, also when nothing else goes (it stays after a restart: the record is on disk) */
    const skippedLine=!!(p&&typeof p==='object'&&p.rulesSkipped===true);
    if(!d&&!skippedLine){host.hidden=true;delete host.dataset.noteId;return null;}
    host.hidden=false;
    if(d){host.dataset.noteId=p.id;if(wasOpen)d.open=true;host.appendChild(d);}else delete host.dataset.noteId;
    const doc=host.ownerDocument;
    /* the switch only records: it is offered when a rules part goes and the window gave a way to record; once off it is this plain line (it is not turned on again here) */
    if(d&&typeof onSkip==='function'&&(p.parts.includes('general')||p.parts.includes('floor'))){
      const row=doc.createElement('div');row.className='su-swrow mem-rules-row';
      const lab=doc.createElement('span');lab.id='memRulesLabel';lab.textContent=RULES_WORDS.label;
      const sw=doc.createElement('button');sw.type='button';sw.className='swt on';sw.id='memRulesSw';sw.setAttribute('role','switch');sw.setAttribute('aria-checked','true');sw.setAttribute('aria-labelledby','memRulesLabel memRulesState');
      sw.appendChild(doc.createElement('i'));
      const state=doc.createElement('span');state.id='memRulesState';state.className='mem-rules-state';state.textContent=RULES_WORDS.on;
      let used=false;
      sw.addEventListener('click',()=>{if(used)return;used=true;if(doc.activeElement===sw&&host.dataset)host.dataset.swFocus='1';sw.disabled=true;sw.setAttribute('aria-checked','false');sw.className='swt';state.textContent=RULES_WORDS.wait;onSkip();}); /* once: the click records, the line is painted again from main */
      row.appendChild(lab);row.appendChild(sw);row.appendChild(state);host.appendChild(row);
    }
    if(skippedLine){const q=doc.createElement('p');q.className='nt-notice mem-rules-off';q.textContent=RULES_WORDS.off;host.appendChild(q);}
    /* spec 114 T015 (FR-024): after a refusal of a send (`rulesChanged`, `tooLong`) the line says why, in main's own words, as text; the chat note already carries it for a screen reader */
    if(typeof said==='string'&&said!==''){const sd=safeText(said);if(sd!==null){const q=host.ownerDocument.createElement('p');q.className='nt-notice mem-note-said'; /* the box's own look: no new raw sizes (test:theme-tokens) */q.textContent=sd;host.appendChild(q);}}
    if(hadSw){const sm=d&&d.querySelector?d.querySelector('summary'):null,mi=doc.getElementById?doc.getElementById('msgInput'):null,t=sm||mi;if(t&&typeof t.focus==='function')t.focus({preventScroll:true});}
    /* the disclosure may be gone (the switch is off and nothing else goes): focus then goes to the message box, never a throw */
    if(hadFocus){const sm=d?(d.querySelector?d.querySelector('summary'):d.children&&d.children[0]):(doc.getElementById?doc.getElementById('msgInput'):null);if(sm&&typeof sm.focus==='function')sm.focus({preventScroll:true});}
    return p.id;
  }
  /* spec 114 T017 (FR-050): ONE label above the person's first bubble for the whole chain: "Sent first: rules, memory note" (the parts sent, in PART_ORDER; "memory note" alone and "role brief" too).
     The words "Memory note sent" (spec 116) are gone: the note is one part of this line. No known part: "Sent first". */
  function sentLabel(parts){const l=partsLine(parts);if(Array.isArray(parts)&&parts.includes('updated'))return 'Updated rules sent'; /* FR-050, R5: the Updated rules frame (FR-026, T018) keeps its own words */return l===''?'Sent first':'Sent first: '+l;}
  /* what the dialog says it holds; the floor is not named here: the chat's floor can differ from the floor at send time, and the sent text itself names it (`floorOpen`, src/shared/rulesframe.ts) */
  const BODY_WORD={general:'the general rules',memory:'the memory note',role:'the role brief',updated:'the updated rules'};
  function sentBody(parts){
    const ps=Array.isArray(parts)?parts:[],names=[];
    if(ps.includes('updated'))names.push(BODY_WORD.updated);
    for(const k of PART_ORDER){if(!ps.includes(k))continue;names.push(k==='floor'?'the rules of the floor named in the text below':BODY_WORD[k]);}
    return 'This is what the agent read first'+(names.length?': '+names.join(', '):'')+'. It stays as it was sent'+(ps.some(k=>k==='general'||k==='floor'||k==='updated')?'; changing the rules later does not change it':'')+'.';
  }
  /* T009 US1.2 / T017: the line above the person's bubble; `text` is what main says it sent (live) or the history item's `first.text` (after a restart). A button that opens the exact text in a
     read-only DurbarDialog (the app's askDialog, `X.askDialog`); the text is set with textContent only. */
  function sentLine(doc,text,parts){
    if(!shown()||typeof text!=='string'||text==='')return null;
    const t=safeText(text);if(t===null)return null;
    const box=doc.createElement('div');box.className='note mem-note-sent';
    const btn=doc.createElement('button');btn.type='button';btn.className='mem-note-toggle';btn.setAttribute('aria-haspopup','dialog');
    const lab=doc.createElement('span');lab.textContent=sentLabel(parts);btn.appendChild(lab);
    btn.addEventListener('click',()=>{
      if(!X||typeof X.askDialog!=='function')return;
      const pre=doc.createElement('pre');pre.className='mem-note-text';pre.textContent=t;pre.tabIndex=0;
      /* one Close button: Esc, a click outside and Close all dismiss it, and the focus goes back to this button (DurbarDialog's contract) */
      pre.setAttribute('aria-label','Exact text sent'); /* the scrollable text is focusable: it needs a name */
      X.askDialog({title:sentLabel(parts),body:sentBody(parts),role:'dialog',describe:true /* read-only: not an alert, and its body line stays its description */,custom:{node:pre,value:()=>null,valid:()=>true},size:'l',buttons:[{label:'Close',value:null,cls:'primary'}],returnFocus:btn});
    });
    box.appendChild(btn);return box;
  }
  /* spec 114 T018: the note's sentence for a `rules:stale` push `{kind,from,to}`; '' for anything that is not a note (`none`, a bad shape). A name that safeText refuses is shown as "another floor". */
  function staleSentence(st){
    if(!st||typeof st!=='object')return '';
    if(st.kind==='changed')return STALE_WORDS.changed;
    if(st.kind!=='moved'&&st.kind!=='renamed')return '';
    const name=n=>{const t=typeof n==='string'&&n!==''?safeText(n):null;return t===null||t===''?STALE_WORDS.floor:t;};
    if(st.kind==='renamed')return 'This chat got the rules of '+name(st.from)+'; that floor is now called '+name(st.to)+'.';
    return 'This chat got the rules of '+name(st.from)+'; its folder is now on '+name(st.to)+'.';
  }
  /* spec 114 T018: the note element (a quiet chat note) or null. Two states, painted in place in the same box: asking (the sentence, *Add the updated rules to my next message*, Dismiss) and armed (the
     sentence "The updated rules go with your next message." and *Do not add*, which undoes it). `onAdd(box)` runs after the box is armed; `onUndo(box)` after it is asking again; `onDismiss(box)`
     leaves the removal to the caller. `said` is one more plain sentence (why an armed preview came back empty). Each button fires once per painting. Focus: a button that had focus and is replaced by Do not add
     is not handled here (the caller moves it to the composer line); Do not add puts it on Add. */
  function staleNote(doc,st,onAdd,onDismiss,onUndo,said){
    if(!shown())return null;
    const sentence=staleSentence(st);if(sentence==='')return null;
    const box=doc.createElement('div');box.className='note mem-stale';box.setAttribute('role','group');box.setAttribute('aria-label',STALE_WORDS.label);
    const mk=(tag,cls,t)=>{const e=doc.createElement(tag);e.className=cls;e.textContent=t;if(tag==='button')e.type='button';return e;};
    const hasFocus=()=>!!(doc.activeElement&&typeof box.contains==='function'&&box.contains(doc.activeElement));
    function paint(armed,extra){
      const had=hasFocus();
      box.textContent='';
      let used=false;
      if(armed){
        box.appendChild(mk('span','mem-stale-text',STALE_WORDS.armed));
        const un=mk('button','mem-stale-undo',STALE_WORDS.undo);
        un.addEventListener('click',()=>{if(used)return;used=true;paint(false);if(typeof onUndo==='function')onUndo(box);});
        box.appendChild(un);return;
      }
      box.appendChild(mk('span','mem-stale-text',sentence));
      const sd=typeof extra==='string'&&extra!==''?safeText(extra):null;
      if(sd!==null)box.appendChild(mk('span','mem-stale-said',sd));
      const add=mk('button','mem-stale-add',STALE_WORDS.add),x=mk('button','mem-stale-x',STALE_WORDS.dismiss);
      add.addEventListener('click',()=>{if(used)return;used=true;paint(true);if(typeof onAdd==='function')onAdd(box);});
      x.addEventListener('click',()=>{if(used)return;used=true;if(typeof onDismiss==='function')onDismiss(box);});
      box.appendChild(add);box.appendChild(x);
      if(had&&typeof add.focus==='function')add.focus({preventScroll:true});
    }
    paint(false,said);return box;
  }
  /* T009 / T017: the plain line with nothing to open: a note item with no `first`, or a `first` whose text fails safeText (R3: labelled from its kinds) */
  function sentLineBare(doc,kinds){
    if(!shown())return null;
    const d=doc.createElement('div');d.className='note mem-note-sent bare';d.textContent=sentLabel(Array.isArray(kinds)?kinds:['memory']);return d;
  }
  /* T017 (FR-051): the line of a replayed history item: `first` is {kinds: string[], text: string} (from main, but treated as untrusted shape: never throws); a well-formed one that
     passes safeText gets the same line as live; otherwise a memory note alone gets the bare line, and anything else gets none. */
  function sentLineFor(doc,it){
    if(!it||typeof it!=='object')return null;
    const f=it.first;
    if(f&&typeof f==='object'&&Array.isArray(f.kinds)&&f.kinds.every(k=>typeof k==='string')&&typeof f.text==='string'){
      const ln=sentLine(doc,f.text,f.kinds);if(ln)return ln;
      if(partsLine(f.kinds)!=='')return sentLineBare(doc,f.kinds); /* R3: the parts came off the bubble, so the line stays even when the text cannot be opened */
    }
    return it.note?sentLineBare(doc):null;
  }
  return {WORDS,NOTE_WORDS,RULES_WORDS,STALE_WORDS,staleSentence,staleNote,PART_ORDER,partsLine,sentLabel,paintNotePreview,sentLine,sentLineBare,sentLineFor,spokenPath,clashPath,statusLine,remoteLine,confirmParts,failText,withPaths,init,shown,mount};
})());
