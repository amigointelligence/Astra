'use strict';
window.neoConnectors=(()=>{
  const apps=[
    ['calendar','Calendar','calendar.png'],['reminders','Reminders','reminders.png'],
    ['neowrite','NeoWrite','neo-write.png'],['neoslides','NeoSlides','neo-slides.png'],
    ['neosheets','NeoSheets','neo-sheets.png'],['contacts','Contacts','contacts.png']
  ];
  const byId=id=>apps.find(a=>a[0]===id);
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const badge=app=>'<img src="../../assets/apps/'+app[2]+'" alt="">';
  function detect(text){
    const explicit=apps.filter(a=>new RegExp('(?:^|\\s)@'+a[1]+'\\b','i').test(text));
    if(explicit.length>1)return 'multiple';
    if(explicit.length)return explicit[0][0];
    const value=text.trim().toLowerCase();
    if(/\b(?:in|with|using|to)\s+(?:my\s+)?(?:google|outlook|icloud|apple|external)\b/.test(value))return '';
    const ask=value.replace(/^(?:(?:please|can you|could you|would you)\s+)*/,'');
    if(/^remind me\b/.test(ask))return 'reminders';
    if(/^schedule\b.{0,40}\b(?:meeting|call|visit|event|appointment|rehearsal)\b/.test(ask)||/^(?:put|add)\s+.{0,65}\b(?:on|in|to)\s+(?:my\s+)?calendar\b/.test(ask))return 'calendar';
    if(!/^(?:create|make|build|put together|prepare|draft|write|add|save|schedule|set|turn|convert|organize|organise|put|log|compile)\b/.test(ask))return '';
    const asApp=/\b(?:as|in|into|using|with)\s+(?:(?:a|an|my|new)\s+)*(neowrite|neoslides|neosheets|document|doc|spreadsheet|sheet|slides|presentation|deck|contacts|calendar|reminders)\b/.exec(ask);
    if(asApp){const key=asApp[1];const app=byId(key);if(app)return app[0];return {document:'neowrite',doc:'neowrite',slides:'neoslides',presentation:'neoslides',deck:'neoslides',spreadsheet:'neosheets',sheet:'neosheets'}[key]||'';}
    if(/\b(?:neowrite|document|doc)\b/.test(value.slice(0,65)))return 'neowrite';
    if(/\b(?:neoslides|presentation|slide deck|slides|deck)\b/.test(value.slice(0,65)))return 'neoslides';
    if(/\b(?:neosheets|spreadsheet|sheet)\b/.test(value.slice(0,65)))return 'neosheets';
    if(/\b(?:calendar|event|appointment)\b/.test(value.slice(0,65)))return 'calendar';
    if(/\breminder\b/.test(value.slice(0,65)))return 'reminders';
    if(/\bcontact\b/.test(value.slice(0,65)))return 'contacts';
    return '';
  }
  const composerMarkup='<span class="selected-connector" hidden><button type="button" class="connector-name" aria-haspopup="menu" aria-expanded="false"></button><button type="button" class="connector-remove" aria-label="Remove connector" title="Remove connector">×</button></span><div class="connector-menu" role="menu" aria-label="ChatNeo productivity apps" hidden></div><div class="contact-menu" aria-label="Saved ChatNeo contacts" hidden></div>';
  function tag(text,id,person){if(person)return '@'+person.name+' '+text;const app=byId(id);return app&&!new RegExp('(?:^|\\s)@'+app[1]+'\\b','i').test(text)?'@'+app[1]+' '+text:text;}
  function mount(form,input,availability,chat,invoke){
    const menu=form.querySelector('.connector-menu');
    const pill=form.querySelector('.selected-connector'),name=pill.querySelector('.connector-name'),remove=pill.querySelector('.connector-remove');
    const people=form.querySelector('.contact-menu');
    let part=null,chosen=[],version=0,contacts=[];
    function closePeople(){version++;people.hidden=true;people.classList.remove('wide-contact-list');menu.classList.remove('with-contacts','contact-list-overlays');menu.querySelector('[data-connector=contacts]')?.setAttribute('aria-expanded','false');}
    function back(){closePeople();menu.querySelector('[data-connector=contacts]')?.focus();}
    function listPeople(){
      const items=contacts;
      people.querySelector('.contact-rows').innerHTML=items.length?items.map(c=>'<li><button type="button" class="contact-person" data-person="'+escape(c.id)+'"><span class="contact-initial" aria-hidden="true">'+escape(c.name.charAt(0).toUpperCase())+'</span><span class="contact-label">'+escape(c.name)+(c.detail?'<small>'+escape(c.detail)+'</small>':'')+'</span></button></li>').join(''):'<li><p role="status">No saved contacts yet.</p></li>';
    }
    async function showPeople(){
      if(!availability())return;
      if(!people.hidden){back();return;}
      contacts=[];
      const n=++version;
      people.hidden=false;menu.classList.add('with-contacts');
      menu.querySelector('[data-connector=contacts]')?.setAttribute('aria-expanded','true');
      people.classList.toggle('opens-down',menu.classList.contains('opens-down'));
      const bounds=form.getBoundingClientRect(),clipTop=form.closest('#content')?.getBoundingClientRect().top||0;
      if(bounds.width<440){people.classList.add('wide-contact-list');menu.classList.add('contact-list-overlays');}
      const space=people.classList.contains('opens-down')?innerHeight-bounds.bottom-12:bounds.top-clipTop-12;
      people.style.maxHeight=Math.max(0,Math.min(410,space))+'px';
      people.innerHTML='<header><button type="button" data-people-back aria-label="Back to apps">&#8592;</button><b>Contacts</b></header><ul class="contact-rows" aria-label="Saved contacts list"><li><p role="status">Loading contacts...</p></li></ul><button type="button" class="contact-app" data-use-contact-app>Use Contacts app</button>';
      people.querySelector('[data-people-back]').focus();
      let rows;try{rows=await invoke('neo-contact-list');}catch{}
      if(n!==version||people.hidden||!availability())return;
      if(!Array.isArray(rows)){people.querySelector('.contact-rows').innerHTML='<li><p role="status">Could not load contacts. Sign in to ChatNeo and try again.</p></li>';return;}
      contacts=rows;listPeople();
    }
    function close(){closePeople();menu.hidden=true;menu.style.maxHeight='';name.setAttribute('aria-expanded','false');part=null;}
    function available(){const on=availability(),app=byId(chat().connector);pill.hidden=!on||!app;if(!on)close();if(app){const person=chat().contact,label=person?.name||app[1],key=app[0]+':'+(person?.id||'')+':'+label;if(pill.dataset.app!==key){pill.dataset.app=key;name.innerHTML=(person?'<span class="contact-initial" aria-hidden="true">'+escape(label.charAt(0).toUpperCase())+'</span>':badge(app))+'<span>'+escape(label)+'</span>';name.title=label;name.setAttribute('aria-label',label+': choose connector');}}}
    function mention(){const end=input.selectionStart,match=/(?:^|\s)@([a-z]*)$/i.exec(input.value.slice(0,end));return match?{start:end-match[1].length-1,end,query:match[1]}:null;}
    function show(current,first=false){
      if(!availability())return close();
      closePeople();part=current;
      chosen=apps.filter(a=>a[1].toLowerCase().startsWith((part?.query||'').toLowerCase()));
      if(!chosen.length)return close();
      menu.innerHTML=chosen.map(a=>'<button type="button" role="menuitem" data-connector="'+a[0]+'"'+(a[0]==='contacts'?' aria-haspopup="true" aria-expanded="false"':'')+'>'+badge(a)+'<span>'+a[1]+'</span>'+(a[0]==='contacts'?'<span class="contact-arrow" aria-hidden="true"></span>':'')+'</button>').join('');
      menu.hidden=false;
      const bounds=form.getBoundingClientRect(),clipTop=form.closest('#content')?.getBoundingClientRect().top||0;
      const above=Math.max(0,bounds.top-clipTop-12),below=Math.max(0,window.innerHeight-bounds.bottom-12);
      const full=Math.min(260,menu.scrollHeight+2),down=above<full&&below>above;
      menu.classList.toggle('opens-down',down);
      menu.style.maxHeight=Math.max(0,Math.min(260,down?below:above))+'px';
      if(!pill.hidden)name.setAttribute('aria-expanded','true');
      if(first)menu.querySelector('button')?.focus();
    }
    function select(id,person=null,appOnly=false){
      if(id==='contacts'&&!person&&!appOnly){showPeople();return;}
      const app=byId(id);if(!app)return;
      if(part)input.setRangeText('',part.start,part.end,'end');
      chat().connector=id;chat().contact=person;
      close();available();input.focus();input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    const openMenu=()=>{if(!menu.hidden){close();return;}show(mention(),true);};
    name.addEventListener('click',openMenu);
    name.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();show(mention(),true);}else if(e.key==='Escape')close();});
    remove.addEventListener('click',()=>{chat().connector='';chat().contact=null;close();available();input.focus();});
    input.addEventListener('input',()=>{const found=mention();if(found)show(found);else close();});
    input.addEventListener('keydown',e=>{
      if(menu.hidden||e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();}
      else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();const items=[...menu.querySelectorAll('button')];items[e.key==='ArrowDown'?0:items.length-1]?.focus();}
      else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.stopImmediatePropagation();select(chosen[0]?.[0]);}
    },true);
    menu.addEventListener('mousedown',e=>e.preventDefault());
    menu.addEventListener('click',e=>select(e.target.closest('[data-connector]')?.dataset.connector));
    people.addEventListener('click',e=>{
      if(e.target.closest('[data-people-back]'))return back();
      if(e.target.closest('[data-use-contact-app]'))return select('contacts',null,true);
      const key=e.target.closest('[data-person]')?.dataset.person;
      const person=key&&contacts.find(c=>c.id===key);
      if(person)select('contacts',person);
    });
    people.addEventListener('keydown',e=>{
      if(e.key==='Escape'||(e.key==='ArrowLeft'&&e.target.matches('[data-person]'))){e.preventDefault();back();}
      else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        const rows=[...people.querySelectorAll('[data-person]')];if(!rows.length)return;
        const i=rows.indexOf(e.target);e.preventDefault();rows[i<0?0:(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length].focus();
      }
    });
    menu.addEventListener('keydown',e=>{
      const rows=[...menu.querySelectorAll('button')],i=rows.indexOf(document.activeElement);
      if(e.key==='ArrowRight'&&e.target.closest('[data-connector=contacts]')){e.preventDefault();showPeople();}
      else if(e.key==='Escape'){e.preventDefault();close();input.focus();}
      else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();rows[(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length]?.focus();}
      else if(e.key==='Tab')close();
    });
    form.addEventListener('focusout',e=>{if(!form.contains(e.relatedTarget))close();});
    available();return {available};
  }
  function render(m){
    if(m.artifacts?.length||m.artifact){
      const entries=(m.artifacts||[m.artifact]).filter(valid).filter((item,i,list)=>list.findIndex(x=>x.url===item.url)===i);
      return entries.map(item=>{const app=byId(item.id);return '<button type="button" class="connector-result" data-open-connector="'+escape(item.url)+'">'+badge(app)+'<span>'+escape(item.title)+'</span><span aria-hidden="true">↗</span></button>';}).join('');
    }
    if(!m.connectorDraft||m.connectorState==='resolved')return '';
    if(m.connectorState==='discarded')return '<p class="connector-note">Draft discarded.</p>';
    const d=m.connectorDraft,app=byId(d.id);
    if(!app)return '';
    const disabled=m.connectorState==='saving'||m.connectorState==='failed'||d.blocked;
    return '<section class="connector-review"><strong>'+badge(app)+'<span>'+escape(d.title)+'</span></strong><details '+((d.action||['calendar','reminders','contacts'].includes(d.id))?'open':'')+'><summary>Review details</summary><pre>'+escape(d.preview)+'</pre></details><div class="connector-actions"><button type="button" data-save-connector="'+escape(d.draftId)+'" '+(disabled?'disabled':'')+'>'+(m.connectorState==='saving'?'Saving…':(d.primary||'Create in '+app[1]))+'</button><button type="button" data-discard-connector="'+escape(d.draftId)+'" '+(m.connectorState==='saving'?'disabled':'')+'>Discard</button></div>'+(d.action==='email'&&d.blocked?'<p class="connector-note">In your regular browser, sign into the same ChatNeo account and go to Settings &gt; Connect &gt; Gmail. Then come back to this draft.</p><div class="connector-actions"><button type="button" data-connect-gmail>Open ChatNeo</button><button type="button" data-recheck-gmail="'+escape(d.draftId)+'">Check again</button></div>':'')+(m.connectorError?'<p class="connector-note" role="status">'+escape(m.connectorError)+'</p>':'')+'</section>';
  }
  function valid(item){
    return item&&byId(item.id)&&new RegExp('^https://chatneoai\\.vercel\\.app/'+item.id+(['neowrite','neoslides','neosheets'].includes(item.id)?'/[A-Za-z0-9_-]{1,128}':'')+'/ex$').test(item.url);
  }
  async function handle(event,chat,invoke,refresh){
    if(event.target.closest('[data-connect-gmail]')){await invoke('neo-gmail-connect');return;}
    const recheck=event.target.closest('[data-recheck-gmail]');
    if(recheck){
      const m=chat.messages.find(m=>m.connectorDraft?.draftId===recheck.dataset.recheckGmail);
      if(!m||!m.connectorDraft.blocked||m.connectorState==='checking')return;
      m.connectorState='checking';m.connectorError='Checking Gmail...';refresh();
      let result;try{result=await invoke('neo-gmail-recheck',{draftId:recheck.dataset.recheckGmail});}catch{}
      if(m.connectorState!=='checking')return;
      m.connectorState='';
      if(result&&typeof result.blocked==='boolean'){
        Object.assign(m.connectorDraft,result);
        m.connectorError=result.blocked?'Still not connected. Verify the same ChatNeo account is open in both apps.':'';
      }else m.connectorError='Could not check Gmail. Your draft has not been sent.';
      refresh();return;
    }
    const open=event.target.closest('[data-open-connector]');
    if(open){
      const url=open.dataset.openConnector, item=chat.messages.flatMap(m=>m.artifacts||[m.artifact]).find(i=>i?.url===url);
      if(item&&valid(item))await invoke('navigate',{value:url,newTab:true});
      return;
    }
    const button=event.target.closest('[data-save-connector],[data-discard-connector]');
    if(!button||button.disabled)return;
    const confirmed=button.hasAttribute('data-save-connector'),draftId=button.dataset.saveConnector||button.dataset.discardConnector;
    const m=chat.messages.find(m=>m.connectorDraft?.draftId===draftId);
    if(!m||m.artifact||m.connectorState==='saving'||m.connectorState==='checking'||m.connectorState==='discarded'||(m.connectorState==='failed'&&confirmed))return;
    if(!confirmed&&m.connectorState==='failed'){m.connectorState='discarded';refresh();return;}
    m.connectorState='saving';refresh();
    let response;try{response=await invoke('neo-connector-resolve',{draftId,confirmed});}catch(error){response={error:String(error?.message||error)};}
    if(response?.item&&valid(response.item)){m.artifact=response.item;m.artifacts=response.items?.filter(valid);m.content=response.outcome||(m.artifacts?.length?'Created '+m.artifacts.length+' items.':'Created '+response.item.title+'.');}
    else if(response?.outcome){m.connectorState='resolved';m.content=response.outcome;}
    else if(response?.discarded)m.connectorState='discarded';
    else{m.connectorState='failed';m.connectorError=response?.error||'Could not confirm the save. Check the app before trying again.';}
    refresh();
  }
  return {composerMarkup,detect,mount,render,handle,tag};
})();