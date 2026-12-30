(function(){
  var $=function(id){return document.getElementById(id);};
  var form=$('home-search'); if(!form)return;
  var houses=JSON.parse($('map-data').textContent), home=JSON.parse($('home-data').textContent);
  var list=$('home-list'), where=$('home-where'), radius=$('home-radius'), msg=$('home-msg');
  var upcoming={}, locationState=null, placesPromise=null, mapPromise=null, searchSeq=0, pendingView=null;
  window.homeMap=pendingView={ids:null,center:null,radius:null,label:''};
  window.ssCurrentSearch=function(){
    if(!locationState||!locationState.zip)return null;
    var r=radius.value==='anywhere'?null:parseInt(radius.value,10);
    return {zip:locationState.zip,lat:locationState.lat,lng:locationState.lng,label:locationState.label||locationState.zip,radius:r};
  };

  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function miles(a,b,c,d){var R=Math.PI/180,x=Math.sin((c-a)*R/2),y=Math.sin((d-b)*R/2);var v=x*x+Math.cos(a*R)*Math.cos(c*R)*y*y;return 3958.8*2*Math.atan2(Math.sqrt(v),Math.sqrt(1-v));}
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  var current=home.featured.map(function(i){return {i:i,dist:null};});

  function renderList(){
    if(!current.length){list.innerHTML='';}
    list.innerHTML=current.map(function(x){
      var h=houses[x.i], a=upcoming[h.id];
      var dist=x.dist==null?'':' &middot; '+(x.dist<1?'under 1':Math.round(x.dist))+' mi';
      var next='';
      if(a){
        var d=new Date(a.end_date+'T12:00:00');
        next='<p><a href="'+esc(a.catalog_url)+'" target="_blank" rel="nofollow noopener">Next auction: '+esc(d.toLocaleDateString('en-US',{month:'short',day:'numeric'}))+'</a></p>';
      }
      var star=window.ssFollow&&window.ssFollow.isFollowed(h.id)?'<span class="follow-star" aria-hidden="true">★</span>':'';
      return '<li class="home-house" data-house="'+esc(h.id)+'"><div class="home-house-body"><h3>'+star+'<a href="auction-houses/#h'+x.i+'">'+esc(h.name)+'</a></h3>'+
        '<p>'+esc(h.city)+', '+esc(h.state)+dist+'</p><p><strong>Premium:</strong> '+esc(home.houses[x.i].premium)+' &middot; '+esc(h.platforms.join(', '))+'</p>'+next+'</div>'+
        '<a class="follow-link" href="alerts/?house='+encodeURIComponent(h.id)+'" data-follow="'+esc(h.id)+'" data-name="'+esc(h.name)+'">Follow<span class="follow-sr"> '+esc(h.name)+'</span></a></li>';
    }).join('');
    if(window.ssFollow&&window.ssFollow.render)window.ssFollow.render();
  }

  function alertsLink(){
    var c=$('home-alerts-cta');
    if(!c)return;
    var signedIn=!!(window.ssAuth&&window.ssAuth.getSession());
    c.href='alerts/';
    c.textContent=signedIn?'My alert settings':'Sign in for alerts';
  }
  document.addEventListener('followchange',function(){
    alertsLink();
    [].slice.call(list.querySelectorAll('.home-house')).forEach(function(li){
      var h3=li.querySelector('h3'), s=h3.querySelector('.follow-star');
      var on=window.ssFollow&&window.ssFollow.isFollowed(li.dataset.house);
      if(on&&!s){s=document.createElement('span');s.className='follow-star';s.setAttribute('aria-hidden','true');s.textContent='★';h3.insertBefore(s,h3.firstChild);}
      else if(!on&&s)s.remove();
    });
  });
  document.addEventListener('ss:authchange',alertsLink);
  alertsLink();

  function loadScript(a){
    return new Promise(function(resolve,reject){
      var s=document.createElement('script');s.src=a[0];s.async=false;
      if(a[1]){s.integrity=a[1];s.crossOrigin='anonymous';}
      s.onload=resolve;s.onerror=reject;document.body.appendChild(s);
    });
  }
  function initMap(){
    if(mapPromise)return mapPromise;
    home.assets.css.forEach(function(a){
      var l=document.createElement('link');l.rel='stylesheet';l.href=a[0];l.integrity=a[1];l.crossOrigin='anonymous';document.head.appendChild(l);
    });
    var el=$('auction-map');
    mapPromise=home.assets.js.slice(0,2).reduce(function(p,a){return p.then(function(){return loadScript(a);});},Promise.resolve())
      .then(function(){el.innerHTML='';return loadScript(home.assets.js[2]);})
      .catch(function(){
        el.innerHTML='<div class="map-placeholder"><a href="auction-houses/#map-wrap">The map could not load. Open the full auction house directory</a></div>';
      });
    return mapPromise;
  }
  function whenIdle(){
    var target=$('auction-map');
    function start(){if('requestIdleCallback' in window)requestIdleCallback(initMap,{timeout:1500});else setTimeout(initMap,200);}
    if('IntersectionObserver' in window){
      var io=new IntersectionObserver(function(entries){
        if(entries.some(function(e){return e.isIntersecting;})){io.disconnect();start();}
      },{rootMargin:'150px'});
      io.observe(target);
    }else start();
  }
  if(document.readyState==='complete')whenIdle();else window.addEventListener('load',whenIdle,{once:true});

  fetch('data/upcoming.json').then(function(r){return r.ok?r.json():null;}).then(function(d){
    if(!d)return;
    var t=today();
    (d.auctions||[]).forEach(function(a){
      if(!a.end_date||a.end_date<t||a.summary_only)return;
      if(!upcoming[a.house_id]||a.end_date<upcoming[a.house_id].end_date)upcoming[a.house_id]=a;
    });
    renderList();
  }).catch(function(){});

  function places(){
    if(!placesPromise)placesPromise=fetch('data/pnw-places.json').then(function(r){if(!r.ok)throw new Error('lookup');return r.json();}).catch(function(e){placesPromise=null;throw e;});
    return placesPromise;
  }
  where.addEventListener('focus',function(){places().catch(function(){});},{once:true});

  function norm(s){return s.toLowerCase().replace(/[.,]/g,' ').replace(/\s+/g,' ').trim();}
  function resolve(q,d){
    q=q.trim();
    var zm=q.match(/^(\d{5})(?:-\d{4})?$/);
    if(zm){
      var z=d.zips[zm[1]];
      return z?{lat:z[0],lng:z[1],zip:zm[1],label:zm[1]}:null;
    }
    var n=norm(q), state=null;
    var names={wa:'WA',washington:'WA',or:'OR',oregon:'OR',id:'ID',idaho:'ID'};
    var m=n.match(/^(.+?) (wa|washington|or|oregon|id|idaho)$/);
    if(m){n=m[1];state=names[m[2]];}
    // Prefer the directory's own cities so the result matches the listed houses.
    var candidates=d.cities.filter(function(c){return !state||c[1]===state;});
    var hit=candidates.filter(function(c){return norm(c[0])===n;});
    if(!hit.length)hit=candidates.filter(function(c){return norm(c[0])===n+' city';});
    if(!hit.length&&n.length>=3)hit=candidates.filter(function(c){return norm(c[0]).indexOf(n)===0;});
    if(hit.length){
      var clat=hit[0][2], clng=hit[0][3], bestZip=null, bestD=Infinity;
      Object.keys(d.zips||{}).forEach(function(zk){
        var zv=d.zips[zk], dd=(zv[0]-clat)*(zv[0]-clat)+(zv[1]-clng)*(zv[1]-clng);
        if(dd<bestD){bestD=dd;bestZip=zk;}
      });
      return {lat:clat,lng:clng,zip:bestZip,label:hit[0][0].replace(/^Boise City$/,'Boise')+', '+hit[0][1]};
    }
    return null;
  }

  function show(loc){
    locationState=loc;
    var r=radius.value==='anywhere'?null:parseInt(radius.value,10);
    if(!loc){
      current=home.featured.map(function(i){return {i:i,dist:null};});
      $('home-list-title').textContent='Auction houses across the Pacific Northwest';
      $('home-list-sub').textContent='Enter a ZIP code or city to see the nearest houses first.';
      pendingView.ids=null;pendingView.center=null;
    }else{
      var sorted=houses.map(function(h,i){return {i:i,dist:typeof h.lat==='number'?miles(loc.lat,loc.lng,h.lat,h.lng):Infinity};})
        .sort(function(a,b){return a.dist-b.dist;});
      var within=sorted.filter(function(x){return r==null||x.dist<=r;});
      if(within.length){
        current=within.slice(0,6);
        $('home-list-title').textContent='Nearest auction houses';
        $('home-list-sub').textContent=within.length+' auction house'+(within.length===1?'':'s')+(r==null?' in the Pacific Northwest':' within '+r+' miles of '+loc.label)+(within.length>6?'. Showing the 6 nearest.':'.');
        pendingView.ids=within.map(function(x){return houses[x.i].id;});
      }else{
        current=sorted.slice(0,6);
        $('home-list-title').textContent='Nearest auction houses';
        $('home-list-sub').textContent='No auction houses within '+r+' miles of '+loc.label+'. Showing the 6 nearest outside that radius.';
        pendingView.ids=current.map(function(x){return houses[x.i].id;});
      }
      pendingView.center=loc;
      pendingView.radius=within.length?r:null;
      initMap();
    }
    renderList();
    document.dispatchEvent(new CustomEvent('homemapchange'));
  }

  function search(){
    var q=where.value.trim(), seq=++searchSeq;
    msg.textContent='';
    if(!q){show(null);return;}
    places().then(function(d){
      if(seq!==searchSeq)return;
      var loc=resolve(q,d);
      if(!loc){msg.textContent='We couldn\'t find that ZIP code or city in Washington, Oregon or Idaho. Try another one.';return;}
      if(window.history&&history.replaceState){
        var u=new URL(location.href);u.searchParams.set('near',q);u.searchParams.set('radius',radius.value);
        history.replaceState(null,'',u.pathname+u.search+u.hash);
      }
      show(loc);
    }).catch(function(){msg.textContent='Location search could not load. Please try again or use Near me.';});
  }
  form.addEventListener('submit',function(e){
    e.preventDefault();
    if(!where.value.trim()&&window.history)history.replaceState(null,'',location.pathname+location.hash);
    search();
  });
  radius.addEventListener('change',function(){if(locationState)show(locationState);else if(where.value.trim())search();});

  var near=$('near-me');
  if(navigator.geolocation){
    near.hidden=false;
    near.addEventListener('click',function(){
      var seq=++searchSeq;
      near.disabled=true;msg.textContent='Finding your location…';
      navigator.geolocation.getCurrentPosition(function(pos){
        near.disabled=false;if(seq!==searchSeq)return;
        msg.textContent='';where.value='';
        show({lat:pos.coords.latitude,lng:pos.coords.longitude,label:'your location'});
      },function(){
        near.disabled=false;if(seq!==searchSeq)return;
        msg.textContent='Couldn\'t get your location. Enter a ZIP code or city instead.';
      },{timeout:10000,maximumAge:300000});
    });
  }
  var params=new URLSearchParams(location.search);
  if(params.get('radius')&&[].slice.call(radius.options).some(function(o){return o.value===params.get('radius');}))radius.value=params.get('radius');
  if(params.get('near')){where.value=params.get('near');search();}
})();
