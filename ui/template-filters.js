'use strict';

const TemplateFilters = (() => {
  const purposes = ['角色', '角色外观', '动作与姿势', '表情与视线', '镜头与构图', '服装', '场景', '光照', '画风', '公共基础', '负面约束', '完整组合', '自由补充'];
  const common = '通用 / 未指定 IP';
  const collation = new Intl.Collator('zh-CN', {numeric:true});
  const starRailNames = new Set(['崩坏·星穹铁道', '崩坏：星穹铁道', '崩坏:星穹铁道', '崩坏星穹铁道', '星铁']);
  const ipTags = new Map();
  const characterIPs = new Map();
  const subgroups = typeof CharacterAtlas !== 'undefined' && CharacterAtlas.subgroups ? CharacterAtlas.subgroups : new Map();
  for (const preset of Blocks.characterPresets) {
    const band = ['Ave Mujica', 'MyGO!!!!!'].includes(preset.group);
    const ip = band ? 'BanG Dream!' : preset.group;
    characterIPs.set(preset.label, ip);
    const tags = preset.identityTags.split(', ');
    const series = tags[1] || tags[0];
    for (const alias of [series, ip, preset.group]) ipTags.set(alias.toLowerCase(), ip);
  }
  ipTags.set('崩坏星穹铁道', '崩坏·星穹铁道');
  ipTags.set('丘丘人', '原神');
  ipTags.set('hilichurl', '原神');

  function catalogIP(value) {
    if (value === '无') return common;
    return starRailNames.has(value) ? '崩坏·星穹铁道' : value;
  }

  function compareIP(a,b) {
    if (a === b) return 0;
    if (a === common) return -1;
    if (b === common) return 1;
    return collation.compare(a,b);
  }

  function inferPurpose(t) {
    if (t.role === '完整组合') return t.role;
    if (characterIPs.has(t.name)) return '角色';
    if (/特写|近景|中景|远景|俯视|仰视|平视|镜头|构图|景别/.test(t.name)) return '镜头与构图';
    if (/表情|神色|微笑|害羞|目光|视线/.test(t.name)) return '表情与视线';
    if (/画风|画师|水彩|插画/.test(t.name) || t.role === '画师串') return '画风';
    if (t.role !== '自由补充') return t.role;
    if (/浴室|室内|街景|庭院/.test(t.name)) return '场景';
    if (/动作|姿势|坐姿|站姿|牵手|拥抱|奔跑|倒吊|缚|抓|踩|舔|亲|插入|后入|女上位|口交|榨乳|遛狗/.test(t.name)) return '动作与姿势';
    return '自由补充';
  }

  function classify(t) {
    const purpose = t.catalogPurpose || inferPurpose(t);
    if (t.catalogIP) return {purpose, ips:[catalogIP(t.catalogIP)]};
    const ips = new Set();
    const known = characterIPs.get(t.name);
    if (known && purpose==='角色') return {purpose,ips:[known]};
    if (known) {
      ips.add(known);
      for (const ip of CharacterEditions.groups(known, t.name)) ips.add(ip);
    }
    const text = [t.name, ...t.positive.map(v => v.text), t.positiveText, t.positiveSource,
      ...(t.characters || []).map(c => c.identityTags)].join(' ').toLowerCase().replaceAll('_', ' ');
    for (const [alias, ip] of ipTags) {
      if (text.includes(alias)) ips.add(ip);
    }
    return {purpose, ips:ips.size ? [...ips] : [common]};
  }

  function options(id, label, values) {
    const select = $(id), previous = select.value;
    const items = ['', ...values];
    if (items.length === select.options.length && items.every((v,i) => select.options[i].value === v)) {
      select.options[0].textContent=label;
      return;
    }
    select.replaceChildren(...items.map(v => new Option(v || label, v)));
    select.value = items.includes(previous) ? previous : '';
  }

  function list(templates, query) {
    const rows = templates.map(t => ({t, ...classify(t)}));
    const availablePurposes = [...new Set(rows.map(r => r.purpose))];
    options('templatePurpose', '全部用途', availablePurposes.sort((a,b) => purposes.indexOf(a)-purposes.indexOf(b)));
    const purpose = $('templatePurpose').value;
    const relevant = rows.filter(r => !purpose || r.purpose === purpose);
    options('templateIP', '全部 IP 出处', [...new Set(relevant.flatMap(r => r.ips))].sort(compareIP));
    const ip = $('templateIP').value;
    const hasBands = subgroups.has(ip);
    const editionRows = relevant.filter(r => !ip || r.ips.includes(ip)).map(r => {
      const groups = r.purpose==='角色' && ip ? groupNames(ip,r.t.name) : [];
      const character = r.purpose === '角色' ? r.t.catalogCharacter || r.t.name : '';
      return {...r,groups,character};
    });
    const skipVersions = (!purpose || purpose==='角色') ? CharacterEditions.skipped.filter(r=>r.ip===ip).flatMap(r=>groupNames(ip,r.name)) : [];
    const versions = [...new Set([...editionRows.flatMap(r=>r.groups), ...skipVersions])].sort(CharacterEditions.compare);
    options('templateVersion', hasBands ? '全部乐队与关联' : '全部版本', versions);
    $('templateVersion').setAttribute('aria-label',hasBands ? '按乐队或关联筛选' : '按角色版本筛选');
    $('templateVersion').hidden = !versions.length;
    const version = $('templateVersion').value;
    for (const row of editionRows) {
      row.section = !ip ? row.ips[0] : !purpose ? row.purpose : '';
    }
    editionRows.sort((a,b) => {
      const byIP = ip ? 0 : compareIP(a.ips[0], b.ips[0]);
      const byPurpose = purposes.indexOf(a.purpose) - purposes.indexOf(b.purpose);
      if (byIP || byPurpose) return byIP || byPurpose;
      if (!a.character) return collation.compare(a.t.name, b.t.name);
      const byCharacter = collation.compare(a.character, b.character);
      return byCharacter || collation.compare(a.t.models?.lora_name || '', b.t.models?.lora_name || '');
    });
    return editionRows.filter(r => (!version || r.groups.includes(version)) && (!query || norm([
      r.t.name, r.character, r.t.models?.lora_name, ...(typeof CharacterAtlas !== 'undefined' ? CharacterAtlas.searchAliases?.get(r.t.name) || [] : []), r.purpose, ...r.ips, ...r.groups, r.t.role, r.t.positiveText, r.t.negativeText, r.t.positiveSource,
      r.t.negativeSource, ...r.t.positive.map(v => v.text), ...r.t.negative.map(v => v.text)
    ].join(' ')).includes(query)));
  }

  function groupNames(ip,name) {
    const groups=subgroups.get(ip);
    return groups ? (groups[name]||[]) : [CharacterEditions.version(ip,name)].filter(Boolean);
  }

  function edit(t) {
    let purpose, ip, character;
    modal('组合分类 · ' + t.name, body => {
      const inferred = classify({...t, catalogIP:'', catalogPurpose:''});
      purpose = selectField(body, '组合用途', [['', '自动 · ' + inferred.purpose], ...purposes.map(v => [v,v])], t.catalogPurpose || '');
      ip = field(body, 'IP 出处', t.catalogIP || '');
      ip.placeholder = inferred.ips.join(' / ');
      character = field(body, '归组角色名', t.catalogCharacter || '');
      character.placeholder = t.name;
      const showCharacter = () => { character.parentElement.hidden = (purpose.value || inferred.purpose) !== '角色'; };
      purpose.addEventListener('change', showCharacter);
      showCharacter();
    }, () => commit(() => {
      t.catalogPurpose = purpose.value;
      t.catalogIP = catalogIP(ip.value.trim());
      if (!character.parentElement.hidden && character.value.trim()) t.catalogCharacter = character.value.trim();
      else delete t.catalogCharacter;
    }));
  }
  return {list, edit, groupNames};
})();
