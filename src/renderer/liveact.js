/* Live activity on the desks (spec 001 FR-028..FR-031): one readout per main agent, built from its normalized events (thinking and
   reply deltas, tool starts), shown as the agent app sent them (spec 120 FR-441: control codes out, Markdown made plain, no masking) and repainted
   at most 4 times a second. The permission card's words (permText, permCard, reviewable) still take the masks they are given (main's activity row mask and the
   app reviewer's card check, until stage 3); the window's card passes AS_SENT (spec 120 slice 2a-2 part 2): the words as sent, control characters as markers. Pure: no DOM, time is passed in.
   In the page: window.DurbarLiveAct (it also names the compiled redact module that exports-shim.js collected window.DurbarRedact); in Node: module.exports. */
(function(root, api){
  if(typeof module==='object'&&module.exports) module.exports=api;
  else{root.DurbarLiveAct=api; if(root.exports&&typeof root.exports.redact==='function')root.DurbarRedact=root.exports;} /* the global `exports` stays: the compiled module reads its own constants from it */
})(typeof self!=='undefined'?self:this, (function(){
  'use strict';
  const ST=(typeof module==='object'&&module.exports?require('./safetext.js'):null)||{maskLabel:()=>'',maskRaw:()=>''}; /* the masks main's card functions are given masks for (spec 120 stage 3); the page loads no safetext.js (part 3) and passes AS_SENT, which never reads it: here a masked card is neutral words (fail closed) */
  const MP=(typeof module==='object'&&module.exports?require('./mdplain.js'):self.DurbarMdPlain)||{plain:t=>String(t==null?'':t),shown:()=>'',markHidden:()=>''}; /* spec 120 stage 2: Markdown made plain for display, no masking (mdplain.js loads first); without it (part 3) the hidden characters could not be marked, so no agent text is shown: '' (fail closed; a tool name reads `tool`) */
  const KEEP=1200;          /* characters of the current thinking block or reply kept (the newest) */
  const PAINT_MS=250;       /* FR-030: at most 4 paints a second per desk */
  const LINE_MAX=160;       /* one-line readout (desk text line) */
  const PANEL_MAX=200;      /* side panel, a few lines */
  const STREAM_MAX=600;     /* a grown desk (spec 001 FR-043): up to 8 lines, the newest sentences */
  const SCREEN_LINES=24;    /* spec 097 FR-031: a Real office monitor keeps at most 24 lines... */
  const SCREEN_CHARS=200;   /* ...of at most 200 characters */
  const cutOf=(s,n)=>{s=String(s==null?'':s).replace(/\s+/g,' ').trim();const c=Array.from(s);return c.length<=n?s:c.slice(0,n-1).join('').trimEnd()+'…';};
  /* Markdown to plain words: code blocks, links, emphasis, headings and list marks go; whitespace collapses (mdplain.js) */
  const plain=t=>MP.plain(t);
  /* a heading line ("**Planning the change**", "## Plan") is a title, not a sentence: it is left out */
  const HEAD=/^[ \t]*(?:#{1,6}[ \t].*|\*\*[^*\n]+\*\*[ \t]*)$/gm;
  /* The newest whole sentences that fit in `max` characters (only the newest one with `one`). A sentence ends at . ! ? or … followed by a
     space (so "registry.ts" or "v0.3" do not split), or where its paragraph ends. A sentence still being written counts only when there
     is no whole one yet. */
  function lastSentences(text,max,one){
    const paras=String(text==null?'':text).replace(/```[\s\S]*?(```|$)/g,' ').replace(HEAD,'').split(/\n[ \t]*\n/).map(plain).filter(Boolean);
    if(!paras.length)return '';
    const parts=[];
    paras.forEach((p,i)=>{const ss=p.split(/(?<=[.!?…])\s+/).map(x=>x.trim()).filter(Boolean);
      ss.forEach((x,j)=>parts.push({x,done:/[.!?…]$/.test(x)||(j===ss.length-1&&i<paras.length-1)}));});
    const done=parts.filter(p=>p.done).map(p=>p.x);
    const pool=done.length?done:[parts[parts.length-1].x];
    let out=pool[pool.length-1];
    for(let i=pool.length-2;i>=0&&!one;i--){const next=pool[i]+' '+out;if(Array.from(next).length>max)break;out=next;}
    return cutOf(out,max);
  }
  const openStr=raw=>{const t=String(raw==null?'':raw),i=Math.max(t.lastIndexOf('\x1b]'),t.lastIndexOf('\x1bP'),t.lastIndexOf('\x1b^'),t.lastIndexOf('\x1b_'),t.lastIndexOf('\x1bX'),t.lastIndexOf('\x90'),t.lastIndexOf('\x98'),t.lastIndexOf('\x9d'),t.lastIndexOf('\x9e'),t.lastIndexOf('\x9f'));return i>=0&&!/[\x07\x9c]|\x1b\\/.test(t.slice(i+1));};
  /* spec 097 FR-317 (issue #1284): a tool NAME, control codes out first. Spec 120 stage 2: with no mask (the window) the name is shown as sent, cut at TOOL_CAP;
     with a mask (the card's words, main's card check until stage 3) a name the mask changed in ANY way is the generic word `tool`, never half hidden, and a
     failing mask gives `tool` too. Every surface that shows a name calls this. */
  /* spec 012 FR-181 (review of PR 1585, round 7): a tool name longer than this is the neutral word before any mask runs (fail closed); the longest real names are under 30 characters, and an
     uncapped name was the one input that let a backslash-dense or `[redacted:`-dense text reach maskRaw at up to 1,000,000 characters (issue #1593) */
  const TOOL_CAP=256;
  const toolName=(raw,mask)=>{const m=mask||{};try{if(typeof m.redact!=='function'){const n=clearShown(raw).trim();return n?cutOf(n,TOOL_CAP):'tool';} /* spec 120 stage 2: no mask, the name as sent */
    if(String(raw==null?'':raw).length>TOOL_CAP)return 'tool';
    if(openStr(raw))return 'tool'; /* an escape string left open at the end swallows what follows it, and what is shown would be the start of a token (ghp_ and four characters): fail closed (review of PR 1292) */
    const t=String(clearIn(raw==null?'':raw,m.redact)).trim();if(!t)return 'tool';
    const x=ST.maskRaw(t,m.redact);return x===t?t:'tool';}catch(e){return 'tool';}}; /* shown only when the mask left it exactly as it was: any change, a failed or cut mask ("[redaction failed]", the 1,000,000-character cut), a throw: `tool` */
  /* spec 097 FR-318 (issue #1290; review of PR 1292): the words of a permission request (its summary, the scope labels of its buttons, a grant chip, the "why allowed" label)
     through the same masks as the chat. Returns {text, hidden, why}: why is `secret` (a part was replaced), `control` (control characters were turned into visible markers
     such as ⟦ESC⟧) or `unchecked` (the mask is missing or failed: neutral words, no text). NEVER deletes a visible character: the grant key is the full raw text, so the card must
     show all of it. Control characters (escapes, C1, bidi, zero-width) become a visible marker each and hidden is true. A token an escape splits would slip past the mask once marked,
     so the text is also read three other ways (escape sequences out, introducers out, control characters out): when the mask changes any of them, the neutral words are shown
     (why `secret`). By kind: `shell` the command after `run ` through the command mask (maskLabel 'run'); `tool` each word of `server › tool` through toolName, then one redact; any other
     kind: redact (a URL by the URL mask). Empty text stays empty. Only shown text: ids, keys, scopes are untouched. */
  const PERM_FB={shell:'a command',tool:'tool',other:'request'};
  /* every character that can make a shown command differ from the real one: C0/C1 controls, any whitespace that is not a plain space (LF, CR, TAB, NBSP, U+2028...), every Cf and
     Default_Ignorable_Code_Point (ZWJ, ZWNJ, U+2060, variation selectors, tags, soft hyphen, bidi) and the blank fillers (U+2800, U+3164, U+115F, U+1160, U+FFA0) */
  const PCTRL_T=/[^\S ]|[\x00-\x1f\x7f-\x9f\p{Cf}\p{Default_Ignorable_Code_Point}\u2800\u3164\u115f\u1160\uffa0]/u;
  const PCTRL=new RegExp(PCTRL_T.source,'gu');
  const PMARK={'\x1b':'ESC','\n':'LF','\r':'CR','\t':'TAB'};
  const pmark=c=>'⟦'+(PMARK[c]||'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'))+'⟧';
  const PERM_CAP=10000; /* characters looked at: more is cut (at a word) before any heavy work, and marked */
  /* review of PR 1292, round 3: a masked shell command is `lost` (shown text cannot be trusted to say what runs) when the mask blanked the whole command or failed, changed it without
     a [redacted] marker, or replaced a span that holds command substitution or a shell operator ($( ` ; | & < > or a line break marker): the visible pieces are matched back into the
     raw command, so every character that is not visible lies in a span that is checked */
  const REDACTED=/\[redacted[^\]]*\]/, SPANBAD=/\$\(|`|[;|&<>({\n\r]|\u27e6(?:LF|CR)\u27e7/;
  function shellLost(cmd,x){
    if(x===cmd)return false;
    if(/redaction failed/.test(x)||/^\s*\[redacted[^\]]*\]\s*$/.test(x))return true;
    const parts=x.split(new RegExp(REDACTED.source,'g'));if(parts.length<2)return true;
    if(!cmd.startsWith(parts[0]))return true;
    let pos=parts[0].length;
    for(let i=1;i<parts.length;i++){
      const p=parts[i],last=i===parts.length-1;let idx;
      if(last){if(!cmd.endsWith(p)||cmd.length-p.length<pos)return true;idx=cmd.length-p.length;}
      else{idx=cmd.indexOf(p,pos);if(idx<0)return true;}
      if(SPANBAD.test(cmd.slice(pos,idx)))return true;
      pos=idx+p.length;
    }
    return false;
  }
  function permCore(raw,k,m){ /* {s, out} (out null: the mask gave nothing) for a text without control characters */
    const s=String(raw).replace(/\s+/g,' ').trim();if(!s)return {s:'',out:''};
    if(k==='shell'){const mm=/^(run )([\s\S]*)$/.exec(s),pre=mm?mm[1]:'',cmd=mm?mm[2]:s;if(!cmd)return {s,out:s};
      /* spec 012 FR-184 (review of PR 1824, F1): the label read without the shell readings is checked too; a command that reading cannot match back (main's
         card fell back there) stays lost, though the shell readings hide a run whole and so match */
      if(typeof ST.maskLabelPair!=='function')return {s,out:null};
      const p=ST.maskLabelPair(cmd,'run',m),x=p.text;return {s,out:x?pre+x:null,lost:x?shellLost(cmd,x)||(p.ref!==x&&(!p.ref||shellLost(cmd,p.ref))):false};}
    if(k==='tool'){const j=s.split(/( › |\s+)/).map((w,i)=>i%2||!w?w:toolName(w,m)).join('');const x=ST.maskLabel(j,'other',m);return {s,out:x||null};}
    const x=ST.maskLabel(s,'other',m);return {s,out:x||null};
  }
  /* spec 120 stage 2 slice 2a-2 part 2 (FR-441): the window's card reads its words as sent. AS_SENT is the window's only: main's callers pass their masks (stage 3),
     and a call with no mask at all stays `unchecked` (fail closed). Not masking, so kept: the markers (PCTRL, spec 097 FR-318) and the cut (no Allow on a cut card).
     The cut never falls inside a surrogate pair or a marker (a marker cut through goes whole): no word back-off, which a mask needed ("never half a token") */
  const AS_SENT=Object.freeze({asSent:true});
  /* one pass over the request by code point, each control character turned into its ONE marker unit: the shown text stops before the unit that would take
     the raw text or the marked text over PERM_CAP UTF-16 units (the unit lookalike.js and permLook read, so an uncut card is checked whole: review of PR 2370, 1);
     never inside a surrogate pair or a marker, and an agent's own `⟦` is ordinary text (review of PR 2370, 2) */
  const UM=new WeakMap(); /* an AS_SENT result -> its text without the markers permAsSent itself made, with where each character sits in the shown text (review of PR 2370, Ruben's side 1: never read back by pattern, so an agent's own `⟦cut⟧` or `⟦U+0041⟧` is text) */
  function permAsSent(raw){
    let rawN=0,outN=0,out='',cut=false,ctl=false;const units=[];
    for(const c of String(raw)){
      const u=PCTRL_T.test(c)?pmark(c):c;
      if(rawN+c.length>PERM_CAP||outN+u.length>PERM_CAP){cut=true;break;}
      units.push([out.length,c,u!==c]);rawN+=c.length;outN+=u.length;out+=u;if(u!==c)ctl=true;
    }
    const lead=out.length-out.trimStart().length,s=out.trim(); /* runs of spaces as written (review of PR 2370, Ruben's side 3: a command's spacing is part of what runs); the ends trimmed */
    if(cut)return {text:s+' \u27e6cut\u27e7',hidden:true,why:'cut'};
    const r=ctl?{text:s,hidden:true,why:'control'}:{text:s,hidden:false};
    let us='';const at=[];
    for(const [p,c,mk] of units){if(mk){if(/\s/.test(c)){us+='\n';at.push(p-lead);}}else for(let i=0;i<c.length;i++){us+=c[i];at.push(p-lead+i);}} /* a whitespace control separates words, as unmark() reads it */
    at.push(s.length);UM.set(r,{s:us,at});
    return r;
  }
  function permBase(raw,kind,mask){
    const m=mask||{}, k=kind==='shell'||kind==='tool'?kind:'other', fb=why=>({text:PERM_FB[k],hidden:true,why});
    try{
      if(raw==null||raw==='')return {text:'',hidden:false};
      if(m===AS_SENT)return permAsSent(raw);
      if(typeof m.redact!=='function')return fb('unchecked');
      let r0=String(raw),cut=false;
      if(r0.length>PERM_CAP){cut=true;r0=r0.slice(0,PERM_CAP);const i=r0.search(/\s\S*$/);r0=i>0?r0.slice(0,i):'';} /* cut at a word: never half a token */
      const tail=t=>cut?{text:t.text,hidden:true,why:'cut'}:t, suf=cut?' ⟦cut⟧':'';
      if(!PCTRL_T.test(r0)){
        const c=permCore(r0,k,m);if(c.out===null)return fb('unchecked');if(c.lost)return fb('concealed');return tail(c.out===c.s?{text:c.out+suf,hidden:false}:{text:c.out+suf,hidden:true,why:'secret'});}
      if(typeof ST.splitHides!=='function')return fb('unchecked');if(ST.splitHides(r0))return fb('concealed'); /* spec 012 FR-182: a token split by a line break with blanks around it, read on the text as written */
      for(const v of [stripAnsi(r0),introOut(r0),r0.replace(PCTRL,'')]){ /* a token the controls split: the mask must find nothing in any reading */
        const c=permCore(v,k,m);if(c.out===null)return fb('unchecked');if(c.out!==c.s)return fb('concealed');} /* a secret behind controls: no text, and the card offers no Allow */
      let mk=r0.replace(PCTRL,pmark),mcut=false;
      if(mk.length>PERM_CAP){mcut=true;mk=mk.slice(0,PERM_CAP);const i=mk.search(/\s\S*$/);mk=i>0?mk.slice(0,i):'';} /* the markers grow the text: the cap counts the marked length too */
      const c=permCore(mk,k,m);if(c.out===null)return fb('unchecked');if(c.lost)return fb('concealed');
      if(mcut)return {text:c.out+' \u27e6cut\u27e7',hidden:true,why:'cut'};
      return tail({text:c.out+suf,hidden:true,why:c.out!==c.s?'secret':'control'});
    }catch(e){return fb('unchecked');}
  }
  /* spec 003 FR-117, FR-119 (issue #1300): lookalike letters. The check reads the raw text (controls out, before the mask: so a letter the mask hid is still
     counted, `inHidden`) and the shown text (FR-318 markers out); only what is shown gets a marker after each flagged letter, never a letter of a hidden part.
     The text keeps every character: the markers only add. No lookalike.js, or a throw: `look.unchecked` when the text has a non-ASCII letter, digit or mark. */
  const LK=()=>{try{return typeof module==='object'&&module.exports?require('./lookalike.js'):self.DurbarLookalike;}catch(e){return null;}}; /* read on each call: a page without it fails safe */
  const FRMARK=/\u27e6(?:ESC|LF|CR|TAB|cut|U\+([0-9A-F]{4,6}))\u27e7/g;
  /* the shown text without the FR-318 markers (a whitespace one as a line break, as the check reads a control), and where each character is in the shown text */
  function unmark(t){
    let out='';const at=[];let last=0,m;FRMARK.lastIndex=0;
    const put=(s,from)=>{for(let i=0;i<s.length;i++){out+=s[i];at.push(from+i);}};
    while((m=FRMARK.exec(t))){put(t.slice(last,m.index),last);
      const w=m[1]?/\s/.test(String.fromCodePoint(parseInt(m[1],16))):/^\u27e6(?:LF|CR|TAB)\u27e7$/.test(m[0]); /* only a whitespace control separates words, as clean() reads it (ESC is dropped: fix round 2) */if(w){out+='\n';at.push(m.index);}last=m.index+m[0].length;}
    put(t.slice(last),last);at.push(t.length);return {s:out,at};
  }
  const NONASCII_W=/(?![\x00-\x7f])[\p{L}\p{M}\p{N}]/u;
  const MARK_MAX=20; /* at most this many lookalike markers in one text, then one "and N more" (fix round 1: the text stays near its own length) */
  const PLACEHOLDER=/\[(?:redacted[^\]]*|redaction failed|secret hidden)\]/g;
  /* Which characters of the raw text are shown (fix round 1 of #1300's review: inHidden is decided per finding, not by counting). Both texts read with the
     controls out and whitespace runs as one space; the shown text's parts between mask placeholders are found in order in the raw one, and what lies
     between them is hidden. Returns a function rawIndex -> shown?, or null when the shown text cannot be matched back (then everything counts as hidden). */
  function shownRaw(r0,shown){
    const R=[],rawToR=new Int32Array(r0.length+1).fill(-1);let sp=true;
    for(let i=0;i<r0.length;){const cp=r0.codePointAt(i),c=String.fromCodePoint(cp);
      if(/\s/.test(c)){if(!sp){R.push(' ');sp=true;}}
      else if(!PCTRL_T.test(c)){for(let j=0;j<c.length;j++){rawToR[i+j]=R.length;R.push(c[j]);}sp=false;}
      i+=c.length;}
    while(R.length&&R[R.length-1]===' ')R.pop();
    const Rs=R.join(''), S=shown.replace(/\s+/g,' ').trim(), vis=new Uint8Array(Rs.length+1);
    let pos=0,last=0,m,parts=0;PLACEHOLDER.lastIndex=0;
    const take=p=>{if(!p)return true;const i=Rs.indexOf(p,pos);if(i<0||(parts===0&&i!==0))return false;vis.fill(1,i,i+p.length);pos=i+p.length;return true;};
    while((m=PLACEHOLDER.exec(S))){if(!take(S.slice(last,m.index)))return null;parts++;last=m.index+m[0].length;}
    const tail=S.slice(last);
    if(parts===0)return S===Rs?(i=>rawToR[i]>=0?1:-1):null;
    if(tail){const i=Rs.lastIndexOf(tail);if(i<pos||i+tail.length!==Rs.length)return null;vis.fill(1,i,i+tail.length);}
    return i=>rawToR[i]<0?-1:vis[rawToR[i]]===1?1:0; /* 1 shown, 0 hidden, -1 a control left out of both */
  }
  function permLook(b,raw,k){
    const L=LK();
    const r0=String(raw).slice(0,PERM_CAP);
    if(!L||typeof L.check!=='function')return NONASCII_W.test(r0)?Object.assign({},b,{look:{unchecked:true}}):b;
    try{
      const um=UM.get(b), rc=L.check(r0,k), u=um||unmark(b.text), sc=L.check(u.s,k), vis=um?()=>1:shownRaw(r0,u.s); /* AS_SENT: everything is shown, and the markers are known by position */
      const seenRaw=i=>vis?vis(i)===1:false;
      const spanSeen=(a,e)=>{if(!vis||!(e>a))return false;for(let i=a;i<e;i++)if(vis(i)===0)return false;return true;}; /* every character of a host shown (fix round 2: a token masked inside a host never reaches the line) */
      /* hosts and unreadable hosts come from the raw text, only where it is shown (a host the mask made, `[redacted]x.invalid`, is never one) */
      const hosts=rc.hosts.filter(h=>L.hostOdd(h)&&spanSeen(h.index,h.end));
      const fs=sc.findings.filter(f=>f.rule!=='host').concat(rc.findings.filter(f=>f.rule==='host'&&spanSeen(f.index,f.end)));
      const inHidden=rc.findings.some(f=>f.rule==='host'?!spanSeen(f.index,f.end):!seenRaw(f.index))||rc.hosts.some(h=>L.hostOdd(h)&&!spanSeen(h.index,h.end));
      if(!fs.length&&!hosts.length&&!inHidden)return b;
      /* one pass, in order: a marker after each of the first MARK_MAX flagged letters, then one "and N more" */
      const at=[],done=new Set();for(const f of sc.findings){if(f.rule==='host'||done.has(f.index))continue;done.add(f.index);at.push(f);}
      at.sort((x,y)=>x.index-y.index);
      const out=[];let from=0;const m=Math.min(at.length,MARK_MAX);
      for(let i=0;i<m;i++){const f=at[i],p=u.at[f.index]+f.char.length;out.push(b.text.slice(from,p),L.marker(f));if(i===m-1&&at.length>m)out.push('⟦and '+(at.length-m)+' more lookalike letters⟧');from=p;}
      out.push(b.text.slice(from));
      return Object.assign({},b,{text:out.join(''),look:{n:fs.length,findings:fs,hosts,inHidden}});
    }catch(e){return NONASCII_W.test(r0)?Object.assign({},b,{look:{unchecked:true}}):b;}
  }
  function permText(raw,kind,mask){
    const b=permBase(raw,kind,mask), k=kind==='shell'||kind==='tool'?kind:'other';
    if(!b||!b.text||raw==null||(b.hidden&&(b.why==='unchecked'||b.why==='concealed'||b.why==='cut')))return b; /* a blind card shows no text, so no lookalike line (FR-118) */
    return permLook(b,raw,k);
  }
  /* spec 003 FR-118 (issue 1300): what a session grant covers, from its raw key, not the 28-character label: the exact command, the host as the network reads it,
     server/tool (the label when it says the same). The window's card and the adapters' review gate (FR-124) both use it. */
  function grantText(key,label){const k=String(key||''),l=String(label||'');let m;
    if((m=/^shell-exact:([\s\S]+)$/.exec(k)))return 'run '+m[1];
    if((m=/^url:([\s\S]+)$/.exec(k)))return 'fetch '+m[1];
    if((m=/^mcp:([\s\S]+)$/.exec(k)))return l&&l.replace(' › ','/')===m[1]?l:m[1];
    return l;}
  /* a request's kind, or a grant key's prefix, as the card's text kind */
  const permKind=k=>k==='shell'||/^shell(-exact)?:/.test(k)?'shell':k==='mcp'||k==='custom-tool'||/^(mcp|custom-tool):/.test(k)?'tool':'other';
  const BLIND=w=>w==='unchecked'||w==='concealed'||w==='cut';
  /* spec 097 FR-318, spec 003 FR-118: a permission card's words as the window shows them: the summary, the scope label, the broad label and the session button's
     text from the raw key; `why` is the strongest reason a part is hidden ('' when none), as the card's line says it */
  function permCard(p,mask){
    const q=p||{},k=permKind(String(q.kind||'')),sum=permText(q.summary,k,mask),scope=permText(q.scopeLabel||q.kind||'this',k,mask),broad=permText(q.broadScopeLabel||q.kind,k,mask);
    const key=q.scopeKey?permText(grantText(q.scopeKey,q.scopeLabel),permKind(String(q.scopeKey)),mask):null;
    const w=[sum,scope,broad,key].filter(x=>x&&x.hidden).map(x=>x.why||'secret');
    const why=w.includes('cut')?'cut':w.includes('unchecked')?'unchecked':w.includes('concealed')?'concealed':w.includes('secret')?'secret':w.length?'control':'';
    return {sum,scope,broad,key,why};
  }
  /* spec 003 FR-124, FR-132 (C5): may an agent app's reviewer approve this request without a card? Only when the card would show its text (never a blind card:
     cut, unchecked, concealed), has no control or bidi character, and no part of it, nor the raw scope keys and paths behind it, has lookalike letters or could
     not be checked. Fail closed. */
  function reviewable(p,mask){
    try{
      const L=LK();if(!L||typeof L.check!=='function'||!mask||typeof mask.redact!=='function')return false;
      const q=p||{},c=permCard(q,mask);if(BLIND(c.why))return false;
      /* owner decision (Paco, 2026-11-24): a card that warns about control or bidi characters (a marker like the ESC or U+202E ones) always stays a card, as a lookalike
         does: the same PCTRL_T the card marks with, on every raw text the card or the grant is made from */
      const keyParts=k=>k==null?[]:String(k).split('\n'); /* a several-folder write key joins its folder keys with a line break of Durbar's own; the summary holds the request's own breaks */
      const raws=[q.summary,q.scopeLabel,q.broadScopeLabel,...keyParts(q.scopeKey),...keyParts(q.broadScopeKey),...(Array.isArray(q.paths)?q.paths:[])];
      if(raws.some(x=>x!=null&&PCTRL_T.test(String(x))))return false;
      const raw=x=>String(x||'').replace(/^[a-z-]+:/,'');
      const extra=[q.scopeKey?permText(raw(q.scopeKey),permKind(String(q.scopeKey)),mask):null,q.broadScopeKey?permText(raw(q.broadScopeKey),permKind(String(q.broadScopeKey)),mask):null,
        Array.isArray(q.paths)&&q.paths.length?permText(q.paths.map(String).join('\n'),'other',mask):null];
      for(const x of [c.sum,c.scope,c.broad,c.key,...extra]){if(!x)continue;if(x.hidden&&BLIND(x.why))return false;const l=x.look;if(l&&(l.n>0||l.inHidden||l.unchecked||(Array.isArray(l.hosts)&&l.hosts.length)))return false;} /* a lookalike line of any kind (a host named as the network reads it too) means a card */
      return true;
    }catch(e){return false;}
  }
  /* A tool start as a verb phrase. kind: read | edit | run | search | tool (the chat's toolKind); label: the chat's toolLabel. Spec 120 stage 2: as sent,
     control codes out (spec 097 FR-031, the way the monitor line does), no masking. */
  function phrase(o){
    const kind=o&&o.kind||'tool', tool=toolName(o&&o.tool), lab=clearShown(o&&o.label||'').trim();
    const isUrl=/^[a-z][a-z0-9+.-]{1,20}:\/\//i.test(lab);
    const t=tool.toLowerCase();
    let verb;
    if(isUrl||/fetch|web|url|http/.test(t))verb='Opening';
    else if(kind==='read')verb='Reading';
    else if(kind==='edit')verb='Editing';
    else if(kind==='run')verb='Running';
    else if(kind==='search')verb='Searching';
    else return cutOf('Using '+tool+(lab?' '+lab:''),LINE_MAX);
    return cutOf(verb+(lab?' '+lab:''),LINE_MAX);
  }
  /* spec 097 FR-031: terminal control codes never reach a screen: CSI, OSC, DCS and the like, control characters and text-direction overrides.
     Stripped BEFORE masking: an escape inside a token (gh<ESC>[0mp_...) would hide it from the mask and be glued back by the strip. */
  const ANSI=MP.TERMINAL||/\x1b[^\n]*|[\x80-\x9f]/g; /* the terminal sequences: ONE definition, `TERMINAL` of mdplain.js (also what Copy diagnostics drops, spec 120 FR-447); without mdplain.js (never in the page) it fails closed: every ESC-led run to the line end and every C1 control goes */
  const CTRL=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
  const stripAnsi=t=>String(t==null?'':t).replace(ANSI,'').replace(/\r\n?/g,'\n').replace(CTRL,'');
  /* spec 120 FR-441 (review of #2351, Ruben's side F1, F2): what the window shows of a readout, monitor line, phrase or tool name: terminal sequences out (spec 097
     FR-031), then every remaining invisible, control or direction character as a visible mark from the one shared HIDDEN_CHARS (mdplain.js), not CTRL's own list
     (CTRL stays for the permission card's mask readings, stage 3) */
  const clearShown=t=>MP.markHidden(String(t==null?'':t).replace(ANSI,'').replace(/\r\n?/g,'\n'));
  /* the same text with only the escape's introducer gone: what `gh<ESC>[p_...` or `gh<U+009B>p_...` is if the letter after it belongs to a token, not to the escape */
  const INTRO=/\x1b\[|\x1b\]|\x1b[P^_X]|\x1b|[\x90\x98\x9b\x9d\x9e\x9f]/g;
  const introOut=t=>String(t==null?'':t).replace(INTRO,'').replace(/\r\n?/g,'\n').replace(CTRL,'');
  /* spec 097 FR-318: the escape-free text wins when the mask already finds a token in it (an OSC or CSI cut out of the middle of one leaves it whole); the introducer-only text is
     for a token whose own letter the escape would swallow (`gh<ESC>[p_...`), which the escape-free text no longer shows. Taking it first left the tail of a token after an OSC. */
  const clearIn=(raw,redact)=>{const a=stripAnsi(raw);try{const b=introOut(raw),u=ST.unhide?ST.unhide:x=>x;if(b!==a&&redact(u(a))===u(a)&&redact(u(b))!==u(b))return b;}catch(e){return '';}return a;};
  /* A sentence over SCREEN_CHARS goes on as more lines, cut at a word where there is one */
  const chunks=t=>{const c=Array.from(t),out=[];let i=0;
    while(c.length-i>SCREEN_CHARS){let j=i+SCREEN_CHARS;for(let k=j;k>i+SCREEN_CHARS/2;k--)if(c[k]===' '){j=k;break;}out.push(c.slice(i,j).join('').trim());i=j;}
    out.push(c.slice(i).join('').trim());return out.filter(Boolean);};
  /* Per-agent readouts. onEvent returns true when what a desk should show changed. */
  function create(){
    /* spec 120 stage 2 (FR-441): the readout shows the agent's text as sent: Markdown escapes undone and made plain where it was (mdplain.js), no masking */
    const shown=s=>MP.shown(s); /* escapes undone, hidden characters as visible marks (FR-441) */
    const st=new Map();
    const get=id=>{let s=st.get(id);if(!s){s={kind:'',text:'',lines:'',long:null,body:'',tool:'',buf:'',rid:null,lastPaint:-Infinity,log:[],seq:0,blk:'',done:false};st.set(id,s);}return s;};
    /* spec 097 FR-030, FR-031: a Real office monitor's lines, from the same events as the readout above: control codes stripped (stripAnsi), Markdown escapes
       undone, then plain text in lines of at most 200 characters. `done` false: the word still arriving is held back, and a text cut at KEEP loses its first
       word, so a line shows whole words (as before spec 120, when this also kept half a token from the masks). */
    const block=(raw,k,done)=>{
      let t=String(raw==null?'':raw);
      if(t.length>=KEEP){t=t.slice(-KEEP);const m=/\s/.exec(t);t=m?t.slice(m.index+1):'';}
      t=clearShown(t);
      if(!done){let e=t.length;while(e>0&&!/\s/.test(t[e-1]))e--;t=t.slice(0,e);}
      const m=shown(t);
      if(!m)return [];
      const out=[];
      for(const para of m.replace(/```[\s\S]*?(```|$)/g,' ').replace(HEAD,'').split(/\n+/)){
        const p=plain(para);
        if(p)for(const x of p.split(/(?<=[.!?…])\s+/))for(const c of chunks(x))out.push({k,t:c});
      }
      return out.slice(-SCREEN_LINES);};
    /* spec 097 FR-035 (review of P2): a question, an approval or an error on a monitor: all it shows is one line, cut at 200 like the desk's title, as sent */
    const strict=(raw,k)=>{
      try{let t=String(raw==null?'':raw);
        if(t.length>KEEP){t=t.slice(0,KEEP);const m=/\s\S*$/.exec(t.slice(-200));t=m?t.slice(0,t.length-200+m.index):'';}
        const l=cutOf(plain(shown(clearShown(t)).replace(/```[\s\S]*?(```|$)/g,' ')),SCREEN_CHARS);
        return l?[{k:k||'plain',t:l}]:[];}catch(e){return [];}};
    const logPush=(s,k,t,cid)=>{s.log.push({n:s.seq++,k,t,cid});if(s.log.length>SCREEN_LINES)s.log.splice(0,s.log.length-SCREEN_LINES);};
    /* the text block being streamed becomes finished lines (a tool, a new turn or a status ends it) */
    const commit=s=>{if(s.blk&&s.buf)for(const l of block(s.buf,s.blk,true))logPush(s,l.k,l.t);s.blk='';s.done=false;};
    /* body: the text a grown desk's `long` is made from, only when one asks (of()); a tool phrase or '' has none (long = lines) */
    const set=(s,kind,text,lines,body)=>{body=body||'';const ch=s.kind!==kind||s.text!==text||s.lines!==lines||(s.body!==body&&s.long!==null);
      if(s.body!==body)s.long=null;s.kind=kind;s.text=text;s.lines=lines;s.body=body;return ch;};
    const longOf=s=>{if(!s.body)return s.lines||s.text;if(s.long===null)s.long=lastSentences(s.body,STREAM_MAX);return s.long;};
    function onEvent(id,e,extra){
      if(!e||e.agentId)return false; /* helpers' events never change the main desk */
      const s=get(id), x=extra||{};
      switch(e.type){
      case 'thinking':{
        if(s.kind!=='think'||(e.reasoningId&&e.reasoningId!==s.rid)){commit(s);s.buf='';s.rid=e.reasoningId||null;}
        s.blk='think';s.done=false;
        s.buf=(s.buf+String(e.delta||'')).slice(-KEEP);
        const body=shown(s.buf);
        return set(s,'think','Thinking: '+lastSentences(body,LINE_MAX-10,true),lastSentences(body,PANEL_MAX),body);}
      case 'output':{
        if(s.kind!=='reply'){commit(s);s.buf='';}
        s.blk='reply';s.done=!!e.final;
        s.buf=e.final&&typeof e.text==='string'?e.text.slice(-KEEP):(s.buf+String(e.delta||'')).slice(-KEEP);
        const body=shown(s.buf), l=lastSentences(body,LINE_MAX-10,true);
        if(!l)return false;
        return set(s,'reply','Replying: '+l,lastSentences(body,PANEL_MAX),body);}
      case 'toolCall':{
        /* spec 097 FR-032: a finished call colours its line (command, then ok or error); its output is not shown, as on the desk */
        if(e.phase==='complete'||e.phase==='failed'){for(let i=s.log.length-1;i>=0;i--)if(s.log[i].cid&&s.log[i].cid===e.callId){s.log[i].k=e.phase==='failed'?'err':'ok';break;}}
        if(e.phase!=='start'||x.skip)return false;
        commit(s);
        s.buf='';
        /* spec 097 FR-314 (review of PR 1272): ONE phrase (`phrase` clears its input of control codes before the cut): the desk line, the
           grown desk's last tool, the zoom and the monitor line all read it */
        const p=phrase({kind:x.kind,tool:e.tool,label:x.label});
        if(p)logPush(s,'cmd',p,e.callId);
        s.tool=p; /* spec 001 FR-047: the last tool of this turn stays for a wide grown desk while the agent thinks or replies */
        return set(s,'tool',p,p);}
      case 'user':commit(s);s.buf='';s.tool='';return set(s,'','','');
      case 'status':
        if(e.status==='working')return false;
        commit(s);s.buf='';s.tool='';return set(s,'','','');
      default:return false;
      }
    }
    return {
      onEvent,
      /* {kind, text, lines, long, tool} or null when there is nothing to show (long: a grown desk's newest sentences, spec 001 FR-043;
         tool: the last tool phrase of this turn, or '', FR-047) */
      of:id=>{const s=st.get(id);if(!s||!s.text)return null;const o={kind:s.kind,text:s.text,lines:s.lines||s.text,tool:s.tool||''};
        Object.defineProperty(o,'long',{enumerable:true,get:()=>longOf(s)||o.lines});return o;},
      /* spec 097 FR-030: the monitor's newest lines, oldest first: [{n,k,t}] (n: a number that stays with the line; k: think, reply, cmd, ok, err) */
      screen:id=>{const s=st.get(id);if(!s)return [];const tail=s.blk&&s.buf?block(s.buf,s.blk,s.done):[];
        return s.log.concat(tail.map((l,i)=>({n:s.seq+i,k:l.k,t:l.t}))).slice(-SCREEN_LINES).map(l=>({n:l.n,k:l.k,t:l.t}));},
      /* a finished text (a last reply, a task) as screen lines, through the same steps */
      block:(raw,k)=>block(raw,k||'reply',true),
      strict,
      clear:id=>{const s=st.get(id);if(s){commit(s);s.buf='';s.tool='';set(s,'','','');}},
      drop:id=>{st.delete(id);},
      /* FR-030: may this desk be painted now? Records the paint when it may. */
      due:(id,now)=>{const s=get(id);if(now-s.lastPaint>=PAINT_MS){s.lastPaint=now;return true;}return false;},
      wait:(id,now)=>{const s=get(id);return Math.max(0,PAINT_MS-(now-s.lastPaint));},
      /* a trailing paint that a timer made: it counts like any other (a timer may fire a little early) */
      mark:(id,now)=>{get(id).lastPaint=now;}
    };
  }
  const KIND_WORD={think:'Thinking',tool:'Working',reply:'Replying'};
  return {create,phrase,toolName,permText,permCard,reviewable,AS_SENT,grantText,permKind,lastSentences,plain,stripAnsi,KIND_WORD,PAINT_MS,LINE_MAX,PANEL_MAX,STREAM_MAX,SCREEN_LINES,SCREEN_CHARS};
})());
