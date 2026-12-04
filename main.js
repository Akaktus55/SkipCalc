const el = id => document.getElementById(id);
const days = ['Niedziela','Poniedziałek','Wtorek','Środa','Czwartek','Piątek','Sobota'];
const now = new Date();
const year = now.getFullYear() - (now.getMonth() < 8 ? 1 : 0);
const key = 'moj-plan-' + year;
let state = JSON.parse(localStorage.getItem(key) || '{"lessons":[],"results":[],"period":"Rok szkolny"}');
function mondayKey(date) {
  const start = new Date(date);
  start.setDate(start.getDate() - (start.getDay()+6)%7);
  return [start.getFullYear(),String(start.getMonth()+1).padStart(2,'0'),String(start.getDate()).padStart(2,'0')].join('-');
}
const normalize = text => text.trim().replace(/\s+/g,' ').toLocaleLowerCase('pl');
const pe = 'Wychowanie fizyczne';
function canonicalSubject(name) {
  return /^(wychowanie fizyczne|wf|w\.f\.)(?:$|[\s[(:–—-])/i.test(normalize(name)) ? pe : name;
}
const subjectKey = name => normalize(canonicalSubject(name).replace(/\s*\[[^\]]+\]\s*$/, ''))
  .normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l');
const element = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
const iso = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const localDate = value => new Date(value+'T12:00:00');
const today = iso(now);
const yesterday = new Date(now);
yesterday.setDate(now.getDate()-1);
let view='today';
function save(next) {
  localStorage.setItem(key,JSON.stringify(next));
  state=next;
}
function canonicalLessons(rows) {
  const peSlots = new Set();
  return rows.flatMap(lesson => {
    const name=canonicalSubject(lesson.name);
    if (name!==pe) return [lesson];
    const slot=lesson.day+' '+lesson.time;
    if (peSlots.has(slot)) return [];
    peSlots.add(slot);
    return [{...lesson,name}];
  });
}
function migratePE() {
  const results=state.results.filter(r=>canonicalSubject(r.subject)!==pe || r.subject===pe);
  for (const result of state.results) {
    if (canonicalSubject(result.subject)===pe && !results.some(r=>r.subject===pe && r.scope===result.scope)) {
      results.push({...result,subject:pe});
    }
  }
  const marks={...state.marks};
  for (const [id,mark] of Object.entries(marks)) {
    if (canonicalSubject(mark.subject)!==pe || mark.subject===pe) continue;
    const [,time]=JSON.parse(id);
    const canonicalId=JSON.stringify([mark.date,time,normalize(pe)]);
    marks[canonicalId] ??= {...mark,subject:pe};
    delete marks[id];
  }
  save({...state,lessons:canonicalLessons(state.lessons),
    weeks:Object.fromEntries(Object.entries(state.weeks || {}).map(([week,rows])=>[week,canonicalLessons(rows)])),
    results,marks,peCanonical:true});
}
if (!state.peCanonical) migratePE();

function baseline(subject,scope) {
  return state.results.filter(r=>subjectKey(r.subject)===subjectKey(subject) && r.scope===scope)
    .sort((a,b)=>(b.cutoff || iso(new Date(b.updated))).localeCompare(a.cutoff || iso(new Date(a.updated))) || b.updated-a.updated)[0];
}
function tally(subject,scope) {
  const base=baseline(subject,scope);
  let present=base?.counts?.[0] || 0, total=base?.counts?.[1] || 0;
  let added=0;
  const cutoff=base?.cutoff || (base?.counts ? iso(new Date(base.updated)) : '');
  const seen = new Set();
  for (const [id,mark] of Object.entries(state.marks || {}).reverse()) {
    if (subjectKey(mark.subject)!==subjectKey(subject) || mark.date<=cutoff) continue;
    const slot = JSON.stringify([mark.date,JSON.parse(id)[1]]);
    if (seen.has(slot)) continue;
    seen.add(slot);
    if (scope!=='Rok szkolny' && (!state.split || scope!==(mark.date<state.split?'I półrocze':'II półrocze'))) continue;
    total++;
    added++;
    if (mark.present) present++;
  }
  return {present,total,added,base,cutoff,rate:base && !base.counts ? base.value : total ? 100*present/total : null};
}
function marksFor(lesson,date) {
  return Object.entries(state.marks || {}).filter(([id,mark])=>
    mark.date===date && subjectKey(mark.subject)===subjectKey(lesson.name) && JSON.parse(id)[1]===lesson.time);
}
const otherSubject = 'Inny przedmiot';
function substitutionForm(original,lesson,date,id,subjects) {
  const panel=element('details','');
  panel.className='substitution';
  panel.append(element('summary',lesson.name===original.name?'Ustaw zastępstwo':'Zmień zastępstwo'));
  const form=document.createElement('form');
  const label=element('label','Przedmiot na zastępstwie');
  const select=document.createElement('select');
  select.required=true;
  const placeholder=new Option('Wybierz przedmiot','');
  placeholder.disabled=true;
  const choices=subjects.filter(name=>subjectKey(name)!==subjectKey(original.name) &&
    subjectKey(name)!==subjectKey(otherSubject));
  choices.push(otherSubject);
  select.append(placeholder,...choices.map(name=>new Option(name,name)));
  select.value=choices.find(name=>subjectKey(name)===subjectKey(lesson.name)) || '';
  label.append(select);
  const submit=element('button','Zapisz zastępstwo');
  submit.className='primary';
  form.append(label,submit);
  function changeSubject(name) {
    const substitutions={...state.substitutions};
    if (subjectKey(name)===subjectKey(original.name)) {
      delete substitutions[id];
      name=original.name;
    } else substitutions[id]=name;
    const marks={...state.marks};
    const formerMarks=marksFor(lesson,date);
    const previousMark=formerMarks.at(-1)?.[1];
    if (previousMark && subjectKey(lesson.name)!==subjectKey(name)) {
      for (const [markId] of formerMarks) delete marks[markId];
      const replacementId=JSON.stringify([date,lesson.time,normalize(name)]);
      marks[replacementId]={...previousMark,subject:name};
    }
    save({...state,substitutions,marks});
    render();
  }
  form.onsubmit=event=>{
    event.preventDefault();
    const name=select.value;
    if (name) changeSubject(name);
  };
  if (lesson.name!==original.name) {
    const reset=element('button','Przywróć lekcję z planu');
    reset.type='button';
    reset.onclick=()=>changeSubject(original.name);
    form.append(' ',reset);
  }
  panel.append(form);
  return panel;
}
function lessonCard(original,date,clock,subjects) {
  const substitutionId=JSON.stringify([date,original.time,subjectKey(original.name)]);
  const replacement=state.substitutions?.[substitutionId];
  const lesson=replacement ? {...original,name:replacement} : original;
  const t=tally(lesson.name,state.period);
  const card=element('article','');
  card.className=t.rate==null?'gray':t.rate>65?'green':t.rate<55?'red':'yellow';
  const heading=element('div','');
  heading.className='lesson-heading';
  const title=element('div','');
  const time=element('small',lesson.time);
  time.className='lesson-time';
  title.append(time,element('strong',lesson.name));
  const rate=element('span',t.rate==null?'Brak danych':t.rate.toLocaleString('pl',{maximumFractionDigits:1})+'%');
  rate.className='rate';heading.append(title,rate);card.append(heading);
  const note=t.base && !t.base.counts?'Poprzedni procent · uzupełnij liczby w stanie początkowym':t.total ? t.present+' / '+t.total+' rozliczonych lekcji'+(t.base?'':' · od pierwszego wpisu'):'Brak rozliczonych lekcji';
  card.append(element('p',note));
  if (replacement) card.append(element('p','Zastępstwo za: '+original.name));
  if (state.period!=='Rok szkolny' && !state.split) card.append(element('p','Ustaw datę II półrocza w stanie początkowym, aby doliczać wpisy dzienne.'));
  const annual=tally(lesson.name,'Rok szkolny');
  if (annual.base?.counts?.[2]!=null) {
    const left=Math.max(0,annual.base.counts[2]-annual.added);
    const skip=Math.min(left,annual.present+left-Math.ceil((annual.total+left)/2));
    card.append(element('p',skip<0?'Prognoza roczna poniżej 50%.':'Do końca roku możesz opuścić '+skip+' z '+left+' przewidywanych lekcji.'));
  }
  const editor=substitutionForm(original,lesson,date,substitutionId,subjects);
  if (date>iso(clock)) {
    card.append(editor);
    return card;
  }
  const key=JSON.stringify([date,lesson.time,normalize(lesson.name)]);
  const matchingMarks=marksFor(lesson,date);
  const mark=matchingMarks.at(-1)?.[1];
  if (!mark && date>annual.cutoff && date>t.cutoff && new Date(date+'T'+lesson.time)<=clock) {
    const reminder=element('p','Frekwencja nieuzupełniona');
    reminder.className='attendance-reminder';
    card.append(reminder);
  }
  for (const [label,present] of [['Byłem',true],['Nie było mnie',false]]) {
    const button=element('button',label);
    const active=mark?.present===present;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
    button.onclick=()=>{
      const marks={...state.marks};
      for (const [id] of matchingMarks) delete marks[id];
      if (!active) marks[key]={date,subject:lesson.name,present};
      save({...state,marks});render();
    };
    card.append(button,' ');
  }
  card.append(editor);
  if (t.base?.cutoff && date<=t.base.cutoff) card.append(element('p','Ta data jest już uwzględniona w stanie początkowym.'));
  return card;
}
function loadBase() {
  const base=baseline(el('subject').value,el('scope').value);
  el('cutoff').value=base?.cutoff || (base?.counts ? iso(new Date(base.updated)) : iso(yesterday));
  for (const [i,id] of ['present','total','left'].entries()) el(id).value=base?.counts?.[i] ?? '';
  el('leftLabel').hidden=el('scope').value!=='Rok szkolny';
}
function render() {
  const selected=localDate(el('selected').value || today);
  const week=mondayKey(selected);
  const plans=state.weeks || {};
  const effectiveWeek=Object.keys(plans).sort().reverse().find(start=>start<=week);
  const lessons=effectiveWeek ? plans[effectiveWeek] : state.lessons;
  const weeklyView=view==='week';
  el('dateNav').hidden=!weeklyView && view!=='today';
  el('prevDate').textContent=weeklyView?'← Poprzedni tydzień':'← Poprzedni dzień';
  el('currentDate').textContent=weeklyView?'Bieżący':'Dzisiaj';
  el('nextDate').textContent=weeklyView?'Następny tydzień →':'Następny dzień →';
  el('weekRange').hidden=view!=='week';
  const sunday=localDate(week);
  sunday.setDate(sunday.getDate()+6);
  const dateOptions={day:'numeric',month:'long',year:'numeric'};
  el('weekRange').textContent=localDate(week).toLocaleDateString('pl',dateOptions)+' – '+sunday.toLocaleDateString('pl',dateOptions);
  el('setup').hidden=view!=='importBtn';
  el('baseline').hidden=view!=='historyBtn';
  el('plan').hidden=!['week','today'].includes(view);
  for (const id of ['today','week','historyBtn','importBtn']) el(id).classList.toggle('active',id===view);
  el('period').value=state.period;
  const subjects=[...state.lessons.map(l=>l.name),...Object.values(plans).flat().map(l=>l.name),
    ...Object.values(state.substitutions || {}),...state.results.map(r=>r.subject)];
  const names=[...new Map(subjects.map(name=>[subjectKey(name),name])).values()].sort((a,b)=>a.localeCompare(b,'pl'));
  if (view==='historyBtn') {
    const previous=el('subject').value;
    el('subject').replaceChildren(...names.map(name=>new Option(name,name)));
    if (names.includes(previous)) el('subject').value=previous;
    el('split').value=state.split || '';
    loadBase();
    if (!names.length) el('msg').textContent='Najpierw zaimportuj tydzień w zakładce Import.';
  }
  const list=el('list');list.replaceChildren();
  const clock=new Date();
  for (const day of view==='week'?[1,2,3,4,5,6,0]:[selected.getDay()]) {
    const date=localDate(week);date.setDate(date.getDate()+(day+6)%7);
    list.append(element('h2',days[day]+' · '+date.toLocaleDateString('pl',{day:'numeric',month:'long'})));
    const rows=lessons.filter(l=>l.day===day).sort((a,b)=>a.time.localeCompare(b.time));
    if (!rows.length) list.append(element('small','Brak zapisanych lekcji.'));
    for (const lesson of rows) list.append(lessonCard(lesson,iso(date),clock,names));
  }
  const unmarked=list.querySelectorAll('.attendance-reminder').length;
  el('attendanceSummary').hidden=!unmarked;
  el('attendanceSummary').textContent=unmarked ? 'Frekwencja do uzupełnienia: '+unmarked : '';
}
el('date').textContent=now.toLocaleDateString('pl',{weekday:'long',day:'numeric',month:'long'});
el('selected').value=today;el('selected').onchange=render;
function moveDate(direction) {
  const selected=localDate(el('selected').value || iso(new Date()));
  const date=view==='week' ? localDate(mondayKey(selected)) : selected;
  date.setDate(date.getDate()+direction*(view==='week'?7:1));
  el('selected').value=iso(date);
  render();
}
el('prevDate').onclick=()=>moveDate(-1);
el('nextDate').onclick=()=>moveDate(1);
el('currentDate').onclick=()=>{el('selected').value=iso(new Date());render()};
el('cutoff').max=today;
for (const id of ['today','week','historyBtn','importBtn']) el(id).onclick=()=>{
  view=id;if(id==='today') el('selected').value=iso(new Date());
  el('msg').textContent='';render();
};
el('period').onchange=()=>{save({...state,period:el('period').value});render()};
el('subject').onchange=loadBase;el('scope').onchange=loadBase;
el('split').onchange=()=>{save({...state,split:el('split').value});render()};
el('baseForm').onsubmit=event=>{
  event.preventDefault();
  const subject=el('subject').value,scope=el('scope').value;
  const present=Number(el('present').value),total=Number(el('total').value);
  if (present>total) {el('msg').textContent='Liczba obecności przekracza liczbę rozliczonych lekcji.';return}
  const left=scope==='Rok szkolny' && el('left').value!==''?Number(el('left').value):null;
  const results=state.results.filter(r=>r.scope!==scope || subjectKey(r.subject)!==subjectKey(subject));
  results.push({subject,scope,cutoff:el('cutoff').value,counts:[present,total,left],updated:Date.now()});
  save({...state,results});
  el('msg').textContent='Zapisano stan · '+subject;
};
const themeButton = el('theme');
const themeKey = 'moj-plan-theme';
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeButton.setAttribute('aria-pressed', String(dark));
  document.querySelector('meta[name="theme-color"]').content = dark ? '#121c18' : '#164f42';
}
applyTheme(localStorage.getItem(themeKey) === 'dark');
themeButton.onclick = () => {
  const dark = themeButton.getAttribute('aria-pressed') !== 'true';
  localStorage.setItem(themeKey, dark ? 'dark' : 'light');
  applyTheme(dark);
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();

fetch('schedule.txt').then(r=>r.text()).then(code=>{
  el('scheduleCode').textContent=code.replace('APP_URL',location.origin+location.pathname);
});
el('copySchedule').onclick=async()=>{
  try {await navigator.clipboard.writeText(el('scheduleCode').textContent);el('msg').textContent='Skopiowano kod planu.'}
  catch {el('msg').textContent='Skopiuj zaznaczony kod ręcznie.'}
};
let incoming;
function previewImport(fragment) {
  el('review').hidden=true;
  el('msg').textContent='';
  if (fragment.startsWith('#blad-planu=')) {
    const report = new URLSearchParams(fragment.slice(1)).get('blad-planu');
    el('review').hidden = true;
    el('msg').textContent = 'Import zatrzymany. ' + report.slice(0,240);
    el('msg').scrollIntoView();
    return;
  }
  if (!fragment.startsWith('#plan=')) return;
  try {
    const rows=JSON.parse(decodeURIComponent(fragment.slice(6)));
    if (!Array.isArray(rows) || rows.length>200 || !rows.every(l=>l && typeof l.name==='string' && l.name.trim() && l.name.length<=160 && Number.isInteger(l.day) && l.day>=0 && l.day<=6 && /^([01]\d|2[0-3]):[0-5]\d$/.test(l.time))) throw Error();
    incoming=canonicalLessons(rows);
    el('monday').value=mondayKey(new Date());
    el('items').textContent=incoming.map(l=>days[l.day]+' '+l.time+' · '+l.name).join('\n') || 'Pusty tydzień';
    el('review').hidden=false;
  } catch {el('msg').textContent='Nie można odczytać planu.'}
  if (!el('review').hidden) el('review').scrollIntoView();
}
function inspectImport() {
  if (!/^#(plan|blad-planu)=/.test(location.hash)) return;
  previewImport(location.hash);
  history.replaceState(null,'',location.pathname+location.search);
}
el('accept').onclick=()=>{
  const date=el('monday').value;
  if (!date || new Date(date+'T12:00:00').getDay()!==1) return el('msg').textContent='Wybierz datę poniedziałku.';
  save({...state,weeks:{...state.weeks,[date]:incoming}});
  el('review').hidden=true;view='week';el('selected').value=date;render();el('msg').textContent='Plan obowiązuje od '+date+' do następnego zapisanego planu.';
};
el('cancel').onclick=()=>{el('review').hidden=true};
window.addEventListener('hashchange',inspectImport);
inspectImport();

function receivePlan(text) {
  let link;
  try { link = new URL(text.trim()); } catch {}
  const legacyPreview = link?.protocol === 'https:' &&
    /^[a-f0-9]+--3000--preview\.chatgpt\.site$/.test(link.hostname);
  // Only the validated fragment is used. Importing never opens the clipboard URL.
  if (!link || (!legacyPreview && link.origin !== location.origin) || !/^#(plan|blad-planu)=/.test(link.hash)) {
    el('review').hidden=true;
    el('msg').textContent='Schowek nie zawiera wyniku skrótu Pobierz plan.';
    return;
  }
  previewImport(link.hash);
  el('manualPaste').hidden=true;
  el('planText').value='';
}
el('pastePlan').onclick=async()=>{
  try {receivePlan(await navigator.clipboard.readText());}
  catch {
    el('manualPaste').hidden=false;
    el('planText').focus();
  }
};
el('planText').oninput=()=>receivePlan(el('planText').value);

el('batchForm').onsubmit = event => {
  event.preventDefault();
  const status=el('batchMessage');
  const [cutoff,...lines]=el('batchText').value.trim().split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const scope='Rok szkolny';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff || '') || iso(localDate(cutoff))!==cutoff ||
      cutoff<year+'-09-01' || cutoff>today || !lines.length) {
    status.textContent='Wpisz datę z bieżącego roku szkolnego i co najmniej jeden przedmiot.';
    return;
  }
  const batch=new Map();
  for (const line of lines) {
    const [name,present,total,...extra]=line.split('|').map(field=>field.trim());
    const subject=canonicalSubject(name);
    if (!subject || subject.length>160 || extra.length || !/^\d{1,5}$/.test(present ?? '') ||
        !/^\d{1,5}$/.test(total ?? '') || Number(present)>Number(total) || batch.has(subjectKey(subject))) {
      status.textContent='Sprawdź wiersz: '+line.slice(0,120);
      return;
    }
    batch.set(subjectKey(subject),{subject,scope,cutoff,counts:[Number(present),Number(total),null],updated:Date.now()});
  }
  const results=state.results.filter(record=>{
    const incoming=batch.get(subjectKey(record.subject));
    if (record.scope!==scope || !incoming) return true;
    const previousDate=record.cutoff || (record.counts ? iso(new Date(record.updated)) : '');
    if (previousDate>cutoff) {
      batch.delete(subjectKey(record.subject));
      return true;
    }
    if (previousDate===cutoff) incoming.counts[2]=record.counts?.[2] ?? null;
    return false;
  });
  const retained=lines.length-batch.size;
  save({...state,results:[...results,...batch.values()],period:scope});
  el('batchText').value='';
  el('scope').value=scope;
  render();
  status.textContent='Zapisano stan dla '+batch.size+' przedmiotów.'+(retained?' Zachowano nowsze dane: '+retained+'.':'');
};

