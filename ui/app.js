'use strict';
const $=id=>document.getElementById(id),copy=Blocks.copy;
let state,library=[],native=false,selectedId=null,targetSide='positive',libraryView='words',favoritesOnly=false,shown=100;
let builtinLibrary=[], indexedCustomWords;
let history=[],future=[],saveTimer,saveChain=Promise.resolve(),toastTimer,modalAction;
let savedSchemes=new Map();
let blockDrag = null;
let chromeTheme='',chromeUpdate=Promise.resolve();
function syncWindowTheme(theme){
 if(!native||!window.pywebview.api.set_window_colors||chromeTheme===theme)return;
 chromeTheme=theme;
 const style=getComputedStyle(document.documentElement),background=style.getPropertyValue('--bg').trim(),foreground=style.getPropertyValue('--muted').trim(),dark=style.colorScheme==='dark';
 chromeUpdate=chromeUpdate.catch(()=>{}).then(()=>window.pywebview.api.set_window_colors(background,foreground,dark)).then(result=>{window.chromeThemeResult=result;}).catch(()=>{window.chromeThemeResult={applied:false};});
}
const scheme=()=>state.schemes.find(s=>s.id===state.activeSchemeId);
const selected=()=>scheme().blocks.find(b=>b.id===selectedId);
function syncSavedSchemes(all=false){
 if(all)savedSchemes.clear();
 const ids=new Set(state.schemes.map(s=>s.id));
 for(const id of savedSchemes.keys())if(!ids.has(id))savedSchemes.delete(id);
 for(const s of state.schemes)if(all||!savedSchemes.has(s.id))savedSchemes.set(s.id,copy(s));
}
function isSchemeDirty(id=state?.activeSchemeId){
 if(!state||!id)return false;
 const cur=state.schemes.find(s=>s.id===id),orig=savedSchemes.get(id);
 if(!cur||!orig)return false;
 return JSON.stringify(cur)!==JSON.stringify(orig);
}
function buildPersistSnapshot(){
 const snapshot=copy(state);
 const id=snapshot.activeSchemeId,orig=savedSchemes.get(id);
 if(orig&&isSchemeDirty(id)){
  const idx=snapshot.schemes.findIndex(s=>s.id===id);
  if(idx>=0)snapshot.schemes[idx]=copy(orig);
 }
 return snapshot;
}
function restoreSavedScheme(id=state.activeSchemeId){
 const orig=savedSchemes.get(id);
 if(!orig)return;
 const idx=state.schemes.findIndex(s=>s.id===id);
 if(idx>=0)state.schemes[idx]=copy(orig);
}
function updateDirtyUI(){
 const dirty=isSchemeDirty();
 const saveBtn=$('saveScheme'),revertBtn=$('revertScheme'),status=$('saveStatus');
 if(saveBtn){saveBtn.disabled=!dirty;saveBtn.classList.toggle('primary',dirty);saveBtn.textContent=dirty?'保存方案 *':'保存方案';}
 if(revertBtn)revertBtn.hidden=!dirty;
 if(status){
  status.classList.toggle('dirty',dirty);
  if(dirty)status.textContent='当前方案未保存（原方案不变）';
 }
}
function openSaveSchemeDialog(onSaved){
 const cur=scheme();
 if(!cur)return;
 let mode,nameInput,nameWrap;
 modal('保存方案修改',body=>{
  body.append(el('p','',`当前方案“${cur.name}”有未保存的修改。为避免误改原有模板，请选择保存方式：`));
  mode=selectField(body,'保存方式',[['saveAs','另存为新方案（推荐，原方案保持不变）'],['overwrite',`覆盖原方案“${cur.name}”`]],'saveAs');
  nameInput=field(body,'新方案名称',cur.name+' · 副本');
  nameWrap=nameInput.parentElement;
  mode.onchange=()=>{nameWrap.hidden=mode.value!=='saveAs';if(!nameWrap.hidden){nameInput.focus();nameInput.select();}};
 },()=>{
  const oldId=cur.id,oldName=cur.name;
  if(mode.value==='saveAs'){
   const nextName=nameInput.value.trim();
   if(!nextName)throw Error('请填写新方案名称');
   commit(()=>{
    const cloned=WorkspaceTools.cloneScheme(scheme(),nextName);
    restoreSavedScheme(oldId);
    state.schemes.push(cloned);
    state.activeSchemeId=cloned.id;
    savedSchemes.set(cloned.id,copy(cloned));
   });
   toast(`已另存为「${nextName}」，原方案「${oldName}」保持不变`);
  }else{
   savedSchemes.set(oldId,copy(scheme()));
   render();save();
   toast(`已覆盖保存方案「${oldName}」`);
  }
  onSaved?.();
 },'确认保存');
}
function guardUnsavedScheme(action){
 if(!isSchemeDirty()){action();return;}
 const cur=scheme();
 let mode,nameInput,nameWrap;
 modal('当前方案有未保存的修改',body=>{
  body.append(el('p','',`方案“${cur.name}”有未保存的修改。切换前希望如何处理？`));
  mode=selectField(body,'处理方式',[
   ['discard','放弃修改并切换（原方案保持不变）'],
   ['saveAs','另存为新方案再切换（原方案保持不变）'],
   ['overwrite',`覆盖原方案“${cur.name}”并切换`]
  ],'discard');
  nameInput=field(body,'新方案名称',cur.name+' · 副本');
  nameWrap=nameInput.parentElement;
  nameWrap.hidden=true;
  mode.onchange=()=>{nameWrap.hidden=mode.value!=='saveAs';if(!nameWrap.hidden){nameInput.focus();nameInput.select();}};
 },()=>{
  const oldId=cur.id,oldName=cur.name;
  if(mode.value==='saveAs'){
   const nextName=nameInput.value.trim();
   if(!nextName)throw Error('请填写新方案名称');
   const cloned=WorkspaceTools.cloneScheme(scheme(),nextName);
   restoreSavedScheme(oldId);
   state.schemes.push(cloned);
   savedSchemes.set(cloned.id,copy(cloned));
   toast(`已另存为「${nextName}」，原方案保持不变`);
  }else if(mode.value==='overwrite'){
   savedSchemes.set(oldId,copy(scheme()));
   toast(`已覆盖保存「${oldName}」`);
  }else{
   restoreSavedScheme(oldId);
   toast(`已放弃修改，原方案「${oldName}」保持不变`);
  }
  action();
 },'继续');
}
function el(tag,cls='',text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function btn(text,label,action,cls=''){const e=el('button',cls,text);e.type='button';e.title=label;e.setAttribute('aria-label',label);e.onclick=action;return e;}
function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3000);}
function save(){clearTimeout(saveTimer);const dirty=isSchemeDirty();$('saveStatus').textContent=dirty?'当前方案未保存（原方案不变）':'正在保存…';saveTimer=setTimeout(()=>{const snapshot=buildPersistSnapshot();saveChain=saveChain.catch(()=>{}).then(async()=>{if(native)await window.pywebview.api.save(snapshot);else localStorage.setItem('prompt-blocks-workspace-v2',JSON.stringify(snapshot));$('saveStatus').textContent=isSchemeDirty()?'当前方案未保存（原方案不变）':'已保存到本机';$('saveStatus').classList.toggle('dirty',isSchemeDirty());}).catch(e=>{$('saveStatus').textContent='保存失败';toast(e.message);});},180);}
function commit(fn,options){const before=copy(state),prevIds=new Set(state.schemes.map(s=>s.id));try{fn();Blocks.validate(state);}catch(e){state=before;toast(e.message);throw e;}for(const s of state.schemes)if(!prevIds.has(s.id))savedSchemes.set(s.id,copy(s));const curIds=new Set(state.schemes.map(s=>s.id));for(const id of savedSchemes.keys())if(!curIds.has(id))savedSchemes.delete(id);history.push(before);if(history.length>60)history.shift();future=[];if(options?.scope==='block'&&options.blockId&&renderBlock(options.blockId)){$('undo').disabled=!history.length;$('redo').disabled=!future.length;renderLibrary();renderOutput();renderFoldButton();updateDirtyUI();}else{render();}save();}
function undo(){if(!history.length)return;future.push(copy(state));state=history.pop();render();save();}
function redo(){if(!future.length)return;history.push(copy(state));state=future.pop();render();save();}
window.exportState=()=>state;
function modal(title,build,action,confirm='保存'){$('modalTitle').textContent=title;$('modalBody').replaceChildren();$('modalError').textContent='';$('modalConfirm').textContent=confirm;$('modalConfirm').disabled=false;modalAction=action;build($('modalBody'));$('modal').showModal();setTimeout(()=>$('modalBody').querySelector('input,textarea,select')?.focus(),0);}
function field(body,label,value='',tag='input'){const wrap=el('label','',label),input=el(tag);input.setAttribute('aria-label',label);input.value=value;wrap.append(input);body.append(wrap);return input;}
function selectField(body,label,options,value){const input=field(body,label,'','select');for(const [v,t] of options)input.append(new Option(t,v));input.value=value;return input;}
function nameDialog(title,value,action){let input;modal(title,b=>{input=field(b,'名称',value);},()=>{const name=input.value.trim();if(!name)throw Error('请填写名称');action(name);});}
function renderFoldButton(){
 const canFold=scheme().blocks.some(b=>!b.collapsed||BlockSearch.isOpen(b));$('foldAll').textContent=canFold||!scheme().blocks.length?'全部折叠':'全部展开';$('foldAll').disabled=!scheme().blocks.length;
}
function render(){
 syncLibrary();
 const theme=state.theme||'forest';document.documentElement.dataset.theme=theme;$('themeSelect').value=theme;
 syncWindowTheme(theme);
 if(!scheme().blocks.some(b=>b.id===selectedId))selectedId=scheme().blocks[0]?.id||null;
 $('schemeSelect').replaceChildren(...state.schemes.map(p=>new Option((p.id===state.activeSchemeId&&isSchemeDirty(p.id)?'● ':'')+p.name,p.id)));$('schemeSelect').value=state.activeSchemeId;
 $('schemeCount').textContent=state.schemes.length+' 个方案';$('deleteScheme').disabled=state.schemes.length<=1;
 updateDirtyUI();
 $('undo').disabled=!history.length;$('redo').disabled=!future.length;$('format').value=state.format;
 $('templateCount').textContent=state.templates.length;$('blockCount').textContent=scheme().blocks.length;
 $('targetName').textContent=selected()?'加入：'+selected().name:'先新建或选择一个块';
 $('positiveTarget').classList.toggle('active',targetSide==='positive');$('negativeTarget').classList.toggle('active',targetSide==='negative');
 renderLanguage();renderLibrary();renderBlocks();renderOutput();
 renderFoldButton();
}
function setGroups(){const cat=$('category').value;const names=[...new Set(library.filter(e=>!cat||e.category===cat).map(e=>e.group))];$('group').replaceChildren(new Option('全部子分类',''),...names.map(n=>new Option(n,n)));}
function syncLibrary(){
 if(indexedCustomWords===state.customWords)return;
 const category=$('category'),group=$('group'),previousCategory=category.value,previousGroup=group.value;
 const personal=state.customWords.map(word=>({...word,id:'custom:'+norm(word.text),category:'自定义',custom:true}));
 library=personal.concat(builtinLibrary);
 lookup.clear();
 for(const entry of library){
  const key=norm(entry.text);
  if(!lookup.has(key))lookup.set(key,entry);
  if(entry._search===undefined||entry.custom)entry._search=norm([entry.label,entry.text,entry.category,entry.group].join(' '));
 }
 const categories=new Set(library.map(entry=>entry.category));
 category.replaceChildren(new Option('全部分类',''),...Array.from(categories,name=>new Option(name,name)));
 if(categories.has(previousCategory))category.value=previousCategory;
 setGroups();
 if(Array.from(group.options).some(option=>option.value===previousGroup))group.value=previousGroup;
 $('libraryCount').textContent=library.length.toLocaleString('en-US');
 indexedCustomWords=state.customWords;
}
function addLibraryWord(){
 let prompt,label,group,direction;
 modal('新增自定义词条',body=>{
  prompt=field(body,'提示词原文');
  label=field(body,'显示名称（可选）');
  group=field(body,'子分类',$('category').value==='自定义'&&$('group').value||'常用');
  direction=selectField(body,'添加到',[['target','跟随正面 / 负面选择'],['negative','始终加入负面']],'target');
 },()=>{
  const text=prompt.value.trim(),key=norm(text);
  if(!text)throw Error('请填写提示词原文');
  if(state.customWords.some(word=>norm(word.text)===key))throw Error('自定义词库中已有相同提示词');
  const entry={text,label:label.value.trim()||text,group:group.value.trim()||'常用',negative:direction.value==='negative'};
  commit(()=>{state.customWords=[entry,...state.customWords];});
  $('search').value='';favoritesOnly=false;shown=100;
  $('category').value='自定义';setGroups();$('group').value=entry.group;renderLibrary();
 });
}
function editLibraryWord(entry){
 const oldKey=norm(entry.text),oldId='custom:'+oldKey;
 let prompt,label,group,direction;
 modal('编辑自定义词条',body=>{
  prompt=field(body,'提示词原文',entry.text);
  label=field(body,'显示名称（可选）',entry.label);
  group=field(body,'子分类',entry.group||'常用');
  direction=selectField(body,'添加到',[['target','跟随正面 / 负面选择'],['negative','始终加入负面']],entry.negative?'negative':'target');
 },()=>{
  const text=prompt.value.trim(),key=norm(text);
  if(!text)throw Error('请填写提示词原文');
  if(key!==oldKey&&state.customWords.some(word=>norm(word.text)===key))throw Error('自定义词库中已有相同提示词');
  const updated={text,label:label.value.trim()||text,group:group.value.trim()||'常用',negative:direction.value==='negative'};
  const newId='custom:'+key;
  commit(()=>{
   state.customWords=state.customWords.map(w=>norm(w.text)===oldKey?updated:w);
   if(newId!==oldId&&state.favorites.includes(oldId))state.favorites=[...new Set(state.favorites.map(f=>f===oldId?newId:f))];
  });
  toast('已更新自定义词条，可撤销');
 });
}
function deleteLibraryWord(entry){
 const oldKey=norm(entry.text),oldId='custom:'+oldKey;
 modal('删除自定义词条',body=>body.append(el('p','',`删除自定义词条“${entry.label}”（${entry.text}）？已加入方案的词条不受影响，可通过撤销恢复。`)),()=>{
  commit(()=>{
   state.customWords=state.customWords.filter(w=>norm(w.text)!==oldKey);
   state.favorites=state.favorites.filter(f=>f!==oldId);
  });
  toast('已删除自定义词条，可撤销');
 },'删除');
}
function addEntry(entry){
 if(!selected()){toast('请先新建一个内容块');return;}
 if(selected().kind==='prose'){toast('自然语言块保留完整段落，请点击编辑；标签请加入其他块。');return;}
 const b=selected(),side=entry.negative?'negative':targetSide,key=norm(entry.text),exists=b[side].some(t=>norm(t.text)===key);
 commit(()=>{if(exists)b[side]=b[side].filter(t=>norm(t.text)!==key);else b[side].push(token(entry.text,entry.label));},{scope:'block',blockId:b.id});
 if(entry.negative&&!exists)toast('已加入该块的负面词');
}
function renderLibrary(){
 const q=norm($('search').value),cat=$('category').value,group=$('group').value,frag=document.createDocumentFragment();
 $('wordFilters').classList.toggle('hidden',libraryView!=='words');$('templateTools').classList.toggle('hidden',libraryView!=='templates');
 $('addLibraryWord').hidden=libraryView!=='words';
 $('bundleFilters').classList.toggle('hidden',libraryView!=='bundles');$('bundleTab').classList.toggle('active',libraryView==='bundles');
 $('libraryTab').classList.toggle('active',libraryView==='words');$('templateTab').classList.toggle('active',libraryView==='templates');
 $('favoriteOnly').classList.toggle('hidden',libraryView!=='words');$('favoriteOnly').setAttribute('aria-pressed',String(favoritesOnly));$('favoriteOnly').textContent=favoritesOnly?'★ 已收藏':'☆ 收藏';
 $('libraryHint').textContent=libraryView==='words'?'＋ 添加 · ✓ 取消':libraryView==='bundles'?'整组加入选中块':'可新建块或并入当前块';
 if(libraryView==='bundles'){renderBundleLibrary(q,frag);}else if(libraryView==='words'){
  const favSet=new Set(state.favorites);
  const cur=selected();
  const posSet=cur&&cur.kind!=='prose'?new Set(cur.positive.map(t=>norm(t.text))):null;
  const negSet=cur&&cur.kind!=='prose'?new Set(cur.negative.map(t=>norm(t.text))):null;
  const matches=library.filter(e=>(!favoritesOnly||favSet.has(e.id))&&(q?e._search.includes(q):(!cat||e.category===cat)&&(!group||e.group===group)));
  $('resultCount').textContent=matches.length+' 个词条';$('more').hidden=matches.length<=shown;
  for(const e of matches.slice(0,shown)){
   const row=el('div','word'),info=el('div','word-info'),name=el('strong','',e.label);if(e.negative)name.append(el('span','badge','负面'));
   info.append(name,el('small','',e.text));info.title=e.category+' / '+e.group;
   const side=e.negative?'negative':targetSide,added=!!(side==='positive'?posSet:negSet)?.has(norm(e.text));
   const star=btn(favSet.has(e.id)?'★':'☆','收藏 '+e.label,()=>commit(()=>{state.favorites=favSet.has(e.id)?state.favorites.filter(x=>x!==e.id):[...state.favorites,e.id];}),'star');
   const add=btn(added?'✓':'＋',(added?'移除 ':'添加 ')+e.label,()=>addEntry(e),added?'added':'');add.setAttribute('aria-pressed',String(added));add.disabled=!cur||cur.kind==='prose';
   row.append(info);
   if(e.custom)row.append(btn('✎','编辑自定义词条 '+e.label,()=>editLibraryWord(e),'word-action'),btn('×','删除自定义词条 '+e.label,()=>deleteLibraryWord(e),'word-action word-delete'));
   row.append(star,add);frag.append(row);
  }
  if(!matches.length)frag.append(el('div','empty','没有匹配的词条，试试更短的中文或英文。'));
 }else{
  const matches=TemplateFilters.list(state.templates,q);
  $('resultCount').textContent=matches.length+' 个组合块';$('more').hidden=true;
  for(const [index,entry] of matches.entries()){
   const {t,purpose,ips,section,character}=entry, prev=matches[index-1], next=matches[index+1];
   if(section && section!==prev?.section)frag.append(el('h3','template-version-heading',section));
   if(character && (character!==prev?.character || section!==prev?.section) && character===next?.character && section===next?.section){
    frag.append(el('h4','template-version-heading',character));
   }
   const labels=[purpose,...ips,...entry.groups.map(CharacterEditions.display)];
   const row=el('div','template');row.dataset.role=t.role;row.append(el('h3','',t.name),el('small','muted',labels.join(' · ')),el('p','',`${t.kind==='prose'?'自然语言 · '+t.role:t.role+' · 正 '+t.positive.length+' / 负 '+t.negative.length}${t.kind!=='prose'&&t.weight&&t.weight!==1?' · 整块 ×'+t.weight:''}`));
   const reviewed = Blocks.characterPresets.find(p => p.review && p.label === t.name);
   if (reviewed && t.positive.filter(v=>v.enabled !== false).map(v=>v.text).join(', ') === reviewed.identityTags + ', ' + reviewed.description) row.append(el('small','warning',reviewed.review));
   const actions=el('div','actions');const replace=btn('替换选中','用 '+t.name+' 替换选中块',()=>useTemplate(t,true));replace.disabled=!selected();
   if(t.kind!=='prose'){const append=btn('加入当前块','并入当前块 '+t.name,()=>appendTemplate(t));append.disabled=!selected()||selected().kind==='prose';actions.append(append);}
   actions.append(btn('＋ 加入','加入组合 '+t.name,()=>useTemplate(t,false)),replace,btn('分类','设置组合分类 '+t.name,()=>TemplateFilters.edit(t)),btn('编辑','编辑组合 '+t.name,()=>editTemplate(t)),btn('×','删除组合 '+t.name,()=>modal('删除组合',b=>b.append(el('p','',`删除“${t.name}”？已经放入各方案的副本会保留。`)),()=>commit(()=>{state.templates=state.templates.filter(x=>x.id!==t.id);}), '删除')));
   if(t.parameters&&Object.keys(t.parameters).length)actions.append(btn('新建配方','以 '+t.name+' 新建配方',()=>commit(()=>{const p=WorkspaceTools.schemeFromTemplate(t);state.schemes.push(p);state.activeSchemeId=p.id;})));
   row.append(actions);frag.append(row);
  }
  const ip=$('templateIP').value, version=$('templateVersion').value, purpose=$('templatePurpose').value;
  const skips=CharacterEditions.skipped.filter(r=>r.ip===ip && (!purpose || purpose==='角色') &&
    (!version || TemplateFilters.groupNames(ip,r.name).includes(version)) && (!q || norm([r.name,r.note,...TemplateFilters.groupNames(ip,r.name)].join(' ')).includes(q)));
  if(skips.length){
    const summary=el('details','template');summary.append(el('summary','','未还原 · '+skips.length+' 项'));
    for(const item of skips)summary.append(el('p','',TemplateFilters.groupNames(ip,item.name).map(CharacterEditions.display).join(' / ')+' '+item.name+' · '+item.note));
    frag.append(summary);
  }
  if(!matches.length && !skips.length)frag.append(el('div','empty','还没有匹配组合。可把当前块存为组合，或粘贴提示词导入。'));
 }
 $('results').replaceChildren(frag);
}
function useTemplate(t,replace){const next=Blocks.fromTemplate(t);commit(()=>{mergeCharacters(scheme(),t.characters);if(replace){const i=scheme().blocks.findIndex(b=>b.id===selectedId);if(i<0)throw Error('请先选择要替换的块');scheme().blocks.splice(i,1,next);}else scheme().blocks.push(next);selectedId=next.id;});toast(replace?'已替换当前块，可撤销':'已加入独立副本');}
function moveBlock(id,offset){const a=scheme().blocks,i=a.findIndex(b=>b.id===id),j=i+offset;if(i<0||j<0||j>=a.length)return;commit(()=>{a.splice(j,0,a.splice(i,1)[0]);});}
function startBlockDrag(event, source, side, token) {
 blockDrag = {source, side, token};
 event.dataTransfer.effectAllowed = 'move';
 event.dataTransfer.setData('application/x-prompt-block', source.id);
}
function endBlockDrag() {
 clearTokenMarker();
 blockDrag = null;
 document.querySelector('.block.drag-over')?.classList.remove('drag-over');
}
function clearTokenMarker() {
 if (blockDrag?.marker) {
  delete blockDrag.marker.dataset.insert;
  delete blockDrag.marker;
 }
}
function enableTokenSorting(list, block, side) {
 function insertionAt(event) {
  if (!blockDrag?.token || blockDrag.source !== block || blockDrag.side !== side) return null;
  let chip = event.target.closest('.token');
  if (!chip) {
   // In the gap between wrapped chips, use the nearest visible edge.
   let nearest = Infinity;
   for (const candidate of list.children) {
    const r = candidate.getBoundingClientRect();
    const dx = Math.max(r.left - event.clientX, event.clientX - r.right, 0);
    const dy = Math.max(r.top - event.clientY, event.clientY - r.bottom, 0);
    const distance = dx * dx + dy * dy;
    if (distance < nearest) { nearest = distance; chip = candidate; }
   }
  }
  if (!chip) return null;
  const rect = chip.getBoundingClientRect();
  const after = event.clientX >= rect.left + rect.width / 2;
  return {chip, after, index: Number(chip.dataset.tokenIndex) + Number(after)};
 }
 list.ondragover = event => {
  const insert = insertionAt(event);
  if (!insert) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  if (blockDrag.marker !== insert.chip) clearTokenMarker();
  insert.chip.dataset.insert = insert.after ? 'after' : 'before';
  blockDrag.marker = insert.chip;
 };
 list.ondragleave = event => {
  if (!list.contains(event.relatedTarget)) clearTokenMarker();
 };
 list.ondrop = event => {
  const insert = insertionAt(event);
  if (!insert) return;
  event.preventDefault();
  event.stopPropagation();
  const tokens = block[side], from = tokens.indexOf(blockDrag.token);
  const to = insert.index - Number(from < insert.index);
  endBlockDrag();
  if (from < 0 || from === to) return;
  commit(() => { tokens.splice(to, 0, tokens.splice(from, 1)[0]); }, {scope: 'block', blockId: block.id});
 };
}
function acceptsBlockDrop(target) {
 return blockDrag && blockDrag.source !== target && (!blockDrag.token || target.kind !== 'prose');
}
function dropOnBlock(event, target) {
 if (!acceptsBlockDrop(target)) return;
 event.preventDefault();
 const {source, side, token} = blockDrag;
 endBlockDrag();
 const blocks = scheme().blocks;
 const from = blocks.indexOf(source), to = blocks.indexOf(target);
 if (from < 0 || to < 0) return;
 if (token) {
  const index = source[side].indexOf(token);
  if (index < 0) return;
  commit(() => {
   source[side].splice(index, 1);
   target[side].push(token);
  });
  toast('已移至「' + target.name + '」的' + (side === 'positive' ? '正面' : '负面'));
 } else {
  commit(() => { blocks.splice(to, 0, blocks.splice(from, 1)[0]); });
 }
}
// 焦点进入某个块里的输入框/按钮时，只切换选中高亮和左侧“加入”目标，不重绘积木区，避免打断正在输入的内容。
function selectBlockQuietly(id){if(id===selectedId||!scheme().blocks.some(b=>b.id===id))return;selectedId=id;document.querySelectorAll('#blocks .block').forEach(c=>c.classList.toggle('selected',c.dataset.blockId===id));$('targetName').textContent=selected()?'加入：'+selected().name:'先新建或选择一个块';renderLibrary();}
// 首次操作提示：第一次看到标签块时，在积木区上方说明词条的点击方式；点“知道了”后不再出现。
const TOKEN_TIP_KEY='prompt-blocks-tip-token-click-v1';
function renderTokenTip(){
 let tip=document.getElementById('tokenTip');
 const show=localStorage.getItem(TOKEN_TIP_KEY)!=='seen'&&scheme().blocks.some(b=>b.kind!=='prose'&&!b.collapsed&&(b.positive.length||b.negative.length));
 if(!show){tip?.remove();return;}
 if(tip)return;
 tip=el('div','first-tip');tip.id='tokenTip';tip.setAttribute('role','note');
 const text=el('span','');text.innerHTML='💡 新操作：<b>单击</b>词条切换启用 / 停用 · <b>双击</b>或<b>长按</b>打开编辑面板 · <b>按住拖动</b>调整顺序';
 tip.append(text,btn('知道了','关闭词条操作提示',()=>{localStorage.setItem(TOKEN_TIP_KEY,'seen');tip.remove();},'primary'));
 $('blocks').before(tip);
}
function adjustTokenWeight(b,side,i,delta){
 const t=b[side]?.[i];if(!t)return;
 const next=Math.max(-20,Math.min(20,Number((t.weight+delta).toFixed(2))));
 if(next===t.weight)return;
 commit(()=>{t.weight=next;},{scope:'block',blockId:b.id});
}
// 块内批量删除：进入勾选模式后，单击词条只做勾选；“删除所选”一次提交，可撤销。
const bulkPick=new Map();// 块 id -> 已勾选的词条对象
function bulkSelection(b){
 const sel=bulkPick.get(b.id);if(!sel)return null;
 const alive=new Set([...b.positive,...b.negative]);
 for(const t of sel)if(!alive.has(t))sel.delete(t);// 撤销或外部修改后丢弃失效的勾选
 return sel;
}
function setBulkMode(b,on){if(on)bulkPick.set(b.id,new Set());else bulkPick.delete(b.id);renderBlock(b.id);}
function bulkDelete(b){
 const sel=bulkSelection(b);if(!sel?.size)return toast('请先勾选要删除的词条');
 const n=sel.size;bulkPick.delete(b.id);
 commit(()=>{b.positive=b.positive.filter(t=>!sel.has(t));b.negative=b.negative.filter(t=>!sel.has(t));},{scope:'block',blockId:b.id});
 toast(`已删除 ${n} 个词条，可撤销（Ctrl+Z）`);
}
function bulkBar(b,sel){
 const all=[...b.positive,...b.negative],bar=el('div','bulk-bar');
 const pick=list=>{for(const t of list)sel.add(t);renderBlock(b.id);};
 const del=btn(`删除所选（${sel.size}）`,'删除所选词条 '+b.name,()=>bulkDelete(b),'bulk-delete');del.disabled=!sel.size;
 bar.append(el('span','bulk-count',`批量删除 · 已选 ${sel.size} / ${all.length}`),
  btn('全选','全选词条 '+b.name,()=>pick(all)),
  btn('选停用','选中已停用的词条 '+b.name,()=>pick(all.filter(t=>!t.enabled))),
  btn('反选','反选词条 '+b.name,()=>{for(const t of all)sel.has(t)?sel.delete(t):sel.add(t);renderBlock(b.id);}),
  btn('清空','清空勾选 '+b.name,()=>{sel.clear();renderBlock(b.id);}),
  del,btn('完成','退出批量删除 '+b.name,()=>setBulkMode(b,false),'primary'));
 return bar;
}
function buildBlockCard(b){
 const card=el('article','block'+(selectedId===b.id?' selected':'')+(!b.enabled?' disabled':''));card.dataset.blockId=b.id;card.dataset.role=b.role;
 card.onclick=e=>{if(e.target.closest('button,input,select,textarea,label'))return;selectBlockQuietly(b.id);};card.addEventListener('focusin',()=>selectBlockQuietly(b.id));
 const collapsed=b.collapsed&&!BlockSearch.isOpen(b);
 const head=el('div','block-head'),handle=btn('⋮⋮','拖动排序 '+b.name,()=>{selectBlockQuietly(b.id);},'drag');handle.draggable=true;
 handle.ondragstart = event => startBlockDrag(event, b);
 handle.ondragend = endBlockDrag;
 card.ondragover = event => {
  if (!acceptsBlockDrop(b)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  card.classList.add('drag-over');
 };
 card.ondragleave = event => {
  if (!card.contains(event.relatedTarget)) card.classList.remove('drag-over');
 };
 card.ondrop = event => dropOnBlock(event, b);
 const enabled=el('input');enabled.type='checkbox';enabled.checked=b.enabled;enabled.setAttribute('aria-label','启用块 '+b.name);enabled.onchange=()=>commit(()=>{b.enabled=enabled.checked;},{scope:'block',blockId:b.id});
 const title=el('div','block-title');title.append(el('b','',b.name),el('small','',`${b.kind==='prose'?'自然语言 · '+b.role:b.role+' · 正 '+b.positive.length+' / 负 '+b.negative.length}${b.sourceTemplateId?' · 组合副本':''}${(scheme().characters||[]).filter(c=>c.blockId===b.id).map(c=>' · 已作为角色 '+c.alias).join('')}`));
 const weightBadge=b.kind!=='prose'&&b.weight!==1?btn('整块 ×'+b.weight,'整块倍率 '+b.weight+'，点击恢复为 1',()=>commit(()=>{b.weight=1;},{scope:'block',blockId:b.id}),'block-weight-badge'):null;
 head.append(...[handle,enabled,title,weightBadge,btn(collapsed?'▸':'▾',(collapsed?'展开 ':'折叠 ')+b.name,()=>{BlockSearch.close(b);commit(()=>{b.collapsed=!collapsed;},{scope:'block',blockId:b.id});})].filter(Boolean));
 const actions=el('div','block-actions');const up=btn('↑','上移 '+b.name,()=>moveBlock(b.id,-1)),down=btn('↓','下移 '+b.name,()=>moveBlock(b.id,1));up.disabled=scheme().blocks[0]===b;down.disabled=scheme().blocks.at(-1)===b;
 actions.append(btn('编辑','编辑块 '+b.name,()=>editBlock(b)),btn('替换','替换块 '+b.name,()=>{selectedId=b.id;libraryView='templates';$('search').value='';render();toast('左侧找到组合后，点“替换选中”');}),btn('存为组合','保存块 '+b.name,()=>saveBlock(b)),btn('复制','复制块 '+b.name,()=>commit(()=>{const next=Blocks.duplicate(b);scheme().blocks.splice(scheme().blocks.indexOf(b)+1,0,next);selectedId=next.id;})),up,down,btn('移除','移除块 '+b.name,()=>commit(()=>{scheme().blocks=scheme().blocks.filter(x=>x.id!==b.id);})));card.append(head,actions);
 if(b.sourceTemplateId&&state.templates.some(t=>t.id===b.sourceTemplateId))actions.append(btn('更新来源组合','更新来源组合 '+b.name,()=>updateSource(b)));
 if(!collapsed&&b.kind==='prose')card.append(proseCardBody(b));
 const bulk=!collapsed&&b.kind!=='prose'?bulkSelection(b):null;
 if(bulk)card.classList.add('bulk-mode');
 if(!collapsed&&b.kind!=='prose'){const body=el('div','block-body');if(bulk)body.append(bulkBar(b,bulk));for(const side of ['positive','negative']){
   if(!b[side].length)continue;
   const label=el('div','token-side-label',side==='positive'?'正面':'负面');const list=el('div','token-list'+(side==='negative'?' negative':''));
   if(bulk){
    const sideAll=b[side].every(t=>bulk.has(t));
    label.append(btn(sideAll?'取消本栏':'全选本栏',(sideAll?'取消勾选':'全选')+(side==='positive'?'正面':'负面')+'词条 '+b.name,()=>{for(const t of b[side])sideAll?bulk.delete(t):bulk.add(t);renderBlock(b.id);},'bulk-side'));
    b[side].forEach(t=>{
     const picked=bulk.has(t),chip=el('div','token bulk'+(!t.enabled?' off':'')+(picked?' picked':'')),check=el('input');
     check.type='checkbox';check.checked=picked;check.setAttribute('aria-label',`勾选删除 ${t.label||t.text}`);
     const toggle=()=>{picked?bulk.delete(t):bulk.add(t);renderBlock(b.id);};
     check.onchange=toggle;
     chip.title=t.text+' ｜ 单击勾选 / 取消';
     chip.addEventListener('click',e=>{if(e.target===check)return;e.preventDefault();e.stopPropagation();selectBlockQuietly(b.id);toggle();});
     chip.append(check,el('span','edit-token',t.label||t.text));if(t.weight!==1)chip.append(el('span','weight-badge','×'+t.weight));
     list.append(chip);
    });
    body.append(label,list);continue;
   }
   enableTokenSorting(list, b, side);
   b[side].forEach((t,i)=>{const chip=el('div','token'+(!t.enabled?' off':'')),check=el('input');check.type='checkbox';check.checked=t.enabled;check.setAttribute('aria-label',`启用词 ${b.name} ${side} ${i}`);check.onchange=()=>commit(()=>{t.enabled=check.checked;},{scope:'block',blockId:b.id});
     // 单击整个词条：切换启用；双击或长按：打开编辑面板；悬停 -/+ 或 Alt+滚轮：快捷微调权重。
     const edit=btn(t.label||t.text,'编辑词 '+t.text,()=>{},'edit-token');edit.title=t.text+' ｜ 单击切换启用 · 双击或长按编辑 · Alt+滚轮或 -/+ 调权 · 拖动排序';
     chip.dataset.tokenSide = side;
     chip.dataset.tokenIndex = i;
     chip.dataset.tokenKey = norm(t.text);
     edit.draggable = true;
     edit.setAttribute('aria-description', '单击切换启用，双击或长按编辑，回车编辑，Alt加滚轮调权，拖到同栏词条前后可排序，拖到另一标签块可移动');
     let clickTimer=null,pressTimer=null,pressed=false,origin=null;
     const openEditor=()=>{clearTimeout(clickTimer);clickTimer=null;clearTimeout(pressTimer);editToken(b,side,i);};
     const cancelPress=()=>{clearTimeout(pressTimer);pressTimer=null;};
     chip.addEventListener('click',e=>{
       if(e.target.closest('input,.remove-token,.weight-step'))return;
       e.preventDefault();e.stopPropagation();selectBlockQuietly(b.id);
       if(pressed){pressed=false;return;}
       if(e.detail===0||e.detail>=2){openEditor();return;}
       clearTimeout(clickTimer);clickTimer=setTimeout(()=>{clickTimer=null;commit(()=>{t.enabled=!t.enabled;},{scope:'block',blockId:b.id});},240);
     });
     chip.addEventListener('wheel',e=>{
       if(!e.altKey)return;
       e.preventDefault();e.stopPropagation();
       const step=e.shiftKey?0.05:0.1;
       adjustTokenWeight(b,side,i,e.deltaY<0?step:-step);
     },{passive:false});
     chip.addEventListener('pointerdown',e=>{
       if(e.button!==0||e.target.closest('input,.remove-token,.weight-step'))return;
       pressed=false;origin=[e.clientX,e.clientY];cancelPress();
       pressTimer=setTimeout(()=>{pressTimer=null;pressed=true;openEditor();},550);
     });
     chip.addEventListener('pointermove',e=>{if(pressTimer&&origin&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>6)cancelPress();});
     for(const type of ['pointerup','pointerleave','pointercancel','dragstart'])chip.addEventListener(type,cancelPress);
     edit.ondragstart = event => startBlockDrag(event, b, side, t);
     edit.ondragend = endBlockDrag;
     const dec=btn('−','降低权重 '+t.text,e=>{e.stopPropagation();adjustTokenWeight(b,side,i,e.shiftKey?-0.05:-0.1);},'weight-step');
     const inc=btn('+','提高权重 '+t.text,e=>{e.stopPropagation();adjustTokenWeight(b,side,i,e.shiftKey?0.05:0.1);},'weight-step');
     chip.append(check,edit);if(t.weight!==1)chip.append(el('span','weight-badge','×'+t.weight));chip.append(dec,inc,btn('×','移除词 '+t.text,e=>{e.stopPropagation();commit(()=>{b[side].splice(i,1);},{scope:'block',blockId:b.id});},'remove-token'));list.append(chip);
   });if(!b[side].length)list.append(el('span','empty','暂无词条'));body.append(label,list);
  }if(!b.positive.length&&!b.negative.length)body.append(el('p','empty','从左侧加词，或在下面直接输入提示词。'));body.append(blockInput(b));card.append(body);}
 if (b.kind !== 'prose') {
  const translate = btn('翻译词条', '本地英译中 · '+b.name, () => translateBlockLabels(b, translate));
  actions.append(translate);
  const count=b.positive.length+b.negative.length;
  const bulkBtn=btn(bulk?'退出批量删除':'批量删除',(bulk?'退出批量删除 ':'批量删除词条 ')+b.name,()=>setBulkMode(b,!bulk),bulk?'active':'');
  bulkBtn.disabled=!bulk&&(collapsed||!count);if(!bulk&&collapsed&&count)bulkBtn.title='展开块后可批量删除';
  actions.append(bulkBtn);
 }
 BlockSearch.attach(card,actions,b);
 return card;
}
function renderBlock(id){
 const b=scheme().blocks.find(x=>x.id===id);
 const existing=document.querySelector('#blocks .block[data-block-id="'+CSS.escape(id)+'"]');
 if(!b||!existing)return false;
 existing.replaceWith(buildBlockCard(b));
 renderTokenTip();
 return true;
}
function renderBlocks(){
 renderTokenTip();
 const frag=document.createDocumentFragment();
 for(const b of scheme().blocks)frag.append(buildBlockCard(b));
 if(!scheme().blocks.length)frag.append(el('div','empty','新建一个块，或从左侧组合库加入内容。'));
 $('blocks').replaceChildren(frag);
}
function locateSource(blockId,tokenKey){
 const b=scheme().blocks.find(x=>x.id===blockId);if(!b)return;
 selectedId=b.id;
 if(b.collapsed){b.collapsed=false;render();}else{selectBlockQuietly(b.id);}
 const card=document.querySelector('#blocks .block[data-block-id="'+CSS.escape(blockId)+'"]');
 if(!card)return;
 card.scrollIntoView({behavior:'smooth',block:'center'});
 card.classList.remove('locate-flash');void card.offsetWidth;card.classList.add('locate-flash');
 setTimeout(()=>card.classList.remove('locate-flash'),1400);
 if(tokenKey&&!tokenKey.startsWith('prose:')&&!tokenKey.startsWith('character:')){
  for(const chip of card.querySelectorAll('.token')){
   if(chip.dataset.tokenKey===tokenKey){
    chip.classList.remove('locate-flash');void chip.offsetWidth;chip.classList.add('locate-flash');
    setTimeout(()=>chip.classList.remove('locate-flash'),1400);
   }
  }
 }
}
function renderOutput(){
 const out=Blocks.assemble(scheme(),state.format);for(const side of ['positive','negative']){$(side+'Output').value=out[side];$(side+'Count').textContent=out.counts[side]+' 标签'+(out.paragraphs[side]?' / '+out.paragraphs[side]+' 段':'');}
 $('formatNote').textContent={comfy:'输出 (tag:权重)。整块倍率 × 词条权重；是否生效取决于编码节点。',nai:'输出 权重::tag::。支持负权重；实际解释取决于所用模型。',plain:'只输出标签，不包含权重语法。'}[state.format];
 $('warnings').replaceChildren(...out.errors.map(w=>el('div','warning error',w)),...out.warnings.map(w=>el('div','warning',w)));$('copyPositive').disabled=$('copyNegative').disabled=out.errors.length>0;
 $('sourceList').replaceChildren(...['positive','negative'].flatMap(side=>out.sources[side].map(t=>{
  const text=`${side==='positive'?'正':'负'} · ${t.text}${t.kind==='prose'?'':' ×'+t.weight} ← ${t.blocks.join('、')}`;
  const targetId=t.blockIds?.[0];
  if(!targetId)return el('p','',text);
  const item=btn(text,'定位到 '+t.blocks[0],()=>locateSource(targetId,t.key),'source-item');
  return item;
 })));
 const p=scheme().parameters||{},m=scheme().models||{},parts=[];
 if(p.width&&p.height)parts.push(`${p.width} × ${p.height}`);if(p.steps!=null)parts.push(p.steps+' 步');if(p.cfg!=null)parts.push('CFG '+p.cfg);if(p.sampler_name)parts.push(p.sampler_name);if(p.scheduler)parts.push(p.scheduler);if(p.denoise!=null)parts.push('denoise '+p.denoise);
 const seeds=Blocks.schemeSeeds(p);
 $('parameters').replaceChildren(...(parts.length||!seeds.length?[el('p','',parts.join(' / ')||'未设置，可在这里记录配方参数。')]:[]),...Object.entries(m).filter(([,v])=>v).map(([k,v])=>el('p','',`${{unet_name:'模型',clip_name:'编码器',vae_name:'VAE',ckpt_name:'基础模型',clip_layer:'CLIP 输出层',sampling_mode:'采样模式',zsnr:'零终端信噪比',lora_name:'LoRA',strength_model:'LoRA 模型强度',strength_clip:'LoRA 文本编码器强度'}[k]||k}：${v}`)));
 for (const seed of seeds) {
  const row = el('div', 'seed-row');
  row.append(el('span', '', '种子 ' + seed), btn('复制', '复制种子 ' + seed, () => copyPlainText(String(seed))));
  $('parameters').append(row);
 }
 if(scheme().notes)$('parameters').append(el('p','',scheme().notes));
}
function editToken(b,side,i){const t=b[side][i];let text,label,weight;modal('编辑词条',body=>{text=field(body,'英文提示词',t.text);label=field(body,'显示名称',t.label);
 const translate = btn('英文 → 中文（本地）','翻译词条显示名称',async () => {
  const original=text.value.trim(), previous=label.value;
  if (!original) { $('modalError').textContent='请先填写英文提示词。'; return; }
  translate.disabled=true;
  try {
   const [name]=await chineseTagLabels([original]);
   if ($('modal').open && label.isConnected && text.value.trim()===original && label.value===previous) {
    label.value=name; label.dispatchEvent(new Event('input')); $('modalError').textContent='';
   }
  } catch(error) { if(label.isConnected) $('modalError').textContent=error.message; }
  finally { translate.disabled=false; }
 });
 body.append(translate);weight=field(body,'词条权重',t.weight);weight.type='number';weight.step='0.01';weight.min='-20';weight.max='20';BlockSearch.editor(b,[text,label]);},()=>{const w=Number(weight.value);if(!text.value.trim()||weight.value===''||!Number.isFinite(w)||Math.abs(w)>20)throw Error('请填写提示词，权重范围为 -20～20');commit(()=>{b[side][i]={...t,text:text.value.trim(),label:label.value.trim()||text.value.trim(),weight:Number(w.toFixed(2))};},{scope:'block',blockId:b.id});});}
function editBlock(b){if(b.kind==='prose'){editProse(b);return;}let name,role;modal('编辑内容块',body=>{name=field(body,'名称',b.name);role=selectField(body,'类型',Blocks.roles.map(r=>[r,r]),b.role);body.append(el('p','','块内标签可直接点击编辑。需要增加更多词时，选中本块后从词库添加或粘贴。'));if(b.recipe){const info=field(body,'来源配方',b.recipe,'textarea');info.readOnly=true;}},()=>{if(!name.value.trim())throw Error('请填写名称');commit(()=>{b.name=name.value.trim();b.role=role.value;});});}
function saveBlock(b){nameDialog('保存组合块',b.name,name=>commit(()=>{state.templates.push({id:Blocks.id(),name,role:b.role,positive:copy(b.positive),negative:copy(b.negative),weight:b.weight,recipe:b.recipe||'',...Blocks.languageFields(b),characters:charactersForBlock(b)});}));}
function updateSource(b){const t=state.templates.find(t=>t.id===b.sourceTemplateId);if(!t)return;modal('更新来源组合',body=>body.append(el('p','',`用当前块的词条、权重与启停状态更新组合库里的“${t.name}”。其他方案中已有的副本保持不变，之后加入会使用更新后的内容。`)),()=>commit(()=>{Object.assign(t,{role:b.role,positive:copy(b.positive),negative:copy(b.negative),weight:b.weight,...Blocks.languageFields(b),characters:charactersForBlock(b)});}),'更新组合');}
function promptDialog(title,initial,onSave){
 let name,role,pos,neg,syntax,preview,parsed;
 const update=()=>{try{parsed={positive:parsePrompt(pos.value,syntax.value),negative:parsePrompt(neg.value,syntax.value)};preview.textContent=`正面 ${parsed.positive.length} 词 · 负面 ${parsed.negative.length} 词\n`+[...parsed.positive,...parsed.negative].slice(0,16).map(t=>`${t.text}${t.weight===1?'':' ×'+t.weight}`).join(' / ');$('modalError').textContent='';$('modalConfirm').disabled=false;}catch(e){parsed=null;$('modalError').textContent=e.message;$('modalConfirm').disabled=true;}};
 modal(title,body=>{if(initial.name!==undefined){name=field(body,'名称',initial.name);role=selectField(body,'类型',Blocks.roles.map(r=>[r,r]),initial.role||'自由补充');}
  syntax=selectField(body,'输入语法',[['auto','自动识别'],['sd','SD / ComfyUI'],['nai','NovelAI']], 'auto');
  pos=field(body,'正面提示词',initial.positive||'','textarea');neg=field(body,'负面提示词',initial.negative||'','textarea');preview=el('div','preview');body.append(preview,el('p','','未收录词照常保留。识别逗号、换行、SD 与 NAI 权重。'));for(const input of [pos,neg,syntax])input.oninput=update;update();
 },()=>{update();if(!parsed)throw Error('请修正提示词格式');if(name&&!name.value.trim())throw Error('请填写名称');if(!parsed.positive.length&&!parsed.negative.length)throw Error('至少填写一个提示词');onSave({...parsed,name:name?.value.trim(),role:role?.value});});
}
function editTemplate(t){if(t.kind==='prose'){editProse(t,true);return;}
 // Keep disabled flags and exact text by editing identity here; content editing opens a local working copy.
 let name,role,recipe;modal('编辑组合资料',body=>{name=field(body,'名称',t.name);role=selectField(body,'类型',Blocks.roles.map(r=>[r,r]),t.role);recipe=field(body,'说明 / 配方',t.recipe||'','textarea');body.append(el('p','','这里只修改组合库资料，已有方案副本保持不变。修改词条请加入方案、编辑后保存为新组合。'));},()=>{if(!name.value.trim())throw Error('请填写名称');commit(()=>{t.name=name.value.trim();t.role=role.value;t.recipe=recipe.value;});});
}
function pasteIntoBlock(){const b=selected();if(!b){toast('请先选择内容块');return;}if(b.kind==='prose'){editProse(b);return;}promptDialog('粘贴到「'+b.name+'」',{},p=>commit(()=>{for(const side of ['positive','negative'])b[side].push(...p[side]);}));}
function editParams(){
 const initial=copy(scheme()),fields={},modelFields={};let notes,seedInput;
 const config=[['width','宽度'],['height','高度'],['steps','步数'],['cfg','CFG'],['denoise','重绘幅度'],['sampler_name','采样器'],['scheduler','调度器']];
 modal('配方参数',body=>{for(let i=0;i<config.length;i+=2){const row=el('div','form-row');for(const [key,label] of config.slice(i,i+2)){const input=field(row,label,initial.parameters?.[key]??'');fields[key]=input;}body.append(row);}
  seedInput=field(body,'种子（每行一个）',Blocks.schemeSeeds(initial.parameters || {}).join('\n'),'textarea');
  seedInput.rows=3;
  for(const [key,label] of [['unet_name','模型'],['clip_name','编码器'],['vae_name','VAE']])modelFields[key]=field(body,label,initial.models?.[key]||'');notes=field(body,'方案备注',initial.notes||'','textarea');body.append(el('p','','参数随方案保存，导出时包含；不会自动提交或修改 ComfyUI。'));},()=>{
  const p={...initial.parameters};for(const [key,input] of Object.entries(fields)){const value=input.value.trim();if(!value){delete p[key];continue;}if(['sampler_name','scheduler'].includes(key)){p[key]=value;continue;}const n=Number(value);if(!Number.isFinite(n)||n<0)throw Error('参数需要填写有效的非负数字');if(['width','height','steps'].includes(key)&&!Number.isSafeInteger(n))throw Error('宽高和步数需要填写安全范围内的整数');if(['width','height','steps'].includes(key)&&n===0)throw Error('宽高和步数需大于零');if(key==='denoise'&&n>1)throw Error('重绘幅度应在 0～1 之间');p[key]=n;}
  const seeds = seedInput.value.split(/\s+/).filter(Boolean).map(text => {
   Blocks.seedValue(text);
   const value = Number(text);
   return Number.isSafeInteger(value) ? value : text;
  });
  if (seeds.length) p.seed = seeds[0];
  else delete p.seed;
  if (seeds.length > 1) p.extra_seeds = seeds.slice(1);
  else delete p.extra_seeds;
  commit(()=>{scheme().parameters=p;scheme().models={...initial.models,...Object.fromEntries(Object.entries(modelFields).map(([k,v])=>[k,v.value.trim()]))};scheme().notes=notes.value;});
 });
}
async function copyOutput(side){try{const assembled=Blocks.assemble(scheme(),state.format);if(assembled.errors.length)throw Error(assembled.errors[0]);const text=assembled[side];if(native)await window.pywebview.api.copy(text);else await navigator.clipboard.writeText(text);toast('已复制'+(side==='positive'?'正面':'负面')+'提示词');}catch(e){toast('复制失败：'+e.message);}}
async function exportData(data,name){try{if(native){if(await window.pywebview.api.export_file(data))toast('已导出');}else{const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch(e){toast('导出失败：'+e.message);}}
function importData(data){
 const incoming=data?.version===1?Blocks.importLegacy(data):Blocks.validate(data);let mode;
 modal('导入工作区',body=>{body.append(el('p','',`包含 ${incoming.schemes.length} 个方案、${incoming.templates.length} 个组合。`));mode=selectField(body,'导入方式',[['merge','合并到当前工作区（推荐）'],['replace','替换当前工作区，可撤销']], 'merge');},()=>commit(()=>{
  if(mode.value==='replace'){state=incoming;return;}
  const templateIds=new Map();for(const t of incoming.templates){const next=copy(t);next.id=Blocks.id();templateIds.set(t.id,next.id);state.templates.push(next);}
  for(const p of incoming.schemes){const next=copy(p);next.id=Blocks.id();if(state.schemes.some(x=>x.name===next.name))next.name+=' · 导入';const blockIds=new Map();for(const b of next.blocks){const nextId=Blocks.id();blockIds.set(b.id,nextId);b.id=nextId;if(b.sourceTemplateId)b.sourceTemplateId=templateIds.get(b.sourceTemplateId)||b.sourceTemplateId;}for(const c of next.characters||[]){if(c.blockId){const mapped=blockIds.get(c.blockId);if(mapped)c.blockId=mapped;else delete c.blockId;}}state.schemes.push(next);state.activeSchemeId=next.id;}
  state.favorites=[...new Set([...state.favorites,...incoming.favorites])];
  const existing=new Set(state.customWords.map(word=>norm(word.text)));
  state.customWords=state.customWords.concat(incoming.customWords.filter(word=>!existing.has(norm(word.text))));
 }), '导入');
}
function bind(){
 bindLanguage();
 $('addLibraryWord').onclick=addLibraryWord;
 $('agentTemplateImport').onclick=openAgentImport;
 $('themeSelect').onchange=()=>commit(()=>{state.theme=$('themeSelect').value;});
 $('blocks').ondragover=e=>{if(!blockDrag)return;const rect=$('blocks').getBoundingClientRect();if(e.clientY<rect.top+45)$('blocks').scrollTop-=25;else if(e.clientY>rect.bottom-45)$('blocks').scrollTop+=25;};
 $('modalForm').onsubmit=e=>{if(e.submitter?.value!=='ok')return;e.preventDefault();try{if(modalAction?.()===false)return;$('modal').close();}catch(error){$('modalError').textContent=error.message;}};
 $('schemeSelect').onchange=()=>{const targetId=$('schemeSelect').value;$('schemeSelect').value=state.activeSchemeId;if(targetId===state.activeSchemeId)return;guardUnsavedScheme(()=>commit(()=>{state.activeSchemeId=targetId;}));};
 $('saveScheme').onclick=()=>{if(isSchemeDirty())openSaveSchemeDialog();else toast('当前方案已是最新已保存状态');};
 $('revertScheme').onclick=()=>{if(!isSchemeDirty())return;commit(()=>{restoreSavedScheme();});toast('已还原为上次保存的原方案');};
 $('newScheme').onclick=()=>guardUnsavedScheme(()=>nameDialog('新建方案','新方案',name=>commit(()=>{const p=Blocks.scheme(name);state.schemes.push(p);state.activeSchemeId=p.id;})));
 $('renameScheme').onclick=()=>nameDialog('重命名方案',scheme().name,name=>{const id=state.activeSchemeId,wasClean=!isSchemeDirty(id);commit(()=>{scheme().name=name;if(wasClean&&savedSchemes.has(id))savedSchemes.get(id).name=name;});});
 $('duplicateScheme').onclick=()=>nameDialog('另存为方案 · 保留完整分块',scheme().name+' · 副本',name=>{const oldId=state.activeSchemeId;commit(()=>{const p=WorkspaceTools.cloneScheme(scheme(),name);if(isSchemeDirty(oldId))restoreSavedScheme(oldId);state.schemes.push(p);state.activeSchemeId=p.id;});toast('已另存为新方案，原方案保持不变');});
 $('deleteScheme').onclick=()=>modal('删除方案',body=>body.append(el('p','',`删除“${scheme().name}”？可通过撤销恢复。`)),()=>commit(()=>{if(state.schemes.length<=1)throw Error('至少保留一个方案');state.schemes=state.schemes.filter(p=>p.id!==state.activeSchemeId);state.activeSchemeId=state.schemes[0].id;}),'删除');
 $('addBlock').onclick=()=>{let name,role;modal('新建内容块',body=>{name=field(body,'名称','自由补充');role=selectField(body,'类型',Blocks.roles.map(r=>[r,r]),'自由补充');role.onchange=()=>{name.value=role.value;};},()=>{if(!name.value.trim())throw Error('请填写名称');commit(()=>{const b=Blocks.block(name.value.trim(),role.value);scheme().blocks.push(b);selectedId=b.id;});});};
 $('paste').onclick=pasteIntoBlock;
 $('foldAll').onclick=()=>commit(()=>{const fold=scheme().blocks.some(b=>!b.collapsed||BlockSearch.isOpen(b));for(const b of scheme().blocks){if(fold)BlockSearch.close(b);b.collapsed=fold;}});
 $('saveSchemeTemplate').onclick=()=>{if(scheme().blocks.some(b=>b.kind==='prose')){saveMixedTemplate();return;}saveTagScheme();};
 const saveTagScheme=()=>nameDialog('整套存为组合',scheme().name,name=>{const positive=[],negative=[];for(const b of scheme().blocks.filter(b=>b.enabled))for(const side of ['positive','negative'])for(const t of b[side]){if(t.enabled)(side==='positive'?positive:negative).push({...copy(t),weight:Number((t.weight*b.weight).toFixed(6))});}if([...positive,...negative].some(t=>Math.abs(t.weight)>20))throw Error('合并后存在超过 ±20 的词权重，请降低整块倍率，或直接导出当前配方保存完整结构');commit(()=>{state.templates.push({id:Blocks.id(),name,role:'完整组合',positive,negative,parameters:copy(scheme().parameters),models:copy(scheme().models)});});});
 $('importTemplate').onclick=()=>promptDialog('导入组合块',{name:'新组合',role:'自由补充'},p=>commit(()=>{state.templates.push({id:Blocks.id(),...p});}));
 $('libraryTab').onclick=()=>{libraryView='words';renderLibrary();};$('templateTab').onclick=()=>{libraryView='templates';renderLibrary();};
 $('templatePurpose').onchange=$('templateIP').onchange=()=>{ $('templateVersion').value=''; renderLibrary(); };
 $('templateVersion').onchange=()=>renderLibrary();
 $('bundleTab').onclick=()=>{libraryView='bundles';shown=100;renderLibrary();};$('bundleSource').onchange=()=>{shown=100;renderLibrary();};
 $('search').oninput=()=>{shown=100;renderLibrary();};$('clearSearch').onclick=()=>{$('search').value='';renderLibrary();};
 $('category').onchange=()=>{shown=100;setGroups();renderLibrary();};$('group').onchange=()=>{shown=100;renderLibrary();};$('more').onclick=()=>{shown+=100;renderLibrary();};
 $('favoriteOnly').onclick=()=>{favoritesOnly=!favoritesOnly;renderLibrary();};
 for(const side of ['positive','negative'])$(side+'Target').onclick=()=>{targetSide=side;render();};
 $('undo').onclick=undo;$('redo').onclick=redo;$('format').onchange=()=>commit(()=>{state.format=$('format').value;});
 $('copyPositive').onclick=()=>copyOutput('positive');$('copyNegative').onclick=()=>copyOutput('negative');$('editParams').onclick=editParams;
 $('backup').onclick=()=>exportData(state,'提示词积木工作区.json');
 $('exportScheme').onclick=()=>exportData({...copy(state),schemes:[copy(scheme())]},scheme().name+'.json');
 $('restore').onclick=async()=>{try{if(native){const data=await window.pywebview.api.import_file();if(data)importData(data);}else{const input=el('input');input.type='file';input.accept='.json';input.onchange=async()=>{if(input.files[0])try{importData(JSON.parse(await input.files[0].text()));}catch(e){toast(e.message);}};input.click();}}catch(e){toast(e.message);}};
 $('help').onclick=()=>modal('使用说明',body=>{for(const text of ['① 先选中间的内容块，再从左侧点 ＋ 加词，再点 ✓ 取消。负面词库词条自动进入该块负面栏。','② 每块可以折叠、启停、整块调权重、复制和排序。点击词条可编辑，拖到同栏词条前后可排序，拖到另一个标签块可移动，正负面归属和词条权重会保留。','③ 左侧“组合块”可整体加入，或替换选中块。加入的是副本，编辑不会改变公共组合或其他方案。','④ 在顶部保存多个方案。切换会保留当前内容；复制方案适合对比不同角色、场景或画师串。','⑤ 相同文本与权重会去重，但保留来源；不同权重和正负冲突会提示，不自动覆盖。','⑥ 整块倍率与词条权重相乘。词块只是组织提示词，不代表区域控制或人物绑定。','⑦ 模型、种子等参数在右侧记录。导出当前配方保留块结构；整套存为组合会合并为一个块。','⑧ 支持导入旧版或新版备份，默认合并。旧版程序与数据完全独立。','⑨ 点“角色定义”给 A、B 配置完整姓名、固定身份标签与外貌，再添加“自然语言”块。中文描述可插入 {{A}}、{{B}}；翻译后自动展开成英文姓名。看书或牵手示例按钮会新建独立方案。','⑩ 中文原文和英文分别保存。改过中文、缺少英文或漏掉角色代号会提示，更新英文后可复制。翻译设置支持本地离线模型和自备接口，也可复制翻译请求给助手。黄色指代提醒不会阻止复制；请核对后使用。','快捷键：Ctrl+K 搜索；Ctrl+Z 撤销；Ctrl+Shift+Z 重做。','词库来源：Physton/sd-webui-prompt-all-in-one（MIT）。分块交互参考 Infinite Canvas；本程序为本地定制版。'])body.append(el('p','',text));},()=>{},'知道了');
 document.addEventListener('keydown',e=>{if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();if(!$('modal').open){if(isSchemeDirty())openSaveSchemeDialog();else toast('当前方案已是最新已保存状态');}}if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();$('search').focus();$('search').select();}if(e.ctrlKey&&e.key.toLowerCase()==='z'&&!$('modal').open&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){e.preventDefault();e.shiftKey?redo():undo();}if(e.key==='Escape'&&bulkPick.size&&!$('modal').open&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){const ids=[...bulkPick.keys()];bulkPick.clear();ids.forEach(renderBlock);}});
 window.addEventListener('beforeunload',e=>{if(isSchemeDirty()){e.preventDefault();e.returnValue='';}});
}
async function boot(){try{
 if(!window.pywebview?.api)await new Promise(r=>{const t=setTimeout(r,1000);window.addEventListener('pywebviewready',()=>{clearTimeout(t);r();},{once:true});});
 native=!!window.pywebview?.api;const loaded=native?await window.pywebview.api.load():{library:await(await fetch('library.json')).json(),bundles:await(await fetch('bundles.json')).json(),state:JSON.parse(localStorage.getItem('prompt-blocks-workspace-v2')||'null')||await(await fetch('starter-workspace.json')).json()};
 bundleLibrary=loaded.bundles||[];for(const source of new Set(bundleLibrary.map(r=>r.source)))$('bundleSource').append(new Option(source,source));
 builtinLibrary=loaded.library;
 state=Blocks.validate(loaded.state);syncLibrary();Blocks.installCharacterTemplates(state);const builtinIds=loaded.builtinTemplateIds||(await(await fetch('starter-workspace.json')).json()).templates.map(t=>t.id);const recovered=WorkspaceTools.recoverSavedSchemes(state,builtinIds);Blocks.validate(state);syncSavedSchemes(true);
 bind();render();window.appReady=true;save();if(recovered)toast('已将 '+recovered+' 份已存组合恢复为方案，原组合保留');
 }catch(e){$('saveStatus').textContent='载入失败';$('blocks').replaceChildren(el('div','empty',e.message+'。原文件未改动。'));console.error(e);}}
boot();

$('releaseBlocks').onclick=async()=>{
 const button=$('releaseBlocks');
 button.disabled=true;
 try {
  const response=await fetch('starter-workspace.json');
  if(!response.ok)throw Error('无法读取随附积木库');
  const catalog=await response.json();
  const ids=new Set(state.templates.map(t=>t.id));
  const signature=t=>JSON.stringify([t.role,t.name]);
  const names=new Set(state.templates.map(signature));
  const missing=catalog.templates.filter(t=>!ids.has(t.id)&&!names.has(signature(t)));
  if(missing.length)commit(()=>state.templates.push(...missing));
  toast(missing.length?'已补入 '+missing.length+' 个组合块':'当前工作区已包含全部新版积木');
 } catch(error){toast('读取新版积木失败，重新打开程序后再试。');}
 finally{button.disabled=false;}
};
