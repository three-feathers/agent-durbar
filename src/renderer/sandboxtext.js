/* Spec 087 FR-009/FR-010/FR-012: the words for an agent app's OS sandbox, from the normalized SandboxState (no vendor name or key).
   Pure: no DOM. In the page: window.DurbarSandboxText; in Node: module.exports. Text only (the caller escapes it). The state's reason and the
   left-out folder names are shown as main sent them, cut by `clean` (spec 120 stage 2: the window masks nothing; main's own masking is stage 3's). */
(function(root, api){
  if(typeof module==='object'&&module.exports) module.exports=api; else root.DurbarSandboxText=api;
})(typeof self!=='undefined'?self:this, (function(){
  'use strict';
  const MDP=()=>{try{return (typeof module==='object'&&module.exports?require('./mdplain.js'):self.DurbarMdPlain)||null;}catch(e){return null;}}; /* read at call time (mdplain.js loads later in the page) */
  const marked=t=>{const m=MDP();return m&&typeof m.markHidden==='function'?m.markHidden(t):'';}; /* FR-441: hidden characters as visible marks; without mdplain.js no reason (fail closed, spec 120 part 3) */
  const STATES=['on','off','unknown'], MECHS=['seatbelt','bubblewrap','processcontainer','vendor'], COVERS=['shell','mcp','files'];
  const NOT_VERIFIED='Requested; not verified on a real session.';
  /* a state the window may show, or null (own known fields only; anything malformed: nothing is shown, constitution II) */
  function clean(s){
    if(!s||typeof s!=='object'||Array.isArray(s))return null;
    const own=k=>Object.prototype.hasOwnProperty.call(s,k)?s[k]:undefined;
    if(!STATES.includes(own('state'))||!Array.isArray(own('covers'))||own('covers').some(c=>!COVERS.includes(c)))return null;
    if(own('mechanism')!==undefined&&!MECHS.includes(own('mechanism')))return null;
    return {state:own('state'),mechanism:own('mechanism'),managed:own('managed')===true,untilNewSession:own('untilNewSession')===true,heldFloor:own('heldFloor')===true,covers:own('covers').slice(0,3),
      approvedMayLeave:own('approvedMayLeave')===true,writes:own('writes')==='folders'?'folders':'none',verified:own('verified')===true,reason:typeof own('reason')==='string'?own('reason').slice(0,200):'',
      leftOut:Array.isArray(own('leftOut'))?own('leftOut').filter(x=>typeof x==='string').slice(0,10).map(x=>x.slice(0,200)):[],leftOutMore:Number.isInteger(own('leftOutMore'))&&own('leftOutMore')>0?own('leftOutMore'):0};
  }
  /* FR-009: the chip segment after the mode name; '' = nothing shown (Allow all with the app default, or no state) */
  function chipWord(s0){
    const s=clean(s0); if(!s)return '';
    if(s.state==='unknown')return 'Sandbox: checking';
    if(s.state==='off')return 'Not sandboxed';
    if(s.managed)return 'Sandboxed (managed)';
    if(s.untilNewSession)return 'Sandboxed (until a new session)';
    /* FR-021b (K15, #755): Copilot in Ask first (it covers MCP servers): an approved command was seen writing outside the folder, so no bare 'Sandboxed' */
    if(s.approvedMayLeave&&s.covers.includes('mcp'))return 'Sandboxed (partial)';
    return 'Sandboxed';
  }
  function mechName(m,app){return m==='seatbelt'?'the macOS sandbox':m==='bubblewrap'?'bubblewrap':m==='processcontainer'?'Windows ProcessContainer':'the '+(app||'app')+' sandbox';}
  /* FR-010: exactly what is covered, per app (from `covers`), and how far it was checked */
  function coverage(s,app){
    const where=mechName(s.mechanism,app), w=s.writes==='folders'?'this folder':'none';
    if(s.covers.includes('files'))return 'Commands and file changes run in '+where+' (writes: none, network: off).'+(s.approvedMayLeave?' If you approve a command, '+(app||'the app')+' may run it outside the sandbox.':'');
    /* FR-021a (K15, #755): Copilot's runtime always keeps a temp folder writable (its own grant; real: Linux 2026-11-04), so no bare 'this folder' or 'none';
       FR-023 makes that folder a private one Durbar gives the runtime */
    if(s.covers.includes('mcp'))return 'Shell commands and MCP servers run in '+where+' (writes: '+(s.approvedMayLeave?'this folder and '+(app||'the app')+'\u2019s temp folder':w==='none'?'none asked; a temp folder likely':w)+', network: off). File reads and edits are checked by Durbar.'+(s.approvedMayLeave?' '+(app||'The app')+' keeps a temp folder writable; Durbar gives it a private one.':'');
    return 'Shell commands run in '+where+' (writes: '+w+', network: off). MCP servers, hooks, the status line, file reads and edits are outside it.';
  }
  /* the tooltip (at most 300 characters: a data tooltip) */
  function tooltip(s0,app){const t=tip(s0,app);return t.length>300?t.slice(0,299).replace(/\s+\S*$/,'')+'\u2026':t;}
  /* the mode menu note: the tooltip and the details that do not fit in it (FR-004: what PATH grants) */
  /* review round 4 on PR 733: the state names session folders the floor left out (credential folders): short in the tooltip, in full here */
  const leftOut=s=>{ /* review round 6: a bounded list field; a count for the rest */
    if(s.state==='off'||!s.leftOut.length)return '';
    const given=s.leftOut.filter(Boolean),names=given.map(marked).filter(Boolean); /* without mdplain.js marked gives '' (spec 120 part 3): no empty names */
    if(!names.length){const n=given.length+(s.leftOutMore||0);return n?n+' session folder'+(n===1?' is':'s are')+' left out of the sandbox.':'';} /* Durbar's own words keep the fact and the count */
    return 'Left out of the sandbox: '+names.join('; ')+(s.leftOutMore?'; and '+s.leftOutMore+' more':'')+'.';};
  function details(s0,app){const s=clean(s0);if(!s)return '';const l=leftOut(s),t=tip(s0,app).replace('Some session folders are left out (the mode menu names them). ','');return (l?l+' ':'')+(s.state!=='off'&&s.covers.includes('mcp')?t+' Sandboxed commands can read your PATH folders, also those in your home folder.':t);}
  function tip(s0,app){
    const s=clean(s0); if(!s)return '';
    const reason=marked(s.reason);
    if(s.state==='off')return (reason?reason.replace(/[.\s]+$/,'')+'.':'The OS sandbox is not in force.')+(/own checks still apply/.test(reason)?'':' Durbar’s own checks still apply.');
    const parts=[];
    if(s.state==='unknown')parts.push('Checked when '+(app||'the app')+' starts.');
    if(s.managed)parts.push('Your organization keeps '+(app||'the app')+'’s sandbox on.');
    if(s.untilNewSession)parts.push('Set earlier in this session; it stays until a new session.');
    {const l=leftOut(s);if(l)parts.push(/^Left out/.test(l)?'Some session folders are left out (the mode menu names them).':l);}
    parts.push(coverage(s,app));
    if(!s.verified)parts.push(NOT_VERIFIED);
    return parts.join(' ');
  }
  /* FR-022/FR-022a (issue 806): *Restart without the sandbox* is offered only for a floor kept from an earlier mode (untilNewSession), in Allow all,
     not held by the organization (managed), by an app that can resume. Pure and fail closed: a malformed state or input is false. */
  function canRestartWithoutSandbox(o){
    if(!o||typeof o!=='object')return false;
    const s=clean(o.sandbox); if(!s)return false;
    return o.mode==='allow'&&s.state==='on'&&s.untilNewSession&&!s.managed&&!!(o.caps&&typeof o.caps==='object'&&o.caps.resume===true);
  }
  /* FR-022: the tooltip of the action. Since FR-022c (K16 cleared in place on Linux, 2026-10-28) the action is the fallback when the app did not
     confirm the lowering, so it says that, not a vendor fact; at most 300 characters */
  function restartTip(s0,app){
    const s=clean(s0), a=app||'the app';
    const t=a+' did not confirm turning its sandbox off in this running session, so it stays until a new one. Restart keeps this conversation and starts a new session in Allow all.'+(s&&s.verified?'':' '+NOT_VERIFIED);
    return t.length>300?t.slice(0,299).replace(/\s+\S*$/,'')+'\u2026':t;
  }
  /* FR-022c (replaces FR-022e's sentence, decision Q4): the Allow all dialog's extra sentence, whenever the switch to Allow all will ask the app to
     turn off a floor this session holds (the neutral `heldFloor`, whatever the state word: on, off after a refused narrowing, or unknown; review on
     PR #833); never for a managed floor (not lowered) or one already kept in Allow all; '' for every other state. */
  function allowAllNote(s0,app){
    const s=clean(s0); if(!s||!s.heldFloor||s.managed||s.untilNewSession)return '';
    return (app||'The app')+'’s OS sandbox is also turned off for this session.';
  }
  /* FR-022c (review on PR #833): the toast when the switch to Allow all asked the app to turn its sandbox off and it did not (refused or no answer) */
  function notLoweredToast(app){return (app||'The app')+' did not turn its sandbox off; use Restart without the sandbox.';}
  /* FR-012: the Settings > Agent apps line (text) */
  function hostLine(v){
    if(!v||typeof v!=='object')return '';
    if(v.available===true)return 'OS sandbox: available'+(MECHS.includes(v.mechanism)&&v.mechanism!=='vendor'?' ('+mechName(v.mechanism).replace(/^the /,'')+')':'');
    return 'OS sandbox: not available'+(typeof v.reason==='string'&&v.reason?': '+v.reason.slice(0,200):'');
  }
  return {clean,chipWord,tooltip,details,hostLine,canRestartWithoutSandbox,restartTip,allowAllNote,notLoweredToast,NOT_VERIFIED};
})());
