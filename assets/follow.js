// Follow buttons for the directory list, mobile cards and map popups.
// Without Supabase keys or a signed-in session, choices are kept in this browser only.
(function(){
  var cfg=window.ALERTS_CONFIG||{};
  var live=!!(cfg.enabled&&cfg.supabaseUrl&&cfg.supabaseAnonKey);
  var KEY='shippityshop-pending-follows';
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function uniq(a){return (Array.isArray(a)?a:[]).filter(function(x,i,arr){return typeof x==='string'&&x&&arr.indexOf(x)===i;});}
  var memory=[];
  function readPending(){
    try{var v=localStorage.getItem(KEY); return v?uniq(JSON.parse(v)):[];}catch(e){return memory.slice();}
  }
  function savePending(a){
    a=uniq(a); memory=a.slice();
    try{if(a.length)localStorage.setItem(KEY,JSON.stringify(a));else localStorage.removeItem(KEY);}catch(e){}
  }
  var api={KEY:KEY,readPending:readPending,savePending:savePending};
  window.ssFollow=api;

  var account=null, saved=[], busy={}, names={};
  var toast, toastMsg, timer;
  var ROOT=document.getElementById('map-wrap')&&document.getElementById('map-wrap').hasAttribute('data-root')?document.getElementById('map-wrap').getAttribute('data-root'):'../';
  function signupUrl(){return ROOT+'alerts/?house='+readPending().map(encodeURIComponent).join(',');}
  function ensureToast(){
    if(toast)return;
    toast=document.createElement('div'); toast.className='follow-toast'; toast.hidden=true;
    toast.setAttribute('role','status'); toast.setAttribute('aria-live','polite'); toast.setAttribute('aria-atomic','true');
    toastMsg=document.createElement('div'); toastMsg.className='follow-toast-msg';
    var close=document.createElement('button'); close.type='button'; close.className='follow-toast-close';
    close.setAttribute('aria-label','Dismiss notification'); close.textContent='×';
    close.addEventListener('click',hideToast);
    toast.appendChild(toastMsg); toast.appendChild(close);
    toast.addEventListener('keydown',function(e){if(e.key==='Escape')hideToast();});
    document.body.appendChild(toast);
  }
  function hideToast(){clearTimeout(timer); if(toast){toast.hidden=true; toastMsg.innerHTML='';}}
  function showToast(text,link){
    ensureToast(); clearTimeout(timer);
    toastMsg.innerHTML='<span>'+esc(text)+'</span>'+(link?' <a href="'+esc(signupUrl())+'">Finish signing up</a>':'');
    toast.hidden=false;
    if(!link) timer=setTimeout(hideToast,4500);
  }

  function isFollowed(id){return (account&&saved.indexOf(id)>-1)||readPending().indexOf(id)>-1;}
  api.isFollowed=function(id){return !!isFollowed(id);};

  function linkHtml(id,name){
    return '<a class="follow-link" href="'+ROOT+'alerts/?house='+encodeURIComponent(id)+'" data-follow="'+esc(id)+'" data-name="'+esc(name)+'">Follow<span class="follow-sr"> '+esc(name)+'</span></a>';
  }
  api.linkHtml=linkHtml;

  function render(){
    [].slice.call(document.querySelectorAll('a.follow-link[data-follow]')).forEach(function(a){
      var b=document.createElement('button'); b.type='button'; b.className='follow-btn';
      b.dataset.follow=a.dataset.follow; b.dataset.name=a.dataset.name;
      a.parentNode.replaceChild(b,a);
    });
    [].slice.call(document.querySelectorAll('button.follow-btn')).forEach(function(b){
      var id=b.dataset.follow, on=!!isFollowed(id);
      b.setAttribute('aria-pressed',on?'true':'false');
      // Constant accessible name plus aria-pressed describes the toggle state.
      b.setAttribute('aria-label','Follow '+b.dataset.name);
      if(busy[id])b.setAttribute('aria-disabled','true');else b.removeAttribute('aria-disabled');
      b.innerHTML=(on?'Following ✓':'<span aria-hidden="true">☆</span> Follow');
    });
    [].slice.call(document.querySelectorAll('#dir tbody tr[data-house], #cards .hcard[data-house]')).forEach(function(r){
      var id=r.dataset.house, on=!!isFollowed(id);
      r.classList.toggle('is-followed',on);
      var star=r.querySelector('.follow-star');
      if(!star){
        star=document.createElement('span'); star.className='follow-star';
        star.innerHTML='<span aria-hidden="true">★</span><span class="follow-sr">Followed: </span>';
        var holder=r.querySelector('td.name, h3');
        if(holder)holder.insertBefore(star,holder.firstChild);
      }
      star.hidden=!on;
      var sr=star.querySelector('.follow-sr');
      if(on)sr.textContent=(account&&saved.indexOf(id)>-1)?'Following. ':'Selected for alerts, signup not finished. ';
    });
    if(account===null || true) updatePendingBar();
    document.dispatchEvent(new CustomEvent('followchange'));
  }

  var bar=document.getElementById('pending-follows');
  function updatePendingBar(){
    if(!bar)return;
    var p=readPending();
    bar.hidden=!p.length;
    if(p.length){
      var a=bar.querySelector('a'); a.href=signupUrl();
      bar.querySelector('span').textContent=p.length+' house'+(p.length===1?' is':'s are')+' saved in this browser. ';
    }
  }

  function expired(token,expiresAt){
    try{
      if(expiresAt)return Date.now()>=Number(expiresAt)*1000;
      var part=token.split('.')[1]; if(!part)return false;
      var json=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')+'==='));
      return !!(json.exp&&Date.now()>=json.exp*1000);
    }catch(e){return false;}
  }
  function getToken(){
    if(!live)return Promise.resolve(null);
    var client=window.shippitySupabase||((window.supabase&&window.supabase.auth)?window.supabase:null);
    var p;
    if(client&&client.auth&&typeof client.auth.getSession==='function'){
      p=Promise.resolve(client.auth.getSession()).then(function(r){
        var s=r&&(r.data?r.data.session:r.session||r);
        return s&&s.access_token?{access_token:s.access_token,expires_at:s.expires_at}:null;
      }).catch(function(){return null;});
    }else p=Promise.resolve(null);
    return p.then(function(s){
      if(s)return s.access_token;
      var candidates=[];
      try{candidates.push(JSON.parse(sessionStorage.getItem('ss_alerts_session')||'null'));}catch(e){}
      // Default storage used by the Supabase JS client.
      try{
        var ref=new URL(cfg.supabaseUrl).hostname.split('.')[0];
        var v=JSON.parse(localStorage.getItem('sb-'+ref+'-auth-token')||'null');
        if(v)candidates.push(v.currentSession||v);
      }catch(e){}
      for(var i=0;i<candidates.length;i++){
        var c=candidates[i];
        if(c&&c.access_token&&!expired(c.access_token,c.expires_at))return c.access_token;
      }
      return null;
    });
  }
  function rest(path,method,body){
    return fetch(cfg.supabaseUrl.replace(/\/$/,'')+'/rest/v1/'+path,{
      method:method||'GET',
      headers:{'apikey':cfg.supabaseAnonKey,'Authorization':'Bearer '+account.token,'Content-Type':'application/json','Prefer':'return=minimal'},
      body:body?JSON.stringify(body):undefined
    }).then(function(r){
      if(!r.ok){var err=new Error('HTTP '+r.status);err.status=r.status;throw err;}
      return r.text().then(function(t){return t?JSON.parse(t):null;});
    });
  }
  function togglePending(id){
    var p=readPending(), i=p.indexOf(id);
    if(i>-1){
      p.splice(i,1);savePending(p);render();
      showToast('Removed '+names[id]+'.',p.length>0);
    }else{
      p.push(id);savePending(p);render();
      showToast('Added. Finish signing up to get alerts',true);
    }
  }
  var ready=Promise.resolve();
  function loadAccount(){
    return getToken().then(function(token){
      account=token?{token:token}:null; saved=[];
      if(!account)return;
      return rest('subscribers?select=id,status').then(function(rows){
        if(!rows||!rows[0]){account=null;return;}
        account.id=rows[0].id;
        return rest('followed_houses?select=house_id&subscriber_id=eq.'+encodeURIComponent(account.id)).then(function(f){
          saved=(f||[]).map(function(x){return x.house_id;});
        });
      });
    }).catch(function(err){
      account=null;saved=[];
      if(err.status!==401&&err.status!==403)showToast('Could not load your followed houses. Sign in again from Manage alerts, or try reloading.');
    });
  }

  if(!document.getElementById('dir')&&!document.getElementById('home-list'))return;
  [].slice.call(document.querySelectorAll('[data-follow]')).forEach(function(a){names[a.dataset.follow]=a.dataset.name;});
  try{JSON.parse(document.getElementById('map-data').textContent).forEach(function(h){names[h.id]=h.name;});}catch(e){}

  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('button.follow-btn');
    if(!b)return;
    var id=b.dataset.follow;
    if(busy[id])return;
    var waiting=ready;
    busy[id]=true;b.setAttribute('aria-disabled','true');
    waiting.then(function(){
      if(!account){delete busy[id];togglePending(id);return;}
      var following=saved.indexOf(id)>-1;
      var sid=encodeURIComponent(account.id), hid=encodeURIComponent(id);
      var req=following
        ?rest('followed_houses?subscriber_id=eq.'+sid+'&house_id=eq.'+hid,'DELETE')
        :rest('followed_houses','POST',{subscriber_id:account.id,house_id:id}).catch(function(err){if(err.status!==409)throw err;});
      return req.then(function(){
        if(following)saved=saved.filter(function(x){return x!==id;});else saved.push(id);
        savePending(readPending().filter(function(x){return x!==id;}));
        delete busy[id];render();
        showToast(following?'Unfollowed '+names[id]+'.':'Now following '+names[id]+'.');
      }).catch(function(err){
        delete busy[id];render();
        showToast(err.status===401||err.status===403?'Your sign-in has expired. Sign in again from Manage alerts.':'Could not save that change. Please try again.');
      });
    });
  });
  document.addEventListener('keydown',function(e){
    // Native buttons handle Enter and Space.
  });

  render();
  ready=loadAccount().then(render);
  window.addEventListener('storage',function(e){if(!e.key||e.key===KEY)render();});
  window.addEventListener('pageshow',function(e){if(e.persisted)render();});
  api.render=render;
})();
