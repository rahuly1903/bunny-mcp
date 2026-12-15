const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function uploadPage({ ticket, open, maxMb, error }) {
  const body = error
    ? `<p class="err">${esc(error)}</p>`
    : !open
    ? `<p class="err">This link has expired. Ask Claude for a new one.</p>${results(ticket.files)}`
    : `
      <p class="sub">Uploading to folder <b>${esc(ticket.folder)}</b> · max ${maxMb}MB per image</p>
      <label id="drop">
        <input id="file" type="file" accept="image/*" multiple hidden>
        <span>Drop images here or <u>choose files</u></span>
      </label>
      <ul id="list">${ticket.files.map(row).join("")}</ul>
      <button id="copy" hidden>Copy all URLs</button>
      <p class="hint">When finished, go back to Claude and say “done”.</p>`;

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Upload images</title>
<style>
*{box-sizing:border-box}body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#f6f6f4;color:#1a1a1a}
main{max-width:640px;margin:40px auto;padding:0 16px}h1{font-size:22px;margin:0 0 4px}.sub{color:#555;margin:0 0 20px}
#drop{display:flex;align-items:center;justify-content:center;height:160px;border:2px dashed #bbb;border-radius:12px;background:#fff;cursor:pointer;text-align:center;padding:16px}
#drop.on{border-color:#ff7a00;background:#fff7ef}
ul{list-style:none;padding:0;margin:16px 0}li{display:flex;gap:10px;align-items:center;background:#fff;border-radius:10px;padding:8px 10px;margin-bottom:8px}
li img{width:44px;height:44px;object-fit:cover;border-radius:6px;background:#eee}li .n{flex:1;min-width:0}
li .u{font-size:12px;color:#0a58ca;word-break:break-all}li .s{font-size:12px;color:#777}li.bad .s{color:#c00}
button{border:0;background:#1a1a1a;color:#fff;border-radius:8px;padding:8px 14px;cursor:pointer}.err{color:#c00}.hint{color:#777;font-size:13px}
</style></head><body><main><h1>Upload images</h1>${body}</main>
${open && !error ? script() : ""}</body></html>`;
}

const row = (f) => `<li><img src="${esc(f.url)}" alt=""><div class="n">${esc(f.originalName || f.path)}<div class="u">${esc(f.url)}</div></div></li>`;
const results = (files) => (files.length ? `<ul>${files.map(row).join("")}</ul>` : "");

function script() {
  return `<script>
const drop=document.getElementById('drop'),input=document.getElementById('file'),list=document.getElementById('list'),copy=document.getElementById('copy');
const urls=[...document.querySelectorAll('#list .u')].map(e=>e.textContent);
const show=()=>{copy.hidden=!urls.length};show();
copy.onclick=()=>{navigator.clipboard.writeText(urls.join('\\n'));copy.textContent='Copied';setTimeout(()=>copy.textContent='Copy all URLs',1500)};
['dragover','dragenter'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.add('on')}));
['dragleave','drop'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.remove('on')}));
drop.addEventListener('drop',ev=>send([...ev.dataTransfer.files]));
input.onchange=()=>{send([...input.files]);input.value=''};
async function send(files){
  for(const f of files){
    const li=document.createElement('li');
    li.innerHTML='<img src="'+URL.createObjectURL(f)+'"><div class="n"></div>';
    li.querySelector('.n').textContent=f.name;
    const s=document.createElement('div');s.className='s';s.textContent='Uploading…';li.querySelector('.n').appendChild(s);
    list.prepend(li);
    try{
      const r=await fetch(location.pathname+'/file',{method:'POST',headers:{'content-type':f.type||'application/octet-stream','x-file-name':encodeURIComponent(f.name)},body:f});
      const j=await r.json().catch(()=>({error:'Upload failed'}));
      if(!r.ok)throw new Error(j.error||'Upload failed');
      s.className='u';s.textContent=j.url;urls.push(j.url);show();
    }catch(e){li.classList.add('bad');s.textContent=e.message}
  }
}
</script>`;
}
