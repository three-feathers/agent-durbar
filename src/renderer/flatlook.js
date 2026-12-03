/* spec 070 FR-061..FR-066 (A14, T034), default on since 2026-12-03 (T695): the switch for Flat's modern look. On by default: styles.css's `html[data-flat-look]` block applies in Flat (Clean Office, no world).
   The way back is Settings > Modern look (T696): it writes localStorage 'durbar.flatLook' ('0' off, '1' on; this window's storage only, like the logo) and applies at once. The developer ways stay: localStorage '0' or ?flatlook=0 (the old look, page cream and controls 32 px); '1' or ?flatlook=1 forces it on, and the query wins over storage.
   The block itself holds only Flat (Clean Office, no world): another pack or a world never matches it (FR-066). */
(function(){
  var FLAT_LOOK_DEFAULT=true, on=FLAT_LOOK_DEFAULT;
  try{var v=localStorage.getItem('durbar.flatLook');if(v==='1')on=true;else if(v==='0')on=false;}catch(e){/* storage can be blocked: the default */}
  var byAddress=false;
  try{if(/[?&]flatlook=1(&|$)/.test(location.search)){on=true;byAddress=true;}else if(/[?&]flatlook=0(&|$)/.test(location.search)){on=false;byAddress=true;}}catch(e){/* no location */}
  if(on)document.documentElement.setAttribute('data-flat-look','');
  window.DurbarFlatLook={on:function(){return document.documentElement.hasAttribute('data-flat-look');},set:function(v){if(v)document.documentElement.setAttribute('data-flat-look','');else document.documentElement.removeAttribute('data-flat-look');},
    /* the Settings switch (T696): apply now and keep the choice; returns whether it was kept (storage can be blocked: it still applies for this run). `forced` = the page address decides this run. */
    choose:function(v){window.DurbarFlatLook.set(!!v);try{localStorage.setItem('durbar.flatLook',v?'1':'0');return true;}catch(e){return false;}},
    forced:function(){return byAddress;}};
})();
