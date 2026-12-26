/* Agent text made plain for display, with no masking (spec 120 stage 2, FR-441): Markdown escapes undone, links to their text, emphasis, code,
   strike, heading and list marks out. The window shows agent text as the agent app sent it; this is only how a Markdown text reads as plain words.
   Moved here from safetext.js (the masks there read the same Markdown helpers, `plainKeep` and `plainMarks`, from this file: one copy).
   Spec 120 FR-441 (review of #2351, Ruben's side F1): every invisible, control or direction character (the shared `HIDDEN_CHARS` of src/shared/redact.ts,
   the one definition the masks also read; T563 moves it in stage 4) is shown as a visible mark, `⟦U+202E⟧`, `⟦ESC⟧` (`mark`, the permission card's own
   marker shape, which liveact.js reads from here): `markHidden`. Tab and line ends are not in it and stay.
   Pure: no DOM. In the page: window.DurbarMdPlain (loaded after the shared module and before lookalike.js, liveact.js and app.js); in Node (tests, main's copy of liveact.js): module.exports. */
(function(root, factory){
  const node=typeof module==='object'&&module.exports;
  /* the shared module, read at call time: the page's `exports` (redact.js loads first), or redact.js beside the renderer folder in the built tree */
  const shared=()=>{try{return node?require('../shared/redact.js'):root.exports;}catch(e){return null;}};
  const api=factory(shared);
  if(node) module.exports=api; else root.DurbarMdPlain=api;
})(typeof self!=='undefined'?self:this, (function(shared){
  'use strict';
  const MARK_NAME={'\x1b':'ESC','\n':'LF','\r':'CR','\t':'TAB'};
  /* one character as a visible mark: ⟦ESC⟧, ⟦U+202E⟧ (the permission card's marker, spec 097 FR-318) */
  const mark=c=>'\u27e6'+(MARK_NAME[c]||'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'))+'\u27e7';
  /* the shared HIDDEN_CHARS, once; without the shared module (never in the page or the built tree) every control, format or unassigned-use character */
  let HID=null;
  const hidden=()=>{if(HID)return HID;const m=given||shared(),h=m&&m.HIDDEN_CHARS;HID=h instanceof RegExp?new RegExp(h.source,'gu'):/[^\S\t\n\r ]|[\p{C}]/gu;return HID;};
  /* the text with each hidden character as its visible mark; tab, line ends and ordinary spaces stay */
  /* the joiners a script or an emoji needs stay as they are (they are how the text is written, not hidden text). Decided by Ruben's side (the coordinator under his
     delegation, 2026-12-06; Vikram asked), the IDNA CONTEXTJ idea: U+200C and U+200D stay only when BOTH neighbours are letters or marks of ONE script that
     writes with joiners (Arabic, Syriac, N'Ko, Mongolian or an Indic script; matched by Script_Extensions); U+200D stays between two emoji; U+FE0F stays after
     an emoji, or after a digit only when the keycap sign U+20E3 follows. Everything else is marked: a joiner in Latin, Greek, Cyrillic, Han, Hangul, Hebrew or
     Thai, between combining marks, across two scripts; U+FE0E; a variation selector inside a number; and bidi controls, U+200B, U+2060, U+FEFF and controls,
     which are never exempt. The permission card (spec 097 FR-318) marks every joiner. */
  const JOIN_SCRIPTS=['Arabic','Syriac','Nko','Mongolian','Devanagari','Bengali','Gurmukhi','Gujarati','Oriya','Tamil','Telugu','Kannada','Malayalam','Sinhala'].map(n=>new RegExp('^(?=[\\p{L}\\p{M}])\\p{Script_Extensions='+n+'}$','u'));
  const EMOJI=/\p{Extended_Pictographic}/u, DIGIT=/^[0-9]$/;
  const before=(s,i)=>{const c=s.codePointAt(i-1);if(c>=0xdc00&&c<=0xdfff&&i>1)return String.fromCodePoint(s.codePointAt(i-2));return i>0?s[i-1]:'';};
  const after=(s,i,n)=>i+n<s.length?String.fromCodePoint(s.codePointAt(i+n)):'';
  const needed=(c,i,s)=>{const b=before(s,i),a=after(s,i,c.length);
    if((c==='\u200c'||c==='\u200d')&&b&&a&&JOIN_SCRIPTS.some(re=>re.test(b)&&re.test(a)))return true;
    if(c==='\u200d'&&(EMOJI.test(b)||/[\u{fe0f}\u{1f3fb}-\u{1f3ff}]/u.test(b))&&EMOJI.test(a))return true;
    if(c==='\ufe0f'&&(EMOJI.test(b)||(DIGIT.test(b)&&a==='\u20e3')))return true;
    return false;};
  const markHidden=t=>String(t==null?'':t).replace(hidden(),(c,i,s)=>c==='\t'||c==='\n'||c==='\r'||c===' '||needed(c,i,s)?c:mark(c));
  /* Markdown escapes undone (`release\_notes` reads `release_notes`). Spec 012 FR-513 (issue #2113, from PR #2141): `\\` is an escape too, but a doubled
     backslash that starts a word (at the start or after a blank, a quote, a bracket, `=`, `:`, `,`, `;`, `|` or `>`) and has a letter, a digit, `.`, `?` or a
     non-ASCII character after it (so no third backslash, no `$`, `_` or `*`) is the lead of a Windows network path and stays doubled: `\\srv\share` is not `\srv\share` */
  const unesc=t=>String(t==null?'':t).replace(/(?<![^\s"'`(\[<=:,;|>])\\\\(?=[A-Za-z0-9.?]|[^\x00-\x7f])|\\([\\`*_{}\[\]()#+\-.!~|<>])/g,(m,c)=>c===undefined?m:c);
  /* Markdown links `[text](target)` (an image `![text](target)` too) become their text, exactly as `/!?\[([^\]]*)\]\([^)]*\)/g` replaces them, in one scan: from a `[`, the next
     `]` must be followed by `(` and a later `)`; when it is not, no `[` before that `]` can start a link either, so the scan goes on after it; with no `)` left none can
     (issue #1725: linear, where that regex rescanned to the end of the text from every `[`) */
  const stripLinks=t=>{let out='',from=0,i=t.indexOf('[');while(i>=0){const j=t.indexOf(']',i+1);if(j<0)break;if(t[j+1]!=='('){i=t.indexOf('[',j+1);continue;}
    const k=t.indexOf(')',j+2);if(k<0)break;const st=i>0&&t[i-1]==='!'&&i-1>=from?i-1:i;out+=t.slice(from,st)+t.slice(i+1,j);from=k+1;i=t.indexOf('[',from);}
    return from===0?t:out+t.slice(from);};
  /* Markdown to plain words but KEEPING `_`: code blocks (also one never closed), links, emphasis, headings and list marks (- * + >) go;
     whitespace collapses. `codeWord`: a code block leaves the word "code" (the desk line), otherwise a space (the live readout). */
  const plainKeep=(t,codeWord)=>stripLinks(String(t==null?'':t).replace(/```[\s\S]*?(```|$)/g,codeWord?' code ':' ')).replace(/^[#>\-*+\s]+/gm,'').replace(/[*`~]/g,'').replace(/\s+/g,' ').trim();
  /* ... and the plain words (also without `_`) */
  const plain=(t,codeWord)=>plainKeep(t,codeWord).replace(/_/g,'');
  /* spec 097 FR-311: a name made plain for a tooltip or an accessible name: a link becomes its text and the emphasis, code and strike marks go; unlike plainKeep,
     a leading #, -, + or > and the blanks stay as written (`#1613 split tokens` keeps its #) */
  const plainMarks=t=>stripLinks(String(t==null?'':t)).replace(/[*`~]/g,'');
  /* a reply or note as the desk shows it: escapes undone, hidden characters marked (before the blanks collapse, which would eat U+2028 or U+FEFF), plain
     words, a code block as the word "code"; '' for no text */
  const excerpt=t=>t==null||t===''?'':plain(markHidden(unesc(t)),true);
  /* a line as the desk shows it: escapes undone, hidden characters marked */
  const shown=t=>markHidden(unesc(t));
  /* tests of the source tree hand the compiled shared module in once (scripts/safetext-shared.ts), as safetext.js takes it */
  let given=null;
  const useShared=m=>{if(given||!m||!(m.HIDDEN_CHARS instanceof RegExp))return false;given=m;HID=null;return true;};
  const hasShared=()=>{const m=given||shared();return !!(m&&m.HIDDEN_CHARS instanceof RegExp);};
  /* terminal escape sequences (spec 097 FR-031, moved here from liveact.js, one definition): the screen drops them, and so does a Copy (spec 120 FR-447).
     Linear (spec 120, Ruben's review of PR 2415): each body stops at the next opener of its own kind (ESC for the ESC forms, \x9d for the C1 OSC, \x90 \x98 \x9e \x9f
     for the C1 DCS, SOS, PM and APC), so a run of openers is not scanned to the end from each one; the C1 OSC needs a terminator, and one whose body held another \x9d
     now ends before it (the text before stays). Pinned by test:terminal-linear. */
  const TERMINAL=/\x1b\[[0-?]*[ -\/]*[@-~]?|\x9b[0-?]+[ -\/]*[@-~]|\x1b\][^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|\x9d[^\x07\x1b\x9c\x9d]*(?:\x07|\x1b\\|\x9c)|\x1b[P^_X][^\x1b\x9c]*(?:\x1b\\|\x9c)?|[\x90\x98\x9e\x9f][^\x1b\x9c\x90\x98\x9e\x9f]*(?:\x1b\\|\x9c)?|\x1b[ -\/]*[0-~]?/g;
  const stripTerminal=t=>String(t==null?'':t).replace(TERMINAL,'');
  return {TERMINAL,stripTerminal,unesc,plainKeep,plain,plainMarks,excerpt,shown,markHidden,mark,useShared,hasShared};
}));
