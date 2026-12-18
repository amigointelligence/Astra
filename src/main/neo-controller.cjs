'use strict';

const { Neo } = require('./neo-client.cjs');
const {randomUUID}=require('node:crypto');
const connectors=require('./neo-connectors.cjs');
const contactActions=require('./neo-contact-actions.cjs');
const ORIGIN = 'https://chatneoai.vercel.app';
const MAX_FILE = 15 * 1024 * 1024;
const MAX_TOTAL = 20 * 1024 * 1024;
const ALLOWED = new Set(['key', 'model', 'task', 'messages', 'files', 'thinking', 'conversation', 'accountId', 'private', 'connector', 'contactId']);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const controls = /[\u0000-\u001f\u007f]/;

function keyOf(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 80 || controls.test(value)) throw new Error('Choose a request key between 1 and 80 characters.');
  return value;
}

function optionalId(value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 200 || controls.test(value)) throw new Error(`Invalid ${label}.`);
  return value;
}

function validatePayload(payload, isPrivate) {
  if (!record(payload)) throw new Error('Invalid ChatNeo request.');
  for (const name of Object.keys(payload)) if (!ALLOWED.has(name)) throw new Error(`Unsupported ChatNeo field: ${name}.`);
  const key = keyOf(payload.key);
  const model = payload.model === undefined ? 'io' : payload.model;
  const task = payload.task === undefined ? 'chat' : payload.task;
  if (!['io', 'exo'].includes(model)) throw new Error('Choose the io or exo model.');
  if (!['chat', 'search', 'image'].includes(task)) throw new Error('Choose chat, search, or image.');
  if (!Array.isArray(payload.messages) || !payload.messages.length || payload.messages.length > 28) throw new Error('Include between 1 and 28 chat messages.');
  const messages = payload.messages.map(message => {
    if (!record(message) || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || message.content.length > 24000) throw new Error('Chat messages must be user/assistant text of at most 24,000 characters.');
    // Attachments, browser excerpts, and screenshots cannot be smuggled in messages.
    if (Object.keys(message).some(name => !['role', 'content'].includes(name))) throw new Error('Chat message metadata is not supported.');
    return { role: message.role, content: message.content };
  });
  if (messages.at(-1).role !== 'user' || !messages.at(-1).content.trim()) throw new Error('Enter a question first.');
  if (payload.files !== undefined && !Array.isArray(payload.files)) throw new Error('Invalid attachments.');
  const incomingFiles = payload.files || [];
  if (incomingFiles.length > 4) throw new Error('Attach at most four files.');
  let total = 0;
  const files = incomingFiles.map(file => {
    if (!record(file) || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255 || controls.test(file.name)) throw new Error('Each attachment needs a valid filename.');
    const data = file.dataBase64 === undefined ? file.data : file.dataBase64;
    if (file.data !== undefined && file.dataBase64 !== undefined && file.data !== file.dataBase64) throw new Error('Attachment data does not match.');
    if (typeof data !== 'string' || !data.length || data.length > Math.ceil(MAX_FILE / 3) * 4 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new Error('Choose a valid base64 file under 15 MB.');
    const bytes = Buffer.from(data, 'base64');
    if (bytes.toString('base64') !== data || bytes.length > MAX_FILE) throw new Error('Choose a valid base64 file under 15 MB.');
    total += bytes.length;
    if (total > MAX_TOTAL) throw new Error('Attachments must total at most 20 MB.');
    const type = file.type === undefined ? 'application/octet-stream' : file.type;
    if (typeof type !== 'string' || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(type) || type.length > 127) throw new Error('Invalid attachment type.');
    if (file.text !== undefined && (typeof file.text !== 'string' || file.text.length > 30000)) throw new Error('Attachment text must be at most 30,000 characters.');
    if (Object.keys(file).some(name => !['name', 'type', 'dataBase64', 'data', 'text'].includes(name))) throw new Error('Attachment URLs and extra metadata are not supported.');
    return { name: file.name.replace(/[\\/]/g, '_'), type, data, ...(file.text !== undefined ? { text: file.text } : {}) };
  });
  const thinking = payload.thinking === undefined ? 'medium' : payload.thinking;
  if (!['light', 'medium', 'high', 'xhigh', 'max'].includes(thinking)) throw new Error('Invalid thinking mode.');
  if (payload.private !== undefined && typeof payload.private !== 'boolean') throw new Error('Invalid private-chat setting.');
  const connector=payload.connector;
  if(connector!==undefined&&(!connectors.isConnector(connector)||task!=='chat'||isPrivate||payload.private))throw new Error('Use a productivity connector from a regular ChatNeo tab.');
  if(payload.contactId!==undefined&&connector!=='contacts')throw new Error('Choose a contact from the Contacts menu.');
  const contactId=optionalId(payload.contactId,'contact');
  return { key, opts: { connector, contactId, model, task, thinking, messages, files, private: isPrivate || payload.private === true,
    conversation: optionalId(payload.conversation, 'conversation'), accountId: optionalId(payload.accountId, 'account') } };
}

// Only the trusted main process supplies this second argument. It is intentionally
// absent from the renderer payload allowlist and never reads a page or screen here.
function validateTrustedContext(input, isPrivate) {
  if (input === undefined) return undefined;
  if (isPrivate) throw new Error('Page and screen capture are unavailable in private windows.');
  if (!record(input)) throw new Error('Invalid captured context.');
  const allowed = new Set(['title', 'url', 'text', 'screenshot', 'capture']);
  if (Object.keys(input).some(name => !allowed.has(name))) throw new Error('Captured context contains unsupported metadata.');
  const context = {};
  for (const [name, limit] of [['title', 500], ['text', 20000], ['capture', 500]]) {
    if (input[name] === undefined) continue;
    if (typeof input[name] !== 'string' || input[name].length > limit) throw new Error(`Captured ${name} is invalid or too large.`);
    context[name] = input[name];
  }
  if (input.url !== undefined) {
    if (typeof input.url !== 'string' || input.url.length > 16384 || controls.test(input.url) || input.url.includes('\\')) throw new Error('Invalid captured page address.');
    if (!input.url) context.url = '';
    else {
      let url;
      try { url = new URL(input.url); } catch { throw new Error('Invalid captured page address.'); }
      const authority = input.url.match(/^https?:\/\/([^/?#]*)/i)?.[1];
      if (!authority || authority.includes('@') || !['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error('Invalid captured page address.');
      context.url = url.href;
    }
  }
  if (input.screenshot !== undefined && input.screenshot !== '') {
    // The original Neo client accepts image data below six million characters.
    if (typeof input.screenshot !== 'string' || input.screenshot.length >= 6000000) throw new Error('Captured image must be a JPEG under 6 MB.');
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(input.screenshot);
    if (!match || match[1].length % 4 !== 0) throw new Error('Captured image must be valid JPEG data.');
    const bytes = Buffer.from(match[1], 'base64');
    if (bytes.toString('base64') !== match[1] || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw new Error('Captured image must be valid JPEG data.');
    context.screenshot = input.screenshot;
  } else if (input.screenshot !== undefined && typeof input.screenshot !== 'string') throw new Error('Captured image must be valid JPEG data.');
  if (!context.text?.trim() && !context.screenshot) throw new Error('No captured page text or image is available.');
  return context;
}

function createNeoController({ session, send, isPrivate = false, neoClient, getToken = () => '', onExpired = () => {} } = {}) {
  if (typeof send !== 'function') throw new TypeError('A ChatNeo packet handler is required.');
  if (!neoClient && typeof session?.fetch !== 'function') throw new TypeError('An Electron session is required.');
  let disposed = false;
  const lifetime = new AbortController();
  const jobs = new Map();
  const drafts = new Map();
  const scopedSession = { fetch(url, options = {}) {
    let target;
    try { target = new URL(url); } catch { throw new Error('Invalid ChatNeo API address.'); }
    if (target.origin !== ORIGIN || !target.pathname.startsWith('/api/') || target.username || target.password) throw new Error('ChatNeo may only use its fixed API origin.');
    return session.fetch(target.href, { ...options, redirect: 'error', signal: options.signal ? AbortSignal.any([options.signal, lifetime.signal]) : lifetime.signal });
  } };
  async function use(run){const token=isPrivate?'':getToken(),client=neoClient||new Neo(scopedSession,token);try{return await run(client);}catch(error){if(token&&error?.status===401)onExpired(token);throw error;}}
  const emit = packet => { if (!disposed) { try { send(packet); } catch { /* the owning window may have closed */ } } };
  const fail = (key, error) => {
    const message = String(error?.name === 'AbortError' ? 'Request cancelled.' : error?.message || 'ChatNeo could not complete the request.').slice(0, 1000);
    emit({ type: 'neo-packet', key, error: message });
    emit({ type: 'neo-finished', key, ok: false, error: message });
    return { ok: false, error: message };
  };
  const requireLive = () => { if (disposed) throw new Error('This ChatNeo window has closed.'); };
  return {
    async submit(payload, trustedContext, owner) {
      requireLive();
      const key = keyOf(payload?.key);
      if (jobs.has(key)) { jobs.get(key).abort(); throw new Error('A request with this key is already running. It was cancelled.'); }
      let validated;
      try {
        validated = validatePayload(payload, isPrivate);
        const context = validateTrustedContext(trustedContext, isPrivate);
        if (context) validated.opts.context = context;
      }
      catch (error) { return fail(key, error); }
      const controller = new AbortController();
      jobs.set(key, controller);
      const tokenAtSubmit=getToken();
      try {
        const result = await use(client=>client.answer(validated.opts, packet => emit({ ...packet, type: 'neo-packet', key }), controller.signal));
        controller.signal.throwIfAborted();
        const value = typeof result === 'string' ? { content: result } : record(result) ? result : { content: '' };
        const {draft,...safe}=value;
        if(draft){
          if(getToken()!==tokenAtSubmit)throw new Error('ChatNeo account changed. Start a new draft.');
          while(drafts.size>=20)drafts.delete(drafts.keys().next().value);
          const draftId=randomUUID();
          drafts.set(draftId,{draft,owner,token:tokenAtSubmit,accountId:value.accountId,conversation:value.conversation,expires:Date.now()+1800000});
          safe.draft={draftId,id:draft.id,title:draft.title,preview:draft.preview,...(draft.action?{action:draft.action,primary:draft.primary,blocked:!!draft.blocked}:{})};
        }
        emit({ ...safe, type: 'neo-finished', key, ok: true });
        return { ...safe, ok: true };
      } catch (error) { return fail(key, error); }
      finally { if (jobs.get(key) === controller) jobs.delete(key); }
    },
    async gmailStatus(accountId){
      requireLive();
      return use(async client=>{
        const account=await client.account();
        if(account.id!==accountId)throw Error('ChatNeo account changed. Check Gmail again.');
        const s=await client.gmail('session');
        return {connected:s?.connected===true,linked:s?.linked===true,email:typeof s?.email==='string'?s.email.slice(0,254):''};
      });
    },
    async recheckEmailDraft(draftId,owner,stillAllowed){
      requireLive();
      const entry=typeof draftId==='string'&&drafts.get(draftId);
      if(!entry||entry.draft.action!=='email'||entry.owner!==owner||entry.expires<Date.now()||entry.token!==getToken()||isPrivate||!stillAllowed())throw Error('This draft expired or the account changed. Start a new draft.');
      return use(async client=>{
        const account=await client.account();
        if(account.id!==entry.accountId)throw Error('The ChatNeo account changed.');
        const d=await contactActions.emailDraft(client,entry.draft.data);
        if(drafts.get(draftId)!==entry||entry.token!==getToken()||!stillAllowed())throw Error('The ChatNeo account or draft changed.');
        entry.draft=d;
        return {preview:d.preview,blocked:d.blocked,primary:d.primary};
      });
    },
    async resolveDraft(draftId,owner,confirmed,stillAllowed=()=>true){
      requireLive();
      const entry=typeof draftId==='string'&&drafts.get(draftId);
      if(!entry||entry.owner!==owner||entry.expires<Date.now()||entry.token!==getToken()||isPrivate||!stillAllowed())throw new Error('This draft has expired or the ChatNeo account changed. Start a new draft.');
      drafts.delete(draftId);
      if(!confirmed)return {discarded:true};
      return use(async client=>{
        const identity=await client.account();
        if(!identity?.id||identity.id!==entry.accountId||entry.token!==getToken()||!stillAllowed())throw new Error('ChatNeo account changed. Start a new draft.');
        if(entry.draft.action){
          const result=await contactActions.perform(client,entry.draft,AbortSignal.timeout(45000),()=>entry.token===getToken()&&stillAllowed());
          if(entry.conversation&&entry.token===getToken()&&stillAllowed())try{await client.call('entities/Message',{conversation_id:entry.conversation,role:'assistant',content:result.item?result.outcome:entry.draft.action==='email'?'Email sent via Gmail.':result.outcome,...result.ref});}catch{}
          return result;
        }
        const {item,items,ref}=await connectors.create(client,entry.draft,AbortSignal.timeout(45000));
        if(entry.conversation)try{await client.call('entities/Message',{conversation_id:entry.conversation,role:'assistant',content:items?'Created '+items.length+' items.':'Created '+item.title+'.',...ref});}catch{}
        return {item,items};
      });
    },
    cancel(key) {
      const controller = jobs.get(keyOf(key));
      if (!controller) return false;
      controller.abort(); return true;
    },
    async account() {
      requireLive();
      try { return await use(client=>client.account()); }
      catch (error) { if (error?.status === 401 || /^Sign in to ChatNeo/.test(error?.message || '')) return null; throw error; }
    },
    async updateModel(model){requireLive();return use(client=>client.updateModel(model));},
    async contacts() { requireLive(); return use(client=>contactActions.list(client)); },
    async history() { requireLive(); return use(client=>client.chats()); },
    async messages(id) {
      requireLive();
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('Choose a valid conversation.');
      return use(client=>client.messages(id));
    },
    dispose() { if (disposed) return; disposed = true; lifetime.abort(); drafts.clear(); for (const controller of jobs.values()) controller.abort(); jobs.clear(); },
  };
}

module.exports = { createNeoController };
