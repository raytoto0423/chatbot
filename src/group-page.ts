export const GROUP_PAGE = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>단톡방 분석</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f6f6f4;color:#222}main{max-width:640px;margin:0 auto;padding:16px}h1{font-size:22px}h2{font-size:17px;margin:20px 0 6px}
.card{background:#fff;border-radius:12px;padding:14px;margin:12px 0;box-shadow:0 1px 3px #0001}label{display:block;margin:8px 0}input[type=text],input[type=password]{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font-size:16px}
button{padding:12px 16px;border:0;border-radius:8px;background:#2b6cb0;color:#fff;font-size:16px;margin:4px 4px 4px 0}button.sub{background:#e2e2de;color:#222}button.del{background:#c53030}button:disabled{opacity:.5}
.small{font-size:13px;color:#555}.err{color:#c53030}.ok{color:#2f855a}table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:4px;border-bottom:1px solid #eee;text-align:left}.tok{word-break:break-all;font-family:monospace;font-size:12px;background:#f0f0ee;padding:6px;border-radius:6px}</style></head><body><main>
<h1>단톡방 대화 분석</h1>
<div class="card"><b>시작 전에 꼭 읽어 주세요</b>
<ul class="small"><li>카카오톡 단톡방에서 <b>대화 내보내기(텍스트만)</b>로 만든 txt 파일을 올리면, 말투·관심사·관계를 재미로 분석해 드려요. 진단이 아니에요.</li>
<li>파일에는 <b>방 참여자 모두의 대화</b>가 들어 있어요. 참여자 <b>전원이 동의</b>한 방만 올려 주세요.</li>
<li>분석은 Google의 AI(Gemini)가 해요. 대화 일부(사람마다 최근 발언 약 40개, 이름은 P1·P2로 바꿔서)가 Google로 전달되고, Google 제품 개선에 쓰이거나 Google 쪽 사람이 읽을 수 있어요. 한 번 전달된 내용은 여기서 지울 수 없어요.</li>
<li>전화번호·이메일·링크·계좌번호처럼 보이는 글자는 저장 전에 가려요. 사진·이모티콘·삭제된 메시지는 빼요. 그래도 이름·비밀·건강 같은 민감한 내용은 미리 빼고 올려 주세요.</li>
<li>무료 서버라 <b>재시작되면 올린 기록이 사라질 수 있어요.</b> 그때는 파일을 다시 올리면 돼요.</li>
<li>서버에는 대화 텍스트가 저장되고, 마지막 사용 후 90일이 지나면 자동으로 지워져요. 아래 '모두 삭제'로 바로 지울 수도 있어요.</li></ul></div>
<div class="card" id="up"><h2>1. 파일 올리기</h2>
<label>방 이름(내가 알아볼 이름)<input type="text" id="name" maxlength="40" placeholder="우리 단톡방"></label>
<label id="codeRow" hidden>접근 코드<input type="password" id="code" autocomplete="off"></label>
<label><input type="file" id="file" accept=".txt,text/plain"></label>
<label><input type="checkbox" id="c1"> 이 방 참여자 전원에게 대화 분석에 쓴다고 알렸고 동의를 받았어요.</label>
<label><input type="checkbox" id="c2"> 저는 만 18세 이상이에요(참여자도 모두 만 18세 이상이에요).</label>
<label><input type="checkbox" id="c3"> 이름을 가명(참여자-1a2b)으로 바꿔 저장해요(권장).</label>
<button id="go">올리고 합치기</button><div id="msg" class="small"></div>
<p class="small">나중에 새로 내보낸 파일을 또 올리면 겹치는 부분은 자동으로 빼고 합쳐요. 이 브라우저에 '내 열쇠'를 저장해 두고, 열쇠가 있어야 결과를 볼 수 있어요.</p></div>
<div class="card" id="res" hidden><h2>2. 결과</h2><button id="an">AI 분석하기</button><button class="sub" id="rf">새로고침</button><button class="del" id="rm">모두 삭제</button>
<label><input type="checkbox" id="c4"> 사람마다 최근 발언 약 40개(이름은 P1·P2로 바꿈)를 Google Gemini로 보내는 것에 동의해요. 보낸 내용은 Google 제품 개선에 쓰이거나 사람이 읽을 수 있고, 되돌릴 수 없어요.</label>
<div id="out"></div><p class="small">내 열쇠(다른 기기에서 이어 보려면 보관하세요. 남에게 알려주지 마세요)</p><div class="tok" id="tok"></div></div>
<script>
var NEED_CODE=__NEED_CODE__;var $=function(i){return document.getElementById(i)};var K="grp_token";var tok=localStorage.getItem(K)||"";
if(NEED_CODE)$("codeRow").hidden=false;
function api(a,b){return fetch("/group/api/"+a,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){if(!r.ok&&!j.error)j.error="오류("+r.status+")";return j})})}
function el(t,txt,cls){var e=document.createElement(t);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e}
function say(t,c){var m=$("msg");m.textContent=t;m.className="small "+(c||"")}
$("go").onclick=function(){var f=$("file").files[0];if(!f)return say("txt 파일을 골라 주세요.","err");if(!$("c1").checked||!$("c2").checked)return say("두 가지 확인에 모두 체크해 주세요.","err");
 if(f.size>5500000)return say("파일이 너무 커요. 기간을 나눠서 내보내 주세요.","err");$("go").disabled=true;say("올리는 중…");
 f.text().then(function(t){return api("upload",{token:tok||undefined,name:$("name").value,code:$("code").value,text:t,consentAll:true,age18:true,anonymize:$("c3").checked})}).then(function(j){$("go").disabled=false;
 if(j.error)return say(j.error,"err");tok=j.token;localStorage.setItem(K,tok);if(j.revived)alert("서버 기록이 사라져 새로 시작했어요. 이전에 올린 파일도 다시 올려 주세요.");say("대화 "+j.parsed+"개를 읽어 "+j.added+"개를 새로 저장했어요(겹친 "+j.duplicates+"개, 사진·이모티콘 등 제외 "+j.skipped+"개).","ok");load()}).catch(function(){$("go").disabled=false;say("올리지 못했어요. 다시 시도해 주세요.","err")})};
