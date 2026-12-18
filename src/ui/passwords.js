'use strict';
window.astraPasswords=(()=>{
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const call=(name,payload)=>window.astra.invoke('vault-'+name,payload);
  const keyIcon='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="9" r="4"/><path d="m11 12 8 8m-3-3 2-2m0 4 2-2"/></svg>';
  let bannerKey='';
  function chrome(state){
    const key=document.getElementById('vault-fill'),banner=document.getElementById('vault-save-banner');
    if(!key||!banner)return;
    key.hidden=!state?.canFill;key.innerHTML=keyIcon;
    key.onclick=async()=>{try{await call('fill');}catch{}};
    const offer=state?.offer;
    banner.hidden=!offer;
    if(bannerKey===(offer?.id||''))return;
    bannerKey=offer?.id||'';
    if(!offer){banner.replaceChildren();return;}
    banner.innerHTML=keyIcon+'<span><strong>'+(offer.update?'Update saved password?':'Save this login?')+'</strong> '+esc(offer.origin)+(offer.username?' · '+esc(offer.username):'')+'</span><button id="vault-save-offer" type="button" class="text-button">'+(offer.update?'Update':'Save')+'</button><button id="vault-dismiss-offer" type="button" class="text-button">Not now</button>';
    for(const id of ['vault-save-offer','vault-dismiss-offer'])banner.querySelector('#'+id).onclick=async()=>{try{await call('offer',{id:offer.id,save:id==='vault-save-offer'});}catch(error){banner.querySelector('strong').textContent=error.message;}};
  }
  async function render(root,state){
    if(!root)return;
    const intro='<p class="vault-intro">Passwords are encrypted and saved only in this Astra profile on this PC. They never sync to ChatNeo or other devices.</p>';
    root.innerHTML=intro+'<p class="vault-note" role="status"></p>';
    const notice=root.querySelector('.vault-note');
    const complain=error=>{if(root.isConnected)notice.textContent=String(error?.message||'The vault could not finish that action.');};
    function submit(form,fn){
      form.onsubmit=async event=>{
        event.preventDefault();notice.textContent='';const btn=form.querySelector('[type=submit]');btn.disabled=true;
        try{await fn(new FormData(form));}catch(e){complain(e);}finally{if(btn.isConnected)btn.disabled=false;}
      };
    }
    if(!state?.unlocked){
      const setup=!state?.configured;
      root.insertAdjacentHTML('beforeend','<form class="vault-form" autocomplete="off"><h2>'+(setup?'Set up your vault':'Unlock Passwords')+'</h2><label>Vault passphrase<input id="vault-passphrase" type="password" name="passphrase" minlength="'+(setup?12:1)+'" maxlength="256" autocomplete="'+(setup?'new-password':'off')+'" required></label>'+(setup?'<label>Confirm passphrase<input id="vault-confirm" type="password" name="confirm" maxlength="256" autocomplete="new-password" required></label><small>Use at least 12 characters. This passphrase is separate from ChatNeo and cannot be recovered in this preview.</small>':'')+'<button id="vault-unlock" type="submit" class="primary-button">'+(setup?'Create local vault':'Unlock')+'</button></form>');
      const form=root.querySelector('form');
      submit(form,async values=>{const passphrase=values.get('passphrase');if(setup&&passphrase!==values.get('confirm'))throw Error('The passphrases do not match.');form.reset();await call('unlock',{passphrase,setup});});
      return;
    }
    root.insertAdjacentHTML('beforeend','<div class="vault-tools"><button type="button" id="vault-new" class="primary-button">Add login</button><button type="button" id="vault-lock" class="text-button">Lock vault</button></div><div id="vault-editor"></div><div id="vault-list" class="vault-list"></div>');
    const area=root.querySelector('#vault-list'),editor=root.querySelector('#vault-editor');
    root.querySelector('#vault-lock').onclick=()=>call('lock').catch(complain);
    root.querySelector('#vault-new').onclick=()=>edit();
    function edit(row){
      editor.innerHTML='<form class="vault-form" autocomplete="off"><h2>'+(row?'Update login':'Add login')+'</h2><label>Website<input id="vault-site" name="origin" type="url" placeholder="https://example.com" required value="'+esc(row?.origin)+'"></label><label>Username or email<input id="vault-username" name="username" type="text" maxlength="320" autocomplete="off" value="'+esc(row?.username)+'"></label><label>'+(row?'New password':'Password')+'<input id="vault-password" name="password" type="password" maxlength="1024" autocomplete="new-password" required></label><div class="vault-tools"><button type="submit" class="primary-button">Save login</button><button type="button" class="text-button" data-vault-cancel>Cancel</button></div></form>';
      const form=editor.querySelector('form');
      editor.querySelector('[data-vault-cancel]').onclick=()=>editor.replaceChildren();
      submit(form,async values=>{await call('save',{id:row?.id,origin:values.get('origin'),username:values.get('username'),password:values.get('password')});form.reset();if(editor.isConnected)editor.replaceChildren();});
      editor.querySelector('input')?.focus();
    }
    let rows;
    try{rows=await call('list');}catch(error){complain(error);return;}
    if(!area.isConnected||!Array.isArray(rows))return;
    area.innerHTML=rows.length?rows.map(row=>'<article class="vault-entry" data-vault-entry="'+esc(row.id)+'"><div><strong>'+esc(row.origin)+'</strong><small>'+esc(row.username||'No username')+'</small></div><div class="vault-tools"><button class="text-button" data-vault-action="reveal">Reveal</button><button class="text-button" data-vault-action="copy">Copy</button><button class="text-button" data-vault-action="edit">Edit</button><button class="text-button" data-vault-action="remove">Delete</button></div><div class="vault-entry-result" hidden></div></article>').join(''):'<p>No saved logins yet.</p>';
    let revealTimer;
    area.onclick=async event=>{
      const btn=event.target.closest('[data-vault-action]'),entry=btn?.closest('[data-vault-entry]'),row=rows.find(r=>r.id===entry?.dataset.vaultEntry);
      if(!row)return;
      const action=btn.dataset.vaultAction,result=entry.querySelector('.vault-entry-result');notice.textContent='';
      try{
        if(action==='edit'){edit(row);return;}
        if(action==='copy'){await call('copy',{id:row.id});notice.textContent='Copied. Astra clears the clipboard after 20 seconds if it still contains this password.';return;}
        if(action==='remove'){result.hidden=false;result.innerHTML='<p>Delete this saved login?</p><button class="text-button" data-vault-action="confirm-remove">Delete login</button><button class="text-button" data-vault-action="hide">Cancel</button>';return;}
        if(action==='confirm-remove'){await call('remove',{id:row.id});return;}
        if(action==='hide'){result.hidden=true;result.replaceChildren();return;}
        if(action==='reveal'){
          for(const box of area.querySelectorAll('.vault-entry-result')){box.hidden=true;box.replaceChildren();}
          clearTimeout(revealTimer);const value=await call('reveal',{id:row.id});if(!result.isConnected)return;
          const text=document.createElement('code');text.className='vault-secret';text.textContent=value.password;
          const hide=document.createElement('button');hide.className='text-button';hide.dataset.vaultAction='hide';hide.textContent='Hide';
          result.replaceChildren(text,hide);result.hidden=false;
          revealTimer=setTimeout(()=>{result.hidden=true;result.replaceChildren();},15000);
        }
      }catch(error){complain(error);}
    };
  }
  return {chrome,render,keyIcon};
})();