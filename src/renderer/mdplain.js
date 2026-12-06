/* Agent text made plain for display, with no masking (spec 120 stage 2, FR-441): Markdown escapes undone, links to their text, emphasis, code,
   strike, heading and list marks out. The window shows agent text as the agent app sent it; this is only how a Markdown text reads as plain words.
   Moved here from safetext.js (the masks there read the same Markdown helpers, `plainKeep` and `plainMarks`, from this file: one copy).
   Pure: no DOM. In the page: window.DurbarMdPlain (loaded before safetext.js and liveact.js); in Node (tests, main's copy of liveact.js): module.exports. */
(function(root, api){
  if(typeof module==='object'&&module.exports) module.exports=api; else root.DurbarMdPlain=api;
})(typeof self!=='undefined'?self:this, (function(){
  'use strict';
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
  /* a reply or note as the desk shows it: escapes undone, plain words, a code block as the word "code"; '' for no text */
  const excerpt=t=>t==null||t===''?'':plain(unesc(t),true);
  return {unesc,plainKeep,plain,plainMarks,excerpt};
})());