el('backupExport').onclick=()=>{
  const data=JSON.stringify({format:'moj-plan',version:1,year,state});
  const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='SkipCalc-'+year+'.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
};
el('backupImport').onchange=async event=>{
  const file=event.target.files[0];
  event.target.value='';
  if (!file) return;
  const message=el('backupMessage');
  try {
    if (file.size>2_000_000) throw Error();
    const backup=JSON.parse(await file.text());
    const data=backup.state;
    const validLesson=l=>typeof l?.name==='string' && Number.isInteger(l.day) &&
      l.day>=0 && l.day<=6 && /^\d{2}:\d{2}$/.test(l.time);
    if (backup.format!=='moj-plan' || backup.version!==1 || backup.year!==year ||
        !Array.isArray(data?.lessons) || !data.lessons.every(validLesson) ||
        !Object.values(data.weeks || {}).every(rows=>Array.isArray(rows) && rows.every(validLesson)) ||
        !Object.values(data.substitutions || {}).every(name=>typeof name==='string' && name.trim() && name.length<=160) ||
        !Array.isArray(data.results) || !data.results.every(r=>typeof r?.subject==='string') ||
        !Object.values(data.marks || {}).every(m=>typeof m?.subject==='string' && typeof m.date==='string' && typeof m.present==='boolean')) throw Error();
    const hasData=state.lessons.length || state.results.length ||
      Object.keys(state.weeks || {}).length || Object.keys(state.marks || {}).length ||
      Object.keys(state.substitutions || {}).length;
    if (hasData && !window.confirm('Zastąpić bieżący plan i frekwencję danymi z kopii?')) return;
    save(data);
    if (!state.peCanonical) migratePE();
    render();
    message.textContent='Wczytano kopię planu i frekwencji.';
  } catch {
    message.textContent='Nie można wczytać tego pliku. Wybierz kopię SkipCalc z bieżącego roku szkolnego.';
  }
};
