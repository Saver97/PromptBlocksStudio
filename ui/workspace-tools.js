'use strict';
const WorkspaceTools=(()=>{
 function schemeFromTemplate(t){
  const p=Blocks.scheme(t.name);
  const context=t.recipeContext || {before:[],after:[]};
  const makeBlock=b=>Blocks.block(b.name,b.role,b.positive,b.negative);
  p.blocks=[...context.before.map(makeBlock),Blocks.fromTemplate(t),...context.after.map(makeBlock)];
  p.parameters=Blocks.copy(t.parameters||{});
  p.models=Blocks.copy(t.models||{});
  p.characters=Blocks.copy(t.characters||[]);
  p.notes=t.recipe||'';
  return p;
 }
 function cloneScheme(source,name){const p=Blocks.copy(source);p.id=Blocks.id();p.name=name;const ids=new Map();for(const b of p.blocks){const next=Blocks.id();ids.set(b.id,next);b.id=next;}for(const c of p.characters||[])if(c.blockId)c.blockId=ids.get(c.blockId)||'';delete p.restoredTemplateId;return p;}
 function recoverSavedSchemes(state,builtins){
  if(state.migrations?.savedSchemes20261117)return 0;
  const initial=new Set(builtins),restored=new Set(state.schemes.map(p=>p.restoredTemplateId));let count=0;
  for(const t of state.templates){
   if(initial.has(t.id)||restored.has(t.id)||t.role!=='完整组合'||(!t.parameters&&!t.models))continue;
   const p=schemeFromTemplate(t);p.restoredTemplateId=t.id;
   const original=p.name;let n=1;while(state.schemes.some(x=>x.name===p.name))p.name=original+' · 已存方案 '+n++;
   state.schemes.push(p);count++;
  }
  state.migrations={...state.migrations,savedSchemes20261117:true};return count;
 }
 return {cloneScheme,recoverSavedSchemes,schemeFromTemplate};
})();
const blockInputDrafts=new Map();
function blockInput(b){
 const key=scheme().id+':'+b.id,draft=blockInputDrafts.get(key)||{text:'',side:targetSide},wrap=el('div','block-quick-input'),input=el('textarea');
 input.rows=2;input.value=draft.text;input.placeholder='输入或粘贴提示词，支持逗号和权重';input.setAttribute('aria-label','直接输入提示词 '+b.name);
 const controls=el('div','block-input-actions'),side=el('select');side.setAttribute('aria-label','输入到正负面 '+b.name);side.append(new Option('正面','positive'),new Option('负面','negative'));side.value=draft.side;
 const remember=()=>{draft.text=input.value;draft.side=side.value;blockInputDrafts.set(key,draft);};
 const add=btn('加入本块','加入输入词 '+b.name,()=>{
  if(!input.value.trim())return;remember();let parsed;
  try{parsed=parsePrompt(input.value);}catch(e){toast(e.message+'；输入内容已保留');return;}
  if(!parsed.length)return;
  const original=draft.text;draft.text='';blockInputDrafts.set(key,draft);
  try{commit(()=>{b[side.value].push(...parsed);selectedId=b.id;},{scope:'block',blockId:b.id});toast('已加入 '+parsed.length+' 个词条，可撤销');setTimeout(()=>document.querySelector('[data-block-id="'+b.id+'"] .block-quick-input textarea')?.focus(),0);}catch(e){draft.text=original;blockInputDrafts.set(key,draft);toast(e.message);}
 });
 add.disabled=!input.value.trim();input.oninput=()=>{remember();add.disabled=!input.value.trim();};side.onchange=remember;
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();add.click();}};
 controls.append(side,add,el('small','muted','Enter 加入 · Shift+Enter 换行'));wrap.append(input,controls);return wrap;
}