function table(head,rows){var t=el("table"),h=el("tr");head.forEach(function(x){h.appendChild(el("th",x))});t.appendChild(h);rows.forEach(function(r){var tr=el("tr");r.forEach(function(x){tr.appendChild(el("td",String(x)))});t.appendChild(tr)});return t}
function show(j){var o=$("out");o.textContent="";$("res").hidden=false;$("tok").textContent=tok;var s=j.stats;
 o.appendChild(el("h2",j.name+" · "+s.from+" ~ "+s.to+" · 메시지 "+s.total+"개"));
 o.appendChild(table(["이름","발언","비율","평균글자","주 시간","ㅋㅎ"],s.members.map(function(m){return [m.name,m.count,m.share+"%",m.avgLen,m.peakHour+"시",m.laughPct+"%"]})));
 if(s.pairs.length){o.appendChild(el("h2","자주 이어서 말한 사이"));o.appendChild(table(["둘","횟수"],s.pairs.map(function(p){return [p.a+" ↔ "+p.b,p.n]})))}
 if(j.job&&j.job.status==="running"){o.appendChild(el("p","AI가 분석하는 중이에요…(최대 1~2분)","small"));setTimeout(load,4000)}
 else if(j.job&&j.job.error){o.appendChild(el("p",j.job.error,"err"))}
 if(j.ai){var a=j.ai;o.appendChild(el("h2","AI 분석 ("+a.at+")"));o.appendChild(el("p",a.group.mood));if(a.group.topics.length)o.appendChild(el("p","주제: "+a.group.topics.join(", ")));
  a.members.forEach(function(m){var d=el("div",null,"card");d.appendChild(el("b",m.name));d.appendChild(el("div",m.summary));if(m.traits.length)d.appendChild(el("div","성향: "+m.traits.join(", "),"small"));if(m.tone)d.appendChild(el("div","말투: "+m.tone,"small"));if(m.role)d.appendChild(el("div","역할: "+m.role,"small"));o.appendChild(d)});
  if(a.relations.length){o.appendChild(el("h2","관계"));a.relations.forEach(function(r){o.appendChild(el("p",r.a+" ↔ "+r.b+": "+r.note))})}
  o.appendChild(el("p","※ 대화만으로 추정한 재미용 분석이에요. 진단이 아니고, 대화가 쌓이면 달라질 수 있어요.","small"))}}
function load(){if(!tok)return;api("result",{token:tok}).then(function(j){if(j.error){tok="";localStorage.removeItem(K);$("res").hidden=true;return}show(j)})}
$("rf").onclick=load;
$("an").onclick=function(){if(!$("c4").checked)return alert("AI 분석 전에 Google 전달 동의에 체크해 주세요.");api("analyze",{token:tok,consentGoogle:true}).then(function(j){if(j.error)alert(j.error);load()})};
$("rm").onclick=function(){if(!confirm("이 방의 대화와 분석을 서버에서 모두 지울까요? 되돌릴 수 없어요."))return;api("delete",{token:tok}).then(function(){tok="";localStorage.removeItem(K);$("res").hidden=true;say("삭제했어요. 이미 Google로 전달된 내용은 지울 수 없어요.","ok")})};
load();
</script></main></body></html>`;
