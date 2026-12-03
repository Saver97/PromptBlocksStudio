'use strict';

const CharacterAtlas = (() => {
  const series = {'崩坏·星穹铁道':'honkai: star rail','绝区零':'zenless zone zero'};
  const catalogFor = new Map();
  const subgroups = new Map();
  const catalogs = [
    typeof PopularPortraitAtlas !== 'undefined' && PopularPortraitAtlas,
    typeof HosekiPortraitAtlas !== 'undefined' && HosekiPortraitAtlas,
    typeof ReviewedLoraAtlas !== 'undefined' && ReviewedLoraAtlas,
    typeof FatePortraitAtlas !== 'undefined' && FatePortraitAtlas,
  ];
  for (const catalog of catalogs.filter(Boolean)) {
    for (const row of catalog.rows) catalogFor.set(row,catalog);
    for (const [ip,groups] of Object.entries(catalog.subgroups||{})) subgroups.set(ip,groups);
  }
  // Later reviews use the original character key, so an old failed attempt can be superseded.
  const byKey = new Map([...PortraitAtlasRows,...catalogFor.keys()].map(row=>[row.key,row]));
  const rows = [...byKey.values()];
  const searchAliases = new Map(rows.filter(row=>row.aliases).map(row=>[row.label,row.aliases]));
  const previousDefaults = new Map();
  const tokens = pairs => pairs.map(([text,label,weight=1])=>({text,label,weight,enabled:true}));
  const template = (label,positive,negative=[]) => ({
    name:label, role:'角色', weight:1, positive:tokens(positive), negative:tokens(negative),
  });

  function reviewedTemplate(row) {
    const result=template(row.label,row.positive,row.negative);
    if (row.sample) {
      const s=row.sample;
      const section=(name,role,positive,negative=[])=>({name,role,positive:tokens(positive),negative:tokens(negative)});
      return {...result,catalogIP:row.ip,parameters:{...s.parameters},models:{...s.models},recipe:s.note,
        recipeContext:{before:[section('基础提示词','公共基础',s.framing,s.negative)],
          after:[section('服装细节','服装',s.outfit),section('构图与场景','场景',s.scene)]}};
    }
    if (!row.seeds) return result;
    const catalog=catalogFor.get(row);
    const [seed,...extra_seeds]=row.seeds;
    const framing={name:'全身构图',role:'公共基础',positive:tokens(row.framing || catalog.framing),negative:tokens(catalog.negative)};
    const context={before:[framing],after:[]};
    if (row.outfit) context.after.push({name:'服装细节',role:'服装',positive:tokens(row.outfit),negative:tokens(row.outfitNegative||[])});
    if (row.style) {
      const style={name:'画风',role:'画师串',positive:tokens(row.style),negative:[]};
      (row.styleFirst ? context.before : context.after).push(style);
    }
    return {...result,catalogIP:row.ip,parameters:{...catalog.parameters,seed,extra_seeds},
      models:row.lora ? {...catalog.models,lora_name:row.lora,strength_model:row.strength.toFixed(2)} : {...catalog.models},recipeContext:context,
      recipe:row.lora ? `${row.ip} · ${row.look}。${row.recipeNote} LoRA（仅模型）：${row.lora}，强度 ${row.strength.toFixed(2)}。` : `${row.ip} · ${row.look}。REED 图册已复核 ${row.seeds.length} 个种子。`};
  }

  function editions(versions,skipped) {
    for (const row of rows) {
      (versions[row.ip] ??= {})[row.label]=row.version;
      if (!row.positive) skipped.push({ip:row.ip,version:row.version,name:row.label,note:row.note});
    }
  }

  function register(presets,batches) {
    const oldTemplates=Array.from(batches.values()).flat();
    for (const row of rows) {
      const seriesTag=row.series || series[row.ip];
      const oldName=row.legacy || row.label;
      const oldIndex=presets.findIndex(p=>p.group===row.ip && p.label===oldName);
      if (oldIndex>=0) {
        const old=oldTemplates.find(t=>t.label===oldName && t.entries.some(([text])=>text===seriesTag));
        if (old) previousDefaults.set(row.key,template(oldName,old.entries,old.negative));
        presets.splice(oldIndex,1);
      }
      if (!row.positive) continue;
      const identity=[...new Set([row.positive[0][0],seriesTag])];
      const features=row.positive.filter(([text])=>!identity.includes(text));
      presets.push({label:row.label,name:row.english,group:row.ip,gender:row.gender || 'female',
        identityTags:identity.join(', '), description:features.map(t=>t[0]).join(', '),
        sourceDescription:features.map(t=>t[1]).join('、')});
    }
  }

  function signature(t) {
    const recipeFields=['catalogIP','parameters','models','recipeContext','recipe'];
    const fields=['id','name','role','weight','positive','negative','catalogCharacter',...recipeFields];
    const tokenFields=['text','label','weight','enabled'];
    if (!t || Object.keys(t).some(k=>!fields.includes(k))) return null;
    if ([...t.positive,...t.negative].some(v=>Object.keys(v).some(k=>!tokenFields.includes(k)))) return null;
    const values=tags=>tags.map(v=>[v.text,v.label,v.weight,v.enabled]);
    const parts=[t.name,t.role,t.weight,values(t.positive),values(t.negative)];
    for (const key of recipeFields) if (key in t) parts.push([key,t[key]]);
    return JSON.stringify(parts);
  }

  function install(state,makeId) {
    state.migrations ??= {};
    const history=state.migrations.portraitAtlas ??= {};
    for (const row of rows) {
      const last=history[row.key];
      if (last?.revision===row.revision) continue;
      const next=row.positive ? reviewedTemplate(row) : null;
      const prior=previousDefaults.get(row.key);
      let stock;
      if (last?.id) {
        stock=state.templates.find(t=>t.id===last.id);
        if (!stock || !last.signature || signature(stock)!==last.signature) {
          history[row.key]={...last,revision:row.revision};
          continue;
        }
      } else if (!last && prior) {
        stock=state.templates.find(t=>t.name===prior.name && signature(t)===signature(prior));
      }
      const collision=next && state.templates.some(t=>t!==stock && t.role==='角色' && t.name===next.name);
      if (!next && stock) state.templates.splice(state.templates.indexOf(stock),1);
      if (next && !collision) {
        if (stock) Object.assign(stock,next);
        else {
          stock={id:makeId(),...next};
          state.templates.push(stock);
        }
      }
      history[row.key]=next && stock && !collision
        ? {revision:row.revision,id:stock.id,signature:signature(stock)}
        : {revision:row.revision};
    }
  }
  return {editions,register,install,subgroups,searchAliases};
})();
