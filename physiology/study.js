'use strict';
const view = document.querySelector('#view');
const escapeText = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const units = BANK.units;
const questions = units.flatMap((u, unit) => u.questions.map((q, i) => ({id:unit+'-'+i, unit, q})));
const byId = new Map(questions.map(item => [item.id,item]));
const storageKey = 'physiology-lab-review-v1';
let state = {wrong:[],round:null};
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && Array.isArray(saved.wrong)) state.wrong = saved.wrong.filter(id => byId.has(id));
  if (saved?.round?.ids?.length && saved.round.ids.every(id => byId.has(id)) &&
      Array.isArray(saved.round.answers) && saved.round.answers.length <= saved.round.ids.length) state.round = saved.round;
} catch {}
function save(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{}}
function mixed(items){
  const out = [...items];
  for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
  return out;
}
const groups = rows => rows.map(([h,p])=>'<section class="group"><h3>'+escapeText(h)+'</h3><p>'+escapeText(p)+'</p></section>').join('');
function guide(){
  view.innerHTML='<div class="unit-list">'+units.map((u,i)=>'<a href="#unit/'+i+'">'+escapeText(u.title)+'</a>').join('')+'</div>';
}
function unitPage(i){
  const u=units[i];
  if(!u) return guide();
  view.innerHTML='<a class="back" href="#guide">返回全部單元</a><article class="panel"><h2>'+escapeText(u.title)+'</h2><p class="reference">'+escapeText(u.pages)+'</p>'+groups(u.guide)+'<a class="btn" href="#practice/'+i+'">練習本單元</a></article>';
}
function setup(preselect){
  const options=units.map((u,i)=>'<option value="'+i+'">'+escapeText(u.title)+'</option>').join('');
  view.innerHTML='<section class="panel"><div class="formrow"><label>範圍<select id="range"><option value="all">全部單元</option>'+options+'<option value="wrong">錯題重練</option></select></label><label>每回題數<select id="length"><option>10</option><option>20</option><option value="0">全部</option></select></label></div><p id="available" class="meta" role="status" hidden></p><div class="actions"><button class="primary" id="start">開始練習</button>'+(state.round && (state.round.feedback || state.round.answers.length < state.round.ids.length)?'<a class="secondary" href="#round">接續上回</a>':'')+'</div></section>';
  const range=document.querySelector('#range');
  if(preselect==='wrong'||(preselect!==undefined&&units[preselect]))range.value=preselect;
  function pool(){return questions.filter(x=>range.value==='all'||(range.value==='wrong'?state.wrong.includes(x.id):String(x.unit)===range.value));}
  function info(){
    const count=pool().length;
    const status=document.querySelector('#available');
    status.hidden=count>0;
    status.textContent=count?'':'目前沒有錯題。';
    document.querySelector('#start').disabled=!count;
  }
  range.onchange=info;info();
  document.querySelector('#start').onclick=()=>{
    const items=mixed(pool()),size=Number(document.querySelector('#length').value)||items.length;
    state.round={ids:items.slice(0,size).map(x=>x.id),answers:[]};save();location.hash='round';
  };
}
let choice=null;
function round(){
  const r=state.round;
  if(!r) return setup();
  const submitted=r.feedback===true;
  const n=r.answers.length-(submitted?1:0);
  if(n>=r.ids.length)return results(r);
  const {unit,q,id}=byId.get(r.ids[n]);
  const sel=submitted?r.answers[n]:choice;
  view.innerHTML='<section class="panel"><div class="sectionhead"><span>'+escapeText(units[unit].title)+'</span><span class="meta">第 '+(n+1)+' / '+r.ids.length+' 題</span></div><h2>'+escapeText(q[0])+'</h2>'+(q[5]?'<canvas width="540" height="205" role="img" aria-label="'+escapeText(q[5].alt)+'"></canvas>':'')+'<div class="choices">'+q[1].map((o,i)=>'<button data-option="'+i+'" aria-pressed="'+(sel===i)+'" '+(submitted?'disabled':'')+' class="'+(submitted?(i===q[2]?'correct':i===sel?'miss':''):'')+'"><span>'+String.fromCharCode(65+i)+'</span>'+escapeText(o)+'</button>').join('')+'</div>'+(submitted?'<div class="feedback" role="status"><strong>'+(sel===q[2]?'答對了':'答錯了，正解是 '+String.fromCharCode(65+q[2]))+'</strong><p>'+escapeText(q[3])+'</p><p class="reference">'+escapeText(q[4])+'</p></div>':'')+'<div class="actions"><button class="primary" id="advance" '+(!submitted&&sel===null?'disabled':'')+'>'+(submitted?(n+1===r.ids.length?'查看成績':'下一題'):'確認答案')+'</button><a href="#practice">返回選題</a></div></section>';
  if(q[5])drawPlot(view.querySelector('canvas'),q[5]);
  const advance=view.querySelector('#advance');
  view.querySelectorAll('[data-option]').forEach(b=>b.onclick=()=>{
    choice=Number(b.dataset.option);view.querySelectorAll('[data-option]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));advance.disabled=false;
  });
  advance.onclick=()=>{
    if(!submitted){if(choice===null)return;r.answers.push(choice);state.wrong=state.wrong.filter(x=>x!==id);if(choice!==q[2])state.wrong.push(id);}
    r.feedback=!submitted;choice=null;save();round();
    if(!submitted)view.querySelector('#advance')?.focus();else view.scrollIntoView({block:'start'});
  };
}
function results(r){
  const misses=r.ids.filter((id,i)=>byId.get(id).q[2]!==r.answers[i]);
  view.innerHTML='<section class="panel"><h2>答對 '+(r.ids.length-misses.length)+' / '+r.ids.length+' 題</h2>'+misses.map(id=>{const q=byId.get(id).q;return '<details><summary>'+escapeText(q[0])+'</summary><p>正解：'+escapeText(q[1][q[2]])+'<br>'+escapeText(q[3])+'</p></details>';}).join('')+'<div class="actions"><a class="btn" href="#practice">再練一回</a>'+(state.wrong.length?'<a class="secondary" href="#practice/wrong">錯題重練</a>':'')+'</div></section>';
}
function drawPlot(canvas,fig){
  const ctx=canvas.getContext('2d'),left=56,right=508,top=32,bottom=163;
  const x=v=>left+v/fig.xmax*(right-left),y=v=>bottom-v/fig.ymax*(bottom-top);
  ctx.font='13px sans-serif';ctx.fillStyle='#334f4b';ctx.fillText(fig.ylabel,9,19);ctx.fillText(fig.xlabel,right-63,199);
  for(const t of fig.xticks){ctx.strokeStyle='#dae5e0';ctx.beginPath();ctx.moveTo(x(t),top);ctx.lineTo(x(t),bottom);ctx.stroke();ctx.fillText(t,x(t)-5,bottom+18);}
  for(const t of fig.yticks){ctx.beginPath();ctx.moveTo(left,y(t));ctx.lineTo(right,y(t));ctx.stroke();ctx.fillText(t,25,y(t)+4);}
  ctx.strokeStyle='#00685b';ctx.lineWidth=3;ctx.beginPath();fig.points.forEach(([a,b],i)=>i?ctx.lineTo(x(a),y(b)):ctx.moveTo(x(a),y(b)));ctx.stroke();
}
function route(){
  choice=null;
  const [tab,arg]=location.hash.slice(1).split('/');
  const active=tab==='exam'?'exam':['practice','round'].includes(tab)?'practice':'guide';
  document.querySelectorAll('.tabs a').forEach(a=>{if(a.hash==='#'+active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  if(tab==='unit')unitPage(arg);else if(tab==='exam')view.innerHTML='<article class="panel"><h2>歷屆考點</h2>'+groups(BANK.exam)+'</article>';else if(tab==='round')round();else if(tab==='practice')setup(arg);else guide();
}
window.addEventListener('hashchange',()=>{route();view.scrollIntoView({block:'start'});});route();
